// Экран для ТВ (/tv): только важные сигналы с одной страницы. Данные — те же, что в «Спринтах» (дэшборды) и
// «Контроле спринта руководителей»; пороги и формулы совпадают с ними, чтобы цифры на экране не расходились с отчётами.
import { type Model, UNASSIGNED, pct } from './sprints'
import { type PeopleLogic, absTxt } from './sprintsPeople'

export const TV = {
  longWork: 5, // «Долго в работе»: от 5 дн. с момента, когда задачу взяли в работу
  longTest: 3, // «Долго на тесте»: от 3 дн.
  lag: 25, // проект отстаёт, если готовность меньше прошедшего времени спринта больше чем на 25 п.п. (как в дэшбордах)
  testWarn: 8, // задач в Test у проекта: от 8 — внимание, от 15 — тревога
  testHigh: 15,
  absentDays: 14, // отсутствия на ближайшие 14 дней (как в дэшбордах)
  // «Низкий % закрытия» спринта: учитываем спринты, где прошло не меньше 20% времени (в начале спринта 0% — норма);
  // тревога — готово меньше 30% или отставание от времени больше 25 п.п. (TV.lag), внимание — меньше 50% или отставание больше 10 п.п.
  minTime: 20, doneBad: 30, doneWarn: 50, lagWarn: 10,
}

// Строки «Контроля спринта руководителей» (GET /lead-control?lead=): только нужные экрану поля.
export type LcInWork = { key: string; project: string; status: string; assignee: string; days_in_status: number; days_since_start?: number | null; summary: string }
// Сколько дней задача в работе: от момента, когда её взяли («В работе»); нет истории — от последней смены статуса.
export const workDays = (x: Pick<LcInWork, 'days_in_status' | 'days_since_start'>) => x.days_since_start ?? x.days_in_status
export type LcTesting = { key: string; project: string; assignee: string; tester: string; days_in_test: number; summary: string }
export type LcBlocked = { key: string; project: string; assignee: string; days_blocked: number; block_state: string; summary: string }
export type LcReport = { in_work?: LcInWork[] | null; testing?: LcTesting[] | null; blocked?: LcBlocked[] | null }

// Один проект может быть у нескольких руководителей (например, назначен ПМу) — задача не должна считаться дважды.
export function dedupe<T extends { key: string }>(rows: T[]): T[] {
  const seen = new Set<string>()
  return rows.filter(r => !seen.has(r.key) && !!seen.add(r.key))
}

export type Who = { name: string; count: number; max: number; keys: string[] }
// Группировка по человеку: сколько «долгих» задач и самая долгая (дни). Пустое имя — noName.
export function groupLong<T extends { key: string }>(rows: T[], who: (r: T) => string, days: (r: T) => number, noName: string): Who[] {
  const M = new Map<string, Who>()
  for (const r of rows) {
    const n = who(r).trim() || noName
    const x = M.get(n) ?? { name: n, count: 0, max: 0, keys: [] }
    x.count++; x.max = Math.max(x.max, days(r)); x.keys.push(r.key)
    M.set(n, x)
  }
  return [...M.values()].sort((a, b) => b.count - a.count || b.max - a.max || a.name.localeCompare(b.name, 'ru'))
}

export type Reason = { text: string; sev: 1 | 2 | 3 }
export type Risk = { k: string; name: string; lead: string; done: number; time: number; score: number; reasons: Reason[] }
// Риски проектов — те же правила, что в дэшбордах «Риски по спринтам»: не закрыт, отстаёт, Blocked, нет следующего спринта.
export function projectRisks(m: Pick<Model, 'PR' | 'NSD'>): Risk[] {
  const out: Risk[] = []
  for (const p of m.PR) {
    const reasons: Reason[] = []
    if (p.left < 0) reasons.push({ text: `Не закрыт ${-p.left} дн.`, sev: 3 })
    if (p.time - p.done > TV.lag) reasons.push({ text: `Отстаёт: ${p.done}% из ${p.time}%`, sev: 2 })
    if (p.blk > 0) reasons.push({ text: `Blocked ${p.blk}`, sev: p.blk >= 3 ? 2 : 1 })
    const ns = m.NSD[p.k]
    if ((!ns || !ns.t) && p.left <= 3) reasons.push({ text: 'Нет след. спринта', sev: 1 })
    if (reasons.length) out.push({ k: p.k, name: p.n, lead: p.lead, done: p.done, time: p.time, reasons, score: reasons.reduce((a, r) => a + r.sev, 0) })
  }
  return out.sort((a, b) => b.score - a.score || b.reasons.length - a.reasons.length || a.k.localeCompare(b.k))
}

