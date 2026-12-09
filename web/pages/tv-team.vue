<script setup lang="ts">
// Второй экран для ТВ — «Команда в спринтах» (/tv/team): по ролям, внутри — кто сколько закрыл.
// Данные те же, что у /tv (GET /tv/report, /tv/lead-control), расчёт — buildTeam в utils/tv.ts. Обновление раз в 5 минут.
import { type ApiReport, buildModel } from '~/utils/sprints'
import { type LcReport, buildTeam, nDays, plural, TEAM, teamPctLevel } from '~/utils/tv'

definePageMeta({ layout: 'tv', path: '/tv/team' })
useHead({ title: 'ТВ · Команда — Отчёты Adata' })

const { apiBase } = useRuntimeConfig().public
const REFRESH_MS = 5 * 60 * 1000
const STALE_SYNC_MIN = 20
const report = ref<ApiReport | null>(null)
const lc = ref<LcReport[]>([])
const loadedAt = ref<Date | null>(null)
const err = ref('')

async function load() {
  try {
    const [r, reps] = await Promise.all([
      $fetch<ApiReport>(`${apiBase}/tv/report`),
      $fetch<LcReport[]>(`${apiBase}/tv/lead-control`),
    ])
    report.value = r; lc.value = reps; loadedAt.value = new Date(); err.value = ''
  } catch (e: any) {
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
    setInterval(() => { fetch(location.href, { cache: 'no-store' }).then((r) => { if (r.ok) location.reload() }).catch(() => {}) }, 2 * 3600 * 1000),
  ]
  wake()
})
onBeforeUnmount(() => { timers.forEach(clearInterval); clearTimeout(idleT) })

const m = computed(() => report.value?.updated_at ? buildModel(report.value) : null)
const t = computed(() => m.value ? buildTeam(m.value, lc.value) : null)

const p2 = (n: number) => String(n).padStart(2, '0')
const clock = computed(() => `${p2(now.value.getHours())}:${p2(now.value.getMinutes())}`)
const dateTxt = computed(() => {
  const x = now.value.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })
  return x.charAt(0).toUpperCase() + x.slice(1)
})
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
  const base = `Jira ${p2(u.getHours())}:${p2(u.getMinutes())} · ${ago < 1 ? 'только что' : `${ago} ${plural(ago, 'минуту', 'минуты', 'минут')} назад`}`
  if (offlineMin.value > 15) return `данные устарели: нет связи с сервером (${offlineMin.value} мин)`
  return stale.value ? `данные устарели · ${base}` : base
})
const rowsOf = (col: { people: unknown[] }[]) => col.reduce((a, r) => a + r.people.length + 2, 0)
</script>

<template>
  <main class="tv2" :class="{ idle }" @mousemove="wake" @dblclick="fullscreen">
    <header class="t2hd">
      <div class="t2hl">
        <h1>Команда в спринтах</h1>
        <span class="t2sub">по ролям · внутри — кто сколько закрыл</span>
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

      <section class="t2main">
        <div class="t2top">
          <h2>Каждый по себе</h2>
          <span class="t2leg">процент — доля закрытого из назначенного · «блок» — есть задачи в блоке · «долго» — задача висит дольше {{ nDays(TEAM.slowDays) }}</span>
        </div>
        <div class="t2cols">
          <TvCreep v-for="(col, ci) in t.columns" :key="ci" :rows="rowsOf(col)">
            <div v-for="r in col" :key="r.role" class="t2role">
              <div class="t2rh">
                <span class="t2rn">{{ r.role }}<small>{{ r.people.length }} чел.</small></span>
                <span class="t2rp" :class="teamPctLevel(r.pct)">{{ r.pct }}%</span>
              </div>
              <div v-for="(p, i) in r.people" :key="p.id" class="t2p" :class="{ first: i === 0 }">
                <div class="t2l1"><span class="t2n">{{ p.n }}</span><span class="t2pc" :class="teamPctLevel(p.pct)">{{ p.pct }}%</span></div>
                <div class="t2l2"><span>{{ p.dn }}/{{ p.t }}</span><span v-if="p.blocked" class="bad">● блок</span><span v-if="p.slow" class="warn">● долго</span></div>
              </div>
            </div>
          </TvCreep>
        </div>
      </section>
    </template>
  </main>
</template>

