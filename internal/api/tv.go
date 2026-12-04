package api

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/adata/reports/internal/db"
	"github.com/adata/reports/internal/leadcontrol"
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