export type Level = 'bad' | 'warn' | ''
export const testLevel = (n: number): Level => n >= TV.testHigh ? 'bad' : n >= TV.testWarn ? 'warn' : ''
export const daysLevel = (d: number, warn: number, bad: number): Level => d >= bad ? 'bad' : d >= warn ? 'warn' : ''

export type LowSprint = { k: string; name: string; lead: string; sprint: string; done: number; time: number; left: number; level: Level }
// Спринты с низким процентом закрытия (доля задач в «Готово»): самые низкие сверху; здоровые и только начавшиеся не показываем.
export function lowSprints(m: Pick<Model, 'PR'>): LowSprint[] {
  const out: LowSprint[] = []
  for (const p of m.PR) {
    if (!p.t || p.time < TV.minTime) continue
    const lag = p.time - p.done
    const level: Level = p.done < TV.doneBad || lag > TV.lag ? 'bad' : p.done < TV.doneWarn || lag > TV.lagWarn ? 'warn' : ''
    if (level) out.push({ k: p.k, name: p.n, lead: p.lead, sprint: p.sp, done: p.done, time: p.time, left: p.left, level })
  }
  return out.sort((a, b) => a.done - b.done || b.time - a.time || a.k.localeCompare(b.k))
}

export function buildTv(m: Model, pl: PeopleLogic, lc: LcReport[]) {
  const inWork = dedupe(lc.flatMap(r => r.in_work ?? [])).filter(x => workDays(x) >= TV.longWork).sort((a, b) => workDays(b) - workDays(a))
  const testing = dedupe(lc.flatMap(r => r.testing ?? [])).filter(x => x.days_in_test >= TV.longTest).sort((a, b) => b.days_in_test - a.days_in_test)
  const blocked = dedupe(lc.flatMap(r => r.blocked ?? [])).sort((a, b) => b.days_blocked - a.days_blocked)

  const absent = pl.absRows(TV.absentDays, false)
    .sort((a, b) => (+b.now - +a.now) || (a.fr < b.fr ? -1 : 1))
    .map(a => ({ n: a.n, pos: a.pos, text: absTxt(a, m.SNAP), now: a.now, q: a.q, endRisk: a.endRisk }))

  const need = Object.keys(m.PEOPLE).filter(pl.needVisible).filter(n => !m.PR.some(p => p.lead === n))
    .map(n => ({ n, pos: m.roleOf(n), q: pl.needInfo(n) }))
    .sort((a, b) => a.q - b.q || a.n.localeCompare(b.n, 'ru'))

  const tests = m.PR.filter(p => p.tst > 0).sort((a, b) => b.tst - a.tst || a.k.localeCompare(b.k))
    .map(p => ({ k: p.k, name: p.n, lead: p.lead, tst: p.tst, level: testLevel(p.tst) }))

  const total = m.PR.reduce((a, p) => a + p.t, 0), done = m.PR.reduce((a, p) => a + p.dn, 0)
  const risks = projectRisks(m)
  const kpi = {
    tasks: total, projects: m.PR.length, done: pct(done, total),
    // план: сколько в среднем должно быть готово по времени спринтов (взвешено по числу задач)
    plan: total ? Math.round(m.PR.reduce((a, p) => a + p.time * p.t, 0) / total) : 0,
    testTotal: m.PR.reduce((a, p) => a + p.tst, 0),
    stuck: m.PR.filter(p => p.left < 0).length,
    absentNow: absent.filter(a => a.now).length,
    need: need.length,
    blocked: m.PR.reduce((a, p) => a + p.blk, 0),
    longWork: inWork.length, longTest: testing.length,
  }
  return {
    kpi, absent, need, tests, risks, blocked, lowSprints: lowSprints(m),
    slowTests: testing, slowTesters: groupLong(testing, x => x.tester, x => x.days_in_test, 'без тестировщика'),
    slowWork: inWork, slowDevs: groupLong(inWork, x => x.assignee, workDays, UNASSIGNED),
  }
}
export type Tv = ReturnType<typeof buildTv>

// ───────── Переработанный экран (ТЗ от 04.12.2026) ─────────

