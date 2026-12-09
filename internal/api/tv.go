package api

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/adata/reports/internal/db"
	"github.com/adata/reports/internal/leadcontrol"
	"github.com/adata/reports/internal/tvteam"
)

// Данные для экрана ТВ (/tv). Доступ — по модулю tv (requireModule в роутере), независимо от роли и других модулей:
// ТВ-пользователю не нужны ни «Спринты», ни «Контроль спринта» — экран показывает сводку по всем проектам.

// tvLeadControl — GET /api/v1/tv/lead-control: долгие, тестовые и заблокированные задачи всех руководителей одним ответом
// (готовый расчёт worker'а; если его ещё нет — считается и сохраняется).
func tvLeadControl(pool *pgxpool.Pool, log *slog.Logger, jiraBase string) http.HandlerFunc {
	type part struct {
		InWork  []leadcontrol.InWorkRow  `json:"in_work"`
		Testing []leadcontrol.TestingRow `json:"testing"`
		Blocked []leadcontrol.BlockedRow `json:"blocked"`
	}
	return func(w http.ResponseWriter, r *http.Request) {
		leads, by, err := db.LeadControlLeads(r.Context(), pool)
		if err != nil {
			fail(w, log, "tv/lead-control", err)
			return
		}
		out := make([]part, 0, len(leads))
		for _, lead := range leads {
			var rep leadcontrol.Report
			raw, _, err := db.LeadControl(r.Context(), pool, lead)
			if err == nil && raw != nil {
				err = json.Unmarshal(raw, &rep)
			} else if err == nil {
				var reps map[string]leadcontrol.Report
				if reps, err = db.BuildLeadControl(r.Context(), pool, []string{lead}, by, time.Now(), jiraBase); err == nil {
					rep = reps[lead]
					err = db.SaveLeadControl(r.Context(), pool, lead, rep)
				}
			}
			if err != nil {
				fail(w, log, "tv/lead-control", err)
				return
			}
			out = append(out, part{InWork: rep.InWork, Testing: rep.Testing, Blocked: rep.Blocked})
		}
		writeJSON(w, http.StatusOK, out)
	}
}

// Снимки показателей для динамики «за сутки». Хранятся только числа из белого списка ключей.
// PUT пишет значения за сегодня (последняя запись дня остаётся), GET отдаёт значения последнего дня до сегодня.
var tvSnapKeys = map[string]bool{"tasks": true, "backlog": true, "done": true, "blocked": true, "longTest": true, "absent": true}

func almatyToday() string {
	loc, err := time.LoadLocation("Asia/Almaty")
	if err != nil {
		loc = time.FixedZone("ALA", 5*3600)
	}
	return time.Now().In(loc).Format("2006-01-02")
}

func tvSnapshotGet(pool *pgxpool.Pool, log *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var day string
		var vals []byte
		err := pool.QueryRow(r.Context(),
			`SELECT to_char(day,'YYYY-MM-DD'), vals FROM tv_snapshots WHERE day < $1::date ORDER BY day DESC LIMIT 1`,
			almatyToday()).Scan(&day, &vals)
		if err != nil {
			// снимков ещё нет — не ошибка: фронт просто не покажет динамику
			writeJSON(w, http.StatusOK, map[string]any{"day": nil, "vals": map[string]int{}})
			return
		}
		var m map[string]int
		_ = json.Unmarshal(vals, &m)
		writeJSON(w, http.StatusOK, map[string]any{"day": day, "vals": m})
	}
}

