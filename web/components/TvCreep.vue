<script setup lang="ts">
// Окно с «титрами»: содержимое слота едет снизу вверх по кругу, если не помещается; помещается — стоит на месте,
// а свободная высота раздаётся строкам отступом (не больше rowGrow px на строку), чтобы карточка не оставляла дыру внизу.
// Скорость одна на все окна: rowSeconds на строку (TV_LEVELS), длительность = строк × rowSeconds.
import { TV_LEVELS } from '~/utils/tv'

const props = defineProps<{ rows: number }>()
const ROW_GROW = 15
const win = ref<HTMLElement | null>(null)
const one = ref<HTMLElement | null>(null)
const scroll = ref(false)
const rp = ref(0)
let ro: ResizeObserver | undefined
let timer: ReturnType<typeof setTimeout> | undefined

async function measure() {
  if (!win.value || !one.value) return
  // меряем «как есть»: без добавленного отступа и без дубля
  rp.value = 0
  scroll.value = false
  await nextTick()
  if (!win.value || !one.value) return
  const free = win.value.clientHeight - one.value.scrollHeight
  if (free < -1) scroll.value = true
  else if (free > 1 && props.rows > 0) rp.value = Math.min(free / props.rows / 2, ROW_GROW)
}
function later() { clearTimeout(timer); timer = setTimeout(measure, 150) }
onMounted(() => {
  ro = new ResizeObserver(later) // следим только за окном: изменение отступа внутри не должно запускать пересчёт
  if (win.value) ro.observe(win.value)
  nextTick(measure)
})
onBeforeUnmount(() => { ro?.disconnect(); clearTimeout(timer) })
watch(() => props.rows, later, { flush: 'post' })
const dur = computed(() => `${Math.max(1, props.rows) * TV_LEVELS.rowSeconds}s`)
</script>

<template>
  <div ref="win" class="tcw" :class="{ on: scroll }" :style="{ '--rp': rp + 'px' }">
    <div class="tcc" :class="{ run: scroll }" :style="scroll ? { animationDuration: dur } : undefined">
      <div ref="one" class="tcl"><slot /></div>
      <div v-if="scroll" class="tcl" aria-hidden="true"><slot /></div>
    </div>
  </div>
</template>

<style scoped>
.tcw{flex:1 1 0;min-height:0;overflow:hidden}
.tcw.on{-webkit-mask-image:linear-gradient(to bottom,transparent 0,#000 12px,#000 calc(100% - 12px),transparent 100%);mask-image:linear-gradient(to bottom,transparent 0,#000 12px,#000 calc(100% - 12px),transparent 100%)}
.tcw.on .tcl:first-child :deep(.t2r:first-child){outline:1px solid #46557A;outline-offset:-1px}
.tcc.run{animation:tcreep linear infinite;will-change:transform}
@keyframes tcreep{from{transform:translateY(0)}to{transform:translateY(-50%)}}
.tcl{display:flex;flex-direction:column}
</style>
