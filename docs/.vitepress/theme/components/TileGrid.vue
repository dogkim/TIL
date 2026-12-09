<script setup>
import { withBase } from 'vitepress'

// items: [{ title, link, section, sub?, pin?, label? }]
defineProps({
  items: { type: Array, required: true },
})
</script>

<template>
  <div class="tile-grid">
    <a
      v-for="it in items"
      :key="it.link + it.title"
      class="tile"
      :class="[it.pin ? 'pin' : it.section]"
      :href="withBase(it.link)"
    >
      <div>
        <span v-if="it.label" class="tile-tag">{{ it.label }}</span>
        <div class="tile-title">{{ it.title }}</div>
      </div>
      <time v-if="it.sub" class="tile-sub">{{ it.sub }}</time>
    </a>
  </div>
</template>

<style scoped>
.tile-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 20px;
}
.tile {
  aspect-ratio: 1 / 1.08;
  padding: 16px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  color: #fff;
  text-decoration: none;
  min-width: 0;
  overflow: hidden;
  transition: transform 0.12s;
}
.tile:hover {
  transform: translate(-2px, -2px);
  box-shadow: 4px 4px 0 #1c1a17;
}
.tile-title {
  font-size: 15px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.tile-sub {
  font-size: 13px;
  opacity: 0.9;
}
.tile.phil { background: var(--c-phil); color: #1c1a17; }
.tile.rec { background: var(--c-rec); }
.tile.cs { background: var(--c-cs); }
.tile.proj { background: var(--c-proj); }
.tile.pin {
  background: var(--home-bg);
  color: var(--home-text);
  border: 1px dotted var(--home-dot);
}
.tile.pin:hover {
  box-shadow: 4px 4px 0 var(--home-text);
}
.tile-tag {
  display: inline-block;
  background: #1c1a17;
  color: #fff;
  padding: 0 6px;
  margin-bottom: 8px;
  font-size: 13px;
}
html.dark .tile:hover {
  box-shadow: 4px 4px 0 #f2eee4;
}

@media (max-width: 860px) {
  .tile-grid { grid-template-columns: repeat(2, 1fr); }
}
@media (max-width: 420px) {
  .tile-grid { grid-template-columns: 1fr; }
  /* 한 줄짜리 화면에서는 정사각형에 가까운 타일이 너무 커서 높이를 줄임 */
  .tile-grid .tile { aspect-ratio: auto; min-height: 150px; }
}
</style>
