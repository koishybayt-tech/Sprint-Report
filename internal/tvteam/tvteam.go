// Package tvteam — расчёт данных экрана ТВ-2 «Команда в спринтах» (ТЗ от 09.12.2026).
// Чистые функции без БД: на вход — строки из БД, на выход — готовый JSON для фронта.
package tvteam

import (
	"sort"
	"strings"
)

// Team — команда на экране; Group — группа Jira. Порядок срезов = приоритет (первая совпавшая группа и есть команда).
type teamDef struct{ Group, Team string }

var priority = []teamDef{
	{"adata-testers", "QA"},
	{"adata-designers", "Design"},
	{"adata-seo", "SEO"},
	{"adata-ai", "AI"},
	{"adata-data-engineers", "Data"},
	{"adata-frontend", "Frontend"},
	{"adata-backend", "Backend"},
	{"adata-devops", "DevOps"},
	{"adata-pm", "PM"}, // ПМы — отдельная карточка; в рабочих группах человек попадает в свою команду выше
}

// PMGroup — группа ПМов: только тех, кто больше ни в какой рабочей группе (ТЗ п. 2.3).
const PMGroup = "adata-pm"

// LeadOverride — проект → руководитель, когда в Jira lead ещё не сменён (решение от 15.12.2026 и 17.12.2026).
// Убрать запись, когда lead проекта в Jira будет изменён на того же человека.
var LeadOverride = map[string]string{
	"AA": "Тажибаев Нурлыбек", // Adata Avto
	"PEP": "Қойшыбай Темірлан", // PEP
	"SMI": "Қойшыбай Темірлан", // Adata СМИ
	"ZA": "Қойшыбай Темірлан", // Zanger AI
}

// Статусы по именам (ТЗ п. 2.2). Сравнение без учёта регистра.
var (
	doneStatuses  = set("готово", "in production")
	workStatuses  = set("в работе", "code review", "need rework")
	testStatuses  = set("test", "ready for deploy", "in staging")
	blockStatuses = set("blocked")
)

func set(v ...string) map[string]bool {
	m := make(map[string]bool, len(v))
	for _, s := range v {
		m[s] = true
	}
	return m
}

// Issue — задача открытого спринта.
type Issue struct {
	Project  string
	Status   string
	Assignee string // пусто — без исполнителя
}

// Person — строка карточки команды.
type Person struct {
	Name    string `json:"name"`
	Done    int    `json:"done"`
	Blocked int    `json:"blocked"`
	Total   int    `json:"total"`
	Tested  int    `json:"tested,omitempty"` // только QA: уникальные проверенные задачи
}

// TeamOut — одна команда.
type TeamOut struct {
	Team   string   `json:"team"`
	People []Person `json:"people"`
}

// Lead — руководитель проектов.
type Lead struct {
	Name     string   `json:"name"`
	Projects []string `json:"projects"`
	Total    int      `json:"total"`
	Done     int      `json:"done"`
	Blocked  int      `json:"blocked"`
}

// Status — сводка по группам статусов (сумма = всего задач).
type Status struct {
	Done    int `json:"done"`
	Work    int `json:"work"`
	Test    int `json:"test"`
	Blocked int `json:"blocked"`
	Todo    int `json:"todo"`
}

// Result — ответ GET /tv/team-data (без посещаемости, её добавляет обработчик).
type Result struct {
	Total         int       `json:"total"`
	Unassigned    int       `json:"unassigned"`
	People        int       `json:"people"`          // исполнителей в спринтах
	NoGroup       []string  `json:"no_group"`        // исполнители без группы
	BlockedPeople int       `json:"blocked_people"`  // у скольких человек есть задачи в блоке
	Status        Status    `json:"status"`
	Teams         []TeamOut `json:"teams"`
	Leads         []Lead    `json:"leads"`
}

// TeamOf — команда человека: первая совпавшая группа по приоритету; PM-группа и отсутствие групп → "".
func TeamOf(name string, members map[string][]string) string {
	for _, d := range priority {
		for _, n := range members[d.Group] {
			if n == name {
				return d.Team
			}
		}
	}
	return ""
}

