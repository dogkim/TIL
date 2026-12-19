<script setup>
import { ref, computed } from 'vue'
import { useRouter, withBase } from 'vitepress'
import SiteIcon from './SiteIcon.vue'
import TileGrid from './TileGrid.vue'

const props = defineProps({
  data: { type: Object, required: true },
})
const emit = defineEmits(['open-search'])

const router = useRouter()

const PAGE_SIZE = 24

// 무지개 순서
const CHIPS = [
  { key: 'all', label: '전체' },
  { key: 'phil', label: '철학' },
  { key: 'rec', label: '기록' },
  { key: 'cs', label: '컴퓨터공학' },
  { key: 'proj', label: '프로젝트' },
]

const filter = ref('all')
const shown = ref(PAGE_SIZE)

const allTiles = computed(() => props.data.tiles ?? [])
const filtered = computed(() =>
  filter.value === 'all' ? allTiles.value : allTiles.value.filter(t => t.section === filter.value)
)

function formatDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '')
  return m ? `${m[1]}년 ${Number(m[2])}월 ${Number(m[3])}일` : ''
}

const items = computed(() => {
  const notes = filtered.value.slice(0, shown.value).map(t => ({
    title: t.title,
    link: t.link,
    section: t.section,
    date: t.date,
    sub: formatDate(t.date),
  }))
  if (filter.value !== 'all') return notes
  const pin = { title: '이 사이트에 대해', link: '/about', pin: true, label: '고정:' }
  return [pin, ...notes]
})

const hasMore = computed(() => filtered.value.length > shown.value)

function select(key) {
  filter.value = key
  shown.value = PAGE_SIZE
}

// 현재 선택된 칩 범위 안에서 무작위 노트로 이동
function goRandom() {
  const pool = filtered.value
  if (!pool.length) return
  const pick = pool[Math.floor(Math.random() * pool.length)]
  router.go(withBase(pick.link))
}
</script>

<template>
  <section class="home-page">
    <SiteIcon class="home-mark" />
    <h1 class="home-name">til.vault</h1>
    <p class="home-intro">
      공부한 것과 만든 것을 적어 두는 노트. 철학과 컴퓨터공학을 같이 배우는 대학생의 기록입니다.
    </p>

    <div class="chips" role="group" aria-label="노트 필터">
      <button
        v-for="c in CHIPS"
        :key="c.key"
        class="chip"
        :class="{ on: filter === c.key }"
        :aria-pressed="filter === c.key"
        @click="select(c.key)"
      >{{ c.label }}</button>
      <!-- 현재 칩 범위에 노트가 없으면 누를 수 없게 -->
      <button
        class="chip"
        :disabled="!filtered.length"
        aria-label="아무거나: 선택한 범위의 무작위 노트로 이동"
        @click="goRandom"
      >아무거나</button>
      <button class="chip round" aria-haspopup="dialog" @click="emit('open-search')">검색</button>
    </div>

    <TileGrid v-if="items.length" :items="items" />
    <p v-if="!filtered.length" class="home-empty">
      {{ filter === 'all' ? '아직 노트가 없습니다.' : '이 섹션에는 아직 노트가 없습니다.' }}
    </p>

    <div v-if="hasMore" class="more-row">
      <button class="chip" @click="shown += PAGE_SIZE">더 보기</button>
    </div>

    <footer class="home-footer">
      <span>Built with VitePress</span>
      <span>wherry03@knu.ac.kr</span>
    </footer>
  </section>
</template>

<style scoped>
.home-page {
  max-width: 1040px;
  margin: 0 auto;
  padding: 32px 24px 80px;
  font-family: var(--home-mono);
  font-size: 14px;
  line-height: 1.6;
}
.home-mark {
  display: block;
  width: 88px;
  height: 88px;
  color: var(--home-text);
}
.home-name {
  margin: 14px 0 22px;
  font-size: 14px;
  font-weight: 400;
  font-family: var(--home-mono);
}
.home-intro {
  max-width: 520px;
  margin: 0 0 22px;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 26px;
}
.chip {
  font: inherit;
  background: none;
  color: inherit;
  border: 1px dashed var(--home-dot);
  padding: 8px 16px;
  cursor: pointer;
}
.chip:hover {
  background: var(--home-panel);
}
.chip:disabled {
  opacity: 0.45;
  cursor: default;
}
.chip:disabled:hover {
  background: none;
}
.chip.on {
  border: 1px solid var(--home-text); /* 테두리 색이 흐려져서 선택 표시는 글자색으로 또렷하게 */
}
.chip.round {
  border-radius: 99px;
}

.home-empty {
  margin: 24px 0 0;
  padding: 24px 16px;
  border: 1px dashed var(--home-dot);
  color: var(--home-muted);
  text-align: center;
}

.more-row {
  margin-top: 28px;
  text-align: center;
}

.home-footer {
  display: flex;
  justify-content: space-between;
  margin-top: 56px;
  padding-top: 16px;
  border-top: 1px dashed var(--home-dot);
  font-size: 13px;
}

@media (max-width: 767px) {
  .home-page {
    padding: 24px 16px 64px;
  }
}
</style>