// Пороги светофора — в конфиге, а не в вёрстке. Значения по умолчанию: подобрать вместе с командой,
// чтобы в обычный день красными горели 2–3 блока.
export const TV_LEVELS = {
  backlogPct: { warn: 50, bad: 75 }, // «ещё в бэклоге» — доля от задач в спринтах, %
  gap: { warn: TV.lagWarn, bad: TV.lag }, // отставание готовности от времени, п.п.
  blocked: { warn: 30, bad: 60 },
  longTest: { warn: 20, bad: 50 },
  absent: { warn: 8, bad: 15 },
  stuck: { warn: 1, bad: 3 },
  forgotDays: 90, // задачи старше — в плашку «Забытые»
  blockedOldDays: 14, // блокер старше — в «Требует вмешательства»
  minClosedTasks: 5, // «Больше всех закрыто»: берём тех, у кого назначено не меньше
  rowSeconds: 6.2, // скорость «титров»: секунд на строку, одна для всех карточек
}
export const levelOf = (v: number, t: { warn: number; bad: number }): Level => v >= t.bad ? 'bad' : v >= t.warn ? 'warn' : ''

// Склонение счётных слов: 1 задача, 2 задачи, 5 задач.
export function plural(n: number, one: string, few: string, many: string) {
  const a = Math.abs(n) % 10, h = Math.abs(n) % 100
  return h > 10 && h < 15 ? many : a === 1 ? one : a >= 2 && a <= 4 ? few : many
}
export const nTasks = (n: number) => `${n} ${plural(n, 'задача', 'задачи', 'задач')}`
export const nDays = (n: number) => `${n} ${plural(n, 'день', 'дня', 'дней')}`

export type SnapVals = Partial<Record<'tasks' | 'backlog' | 'done' | 'blocked' | 'longTest' | 'absent', number>>
export type Tile = { v: string; label: string; dyn: string; level: Level }
export type Item = { id: string; main: string; sub?: string; subR?: string; metric?: string; big?: boolean; level?: Level | 'ok'; bar?: number; barLevel?: Level; mark?: number }

// Динамика «за сутки»: стрелка + знак, чтобы цвет не был единственным носителем смысла.
export function dyn(now: number, prev: number | undefined): string {
  if (prev === undefined) return ''
  const d = now - prev
  return d === 0 ? '→ без изменений за сутки' : `${d > 0 ? '↑ +' : '↓ −'}${Math.abs(d)} за сутки`
}

const byName = (a: string, b: string) => a.localeCompare(b, 'ru')
export const NO_TESTER = 'без тестировщика'

