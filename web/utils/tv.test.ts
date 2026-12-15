import { describe, expect, it } from 'vitest'
import { TV, buildScreen, buildTeam, buildTv, dedupe, daysLevel, dyn, groupLong, lowSprints, nDays, nTasks, plural, projectRisks, ranked, testLevel, workDays } from './tv'

describe('dedupe', () => {
  it('одна задача у нескольких руководителей считается один раз', () => {
    expect(dedupe([{ key: 'SUP-1' }, { key: 'SUP-2' }, { key: 'SUP-1' }]).map(x => x.key)).toEqual(['SUP-1', 'SUP-2'])
  })
})

describe('groupLong', () => {
  const rows = [
    { key: 'A-1', who: 'Иван', d: 9 }, { key: 'A-2', who: 'Иван', d: 5 }, { key: 'B-1', who: 'Пётр', d: 12 },
    { key: 'B-2', who: '', d: 6 }, { key: 'B-3', who: '  ', d: 7 },
  ]
  const g = groupLong(rows, r => r.who, r => r.d, 'не назначен')
  it('считает задачи и максимум дней, сортирует по количеству', () => {
    expect(g.map(x => [x.name, x.count, x.max])).toEqual([['Иван', 2, 9], ['не назначен', 2, 7], ['Пётр', 1, 12]])
  })
  it('собирает ключи задач', () => { expect(g[0].keys).toEqual(['A-1', 'A-2']) })
})

describe('lowSprints', () => {
  const P = (o: object) => ({ k: 'X', n: 'Проект', lead: 'Лид', sp: 'X 1', t: 10, done: 60, time: 60, left: 5, ...o }) as any
  const run = (ps: any[]) => lowSprints({ PR: ps } as any)
  it('здоровые и только начавшиеся спринты не показываем', () => {
    expect(run([P({ k: 'OK', done: 70, time: 60 }), P({ k: 'NEW', done: 0, time: 10 }), P({ k: 'EMPTY', t: 0, done: 0, time: 90 })])).toEqual([])
  })
  it('уровни: тревога — готово < 30% или отставание > 25 п.п., внимание — < 50% или отставание > 10 п.п.', () => {
    const r = run([P({ k: 'BADLOW', done: 20, time: 40 }), P({ k: 'BADLAG', done: 60, time: 90 }), P({ k: 'WARNLOW', done: 45, time: 50 }), P({ k: 'WARNLAG', done: 70, time: 85 })])
    expect(Object.fromEntries(r.map(x => [x.k, x.level]))).toEqual({ BADLOW: 'bad', BADLAG: 'bad', WARNLOW: 'warn', WARNLAG: 'warn' })
  })
  it('самые низкие сверху; при равенстве — у кого прошло больше времени', () => {
    const r = run([P({ k: 'B', done: 40, time: 60 }), P({ k: 'A', done: 10, time: 50 }), P({ k: 'C', done: 40, time: 90 })])
    expect(r.map(x => x.k)).toEqual(['A', 'C', 'B'])
  })
  it('граница минимального времени', () => {
    expect(run([P({ k: 'Z', done: 5, time: TV.minTime - 1 })])).toEqual([])
    expect(run([P({ k: 'Z', done: 5, time: TV.minTime })]).length).toBe(1)
  })
})

describe('workDays', () => {
  it('считаем от момента взятия в работу, а без истории — от последней смены статуса', () => {
    expect(workDays({ days_in_status: 28, days_since_start: 5 })).toBe(5)
    expect(workDays({ days_in_status: 28, days_since_start: null })).toBe(28)
    expect(workDays({ days_in_status: 7 })).toBe(7)
    expect(workDays({ days_in_status: 3, days_since_start: 0 })).toBe(0)
  })
})

