-- +goose Up
-- Ежедневные снимки показателей ТВ-панели: по ним считается динамика «за сутки».
-- Значения — только агрегированные числа (без имён и персональных данных).
CREATE TABLE tv_snapshots (
    day        date PRIMARY KEY,
    vals       jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- +goose Down
DROP TABLE tv_snapshots;
