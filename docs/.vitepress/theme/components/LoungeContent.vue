<script setup>
import { computed } from 'vue'
import lounge from '../lounge.js'
import TileGrid from './TileGrid.vue'

const items = computed(() =>
  lounge.map(l => ({ title: l.title, link: l.link, section: l.color, sub: l.description }))
)
</script>

<template>
  <section class="lounge">
    <h1 class="lounge-name">lounge</h1>
    <p class="lounge-intro">쉬어 가는 것들을 모아 둔 곳입니다.</p>
    <TileGrid :items="items" />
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
</style>
