package tvteam

import "testing"

func TestTeamOfPriority(t *testing.T) {
	m := map[string][]string{
		"adata-testers": {"Бабич"},
		"adata-devops":  {"Бабич", "Иванов"},
		"adata-pm":      {"Петров"},
	}
	if got := TeamOf("Бабич", m); got != "QA" {
		t.Fatalf("Бабич: ждали QA, получили %q", got)
	}
	if got := TeamOf("Иванов", m); got != "DevOps" {
		t.Fatalf("Иванов: ждали DevOps, получили %q", got)
	}
	if got := TeamOf("Петров", m); got != "PM" {
		t.Fatalf("ПМ без рабочей группы — команда PM, получили %q", got)
	}
}

func TestLeadOverride(t *testing.T) {
	issues := []Issue{{"AA", "Готово", "Иванов"}, {"AA", "Blocked", "Иванов"}, {"B", "Сделать", "Иванов"}}
	r := Build(issues, map[string][]string{"adata-backend": {"Иванов"}}, nil, map[string]string{"AA": "Есенгельды Бекнур", "B": "Лид Б"})
	got := map[string]Lead{}
	for _, l := range r.Leads {
		got[l.Name] = l
	}
	if _, ok := got["Есенгельды Бекнур"]; ok {
		t.Fatalf("AA должен уйти от прежнего lead: %+v", r.Leads)
	}
	if l := got["Тажибаев Нурлыбек"]; l.Total != 2 || l.Done != 1 || l.Blocked != 1 || len(l.Projects) != 1 || l.Projects[0] != "AA" {
		t.Fatalf("Нурлыбек: %+v", r.Leads)
	}
}

func TestBuild(t *testing.T) {
	issues := []Issue{
		{"A", "Готово", "Иванов"}, {"A", "In Production", "Иванов"}, {"A", "Blocked", "Иванов"},
		{"A", "Test", "Бабич"}, {"B", "Ready for deploy", "Бабич"}, {"B", "Сделать", ""},
		{"B", "In Staging", "Бабич"}, {"B", "В работе", "Сидоров"}, {"B", "Требует уточнения", "Сидоров"},
	}
	members := map[string][]string{
		"adata-backend": {"Иванов"}, "adata-testers": {"Бабич", "Тестер"}, "adata-devops": {"Бабич"},
	}
	r := Build(issues, members, map[string]int{"Бабич": 5, "Тестер": 2}, map[string]string{"A": "Лид 1", "B": "—"})

	if r.Total != 9 || r.Unassigned != 1 || r.People != 3 {
		t.Fatalf("итоги: %+v", r)
	}
	if r.Status != (Status{Done: 2, Work: 1, Test: 3, Blocked: 1, Todo: 2}) {
		t.Fatalf("статусы: %+v", r.Status)
	}
	if sum := r.Status.Done + r.Status.Work + r.Status.Test + r.Status.Blocked + r.Status.Todo; sum != r.Total {
		t.Fatalf("сумма статусов %d != %d", sum, r.Total)
	}
	if r.BlockedPeople != 1 {
		t.Fatalf("в блоке у %d человек", r.BlockedPeople)
	}
	if len(r.NoGroup) != 1 || r.NoGroup[0] != "Сидоров" {
		t.Fatalf("без группы: %v", r.NoGroup)
	}
	if len(r.Teams) != 2 || r.Teams[0].Team != "QA" || r.Teams[1].Team != "Backend" {
		t.Fatalf("команды: %+v", r.Teams)
	}
	qa := r.Teams[0].People
	if len(qa) != 2 || qa[0].Name != "Бабич" || qa[0].Tested != 5 || qa[1].Name != "Тестер" {
		t.Fatalf("QA: %+v", qa) // Тестер без своих задач, но проверяет чужие — в карточке есть
	}
	be := r.Teams[1].People[0]
	if be.Done != 2 || be.Blocked != 1 || be.Total != 3 {
		t.Fatalf("Иванов: %+v", be)
	}
	if len(r.Leads) != 1 || r.Leads[0].Name != "Лид 1" || r.Leads[0].Total != 4 || r.Leads[0].Done != 2 || r.Leads[0].Blocked != 1 {
		t.Fatalf("руководители: %+v", r.Leads)
	}
}
