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

// Название команды на экране (одно на обе панели): Data → Data Engineer, PM → ПМы
export const teamTitle = (t: string) => t === 'Data' ? 'Data Engineer' : t === 'PM' ? 'ПМы' : t

// u — общий расчёт (GET /tv/team-data): те же числа, что на /tv/team (единая логика данных, ТЗ от 14.12.2026).
// Без него (сбой запроса) остаётся прежний расчёт по /tv/report.
export function buildScreen(m: Model, tv: ReturnType<typeof buildTv>, lc: LcReport[], prev: SnapVals, u?: TeamData | null) {
  const L = TV_LEVELS
  const today = m.SNAP
  const tasksN = u ? u.total : tv.kpi.tasks
  const backlog = u ? u.status.todo : m.PR.reduce((a, p) => a + p.bl, 0)
  const doneP = u ? pct(u.status.done, u.total) : tv.kpi.done
  const blockedN = u ? u.status.blocked : tv.kpi.blocked
  const teamOf = new Map<string, string>()
  for (const t of u?.teams ?? []) for (const p of t.people) teamOf.set(p.name, teamTitle(t.team))
  const role = (n: string, fb: string) => teamOf.get(n) ?? fb
  const plan = tv.kpi.plan, gap = plan - doneP
  const overdue = m.PR.filter(p => p.left < 0).sort((a, b) => a.left - b.left || a.k.localeCompare(b.k))
  const ahead = tv.absent.filter(a => !a.now).length
  const snap: SnapVals = { tasks: tasksN, backlog, done: doneP, blocked: blockedN, longTest: tv.kpi.longTest, absent: tv.kpi.absentNow }

  const tiles: Tile[] = [
    { v: String(tasksN), label: 'задач в спринтах', dyn: dyn(tasksN, prev.tasks), level: '' },
    { v: String(backlog), label: 'всё ещё в бэклоге', dyn: dyn(backlog, prev.backlog) || 'в спринтах, но не начаты', level: levelOf(pct(backlog, tasksN), L.backlogPct) },
    { v: doneP + '%', label: `готово · по времени ${plan}%`, dyn: gap > 0 ? `↓ отстаём на ${gap} ${plural(gap, 'пункт', 'пункта', 'пунктов')}` : '↑ идём по графику', level: levelOf(gap, L.gap) },
    { v: String(blockedN), label: 'в Blocked', dyn: dyn(blockedN, prev.blocked), level: levelOf(blockedN, L.blocked) },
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
    id: a.n + a.text, main: a.n, sub: [role(a.n, a.pos && a.pos !== '—' ? a.pos : ''), a.text].filter(Boolean).join(' · '),
    metric: a.q ? nTasks(a.q) : '—', level: a.q >= 15 ? 'bad' : a.q >= 5 ? 'warn' : '',
  }))

  // ── Нужны задачи: по длине очереди, сначала пустые; роль обязательна
  const need: Item[] = [...tv.need].sort((a, b) => a.q - b.q || byName(a.n, b.n)).map(x => ({
    id: x.n, main: x.n, sub: role(x.n, x.pos && x.pos !== '—' ? x.pos : 'роль не указана в Jira'),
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
  const topSrc = u
    ? u.teams.flatMap(t => t.people.map(p => ({ n: p.name, t: p.total, dn: p.done })))
    : Object.values(m.PEOPLE).filter(P => !m.INACT.includes(P.n)).map(P => ({
      n: P.n, t: P.rows.reduce((a, r) => a + r.t, 0), dn: P.rows.reduce((a, r) => a + r.dn, 0),
    }))
  const top: Item[] = topSrc.filter(x => x.dn > 0).sort((a, b) => b.dn - a.dn || b.dn / b.t - a.dn / a.t || byName(a.n, b.n)).slice(0, 10)
    .map((x, i) => ({ id: x.n, main: `${i + 1}  ${x.n}`, sub: role(x.n, m.roleOf(x.n) === '—' ? '' : m.roleOf(x.n)), subR: `из ${x.t} · ${pct(x.dn, x.t)}%`, metric: String(x.dn), big: true, level: 'ok', bar: pct(x.dn, x.t), barLevel: '' }))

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

// ───────── Второй экран «Команда в спринтах» (/tv/team, ТЗ ТВ-2 от 09.12.2026) ─────────
// Данные команд приходят готовыми с сервера (GET /tv/team-data: группы Jira, лиды проектов, проверенные QA, дисциплина),
// здесь только раскладка по карточкам и колонкам экрана.

export type TeamPerson = { name: string; done: number; blocked: number; total: number; tested?: number }
export type TeamData = {
  total: number; unassigned: number; people: number; no_group: string[]; blocked_people: number
  status: { done: number; work: number; test: number; blocked: number; todo: number }
  teams: { team: string; people: TeamPerson[] }[]
  leads: { name: string; projects: string[]; total: number; done: number; blocked: number }[]
  late30: { name: string; late: number; asked: number }[]
  updated_at: string | null
}

export const T2 = {
  lateBad: 5, // от стольких опозданий за 30 дней число красное
  maxProjects: 3, // у руководителя — столько кодов проектов, дальше «+N»
  topN: 10,
  colors: {
    Backend: '#5B8DEF', Frontend: '#A78BFA', Data: '#2DD4BF', AI: '#F472B6', DevOps: '#FB923C', QA: '#4ADE80',
    'Design · SEO': '#FBBF24', 'Руководители': '#94A3B8', 'ПМы': '#94A3B8', 'Топ-10': '#4ADE80', 'Сегодня нет': '#C4B5FD', 'За 30 дней': '#C4B5FD',
  } as Record<string, string>,
  seoDot: '#FDE68A', // у SEO в общей карточке с дизайном точка светлее
  // колонки экрана → карточки сверху вниз (ТЗ п. 3.2)
  layout: [['Backend', 'Frontend'], ['Data', 'AI', 'QA', 'Design · SEO'], ['DevOps', 'ПМы', 'Руководители']],
}

export type T2Cell = { text: string; cls: string }
export type T2Row = { id: string; name: string; sub?: string; dot?: string; cells: T2Cell[]; mark?: boolean }
export type T2Card = {
  id: string; title: string; color: string; count: string; total?: { done: number; all: number }
  labels: string[]; grid: string; rows: T2Row[]; empty?: string; tint?: 'good' | 'bad'
}

const GRID3 = 'minmax(0,1fr) clamp(26px,2.4vw,48px) clamp(34px,3.3vw,66px) clamp(30px,2.8vw,56px)'
const GRID2 = 'minmax(0,1fr) clamp(48px,4.4vw,88px) clamp(60px,5.4vw,108px)'
const GRIDLATE = 'minmax(0,1fr) clamp(34px,3vw,60px) clamp(34px,3vw,60px)'
const GRIDTOP = 'minmax(0,1fr) clamp(30px,2.8vw,56px) clamp(78px,7vw,140px)'
const cnt = (n: number) => `${n} чел.`
const num = (n: number, cls: string, zero = ''): T2Cell => ({ text: n ? String(n) : zero, cls: n ? cls : (zero ? 'zero' : '') })

// единый порядок на обеих панелях (ТЗ «Единая логика данных», п. 6–7): по числу сделанных ↓, при равенстве — по доле, затем по объёму;
// у кого сделано 0 — в конец, между собой по объёму ↓
type Rk = { name: string; done: number; total: number }
export function ranked<T extends Rk>(xs: T[]): T[] {
  return [...xs].sort((a, b) => {
    if ((a.done === 0) !== (b.done === 0)) return a.done === 0 ? 1 : -1
    if (a.done === 0) return b.total - a.total || byName(a.name, b.name)
    return b.done - a.done || b.done * a.total - a.done * b.total || b.total - a.total || byName(a.name, b.name)
  })
}

function peopleRows(ps: TeamPerson[], qa: boolean, dotOf?: (i: number) => string | undefined): T2Row[] {
  return ps.map((p, i) => ({
    id: p.name, name: p.name, dot: dotOf?.(i),
    cells: [num(p.blocked, 'red'), qa ? num(p.tested ?? 0, 'green', '0') : num(p.done, 'green', '0'), { text: String(p.total), cls: 'gray' }],
  }))
}

export function buildTeam(d: TeamData, absentNow: { n: string; text: string }[]) {
  const sumDone = (ps: TeamPerson[]) => ps.reduce((a, p) => a + p.done, 0)
  const sumAll = (ps: TeamPerson[]) => ps.reduce((a, p) => a + p.total, 0)
  const byTeam = (n: string) => d.teams.find(t => t.team === n)?.people ?? []
  const labels = ['блок', 'сделал', 'задач']

  const cards = new Map<string, T2Card>()
  for (const name of ['Backend', 'Frontend', 'Data', 'AI', 'DevOps', 'QA', 'PM']) {
    const raw = byTeam(name)
    if (!raw.length) continue
    const qa = name === 'QA'
    const ps = qa ? raw : ranked(raw) // у QA порядок «проверил» ↓ (как пришёл с сервера)
    cards.set(name, {
      id: name, title: teamTitle(name), color: T2.colors[name === 'PM' ? 'ПМы' : name], count: cnt(ps.length), total: { done: sumDone(ps), all: sumAll(ps) },
      labels: qa ? ['блок', 'проверил', 'задач'] : labels, grid: GRID3, rows: peopleRows(ps, qa),
    })
  }
  const des = byTeam('Design'), seo = byTeam('SEO')
  if (des.length + seo.length) {
    const seoNames = new Set(seo.map(p => p.name))
    const ps = ranked([...des, ...seo])
    const all = ps.map(p => ({ p, seo: seoNames.has(p.name) }))
    cards.set('Design · SEO', {
      id: 'ds', title: 'Design · SEO', color: T2.colors['Design · SEO'], count: cnt(ps.length), total: { done: sumDone(ps), all: sumAll(ps) },
      labels, grid: GRID3, rows: peopleRows(ps, false, i => all[i].seo ? T2.seoDot : T2.colors['Design · SEO']),
    })
  }
  if (d.leads.length) {
    const rows: T2Row[] = ranked(d.leads).map(l => ({
      id: l.name, name: l.name,
      sub: l.projects.slice(0, T2.maxProjects).join(' · ') + (l.projects.length > T2.maxProjects ? ` · +${l.projects.length - T2.maxProjects}` : ''),
      cells: [num(l.blocked, 'red'), num(l.done, 'green', '0'), { text: String(l.total), cls: 'gray' }],
    }))
    cards.set('Руководители', {
      id: 'leads', title: 'Руководители', color: T2.colors['Руководители'], count: cnt(d.leads.length),
      total: { done: d.leads.reduce((a, l) => a + l.done, 0), all: d.leads.reduce((a, l) => a + l.total, 0) }, labels, grid: GRID3, rows,
    })
  }
  const columns: T2Card[][] = T2.layout.map(col => col.map(n => cards.get(n)).filter((c): c is T2Card => !!c))

  // островок «Отдельно»: сверху «Сегодня нет» и «За 30 дней» рядом, под ними Топ-10 (ТЗ п. 3.3)
  const side: T2Card[] = []
  const hasAbs = absentNow.length > 0
  side.push({
    id: 'absent', title: 'Сегодня нет', color: hasAbs ? '#FF6B6B' : T2.colors['Сегодня нет'], count: hasAbs ? cnt(absentNow.length) : '',
    tint: hasAbs ? 'bad' : undefined, labels: [], grid: 'minmax(0,1fr)', empty: 'все на месте',
    // причина — второй строкой под именем (может быть длинной: «Отпуск б/с до 31.12»)
    rows: absentNow.map(a => ({ id: a.n + a.text, name: a.n, sub: a.text || '—', cells: [] })),
  })
  const late = [...d.late30].sort((a, b) => b.late - a.late || b.asked - a.asked || byName(a.name, b.name))
  if (late.length) {
    side.push({
      id: 'late', title: 'За 30 дней', color: T2.colors['За 30 дней'], count: '', labels: ['опозд', 'отпр'], grid: GRIDLATE,
      rows: late.map(l => ({ id: l.name, name: l.name, cells: [{ text: String(l.late), cls: l.late >= T2.lateBad ? 'red' : 'light' }, { text: String(l.asked), cls: 'light' }] })),
    })
  }
  const top = ranked(d.teams.flatMap(t => t.people).filter(p => p.done > 0)).slice(0, T2.topN)
  if (top.length) {
    side.push({
      id: 'top', title: 'Топ-10 — кто больше закрыл', color: T2.colors['Топ-10'], count: 'в активных спринтах', labels: ['сделал', 'из скольких'], grid: GRIDTOP, tint: 'good',
      rows: top.map((p, i) => ({ id: p.name, name: `${i + 1}  ${p.name}`, cells: [{ text: String(p.done), cls: 'green' }, { text: `из ${p.total} · ${pct(p.done, p.total)} %`, cls: 'gray' }] })),
    })
  }

  const s = d.status
  const tiles = [
    { v: String(d.people), label: 'человек в спринтах', sub: d.no_group.length ? `${d.no_group.length} без группы в Jira` : 'по командам из Jira', level: '' },
    { v: String(d.total), label: 'задач в спринтах', sub: `${d.unassigned} без исполнителя`, level: '' },
    { v: pct(s.done, d.total) + '%', label: 'доведено до конца', sub: `${s.done} из ${d.total}`, level: 'ok' },
    { v: String(s.test), label: 'ждут проверки', sub: 'Test и Ready for deploy', level: '' },
    { v: String(s.blocked), label: 'в блоке', sub: `у ${d.blocked_people} ${plural(d.blocked_people, 'человека', 'человек', 'человек')}`, level: 'bad' },
    { v: String(s.todo), label: 'ещё не начаты', sub: 'лежат в «Сделать»', level: '' },
  ]
  return { tiles, columns, side }
}
