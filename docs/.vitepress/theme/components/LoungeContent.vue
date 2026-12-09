<script setup>
import { computed } from 'vue'
import lounge from '../lounge.js'
import TileGrid from './TileGrid.vue'

// 오타 등으로 모르는 color가 들어오면 배경 없는 흰 글자 타일(안 보임)이 되므로 proj로 대신함
const COLORS = ['phil', 'rec', 'cs', 'proj']

const items = computed(() =>
  lounge.map(l => ({
    title: l.title,
    link: l.link,
    section: COLORS.includes(l.color) ? l.color : 'proj',
    sub: l.description,
  }))
)
</script>

<template>
  <section class="lounge">
    <h1 class="lounge-name">lounge</h1>
    <p class="lounge-intro">쉬어 가는 것들을 모아 둔 곳입니다.</p>
    <TileGrid v-if="items.length" :items="items" />
    <p v-else class="lounge-empty">아직 모아 둔 것이 없습니다.</p>
  </section>
</template>

<style scoped>
.lounge {
  max-width: 1040px;
  margin: 0 auto;
  padding: 32px 24px 80px;
  font-family: var(--home-mono);
}
.lounge-name {
  margin: 0 0 8px;
  font-size: 14px;
  font-weight: 400;
}
.lounge-intro {
  margin: 0 0 22px;
}
.lounge-empty {
  padding: 24px 16px;
  border: 1px dotted var(--home-dot);
  color: var(--home-muted);
  text-align: center;
}

@media (max-width: 767px) {
  .lounge {
    padding: 24px 16px 64px;
  }
}
</style>
