<script setup lang="ts">
// Карточка ТВ-2: плашка с названием и итогом, подписи колонок (стоят на месте), строки в окне с титрами.
import type { T2Card } from '~/utils/tv'

const props = defineProps<{ card: T2Card }>()
// вес карточки в колонке = число строк + 2 (заголовок с подписями ≈ две строки), как в ТЗ
// минимум 6 строк, чтобы короткие карточки (Design · SEO) не сжимались
const weight = computed(() => Math.max(props.card.rows.length, 6) + 2)
</script>

<template>
  <div class="t2c-wrap" :style="{ flex: `${weight} 1 0` }">
    <div class="t2c" :class="card.tint">
      <div class="t2c-hd">
        <span class="t2c-bar" :style="{ background: card.color }" />
        <span class="t2c-ttl" :style="{ color: card.color }">{{ card.title }}</span>
        <span v-if="card.count" class="t2c-cnt">{{ card.count }}</span>
        <span v-if="card.total" class="t2c-tot"><span class="g">{{ card.total.done }}</span><span class="m"> из </span><span class="s">{{ card.total.all }}</span></span>
      </div>
      <div class="t2c-lb" :style="{ gridTemplateColumns: card.grid }">
        <span />
        <span v-for="l in card.labels" :key="l">{{ l }}</span>
      </div>
      <p v-if="!card.rows.length && card.empty" class="t2c-empty">{{ card.empty }}</p>
      <TvCreep v-else :rows="card.rows.length">
        <div v-for="(r, i) in card.rows" :key="r.id" class="t2r" :class="{ alt: i % 2 === 1, first: i === 0 }" :style="{ gridTemplateColumns: card.grid }">
          <span class="t2r-n">
            <i v-if="r.dot" class="t2r-dot" :style="{ background: r.dot }" />
            <span class="t2r-nn">{{ r.name }}</span>
            <small v-if="r.sub">{{ r.sub }}</small>
          </span>
          <span v-for="(c, j) in r.cells" :key="j" class="t2r-c" :class="c.cls">{{ c.text }}</span>
        </div>
      </TvCreep>
    </div>
  </div>
</template>

<style>
/* Префикс t2c/t2r: у приложения есть глобальные .card/.bar и т.п. */
.t2c-wrap{min-height:0;min-width:0;display:flex;flex-direction:column}
.t2c{background:#111726;border:1px solid #202A40;border-radius:clamp(9px,.85vw,17px);padding:clamp(6px,.5vw,10px);display:flex;flex-direction:column;min-height:0;height:100%;overflow:hidden}
.t2c.good{background:#0F1A14;border-color:#2A5438}
.t2c.bad{background:#1A1016;border-color:#4A2630}
.t2c-hd{display:flex;align-items:center;gap:clamp(6px,.5vw,10px);background:#1B2439;border-radius:clamp(5px,.42vw,9px);padding:clamp(4px,.36vw,7px) clamp(7px,.6vw,12px);margin-bottom:clamp(4px,.34vw,7px)}
.t2c-bar{width:clamp(4px,.32vw,6px);height:clamp(15px,1.4vw,28px);border-radius:99px;flex:0 0 auto}
.t2c-ttl{font-size:clamp(13px,1.3vw,26px);font-weight:800;white-space:nowrap}
.t2c-cnt{font-size:clamp(9px,.86vw,17px);color:#8B97AD;white-space:nowrap}
.t2c-tot{margin-left:auto;font-size:clamp(11px,1.08vw,22px);font-weight:700;white-space:nowrap}
.t2c-tot .g{color:#4ADE80}.t2c-tot .m{color:#4B5670;font-weight:400}.t2c-tot .s{color:#8B97AD;font-weight:400}
.t2c-lb{display:grid;gap:clamp(5px,.45vw,9px);padding:0 clamp(6px,.5vw,10px) clamp(3px,.25vw,5px)}
.t2c-lb span{font-size:clamp(9px,.8vw,16px);color:#75829B;white-space:nowrap;text-align:right}
.t2c-empty{margin:auto;font-size:clamp(10px,.9vw,18px);color:#8B97AD}
.t2r{display:grid;gap:clamp(4px,.38vw,8px);align-items:baseline;padding:calc(clamp(3px,.26vw,5px) + var(--rp,0px)) clamp(6px,.5vw,10px);border-radius:clamp(4px,.3vw,6px);border:1px solid transparent}
.t2r.alt{background:#161E30}
/* первая строка списка — самая важная: светлая подложка, рамка, главное число крупнее на 4px (ТЗ п. 4.3); имя не увеличиваем */
.t2r.first{background:#22304A;border-color:#42587F;padding-top:calc(clamp(3px,.26vw,5px) + var(--rp,0px) + 3px);padding-bottom:calc(clamp(3px,.26vw,5px) + var(--rp,0px) + 3px)}
.t2r.first .t2r-c.green,.t2r.first .t2r-c.violet,.t2r.first .t2r-c.red{font-size:calc(clamp(12px,1.3vw,27px) + 4px)}
.t2r-n{min-width:0;font-size:clamp(12px,1.12vw,23px);line-height:1.25;display:flex;flex-wrap:wrap;align-items:baseline;column-gap:.5em}
.t2r-nn{min-width:0;flex:0 1 auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.t2r-n small{flex:0 0 100%;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:clamp(9px,.8vw,16px);color:#75829B}
.t2r-dot{width:.55em;height:.55em;border-radius:50%;flex:0 0 auto;align-self:center}
.t2r-c{font-size:clamp(12px,1.3vw,27px);font-weight:700;white-space:nowrap;text-align:right}
.t2r-c.red{color:#FF6B6B}.t2r-c.green{color:#4ADE80}.t2r-c.zero{color:#55607A}
.t2r-c.gray{font-size:clamp(10px,1.04vw,21px);font-weight:400;color:#8B97AD}
.t2r-c.light{font-size:clamp(11px,1.04vw,21px);color:#D2DAE8}
.t2r-c.violet{font-size:clamp(11px,1.04vw,21px);font-weight:600;color:#C4B5FD}
</style>
