<script setup lang="ts">
// Экран для ТВ (ТЗ от 04.12.2026): один экран без прокрутки — шапка, 7 плиток KPI с динамикой «за сутки»,
// 8 карточек (4×2) со списками «титрами». Данные — GET /tv/report, /tv/lead-control, /tv/snapshot (модуль «ТВ»);
// расчёты — utils/tv.ts, пороги светофора — TV_LEVELS там же. Данные обновляются сами (раз в 5 минут).
import { type ApiReport, buildModel } from '~/utils/sprints'
import { defaultCtl, peopleLogic } from '~/utils/sprintsPeople'
import { type LcReport, type SnapVals, type TeamData, TV, buildScreen, buildTv, nDays } from '~/utils/tv'

definePageMeta({ layout: 'tv' })
useHead({ title: 'ТВ — Отчёты Adata' })

const { apiBase } = useRuntimeConfig().public
const REFRESH_MS = 5 * 60 * 1000
const STALE_SYNC_MIN = 20 // отметка Jira старше — «данные устарели»
const report = ref<ApiReport | null>(null)
const lc = ref<LcReport[]>([])
// общий расчёт задач/статусов/команд — тот же, что на /tv/team: числа обязаны совпадать на двух экранах
const team = ref<TeamData | null>(null)
const prev = ref<SnapVals>({})
const loadedAt = ref<Date | null>(null)
const err = ref('')

async function load() {
  try {
    const [r, reps, sn, td] = await Promise.all([
      $fetch<ApiReport>(`${apiBase}/tv/report`),
      $fetch<LcReport[]>(`${apiBase}/tv/lead-control`),
      $fetch<{ vals: SnapVals }>(`${apiBase}/tv/snapshot`).catch(() => ({ vals: {} as SnapVals })),
      $fetch<TeamData>(`${apiBase}/tv/team-data`).catch(() => null),
    ])
    if (td) team.value = { ...td, teams: td.teams ?? [] }
    report.value = r; lc.value = reps; prev.value = sn.vals ?? {}; loadedAt.value = new Date(); err.value = ''
  } catch (e: any) {
    // Старые данные остаются на экране, пока не получится обновить; при долгом молчании — плашка «данные устарели».
    err.value = e?.statusCode ? `не удалось обновить (${e.statusCode})` : 'нет связи с сервером'
  }
}

const now = ref(new Date())
const idle = ref(false)
let timers: ReturnType<typeof setInterval>[] = []
let idleT: ReturnType<typeof setTimeout> | undefined
function wake() { idle.value = false; clearTimeout(idleT); idleT = setTimeout(() => { idle.value = true }, 3000) }
function fullscreen() { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.() }
onMounted(() => {
  load()
  timers = [
    setInterval(load, REFRESH_MS),
    setInterval(() => { now.value = new Date() }, 10000),
    // раз в 2 часа перезагружаем страницу (новая версия фронта, утечки памяти) — только если сервер отвечает
    setInterval(() => { fetch(location.href, { cache: 'no-store' }).then((r) => { if (r.ok) location.reload() }).catch(() => {}) }, 2 * 3600 * 1000),
  ]
  wake()
})
onBeforeUnmount(() => { timers.forEach(clearInterval); clearTimeout(idleT) })

const m = computed(() => report.value?.updated_at ? buildModel(report.value) : null)
const tv = computed(() => {
  if (!m.value) return null
  const pl = peopleLogic(m.value, defaultCtl(), () => true, () => true)
  return buildTv(m.value, pl, lc.value)
})
const s = computed(() => (m.value && tv.value) ? buildScreen(m.value, tv.value, lc.value, prev.value, team.value) : null)

// Снимок показателей за сегодня (для динамики завтра): последняя запись дня остаётся.
let lastSnap = ''
watch(s, (v) => {
  if (!v) return
  const body = JSON.stringify(v.snap)
  if (body === lastSnap) return
  lastSnap = body
  $fetch(`${apiBase}/tv/snapshot`, { method: 'PUT', body: v.snap }).catch(() => {})
})

const p2 = (n: number) => String(n).padStart(2, '0')
const clock = computed(() => `${p2(now.value.getHours())}:${p2(now.value.getMinutes())}`)
const dateTxt = computed(() => {
  const t = now.value.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })
  return t.charAt(0).toUpperCase() + t.slice(1)
})

// Свежесть данных: Jira-синк и связь с сервером
const syncAgeMin = computed(() => {
  const u = report.value?.updated_at ? new Date(report.value.updated_at) : null
  return u ? Math.max(0, Math.round((now.value.getTime() - u.getTime()) / 60000)) : null
})
const offlineMin = computed(() => loadedAt.value ? Math.round((now.value.getTime() - loadedAt.value.getTime()) / 60000) : 0)
const stale = computed(() => offlineMin.value > 15 || (syncAgeMin.value ?? 0) > STALE_SYNC_MIN)
const freshTxt = computed(() => {
  const u = report.value?.updated_at ? new Date(report.value.updated_at) : null
  if (!u) return err.value || 'загрузка…'
  const ago = syncAgeMin.value ?? 0
  const base = `Jira ${p2(u.getHours())}:${p2(u.getMinutes())} · ${ago < 1 ? 'только что' : ago + ' ' + (ago % 10 === 1 && ago % 100 !== 11 ? 'минуту' : ago % 10 >= 2 && ago % 10 <= 4 && (ago % 100 < 12 || ago % 100 > 14) ? 'минуты' : 'минут') + ' назад'}`
  if (offlineMin.value > 15) return `данные устарели: нет связи с сервером (${offlineMin.value} мин)`
  return stale.value ? `данные устарели · ${base}` : base
})

const gapRule = '↓ по разрыву: готово минус прошло времени'
</script>