// Build считает экран. members — состав групп (группа → имена), testers — имя → число уникальных задач,
// где человек указан тестировщиком, projectLead — ключ проекта → руководитель.
func Build(issues []Issue, members map[string][]string, testers map[string]int, projectLead map[string]string) Result {
	type acc struct{ done, blocked, total int }
	per := map[string]*acc{}
	leadAcc := map[string]*acc{}
	leadProj := map[string]map[string]bool{}
	var res Result
	res.Total = len(issues)
	if len(LeadOverride) > 0 {
		pl := make(map[string]string, len(projectLead)+len(LeadOverride))
		for k, v := range projectLead {
			pl[k] = v
		}
		for k, v := range LeadOverride {
			pl[k] = v
		}
		projectLead = pl
	}

	for _, is := range issues {
		st := strings.ToLower(strings.TrimSpace(is.Status))
		switch {
		case doneStatuses[st]:
			res.Status.Done++
		case workStatuses[st]:
			res.Status.Work++
		case testStatuses[st]:
			res.Status.Test++
		case blockStatuses[st]:
			res.Status.Blocked++
		default:
			res.Status.Todo++ // «Сделать», «Требует уточнения» и всё прочее
		}
		if is.Assignee == "" {
			res.Unassigned++
		} else {
			a := per[is.Assignee]
			if a == nil {
				a = &acc{}
				per[is.Assignee] = a
			}
			a.total++
			if doneStatuses[st] {
				a.done++
			}
			if blockStatuses[st] {
				a.blocked++
			}
		}
		if lead := projectLead[is.Project]; lead != "" && lead != "—" {
			a := leadAcc[lead]
			if a == nil {
				a = &acc{}
				leadAcc[lead] = a
				leadProj[lead] = map[string]bool{}
			}
			leadProj[lead][is.Project] = true
			a.total++
			if doneStatuses[st] {
				a.done++
			}
			if blockStatuses[st] {
				a.blocked++
			}
		}
	}

	res.People = len(per)
	teams := map[string][]Person{}
	for name, a := range per {
		if a.blocked > 0 {
			res.BlockedPeople++
		}
		t := TeamOf(name, members)
		if t == "" {
			res.NoGroup = append(res.NoGroup, name)
			continue
		}
		p := Person{Name: name, Done: a.done, Blocked: a.blocked, Total: a.total}
		if t == "QA" {
			p.Tested = testers[name]
		}
		teams[t] = append(teams[t], p)
	}
	// QA-шники, у которых нет своих задач, но они проверяют чужие.
	for _, n := range members["adata-testers"] {
		if _, ok := per[n]; !ok && TeamOf(n, members) == "QA" && testers[n] > 0 {
			teams["QA"] = append(teams["QA"], Person{Name: n, Tested: testers[n]})
		}
	}
	sort.Strings(res.NoGroup)

	for _, d := range priority {
		list := teams[d.Team]
		if len(list) == 0 {
			continue
		}
		sortPeople(list, d.Team == "QA")
		res.Teams = append(res.Teams, TeamOut{Team: d.Team, People: list})
	}

	for name, a := range leadAcc {
		var pr []string
		for k := range leadProj[name] {
			pr = append(pr, k)
		}
		sort.Strings(pr)
		res.Leads = append(res.Leads, Lead{Name: name, Projects: pr, Total: a.total, Done: a.done, Blocked: a.blocked})
	}
	sort.Slice(res.Leads, func(i, j int) bool {
		a, b := res.Leads[i], res.Leads[j]
		if a.Done != b.Done {
			return a.Done > b.Done
		}
		if a.Blocked != b.Blocked {
			return a.Blocked > b.Blocked
		}
		if a.Total != b.Total {
			return a.Total > b.Total
		}
		return a.Name < b.Name
	})
	return res
}

func inGroup(name string, g []string) bool {
	for _, n := range g {
		if n == name {
			return true
		}
	}
	return false
}

// sortPeople: «сделал» ↓, «блок» ↓, «задач» ↓, имя. У QA вместо «сделал» — «проверил» (ТЗ п. 4.3 про подписи).
func sortPeople(p []Person, qa bool) {
	sort.Slice(p, func(i, j int) bool {
		a, b := p[i], p[j]
		ad, bd := a.Done, b.Done
		if qa {
			ad, bd = a.Tested, b.Tested
		}
		if ad != bd {
			return ad > bd
		}
		if a.Blocked != b.Blocked {
			return a.Blocked > b.Blocked
		}
		if a.Total != b.Total {
			return a.Total > b.Total
		}
		return a.Name < b.Name
	})
}