describe('уровни', () => {
  it('Test по проекту: порог внимания и тревоги', () => {
    expect(testLevel(TV.testWarn - 1)).toBe('')
    expect(testLevel(TV.testWarn)).toBe('warn')
    expect(testLevel(TV.testHigh)).toBe('bad')
  })
  it('дни: warn и bad от порогов', () => {
    expect(daysLevel(4, 5, 10)).toBe('')
    expect(daysLevel(5, 5, 10)).toBe('warn')
    expect(daysLevel(10, 5, 10)).toBe('bad')
  })
})

describe('projectRisks', () => {
  const P = (o: object) => ({ k: 'X', n: 'Проект', lead: 'Лид', t: 10, dn: 5, blk: 0, left: 5, done: 50, time: 50, ...o }) as any
  const m = (ps: any[], nsd: any = {}) => ({ PR: ps, NSD: nsd }) as any
  it('здоровый проект не попадает в риски', () => {
    expect(projectRisks(m([P({ k: 'OK' })], { OK: { t: 3 } }))).toEqual([])
  })
  it('не закрытый спринт, отставание и Blocked складываются и сортируются по тяжести', () => {
    const r = projectRisks(m([
      P({ k: 'LOW', blk: 1 }),
      P({ k: 'BAD', left: -2, done: 20, time: 90, blk: 3 }),
    ], { LOW: { t: 1 }, BAD: { t: 1 } }))
    expect(r.map(x => x.k)).toEqual(['BAD', 'LOW'])
    expect(r[0].reasons.map(x => x.text)).toEqual(['Не закрыт 2 дн.', 'Отстаёт: 20% из 90%', 'Blocked 3'])
  })
  it('нет следующего спринта — риск только в последние 3 дня', () => {
    expect(projectRisks(m([P({ k: 'Z', left: 10 })]))).toEqual([])
    expect(projectRisks(m([P({ k: 'Z', left: 3 })]))[0].reasons[0].text).toBe('Нет след. спринта')
  })
})

describe('склонения', () => {
  it('задача / задачи / задач', () => {
    expect([1, 2, 5, 11, 12, 21, 22, 25, 111].map(nTasks)).toEqual(
      ['1 задача', '2 задачи', '5 задач', '11 задач', '12 задач', '21 задача', '22 задачи', '25 задач', '111 задач'])
  })
  it('день / дня / дней', () => {
    expect([1, 3, 4, 14, 22, 38, 498].map(nDays)).toEqual(['1 день', '3 дня', '4 дня', '14 дней', '22 дня', '38 дней', '498 дней'])
    expect(plural(0, 'a', 'b', 'c')).toBe('c')
  })
})

describe('динамика за сутки', () => {
  it('нет истории — пусто; есть — стрелка и знак', () => {
    expect(dyn(79, undefined)).toBe('')
    expect(dyn(79, 84)).toBe('↓ −5 за сутки')
    expect(dyn(62, 60)).toBe('↑ +2 за сутки')
    expect(dyn(5, 5)).toBe('→ без изменений за сутки')
  })
})