export function buildScreen(m: Model, tv: ReturnType<typeof buildTv>, lc: LcReport[], prev: SnapVals) {
  const L = TV_LEVELS
  const today = m.SNAP
  const backlog = m.PR.reduce((a, p) => a + p.bl, 0)
  const plan = tv.kpi.plan, gap = plan - tv.kpi.done
  const overdue = m.PR.filter(p => p.left < 0).sort((a, b) => a.left - b.left || a.k.localeCompare(b.k))
  const ahead = tv.absent.filter(a => !a.now).length
  const snap: SnapVals = { tasks: tv.kpi.tasks, backlog, done: tv.kpi.done, blocked: tv.kpi.blocked, longTest: tv.kpi.longTest, absent: tv.kpi.absentNow }

  const tiles: Tile[] = [
    { v: String(tv.kpi.tasks), label: 'задач в спринтах', dyn: dyn(tv.kpi.tasks, prev.tasks), level: '' },
    { v: String(backlog), label: 'всё ещё в бэклоге', dyn: dyn(backlog, prev.backlog) || 'в спринтах, но не начаты', level: levelOf(pct(backlog, tv.kpi.tasks), L.backlogPct) },
    { v: tv.kpi.done + '%', label: `готово · по времени ${plan}%`, dyn: gap > 0 ? `↓ отстаём на ${gap} ${plural(gap, 'пункт', 'пункта', 'пунктов')}` : '↑ идём по графику', level: levelOf(gap, L.gap) },
    { v: String(tv.kpi.blocked), label: 'в Blocked', dyn: dyn(tv.kpi.blocked, prev.blocked), level: levelOf(tv.kpi.blocked, L.blocked) },
    { v: String(tv.kpi.longTest), label: `на тесте дольше ${nDays(TV.longTest)}`, dyn: dyn(tv.kpi.longTest, prev.longTest), level: levelOf(tv.kpi.longTest, L.longTest) },
    { v: String(tv.kpi.absentNow), label: 'отсутствуют сегодня', dyn: `${ahead} впереди на ${nDays(TV.absentDays)}`, level: levelOf(tv.kpi.absentNow, L.absent) },
    { v: String(overdue.length), label: overdue.length === 1 ? 'спринт не закрыт' : 'спринтов не закрыто',
      dyn: overdue[0] ? `${nDays(-overdue[0].left)} · ${overdue[0].k}` : 'просрочек нет', level: levelOf(overdue.length, L.stuck) },
  ]

  // ── Требует вмешательства: то, чего больше нигде нет и что само не рассосётся
  type Hot = Item & { cost: number }
  const hot: Hot[] = []
  for (const p of overdue) hot.push({ id: 'ov' + p.k, main: `${p.k}: спринт не закрыт`, sub: `${p.lead || 'владелец не указан'} · осталось ${nTasks(p.t - p.dn)}`, metric: nDays(-p.left), cost: -p.left })
  for (const x of tv.blocked.filter(b => b.days_blocked > L.blockedOldDays)) {
    hot.push({ id: 'bl' + x.key, main: `${x.key}: блок висит`, sub: x.assignee || 'исполнитель не назначен', metric: nDays(x.days_blocked), cost: x.days_blocked })
  }
  const all = dedupe(lc.flatMap(r => r.in_work ?? []))
  const noOwner = all.filter(x => !x.assignee?.trim())
  if (noOwner.length) hot.push({ id: 'noowner', main: 'Работа без исполнителя', sub: noOwner.slice(0, 3).map(x => x.key).join(', '), metric: nTasks(noOwner.length), cost: Math.max(...noOwner.map(workDays)) })
  const forgot = all.filter(x => workDays(x) >= L.forgotDays).sort((a, b) => workDays(b) - workDays(a))
  if (forgot.length) hot.push({ id: 'forgot', main: 'Забытые задачи', sub: (forgot.length > 1 ? `${forgot[0].key} и ещё ${forgot.length - 1}` : forgot[0].key) + ' · закрыть вручную', metric: nDays(workDays(forgot[0])), cost: workDays(forgot[0]) })
  for (const p of m.PR) {
    const ns = m.NSD[p.k]
    if (p.left >= 0 && p.left <= 3 && (!ns || !ns.t)) hot.push({ id: 'ns' + p.k, main: `${p.k}: нет следующего спринта`, sub: p.lead || 'владелец не указан', metric: p.left === 0 ? 'заканчивается сегодня' : `осталось ${nDays(p.left)}`, cost: 1 })
  }
  hot.sort((a, b) => b.cost - a.cost || a.id.localeCompare(b.id))

  // ── Отсутствуют: по числу задач, оставшихся без хозяина
  const absent: Item[] = [...tv.absent].sort((a, b) => b.q - a.q || (+b.now - +a.now) || byName(a.n, b.n)).map(a => ({
    id: a.n + a.text, main: a.n, sub: [a.pos && a.pos !== '—' ? a.pos : '', a.text].filter(Boolean).join(' · '),
    metric: a.q ? nTasks(a.q) : '—', level: a.q >= 15 ? 'bad' : a.q >= 5 ? 'warn' : '',
  }))

  // ── Нужны задачи: по длине очереди, сначала пустые; роль обязательна
  const need: Item[] = [...tv.need].sort((a, b) => a.q - b.q || byName(a.n, b.n)).map(x => ({
    id: x.n, main: x.n, sub: x.pos && x.pos !== '—' ? x.pos : 'роль не указана в Jira',
    metric: x.q === 0 ? 'нет задач' : `${x.q} в очереди`, level: x.q === 0 ? 'bad' : 'warn',
  }))

  // ── Отставание спринтов: просроченные первыми, затем по разрыву, затем по просрочке и коду проекта
  const lagging = m.PR.filter(p => p.t > 0 && (p.left < 0 || (p.time >= TV.minTime && p.time - p.done > L.gap.warn)))
    .map(p => ({ p, gap: p.done - p.time }))
    .sort((a, b) => (+(b.p.left < 0) - +(a.p.left < 0)) || a.gap - b.gap || (a.p.left - b.p.left) || a.p.k.localeCompare(b.p.k))
  const timeMode = (() => {
    const c = new Map<number, number>()
    lagging.forEach(x => c.set(x.p.time, (c.get(x.p.time) ?? 0) + 1))
    return [...c.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 0
  })()
  const sprints: Item[] = lagging.map(({ p, gap }) => {
    const bad = p.left < 0 || -gap > L.gap.bad
    const ns = m.NSD[p.k]
    return {
      id: p.k, main: `${p.k} · ${p.n}`, metric: `${p.done}% · ${nTasks(p.t)}`, bar: p.done, mark: p.time, level: bad ? 'bad' : 'warn', barLevel: bad ? 'bad' : 'warn',
      // повторяющееся «прошло N%» вынесено в подзаголовок карточки; в строке — только исключения
      sub: [p.left < 0 ? `просрочен ${nDays(-p.left)}` : p.time !== timeMode ? `прошло ${p.time}% времени` : '',
        (!ns || !ns.t) && p.left >= 0 && p.left <= 3 ? 'нет след. спринта' : '', p.lead].filter(Boolean).join(' · '),
    }
  })

  // ── Закрыто задач: топ-10 по числу закрытых в активных спринтах (знаменатель — назначено человеку)
  const top: Item[] = Object.values(m.PEOPLE).filter(P => !m.INACT.includes(P.n)).map(P => ({
    n: P.n, t: P.rows.reduce((a, r) => a + r.t, 0), dn: P.rows.reduce((a, r) => a + r.dn, 0),
  })).filter(x => x.dn > 0).sort((a, b) => b.dn - a.dn || b.dn / b.t - a.dn / a.t || byName(a.n, b.n)).slice(0, 10)
    .map((x, i) => ({ id: x.n, main: `${i + 1}  ${x.n}`, sub: m.roleOf(x.n) === '—' ? '' : m.roleOf(x.n), subR: `из ${x.t} · ${pct(x.dn, x.t)}%`, metric: String(x.dn), big: true, level: 'ok', bar: pct(x.dn, x.t), barLevel: '' }))

  // ── Тестирование: «без тестировщика» отдельной строкой сверху
  const absToday = (n: string) => m.AB.some(a => a.n === n && a.fr <= today && (!a.to || a.to >= today))
  const testers: Item[] = [...tv.slowTesters].sort((a, b) => (+(b.name === NO_TESTER) - +(a.name === NO_TESTER)) || b.count - a.count || b.max - a.max || byName(a.name, b.name)).map(w => ({
    id: w.name, main: w.name === NO_TESTER ? 'Без тестировщика' : w.name,
    sub: [`самая старая ${nDays(w.max)}`, absToday(w.name) ? 'сегодня отсутствует' : ''].filter(Boolean).join(' · '),
    metric: nTasks(w.count), level: w.name === NO_TESTER || absToday(w.name) ? 'bad' : daysLevel(w.max, TV.longTest, 7),
  }))

  // ── Долго в работе (старше 90 дней — отдельной плашкой)
  const slow: Item[] = tv.slowWork.filter(x => workDays(x) < L.forgotDays).map(x => ({
    id: x.key, main: x.key, sub: `${x.assignee || 'не назначен'} · ${x.status}`, metric: nDays(workDays(x)), level: daysLevel(workDays(x), TV.longWork, 10),
  }))
  const forgotText = forgot.length
    ? `Забытые: ${nTasks(forgot.length)} старше ${nDays(L.forgotDays)} · ${forgot.slice(0, 2).map(x => `${x.key} · ${nDays(workDays(x))}`).join(', ')} · закрыть вручную` : ''

  // ── Заблокированные
  const noReason = (s: string) => s.startsWith('Нет связанных')
  const blocked: Item[] = tv.blocked.map(x => ({
    id: x.key, main: x.key, metric: nDays(x.days_blocked), level: daysLevel(x.days_blocked, 3, 7),
    sub: `${x.assignee || 'не назначен'} · ${noReason(x.block_state) ? 'причина блока не указана' : x.block_state}`,
  }))
  const blockedNoReason = tv.blocked.filter(x => noReason(x.block_state)).length

  return { snap, tiles, hot, absent, need, sprints, timeMode, top, testers, slow, forgotText, blocked, blockedNoReason, testTotal: tv.kpi.testTotal }
}
export type Screen = ReturnType<typeof buildScreen>

// ───────── Второй экран «Команда в спринтах» (/tv/team) ─────────

export const TEAM = {
  columns: 5, // колонок на экране
  slowDays: 10, // жёлтая метка: у человека задача висит дольше
  noRole: 'Роль не указана',
  pctWarn: 60, pctBad: 35, // цвет процента человека: меньше pctBad — красный, меньше pctWarn — жёлтый
}

export type TeamPerson = { id: string; n: string; t: number; dn: number; pct: number; blocked: boolean; slow: boolean }
export type TeamRole = { role: string; people: TeamPerson[]; t: number; dn: number; pct: number }

export function buildTeam(m: Model, lc: LcReport[]) {
  const blockedBy = new Set(dedupe(lc.flatMap(r => r.blocked ?? [])).map(x => x.assignee.trim()).filter(Boolean))
  const slowBy = new Set(dedupe(lc.flatMap(r => r.in_work ?? [])).filter(x => workDays(x) > TEAM.slowDays).map(x => x.assignee.trim()).filter(Boolean))
  const people = Object.values(m.PEOPLE).filter(P => P.n !== UNASSIGNED && !m.INACT.includes(P.n)).map((P) => {
    const t = P.rows.reduce((a, r) => a + r.t, 0), dn = P.rows.reduce((a, r) => a + r.dn, 0)
    return { P, t, dn, role: m.roleOf(P.n) === '—' ? TEAM.noRole : m.roleOf(P.n) }
  }).filter(x => x.t > 0)

  const by = new Map<string, TeamPerson[]>()
  for (const x of people) {
    const arr = by.get(x.role) ?? []
    arr.push({ id: x.P.n, n: x.P.n, t: x.t, dn: x.dn, pct: pct(x.dn, x.t), blocked: blockedBy.has(x.P.n), slow: slowBy.has(x.P.n) })
    by.set(x.role, arr)
  }
  // внутри роли — по числу закрытых, затем по доле и имени (порядок не прыгает на равных значениях)
  const roles: TeamRole[] = [...by.entries()].map(([role, ps]) => {
    ps.sort((a, b) => b.dn - a.dn || b.pct - a.pct || byName(a.n, b.n))
    const t = ps.reduce((a, p) => a + p.t, 0), dn = ps.reduce((a, p) => a + p.dn, 0)
    return { role, people: ps, t, dn, pct: pct(dn, t) }
  }).sort((a, b) => (+(a.role === TEAM.noRole) - +(b.role === TEAM.noRole)) || b.people.length - a.people.length || byName(a.role, b.role))

  // раскладка по колонкам: каждая следующая роль — в самую короткую колонку (строка роли = заголовок + люди)
  const cols: TeamRole[][] = Array.from({ length: TEAM.columns }, () => [])
  const load = Array<number>(TEAM.columns).fill(0)
  for (const r of roles) {
    const i = load.indexOf(Math.min(...load))
    cols[i].push(r); load[i] += r.people.length + 2
  }

  const total = m.PR.reduce((a, p) => a + p.t, 0), done = m.PR.reduce((a, p) => a + p.dn, 0)
  const sum = (f: (p: (typeof m.PR)[number]) => number) => m.PR.reduce((a, p) => a + f(p), 0)
  const blk = sum(p => p.blk)
  const tiles = [
    { v: String(people.length), label: 'человек в спринтах', sub: `${nPeopleNoRole(roles)} без роли в Jira` },
    { v: pct(done, total) + '%', label: 'задач закрыто', sub: `${done} из ${total}` },
    { v: String(sum(p => p.wk + p.cr + p.rw)), label: 'в работе сейчас', sub: 'взято, но не сдано' },
    { v: String(sum(p => p.tst)), label: 'ждут проверки', sub: 'лежат в Test' },
    { v: String(blk), label: 'в блоке', sub: `у ${blockedBy.size} ${plural(blockedBy.size, 'человека', 'человек', 'человек')}`, level: blk >= TV_LEVELS.blocked.bad ? 'bad' : blk >= TV_LEVELS.blocked.warn ? 'warn' : '' },
    { v: String(sum(p => p.bl)), label: 'всё ещё в бэклоге', sub: 'в спринтах, но не начаты' },
  ]
  return { tiles, columns: cols }
}
const nPeopleNoRole = (roles: TeamRole[]) => roles.find(r => r.role === TEAM.noRole)?.people.length ?? 0
export const teamPctLevel = (p: number): 'bad' | 'warn' | '' => p < TEAM.pctBad ? 'bad' : p < TEAM.pctWarn ? 'warn' : ''