<template>
  <main class="tv" :class="{ idle }" @mousemove="wake" @dblclick="fullscreen">
    <header class="hd">
      <div class="hl">
        <h1>Спринты Adata</h1>
        <div class="pill" :class="{ red: stale }"><span class="dot" /><span>{{ freshTxt }}</span></div>
      </div>
      <div class="hr">
        <span class="date">{{ dateTxt }}</span>
        <span class="clock">{{ clock }}</span>
      </div>
    </header>

    <p v-if="!s" class="wait">{{ err || 'Загружаю данные…' }}</p>
    <template v-else>
      <div class="tvkpi">
        <div v-for="t in s.tiles" :key="t.label" class="k" :class="t.level">
          <div class="kv">{{ t.v }}</div>
          <div class="kl">{{ t.label }}</div>
          <div class="kd">{{ t.dyn || ' ' }}</div>
        </div>
      </div>

      <div class="grid">
        <TvCard title="Требует вмешательства" tone="alert" :count="s.hot.length" count-level="bad" rule="↓ по тому, что дороже стоит простоя" :items="s.hot" empty="Всё под контролем" />
        <TvCard title="Отсутствуют" :count="s.absent.length" count-level="warn" rule="↓ по числу задач, оставшихся без хозяина" :items="s.absent" empty="Все на месте" />
        <TvCard title="Нужны задачи" :count="s.need.length" count-level="warn" rule="↓ по длине очереди: сначала у кого пусто" :items="s.need" empty="Задач хватает всем" />
        <TvCard title="Отставание спринтов" :count="s.sprints.length" count-level="bad" :rule="gapRule + (s.timeMode ? ` · обычно прошло ${s.timeMode}% времени` : '')" foot="засечка на полосе — сколько прошло времени" :items="s.sprints" empty="Все спринты идут по плану" />

        <TvCard title="Топ-10 — кто больше закрыл" tone="good" count="" count-level="ok" rule="в активных спринтах · из скольких и какая доля — в строке" :items="s.top" empty="Пока нет данных" />
        <TvCard title="Тестирование" :count="tv!.kpi.longTest" count-level="warn" :rule="`↓ по задачам в очереди · ждут дольше ${nDays(TV.longTest)} · всего в Test: ${s.testTotal}`" :items="s.testers" empty="Тест идёт в срок" />
        <TvCard title="Долго в работе" :count="tv!.slowWork.length" count-level="warn" :rule="`↓ по дням с момента взятия · от ${nDays(TV.longWork)}`" :items="s.slow" :plaque="s.forgotText" empty="Долгих задач нет" />
        <TvCard title="Заблокированные задачи" :count="s.blocked.length" count-level="bad" rule="↓ по дням в блоке" :items="s.blocked"
                :foot="s.blockedNoReason ? `у ${s.blockedNoReason} из ${s.blocked.length} причина блока не проставлена в Jira` : undefined" empty="Блоков нет" />
      </div>
    </template>
  </main>
</template>

<style>
/* ТВ всегда тёмный и не зависит от выбранной темы; размеры в clamp(vw) — одинаково на 1920 и 4K */
.tvroot{position:fixed;inset:0;background:#0B0F19;overflow:hidden}
.tv{height:100%;display:flex;flex-direction:column;gap:clamp(7px,.75vw,15px);padding:clamp(10px,1.15vw,23px);color:#E8EDF7;font-family:Inter,"Segoe UI",system-ui,-apple-system,sans-serif;overflow:hidden}
.tv.idle{cursor:none}
.tv .hd{display:flex;align-items:center;justify-content:space-between;gap:clamp(10px,1.2vw,24px)}
.tv .hl,.tv .hr{display:flex;align-items:center;gap:clamp(10px,1.1vw,22px)}
.tv h1{margin:0;font-size:clamp(20px,1.95vw,39px);font-weight:800;letter-spacing:-.01em}
.tv .pill{display:flex;align-items:center;gap:clamp(5px,.45vw,9px);background:#13241B;border:1px solid #2A5438;border-radius:999px;padding:clamp(3px,.3vw,6px) clamp(8px,.8vw,16px);font-size:clamp(9px,.85vw,17px);color:#9FE3B8}
.tv .pill .dot{width:clamp(6px,.52vw,10px);height:clamp(6px,.52vw,10px);border-radius:50%;background:#4ADE80}
.tv .pill.red{background:#2A1015;border-color:#6B2F36;color:#FF9B9B;font-weight:700}
.tv .pill.red .dot{background:#FF6B6B}
.tv .date{font-size:clamp(10px,.95vw,19px);color:#9AA6BD}
.tv .clock{font-size:clamp(24px,2.5vw,50px);font-weight:800;line-height:1;font-variant-numeric:tabular-nums}
.tv .wait{margin:auto;font-size:clamp(16px,1.6vw,32px);color:#9AA6BD}
.tv .tvkpi{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:clamp(7px,.75vw,15px)}
.tv .k{background:#151B2B;border:1px solid #232B3D;border-radius:clamp(7px,.6vw,12px);padding:clamp(8px,.82vw,16px);min-width:0}
.tv .k .kv{font-size:clamp(21px,2.3vw,46px);font-weight:800;line-height:1.05;font-variant-numeric:tabular-nums}
.tv .k .kl{font-size:clamp(9px,.85vw,17px);color:#9AA6BD;margin-top:2px}
.tv .k .kd{font-size:clamp(8px,.78vw,15px);color:#9AA6BD;margin-top:2px}
.tv .k.warn .kv{color:#F5B041}
.tv .k.bad .kv{color:#FF6B6B}
.tv .grid{flex:1;min-height:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));grid-template-rows:repeat(2,minmax(0,1fr));gap:clamp(7px,.75vw,15px)}
</style>
