<script setup lang="ts">
// Карточка ТВ-панели: заголовок + число, правило сортировки, список «титрами» (непрерывная прокрутка снизу вверх).
// Список дублируется дважды, сдвиг на -50% даёт бесшовный цикл; скорость одна на все карточки (rowSeconds на строку).
// Если все строки помещаются — список стоит на месте. Строки не обрезаются многоточием.
import { type Item, TV_LEVELS } from '~/utils/tv'

const props = defineProps<{
  title: string; count: number | string; countLevel?: string; rule?: string; items: Item[]
  tone?: 'alert' | 'good'; still?: boolean; foot?: string; empty?: string; plaque?: string
}>()

const win = ref<HTMLElement | null>(null)
const one = ref<HTMLElement | null>(null)
const scroll = ref(false)
let ro: ResizeObserver | undefined
function measure() {
  if (props.still || !win.value || !one.value) { scroll.value = false; return }
  scroll.value = one.value.scrollHeight > win.value.clientHeight + 1
}
onMounted(() => {
  ro = new ResizeObserver(measure)
  if (win.value) ro.observe(win.value)
  if (one.value) ro.observe(one.value)
  nextTick(measure)
})
onBeforeUnmount(() => ro?.disconnect())
watch(() => props.items, () => nextTick(measure), { flush: 'post' })
const dur = computed(() => `${Math.max(1, props.items.length) * TV_LEVELS.rowSeconds}s`)
</script>

<template>
  <section class="tvc" :class="tone">
    <div class="head">
      <h2>{{ title }}</h2>
      <span class="cnt" :class="countLevel">{{ count }}</span>
    </div>
    <div v-if="rule" class="rule">{{ rule }}</div>
    <div ref="win" class="win" :class="{ on: scroll }">
      <p v-if="!items.length" class="empty">{{ empty || 'Нет записей' }}</p>
      <div v-else class="creep" :class="{ run: scroll }" :style="scroll ? { animationDuration: dur } : undefined">
        <div v-for="copy in (scroll ? 2 : 1)" :key="copy" :ref="copy === 1 ? (el) => (one = el as HTMLElement) : undefined" class="list" :aria-hidden="copy === 2 || undefined">
          <div v-for="(it, i) in items" :key="copy + it.id" class="row" :class="{ first: i === 0 }">
            <div class="r1"><span class="tnm">{{ it.main }}</span><span v-if="it.metric" class="mt" :class="[it.level, { big: it.big }]">{{ it.metric }}</span></div>
            <div v-if="it.bar !== undefined" class="tbar">
              <i :class="it.barLevel" :style="{ width: Math.min(100, Math.max(0, it.bar)) + '%' }" />
              <u v-if="it.mark !== undefined" :style="{ left: Math.min(100, Math.max(0, it.mark)) + '%' }" />
            </div>
            <div v-if="it.sub || it.subR" class="r2"><span>{{ it.sub }}</span><span v-if="it.subR" class="sr">{{ it.subR }}</span></div>
          </div>
        </div>
      </div>
    </div>
    <div v-if="plaque" class="plaque">{{ plaque }}</div>
    <div class="foot">{{ foot ?? (scroll ? 'весь список идёт по кругу' : '') }}</div>
  </section>
</template>

<style scoped>
.tvc{background:#151B2B;border:1px solid #232B3D;border-radius:clamp(7px,.6vw,12px);padding:clamp(7px,.76vw,15px);display:flex;flex-direction:column;min-height:0;min-width:0}
.tvc.alert{background:#1A1016;border-color:#6B2F36}
.tvc.good{background:#131D18;border-color:#2A5438}
.head{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
h2{margin:0;font-size:clamp(12px,1.15vw,23px);font-weight:700;color:#E8EDF7}
.cnt{font-size:clamp(15px,1.6vw,32px);font-weight:800;line-height:1;color:#E8EDF7;font-variant-numeric:tabular-nums}
.cnt.warn{color:#F5B041}.cnt.bad{color:#FF6B6B}.cnt.ok{color:#4ADE80}
.rule{font-size:clamp(8px,.76vw,15px);color:#7F8BA3;margin:clamp(3px,.3vw,6px) 0 clamp(5px,.5vw,10px)}
.win{flex:1 1 0;min-height:0;overflow:hidden}
.win.on{-webkit-mask-image:linear-gradient(to bottom,transparent 0,#000 16px,#000 calc(100% - 16px),transparent 100%);mask-image:linear-gradient(to bottom,transparent 0,#000 16px,#000 calc(100% - 16px),transparent 100%)}
.creep.run{animation:creep linear infinite;will-change:transform}
@keyframes creep{from{transform:translateY(0)}to{transform:translateY(-50%)}}
.list{display:flex;flex-direction:column;gap:clamp(4px,.42vw,9px);padding-bottom:clamp(4px,.42vw,9px)}
.row{min-width:0;border:1px solid transparent;border-radius:clamp(5px,.4vw,8px);padding:clamp(2px,.25vw,5px) clamp(4px,.4vw,8px)}
.row.first{border-color:#3A4560}
.tvc.alert .row.first{border-color:#6B2F36}
.tvc.good .row.first{border-color:#2A5438}
.mt.big{font-size:clamp(14px,1.5vw,30px);font-weight:800;line-height:1}
.tbar{position:relative}
.tbar u{position:absolute;top:-2px;bottom:-2px;width:2px;background:#fff;border-radius:1px;transform:translateX(-1px)}
.sr{white-space:nowrap}
.r1{display:flex;justify-content:space-between;gap:8px}
.tnm{font-size:clamp(10px,.98vw,20px);font-weight:600;color:#E8EDF7;min-width:0;overflow-wrap:anywhere}
.mt{font-size:clamp(10px,.98vw,20px);font-weight:700;white-space:nowrap;color:#9AA6BD}
.mt.bad{color:#FF6B6B}.mt.warn{color:#F5B041}.mt.ok{color:#4ADE80}
.r2{display:flex;justify-content:space-between;gap:8px;font-size:clamp(8px,.78vw,15px);color:#9AA6BD;overflow-wrap:anywhere}
.tbar{height:clamp(4px,.4vw,8px);width:100%;background:#2C3652;border-radius:99px;margin:3px 0}
.tbar i{display:block;height:100%;background:#4ADE80;border-radius:99px}
.tbar i.bad{background:#FF6B6B}.tbar i.warn{background:#F5B041}
.empty{margin:0;color:#4ADE80;font-size:clamp(10px,.98vw,20px)}
.plaque{margin-top:clamp(4px,.4vw,8px);padding:clamp(4px,.4vw,8px) clamp(6px,.6vw,12px);border:1px solid #6B2F36;background:#1A1016;border-radius:clamp(5px,.4vw,8px);color:#FF6B6B;font-size:clamp(8px,.78vw,15px);font-weight:600}
.foot{font-size:clamp(8px,.78vw,15px);color:#7F8BA3;border-top:1px solid #232B3D;padding-top:clamp(4px,.4vw,8px);margin-top:clamp(4px,.4vw,8px);min-height:1.3em}
</style>
