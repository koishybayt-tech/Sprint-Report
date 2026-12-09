-- +goose Up
-- Состав групп Jira (adata-backend, adata-testers и т.д.) среди исполнителей задач открытых спринтов.
-- Напрямую /group/member читать нельзя (403), поэтому состав собирается JQL membersOf при синхронизации.
-- Нужен экрану ТВ-2: команда человека = первая подходящая группа по приоритету.
CREATE TABLE jira_group_members (
    grp  text NOT NULL,
    name text NOT NULL,
    PRIMARY KEY (grp, name)
);

-- +goose Down
DROP TABLE jira_group_members;
