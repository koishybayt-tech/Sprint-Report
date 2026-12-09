<script setup lang="ts">
// Второй экран для ТВ — «Команда в спринтах» (/tv/team), ТЗ ТВ-2 от 09.12.2026: кто и сколько довёл до конца.
// Данные — GET /tv/team-data (команды из групп Jira, руководители, QA, дисциплина) и /tv/report (кого сегодня нет).
// Раскладка по карточкам — buildTeam в utils/tv.ts. Обновление раз в 5 минут.
import { type ApiReport, buildModel } from '~/utils/sprints'
import { absTxt, defaultCtl, peopleLogic } from '~/utils/sprintsPeople'
import { type TeamData, buildTeam, plural } from '~/utils/tv'

definePageMeta({ layout: 'tv', path: '/tv/team' })
useHead({ title: 'ТВ 2 · Команда — Отчёты Adata' })

const { apiBase } = useRuntimeConfig().public
const REFRESH_MS = 5 * 60 * 1000
const STALE_SYNC_MIN = 20
const data = ref<TeamData | null>(null)
const report = ref<ApiReport | null>(null)
const loadedAt = ref<Date | null>(null)
const err = ref('')

async function load() {
  try {
    const d = await $fetch<TeamData>(`${apiBase}/tv/team-data`)
    // Go отдаёт пустые списки как null — приводим к массивам, иначе расчёт падает и экран зависает на «Загружаю…»
    data.value = { ...d, no_group: d.no_group ?? [], teams: d.teams ?? [], leads: d.leads ?? [], late30: d.late30 ?? [] }
    loadedAt.value = new Date(); err.value = ''
  } catch (e: any) {
    err.value = e?.statusCode ? `не удалось обновить (${e.statusCode})` : 'нет связи с сервером'
    return
  }
  // «Сегодня нет» берётся из того же расчёта отсутствий, что и на первом ТВ; сбой здесь не должен гасить экран
  try { report.value = await $fetch<ApiReport>(`${apiBase}/tv/report`) } catch { /* остаётся прежний */ }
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
    setInterval(() => { fetch(location.href, { cache: 'no-store' }).then((r) => { if (r.ok) location.reload() }).catch(() => {}) }, 2 * 3600 * 1000),
  ]
  wake()
})
onBeforeUnmount(() => { timers.forEach(clearInterval); clearTimeout(idleT) })

const absentNow = computed(() => {
  try {
  if (!report.value?.updated_at) return []
  const m = buildModel(report.value)
  const pl = peopleLogic(m, defaultCtl(), () => true, () => true)
  return pl.absRows(14, false).filter(a => a.now).map(a => ({ n: a.n, text: absTxt(a, m.SNAP) }))
  } catch { return [] } // сбой расчёта отсутствий не должен гасить весь экран
})
const t = computed(() => data.value ? buildTeam(data.value, absentNow.value) : null)

const p2 = (n: number) => String(n).padStart(2, '0')
const clock = computed(() => `${p2(now.value.getHours())}:${p2(now.value.getMinutes())}`)
const dateTxt = computed(() => {
  const x = now.value.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })
  return x.charAt(0).toUpperCase() + x.slice(1)
})
const syncAgeMin = computed(() => {
  const u = data.value?.updated_at ? new Date(data.value.updated_at) : null
  return u ? Math.max(0, Math.round((now.value.getTime() - u.getTime()) / 60000)) : null
})
const offlineMin = computed(() => loadedAt.value ? Math.round((now.value.getTime() - loadedAt.value.getTime()) / 60000) : 0)
const stale = computed(() => offlineMin.value > 15 || (syncAgeMin.value ?? 0) > STALE_SYNC_MIN)
const freshTxt = computed(() => {
  const u = data.value?.updated_at ? new Date(data.value.updated_at) : null
  if (!u) return err.value || 'загрузка…'
  const ago = syncAgeMin.value ?? 0
  const base = `Jira ${p2(u.getHours())}:${p2(u.getMinutes())} · ${ago < 1 ? 'только что' : `${ago} ${plural(ago, 'минуту', 'минуты', 'минут')} назад`}`
  if (offlineMin.value > 15) return `данные устарели: нет связи с сервером (${offlineMin.value} мин)`
  return stale.value ? `данные устарели · ${base}` : base
})
</script>

<template>
  <main class="tv2" :class="{ idle }" @mousemove="wake" @dblclick="fullscreen">
    <header class="t2hd">
      <div class="t2hl">
        <h1>Команда в спринтах</h1>
        <span class="t2sub">кто что довёл до конца в открытых спринтах</span>
      </div>
      <div class="t2hr">
        <span class="t2fresh" :class="{ red: stale }">{{ freshTxt }}</span>
        <span class="t2date">{{ dateTxt }}</span>
        <span class="t2clock">{{ clock }}</span>
      </div>
    </header>

    <p v-if="!t" class="t2wait">{{ err || 'Загружаю данные…' }}</p>
    <template v-else>
      <div class="t2kpi">
        <div v-for="k in t.tiles" :key="k.label" class="t2k" :class="k.level">
          <div class="t2kv">{{ k.v }}</div>
          <div class="t2kl">{{ k.label }}</div>
          <div class="t2kd">{{ k.sub }}</div>
        </div>
      </div>

      <div class="t2body">
        <section class="t2main">
          <div class="t2top">
            <h2>Каждый по себе <span>· по командам</span></h2>
            <span class="t2leg">числа в каждой карточке подписаны сверху</span>
          </div>
          <div class="t2cols">
            <div v-for="(col, ci) in t.columns" :key="ci" class="t2col">
              <TvTeamCard v-for="c in col" :key="c.id" :card="c" />
            </div>
          </div>
        </section>
        <section class="t2side">
          <div class="t2top">
            <h2>Отдельно <span>· не по командам</span></h2>
          </div>
          <div class="t2isl">
            <div class="t2pair" :style="{ gridTemplateColumns: `repeat(${t.side.filter(c => c.id !== 'top').length}, minmax(0,1fr))` }">
              <TvTeamCard v-for="c in t.side.filter(c => c.id !== 'top')" :key="c.id" :card="c" />
            </div>
            <div class="t2half" v-for="c in t.side.filter(c => c.id === 'top')" :key="c.id">
              <TvTeamCard :card="c" />
            </div>
          </div>
        </section>
      </div>
    </template>
  </main>
