<script setup lang="ts">
// Окно с «титрами»: содержимое слота едет снизу вверх по кругу, если не помещается; помещается — стоит на месте.
// Скорость одна на все окна: rowSeconds на строку (TV_LEVELS), длительность = строк × rowSeconds.
import { TV_LEVELS } from '~/utils/tv'

const props = defineProps<{ rows: number }>()
const win = ref<HTMLElement | null>(null)
const one = ref<HTMLElement | null>(null)
const scroll = ref(false)
let ro: ResizeObserver | undefined
function measure() {
  if (!win.value || !one.value) { scroll.value = false; return }
  scroll.value = one.value.scrollHeight > win.value.clientHeight + 1
}
onMounted(() => {
  ro = new ResizeObserver(measure)
  if (win.value) ro.observe(win.value)
  if (one.value) ro.observe(one.value)
  nextTick(measure)
})
onBeforeUnmount(() => ro?.disconnect())
watch(() => props.rows, () => nextTick(measure), { flush: 'post' })
const dur = computed(() => `${Math.max(1, props.rows) * TV_LEVELS.rowSeconds}s`)
</script>

<template>
  <div ref="win" class="tcw" :class="{ on: scroll }">
    <div class="tcc" :class="{ run: scroll }" :style="scroll ? { animationDuration: dur } : undefined">
      <div ref="one" class="tcl"><slot /></div>
      <div v-if="scroll" class="tcl" aria-hidden="true"><slot /></div>
    </div>
  </div>
</template>

<style scoped>
.tcw{flex:1 1 0;min-height:0;height:100%;overflow:hidden}
.tcw.on{-webkit-mask-image:linear-gradient(to bottom,transparent 0,#000 14px,#000 calc(100% - 14px),transparent 100%);mask-image:linear-gradient(to bottom,transparent 0,#000 14px,#000 calc(100% - 14px),transparent 100%)}
.tcc.run{animation:tcreep linear infinite;will-change:transform}
@keyframes tcreep{from{transform:translateY(0)}to{transform:translateY(-50%)}}
.tcl{display:flex;flex-direction:column;gap:clamp(9px,.85vw,17px);padding-bottom:clamp(9px,.85vw,17px)}
</style>