describe('buildTeam (ТВ-2)', () => {
  const P = (name: string, done: number, blocked: number, total: number, tested?: number) => ({ name, done, blocked, total, tested })
  const d: any = {
    total: 100, unassigned: 6, people: 5, no_group: ['Х'], blocked_people: 2,
    status: { done: 10, work: 20, test: 30, blocked: 4, todo: 36 },
    teams: [
      { team: 'QA', people: [P('Тест', 0, 0, 3, 7)] },
      { team: 'Design', people: [P('Дизайнер', 3, 0, 5)] },
      { team: 'SEO', people: [P('Сеошник', 1, 1, 2)] },
      { team: 'Backend', people: [P('Бэк', 12, 2, 20), P('Бэк2', 5, 0, 9)] },
    ],
    leads: [{ name: 'Лид', projects: ['A', 'B', 'C', 'D', 'E'], total: 50, done: 5, blocked: 3 }],
    late30: [{ name: 'Тест', late: 5, asked: 1 }, { name: 'Бэк', late: 2, asked: 4 }],
  }
  const r = buildTeam(d, [{ n: 'Бэк2', text: 'Отпуск' }])
  const all = r.columns.flat()
  it('плитки: числа из сервера, «в блоке» с тревожным оформлением', () => {
    expect(r.tiles.map(t => t.v)).toEqual(['5', '100', '10%', '30', '4', '36'])
    expect(r.tiles[1].sub).toBe('6 без исполнителя')
    expect(r.tiles[4].level).toBe('bad')
    expect(r.tiles[0].sub).toBe('1 без группы в Jira')
  })
  it('карточки раскладываются по колонкам из ТЗ; пустых команд нет', () => {
    expect(r.columns.map(c => c.map(x => x.title))).toEqual([['Backend'], ['QA', 'Design · SEO'], ['Руководители']])
  })
  it('Design и SEO — одна карточка, у SEO точка светлее', () => {
    const c = all.find(x => x.title === 'Design · SEO')!
    expect(c.count).toBe('2 чел.')
    expect(c.rows.map(x => x.name)).toEqual(['Дизайнер', 'Сеошник'])
    expect(c.rows[0].dot).not.toBe(c.rows[1].dot)
  })
  it('QA: средняя колонка — «проверил»', () => {
    const c = all.find(x => x.title === 'QA')!
    expect(c.labels).toEqual(['блок', 'проверил', 'задач'])
    expect(c.rows[0].cells.map(x => x.text)).toEqual(['', '7', '3'])
  })
  it('нули: «сделал» приглушён, «блок» пуст', () => {
    const b = all.find(x => x.title === 'Backend')!.rows[1]
    expect(b.cells.map(x => x.text)).toEqual(['', '5', '9'])
    expect(all.find(x => x.title === 'Backend')!.total).toEqual({ done: 17, all: 29 })
  })
  it('руководитель: до трёх проектов и «+N»', () => {
    expect(all.find(x => x.title === 'Руководители')!.rows[0].sub).toBe('A · B · C · +2')
  })
  it('островок: сегодня нет (красная), дисциплина (от 5 опозданий красным), топ с объёмом от 10 задач', () => {
    expect(r.side.map(c => c.title)).toEqual(['Сегодня нет', 'За 30 дней', 'Топ-10 — кто больше закрыл'])
    expect(r.side[0].tint).toBe('bad')
    expect(r.side[0].rows[0].sub).toBe('Отпуск')
    expect(r.side[1].rows.map(x => x.cells[0].cls)).toEqual(['red', 'light'])
    // топ по числу сделанных, без порога по объёму; в строке «из скольких · доля»
    expect(r.side[2].rows.map(x => x.name)).toEqual(['1  Бэк', '2  Бэк2', '3  Дизайнер', '4  Сеошник'])
    expect(r.side[2].rows[0].cells.map(x => x.text)).toEqual(['12', 'из 20 · 60 %'])
  })
  it('без данных о дисциплине карточка скрыта, «Сегодня нет» остаётся с подписью «все на месте»', () => {
    const e = buildTeam({ ...d, late30: [] }, [])
    expect(e.side.map(c => c.title)).toEqual(['Сегодня нет', 'Топ-10 — кто больше закрыл'])
    expect(e.side[0].empty).toBe('все на месте')
    expect(e.side[0].tint).toBeUndefined()
  })
  it('порядок по числу сделанных; при равенстве — доля, объём; нули — в конец (единая логика, п. 6–7)', () => {
    const R = (name: string, done: number, total: number) => ({ name, done, total })
    const out = ranked([R('Ноль', 0, 40), R('Мал 1/2', 1, 2), R('Всего 18/42', 18, 42), R('Ноль мал', 0, 3), R('Все 10/12', 10, 12), R('Равно 10/30', 10, 30)]).map(x => x.name)
    expect(out).toEqual(['Всего 18/42', 'Все 10/12', 'Равно 10/30', 'Мал 1/2', 'Ноль', 'Ноль мал'])
  })
})