func tvSnapshotPut(pool *pgxpool.Pool, log *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var in map[string]int
		if !readJSON(w, r, &in) {
			return
		}
		clean := map[string]int{}
		for k, v := range in {
			if !tvSnapKeys[k] || v < 0 || v > 1_000_000 {
				writeJSON(w, http.StatusBadRequest, map[string]string{"error": "недопустимое значение"})
				return
			}
			clean[k] = v
		}
		raw, _ := json.Marshal(clean)
		if _, err := pool.Exec(r.Context(),
			`INSERT INTO tv_snapshots(day, vals) VALUES ($1::date, $2::jsonb)
			 ON CONFLICT (day) DO UPDATE SET vals = EXCLUDED.vals, updated_at = now()`,
			almatyToday(), raw); err != nil {
			fail(w, log, "tv/snapshot", err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

// GET /api/v1/tv/team-data — данные экрана ТВ-2 «Команда в спринтах» (ТЗ от 09.12.2026): команды по группам Jira,
// руководители по лидам проектов, число проверенных задач у QA и опоздания/отпрашивания за 30 дней.
func tvTeamData(pool *pgxpool.Pool, log *slog.Logger) http.HandlerFunc {
	type late struct {
		Name  string `json:"name"`
		Late  int    `json:"late"`
		Asked int    `json:"asked"`
	}
	type out struct {
		tvteam.Result
		UpdatedAt *time.Time `json:"updated_at"`
		Late30    []late     `json:"late30"`
	}
	return func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		rows, err := pool.Query(ctx, `SELECT project_key, coalesce(status_name, ''), coalesce(assignee, '') FROM jira_issues WHERE in_open_sprints`)
		if err != nil {
			fail(w, log, "tv/team-data", err)
			return
		}
		issues, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (tvteam.Issue, error) {
			var i tvteam.Issue
			err := r.Scan(&i.Project, &i.Status, &i.Assignee)
			return i, err
		})
		if err != nil {
			fail(w, log, "tv/team-data", err)
			return
		}

		members := map[string][]string{}
		mr, err := pool.Query(ctx, `SELECT grp, name FROM jira_group_members ORDER BY grp, name`)
		if err != nil {
			fail(w, log, "tv/team-data", err)
			return
		}
		for mr.Next() {
			var g, n string
			if err := mr.Scan(&g, &n); err != nil {
				mr.Close()
				fail(w, log, "tv/team-data", err)
				return
			}
			members[g] = append(members[g], n)
		}
		if err := mr.Err(); err != nil {
			fail(w, log, "tv/team-data", err)
			return
		}

		// Проверил: уникальные задачи, где человек указан тестировщиком хотя бы в одном из четырёх полей.
		testers := map[string]int{}
		tr, err := pool.Query(ctx, `SELECT t.name, count(DISTINCT i.key) FROM jira_issues i
			CROSS JOIN LATERAL (VALUES (i.raw->'fields'->'customfield_10902'->>'displayName'), (i.raw->'fields'->'customfield_11200'->>'displayName'),
				(i.raw->'fields'->'customfield_11201'->>'displayName'), (i.raw->'fields'->'customfield_11202'->>'displayName')) AS t(name)
			WHERE i.in_open_sprints AND t.name IS NOT NULL AND t.name <> '' GROUP BY t.name`)
		if err != nil {
			fail(w, log, "tv/team-data", err)
			return
		}
		for tr.Next() {
			var n string
			var c int
			if err := tr.Scan(&n, &c); err != nil {
				tr.Close()
				fail(w, log, "tv/team-data", err)
				return
			}
			testers[n] = c
		}
		if err := tr.Err(); err != nil {
			fail(w, log, "tv/team-data", err)
			return
		}

		leads, err := db.ProjectLeads(ctx, pool)
		if err != nil {
			fail(w, log, "tv/team-data", err)
			return
		}

		// Опоздал / отпросился за 30 дней — из разобранных сообщений Telegram (без причин).
		lr, err := pool.Query(ctx, `SELECT e.full_name,
				count(*) FILTER (WHERE a.kind = 'late'), count(*) FILTER (WHERE a.kind IN ('early', 'mid', 'day'))
			FROM attendance_events a JOIN employees e ON e.id = a.employee_id
			WHERE a.source = 'telegram' AND NOT a.superseded AND a.day >= $1::date - 30 AND a.day <= $1::date
			GROUP BY e.full_name HAVING count(*) FILTER (WHERE a.kind IN ('late', 'early', 'mid', 'day')) > 0`, almatyToday())
		if err != nil {
			fail(w, log, "tv/team-data", err)
			return
		}
		late30 := []late{}
		for lr.Next() {
			var l late
			if err := lr.Scan(&l.Name, &l.Late, &l.Asked); err != nil {
				lr.Close()
				fail(w, log, "tv/team-data", err)
				return
			}
			late30 = append(late30, l)
		}
		if err := lr.Err(); err != nil {
			fail(w, log, "tv/team-data", err)
			return
		}

		upd, _ := db.LastSync(ctx, pool, "jira")
		writeJSON(w, http.StatusOK, out{Result: tvteam.Build(issues, members, testers, leads), UpdatedAt: upd, Late30: late30})
	}
}
