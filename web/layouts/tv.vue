<!-- Экран для ТВ: без шапки сайта, на весь экран. Оформление экранов — в pages/tv.vue и pages/tv-team.vue. -->
<template>
  <div class="tvroot"><slot /></div>
</template>

<style>
/* Корень в лейауте, а не в странице: иначе при прямом заходе на /tv/team стиль не загружен и высота схлопывается */
.tvroot{position:fixed;inset:0;background:#0B0F19;overflow:hidden}
</style>
