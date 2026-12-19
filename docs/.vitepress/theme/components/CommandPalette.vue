<script setup>
import { ref, computed, watch, nextTick, onMounted } from 'vue'
import { withBase, useRouter } from 'vitepress'

const props = defineProps({
  items: { type: Array, required: true }, // [{ title, link, group }]
})
const emit = defineEmits(['close'])

const LISTBOX_ID = 'cp-listbox'
const optionId = (i) => `cp-option-${i}`

const router = useRouter()
const query = ref('')
const inputEl = ref(null)
const listEl = ref(null)
const activeIndex = ref(0) // 강조된 결과 항목 (↑↓, 마우스 호버로 이동)

const results = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return props.items.slice(0, 50)
  return props.items.filter(i => i.title.toLowerCase().includes(q)).slice(0, 50)
})

const activeDescendant = computed(() =>
  results.value.length ? optionId(activeIndex.value) : undefined
)

// 검색어가 바뀌면 강조는 첫 항목으로
watch(query, () => {
  activeIndex.value = 0
})

function close() {
  emit('close')
}

// 키보드로 옮긴 경우에만 스크롤 (호버 중에는 목록이 움직이지 않게)
async function scrollActiveIntoView() {
  await nextTick()
  const el = listEl.value?.querySelector(`#${optionId(activeIndex.value)}`)
  el?.scrollIntoView({ block: 'nearest' })
}

function move(step) {
  const n = results.value.length
  if (!n) return
  activeIndex.value = (activeIndex.value + step + n) % n // 끝에서 순환
  scrollActiveIntoView()
}

function openActive() {
  const item = results.value[activeIndex.value]
  if (!item) return
  close()
  router.go(withBase(item.link))
}

// Esc는 패널 어디서든 (입력창·닫기 버튼에서 올라온 것 포함)
function onScrimKeydown(e) {
  if (e.key === 'Escape') close()
}

// ↑↓/Enter는 입력창에 포커스가 있을 때만
function onInputKeydown(e) {
  if (e.isComposing) return // 한글 조합 중 Enter/화살표는 IME에 맡김
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    move(1)
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    move(-1)
  } else if (e.key === 'Enter') {
    e.preventDefault()
    openActive()
  }
}

onMounted(() => {
  inputEl.value?.focus()
})
</script>

<template>
  <div class="cp-scrim" @click.self="close" @keydown="onScrimKeydown">
    <div class="cp-panel" role="dialog" aria-modal="true">
      <div class="cp-input-row">
        <span class="cp-slash">/</span>
        <input
          ref="inputEl"
          v-model="query"
          class="cp-input"
          type="text"
          placeholder="문서 검색..."
          role="combobox"
          aria-autocomplete="list"
          :aria-expanded="results.length > 0"
          :aria-controls="LISTBOX_ID"
          :aria-activedescendant="activeDescendant"
          @keydown="onInputKeydown"
        />
        <button type="button" class="cp-esc" aria-label="검색 닫기" @click="close">ESC</button>
      </div>
      <div :id="LISTBOX_ID" ref="listEl" class="cp-results" role="listbox" aria-label="검색 결과">
        <a
          v-for="(item, i) in results"
          :id="optionId(i)"
          :key="item.link"
          class="cp-result"
          :class="{ 'is-active': i === activeIndex }"
          :href="withBase(item.link)"
          role="option"
          :aria-selected="i === activeIndex"
          @mousemove="activeIndex = i"
          @click="close"
        >
          <span class="cp-result-title">{{ item.title }}</span>
          <span class="cp-result-group">{{ item.group }}</span>
        </a>
      </div>
      <div v-if="results.length === 0" class="cp-empty">일치하는 문서가 없습니다.</div>
      <div class="cp-footer">
        <span>↑↓ 이동</span>
        <span>↵ 열기</span>
        <span>{{ results.length }}개 결과</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cp-scrim {
  position: fixed;
  inset: 0;
  background: color-mix(in srgb, var(--home-bg) 40%, transparent);
  backdrop-filter: blur(6px);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 12vh;
  z-index: 100;
}
.cp-panel {
  width: 620px;
  max-width: 92vw;
  max-height: 66vh;
  background: var(--home-panel);
  border: 1px solid var(--home-line);
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.25);
}
.cp-input-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--home-hairline);
}
.cp-slash {
  font-family: 'JetBrains Mono', monospace;
  color: var(--home-faint);
}
.cp-input {
  flex: 1;
  border: none;
  outline: none;
  background: transparent;
  font-size: 15px;
  color: var(--home-text);
}
.cp-esc {
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  line-height: inherit;
  color: var(--home-faint);
  background: transparent;
  border: 1px solid var(--home-line);
  border-radius: 4px;
  padding: 2px 6px;
  margin: 0;
  cursor: pointer;
}
.cp-esc:focus-visible {
  outline: 2px solid var(--home-text);
  outline-offset: 2px;
}
.cp-results {
  overflow-y: auto;
  flex: 1;
}
.cp-result {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 16px;
  text-decoration: none;
  color: var(--home-text);
}
.cp-result:hover,
.cp-result.is-active {
  background: var(--home-accent-soft);
}
.cp-result-title {
  font-size: 14px;
}
.cp-result-group {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  text-transform: uppercase;
  color: var(--home-faint);
}
.cp-empty {
  padding: 24px 16px;
  text-align: center;
  color: var(--home-muted);
  font-size: 14px;
}
.cp-footer {
  display: flex;
  gap: 16px;
  padding: 8px 16px;
  border-top: 1px solid var(--home-hairline);
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  color: var(--home-faint);
}
</style>