<style>
/* Префикс t2*: у приложения есть глобальные .kpi/.bar/.card и т.п., они не должны задевать экран ТВ */
.tv2{height:100%;display:flex;flex-direction:column;gap:clamp(8px,.75vw,15px);padding:clamp(11px,1.1vw,22px);color:#E8EDF7;font-family:Inter,"Segoe UI",system-ui,-apple-system,sans-serif;overflow:hidden}
.tv2.idle{cursor:none}
.tv2 .t2hd{display:flex;align-items:baseline;justify-content:space-between;gap:clamp(10px,1vw,20px)}
.tv2 .t2hl,.tv2 .t2hr{display:flex;align-items:baseline;gap:clamp(8px,.9vw,18px)}
.tv2 h1{margin:0;font-size:clamp(19px,1.9vw,38px);font-weight:800}
.tv2 .t2sub,.tv2 .t2date{font-size:clamp(10px,.92vw,18px);color:#9AA6BD}
.tv2 .t2fresh{font-size:clamp(9px,.82vw,16px);color:#9FE3B8}
.tv2 .t2fresh.red{color:#FF9B9B;font-weight:700}
.tv2 .t2clock{font-size:clamp(22px,2.2vw,44px);font-weight:800;line-height:1;font-variant-numeric:tabular-nums}
.tv2 .t2wait{margin:auto;font-size:clamp(16px,1.6vw,32px);color:#9AA6BD}
.tv2 .t2kpi{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:clamp(8px,.8vw,16px)}
.tv2 .t2k{background:#111726;border:1px solid #1C2436;border-radius:clamp(9px,.9vw,18px);padding:clamp(7px,.66vw,13px) clamp(10px,.95vw,19px);min-width:0}
.tv2 .t2kv{font-size:clamp(19px,2vw,40px);font-weight:800;line-height:1.05;font-variant-numeric:tabular-nums}
.tv2 .t2k.warn .t2kv{color:#F5B041}.tv2 .t2k.bad .t2kv{color:#FF6B6B}
.tv2 .t2kl{font-size:clamp(10px,.9vw,18px);color:#9AA6BD;margin-top:3px}
.tv2 .t2kd{font-size:clamp(9px,.78vw,15px);color:#8B97AD;margin-top:1px}
.tv2 .t2main{background:#0E1420;border:1px solid #1A2232;border-radius:clamp(11px,1.1vw,22px);padding:clamp(10px,.95vw,19px);flex:1 1 0;min-height:0;display:flex;flex-direction:column;gap:clamp(7px,.65vw,13px)}
.tv2 .t2top{display:flex;align-items:baseline;justify-content:space-between;gap:10px}
.tv2 h2{margin:0;font-size:clamp(12px,1.15vw,23px);font-weight:700}
.tv2 .t2leg{font-size:clamp(9px,.8vw,16px);color:#8B97AD}
.tv2 .t2cols{flex:1 1 0;min-height:0;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));grid-template-rows:minmax(0,1fr);gap:0 clamp(10px,.95vw,19px);overflow:hidden}
.tv2 .t2cols>*{min-height:0;height:100%}
.tv2 .t2role{display:flex;flex-direction:column;gap:clamp(3px,.3vw,6px)}
.tv2 .t2rh{display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding:0 clamp(5px,.4vw,8px) clamp(3px,.28vw,6px);border-bottom:1px solid #232B3D}
.tv2 .t2rn{font-size:clamp(12px,1.25vw,25px);font-weight:700}
.tv2 .t2rn small{color:#8B97AD;font-weight:400;font-size:clamp(9px,.86vw,17px);margin-left:.5em}
.tv2 .t2rp{font-size:clamp(12px,1.25vw,25px);font-weight:800;color:#4ADE80;font-variant-numeric:tabular-nums}
.tv2 .t2p{border:1px solid transparent;border-radius:clamp(5px,.4vw,8px);padding:clamp(1px,.15vw,3px) clamp(4px,.4vw,8px)}
.tv2 .t2p.first{border-color:#2A3350}
.tv2 .t2l1{display:flex;justify-content:space-between;gap:8px}
.tv2 .t2n{font-size:clamp(10px,1vw,20px);font-weight:600;min-width:0;overflow-wrap:anywhere}
.tv2 .t2pc{font-size:clamp(10px,1vw,20px);font-weight:700;color:#4ADE80;white-space:nowrap;min-width:2.4em;text-align:right;font-variant-numeric:tabular-nums}
.tv2 .t2pc.warn,.tv2 .t2rp.warn{color:#F5B041}.tv2 .t2pc.bad,.tv2 .t2rp.bad{color:#FF6B6B}
.tv2 .t2l2{display:flex;gap:.8em;font-size:clamp(8px,.78vw,15px);color:#8B97AD}
.tv2 .t2l2 .bad{color:#FF6B6B}.tv2 .t2l2 .warn{color:#F5B041}
</style>