</template>

<style>
/* Префикс t2*: у приложения есть глобальные .kpi/.bar/.card и т.п., они не должны задевать экран ТВ */
.tv2{height:100%;display:flex;flex-direction:column;gap:clamp(7px,.7vw,14px);padding:clamp(10px,.95vw,19px);color:#E8EDF7;font-family:Inter,"Segoe UI",system-ui,-apple-system,sans-serif;overflow:hidden}
.tv2.idle{cursor:none}
.tv2 .t2hd{display:flex;align-items:baseline;justify-content:space-between;gap:clamp(10px,1vw,20px)}
.tv2 .t2hl,.tv2 .t2hr{display:flex;align-items:baseline;gap:clamp(8px,.8vw,16px)}
.tv2 .t2hr{gap:clamp(10px,1vw,20px);white-space:nowrap}
.tv2 h1{margin:0;font-size:clamp(18px,1.85vw,37px);font-weight:800}
.tv2 .t2sub,.tv2 .t2date{font-size:clamp(10px,.9vw,18px);color:#9AA6BD}
.tv2 .t2fresh{font-size:clamp(9px,.8vw,16px);color:#9FE3B8}
.tv2 .t2fresh.red{color:#FF9B9B;font-weight:700}
.tv2 .t2clock{font-size:clamp(21px,2.1vw,42px);font-weight:800;line-height:1;font-variant-numeric:tabular-nums}
.tv2 .t2wait{margin:auto;font-size:clamp(16px,1.6vw,32px);color:#9AA6BD}
.tv2 .t2kpi{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:clamp(7px,.7vw,14px)}
.tv2 .t2k{background:#111726;border:1px solid #1C2436;border-radius:clamp(9px,.9vw,18px);padding:clamp(6px,.6vw,12px) clamp(10px,.9vw,18px);min-width:0}
.tv2 .t2k.bad{background:#1E1015;border-color:#6B2F36}
.tv2 .t2kv{font-size:clamp(18px,1.9vw,38px);font-weight:800;line-height:1.05;font-variant-numeric:tabular-nums}
.tv2 .t2k.ok .t2kv{color:#4ADE80}.tv2 .t2k.bad .t2kv{color:#FF6B6B}
.tv2 .t2kl{font-size:clamp(10px,.9vw,18px);color:#9AA6BD;margin-top:2px}
.tv2 .t2kd{font-size:clamp(9px,.76vw,15px);color:#8B97AD}
.tv2 .t2body{flex:1 1 0;min-height:0;display:grid;grid-template-columns:minmax(0,3fr) minmax(0,1.3fr);grid-template-rows:minmax(0,1fr);gap:clamp(9px,.85vw,17px)}
.tv2 .t2main,.tv2 .t2side{border-radius:clamp(10px,1vw,20px);padding:clamp(8px,.8vw,16px);min-height:0;display:flex;flex-direction:column;gap:clamp(6px,.55vw,11px)}
.tv2 .t2main{background:#0E1420;border:1px solid #1A2232}
.tv2 .t2side{background:#141225;border:1px solid #2C2746}
.tv2 .t2top{display:flex;align-items:baseline;justify-content:space-between;gap:10px}
.tv2 h2{margin:0;font-size:clamp(12px,1.15vw,23px);font-weight:700}
.tv2 h2 span{font-weight:400;font-size:clamp(9px,.86vw,17px);color:#8B97AD}
.tv2 .t2leg{font-size:clamp(9px,.86vw,17px);color:#8B97AD}
.tv2 .t2cols{flex:1 1 0;min-height:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));grid-template-rows:minmax(0,1fr);gap:clamp(8px,.75vw,15px);overflow:hidden}
.tv2 .t2col{display:flex;flex-direction:column;gap:clamp(6px,.55vw,11px);min-width:0;min-height:0;height:100%}
/* островок делится по высоте пополам: сверху два блока дисциплины, снизу топ (ТЗ п. 3.3) */
.tv2 .t2isl{flex:1 1 0;min-height:0;display:flex;flex-direction:column;gap:clamp(6px,.55vw,11px)}
.tv2 .t2pair{flex:1 1 0;min-height:0;display:grid;gap:clamp(6px,.55vw,11px)}
.tv2 .t2half{flex:1 1 0;min-height:0;display:flex;flex-direction:column}
</style>
