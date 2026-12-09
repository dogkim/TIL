<script setup>
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { useData, useRoute, withBase } from 'vitepress'
import { containsActive, isActiveLink } from '../utils/activePath.js'
import SidebarNode from './SidebarNode.vue'
import HomeContent from './HomeContent.vue'
import LoungeContent from './LoungeContent.vue'
import CommandPalette from './CommandPalette.vue'
import Snow from './Atmosphere.vue'
import SiteIcon from './SiteIcon.vue'
import NoteMeta from './NoteMeta.vue'
import NotePager from './NotePager.vue'
import { atmosphereOn, loadAtmosphere, toggleAtmosphere } from '../utils/atmosphereState.js'

const { isDark, theme, page } = useData()
const data = theme.value.homeData

const isHome = computed(() => page.value.relativePath === 'index.md')
const isMeditate = computed(() => page.value.relativePath === 'meditate.md')
const isLounge = computed(() => page.value.relativePath === 'lounge/index.md')
const isAbout = computed(() => page.value.relativePath === 'about.md')
const isDiary = computed(() => page.value.relativePath.startsWith('Diary/'))
// 사이드바를 데스크톱에서 숨기고 전체 폭을 쓰는 페이지
const isFullWidth = computed(() => isHome.value || isLounge.value || isMeditate.value)
// 일반 노트 페이지 (홈, 라운지, 소개, 섹션 index 제외)
const isNote = computed(() =>
  !isHome.value && !isMeditate.value && !isAbout.value && !/(^|\/)index\.md$/.test(page.value.relativePath)
)

// 상단 메뉴 (섹션 메뉴는 홈의 칩이 대신함)
const NAV = [
  { label: '소개', link: '/about' },
  { label: '라운지', link: '/lounge/' },
]

// 섹션 index 페이지는 사이드바 트리에 없어서, 그 링크 → 사이드바 그룹 key를 따로 매핑
// (순서 중요: /computer/project/ 가 /computer/ 보다 먼저)
const SECTIONS = [
  { link: '/computer/project/', group: 'projects' },
  { link: '/computer/', group: 'cs' },
  { link: '/philosophy/', group: 'philosophy' },
  { link: '/records/', group: 'records' },
]

const railCollapsed = ref(false)
const mobileSidebarOpen = ref(false)
// 아코디언: 열린 최상위 그룹은 하나(key 또는 null), 그 그룹 안에서 열린 항목도 하나
const openGroup = ref(null)
const openItem = ref(null)
const paletteOpen = ref(false)
const activeSlug = ref('')

const tocHeaders = computed(() => (page.value.headers || []).filter(h => h.level >= 2 && h.level <= 3))

function itemKey(item) {
  return item.link || item.title
}

// 이미 열린 그룹을 누르면 닫고, 아니면 그 그룹만 열어서 다른 그룹은 닫힘
function toggleGroup(key) {
  openGroup.value = openGroup.value === key ? null : key
  // 다시 연 그룹에 현재 글이 있으면 그 경로를 이어서 펼침
  const g = data.groups.find(g => g.key === openGroup.value)
  const item = g?.items.find(item => containsActive(route.path, item))
  openItem.value = item ? itemKey(item) : null
}

function toggleItem(key) {
  openItem.value = openItem.value === key ? null : key
}

// window에 걸어서 포커스 위치와 상관없이 동작 (예전에는 .home-shell에 포커스가 있을 때만 동작)
function onKeydown(e) {
  const isMeta = e.metaKey || e.ctrlKey
  if (isMeta && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    paletteOpen.value = true
  } else if (e.key === 'Escape' && mobileSidebarOpen.value) {
    mobileSidebarOpen.value = false
  }
}

const SCROLLSPY_OFFSET = 96 // 헤더 높이 + 여유값 — 이 지점을 막 지난 헤딩을 active로 취급

function updateActiveHeading() {
  if (typeof document === 'undefined') return // SSR(빌드 시 렌더링)에는 document가 없음
  const els = tocHeaders.value
    .map(h => document.getElementById(h.slug))
    .filter(Boolean)
  let current = els[0]
  for (const el of els) {
    if (el.getBoundingClientRect().top <= SCROLLSPY_OFFSET) current = el
    else break
  }
  activeSlug.value = current ? current.id : ''
}

const route = useRoute()

// 현재 섹션 key: 현재 글이 속한 그룹 → (섹션 index 페이지면) 해당 SECTIONS의 group → 없으면 null
const currentGroup = computed(() => {
  const g = data.groups.find(g => g.items.some(item => containsActive(route.path, item)))
  if (g) return g.key
  const n = SECTIONS.find(n => isActiveLink(route.path, n.link))
  return n ? n.group : null
})
const currentGroupData = computed(() => data.groups.find(g => g.key === currentGroup.value) || null)
// 사이드바 섹션 헤더가 걸 링크 (해당 섹션의 index 링크)
const currentGroupLink = computed(() => SECTIONS.find(n => n.group === currentGroup.value)?.link || '/')

// 상단 메뉴 active 표시: 라운지는 라운지/명상 페이지에서
function isNavActive(n) {
  if (n.link === '/about') return isAbout.value
  return isLounge.value || isMeditate.value
}

watch(() => page.value.relativePath, () => {
  nextTick(updateActiveHeading)
  mobileSidebarOpen.value = false
}, { immediate: true })

// 어디서 들어오든(검색, 카드, 메뉴) 열림 상태를 초기화하고 현재 글이 속한 그룹/항목만 펼침
// (없으면 모두 접음) — 더 깊은 폴더는 SidebarNode가 같은 방식으로 이어서 펼침
watch(() => route.path, () => {
  openItem.value = null
  openGroup.value = currentGroup.value
  // 현재 글이 속한 최상위 항목만 펼침 (섹션 index 페이지처럼 트리에 없으면 모두 접음)
  const item = currentGroupData.value?.items.find(item => containsActive(route.path, item))
  if (item) openItem.value = itemKey(item)
}, { immediate: true })

onMounted(() => {
  loadAtmosphere()
  window.addEventListener('scroll', updateActiveHeading, { passive: true })
  window.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => {
  window.removeEventListener('scroll', updateActiveHeading)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div class="home-shell">
    <header class="home-header">
      <div class="home-header-left">
        <button
          class="mobile-menu-btn"
          aria-controls="site-sidebar"
          :aria-expanded="mobileSidebarOpen"
          :aria-label="mobileSidebarOpen ? '메뉴 닫기' : '메뉴 열기'"
          @click="mobileSidebarOpen = !mobileSidebarOpen"
        >
          <span :class="{ open: mobileSidebarOpen }" class="burger" aria-hidden="true"><span /><span /><span /></span>
        </button>
        <a :href="withBase('/')" class="home-icon" aria-label="홈으로">
          <SiteIcon />
        </a>
        <a :href="withBase('/')" class="home-brand">til.vault</a>
      </div>
      <nav class="home-nav">
        <a v-for="n in NAV" :key="n.link" :href="withBase(n.link)" :class="{ active: isNavActive(n) }">{{ n.label }}</a>
      </nav>
      <div class="home-header-right">
        <button class="home-search-btn" aria-keyshortcuts="Control+K" @click="paletteOpen = true">
          검색 <span class="kbd" aria-hidden="true">Ctrl K</span>
        </button>
        <!--
          isDark는 SSR에서 항상 false라서 글자/속성을 isDark로 바꾸면 다크 모드 사용자에게
          하이드레이션 불일치가 남. 두 글자를 모두 그리고 html.dark 클래스로 하나만 보여 줌.
        -->
        <button
          class="home-theme-btn home-fx-btn"
          :class="{ off: !atmosphereOn }"
          :aria-pressed="atmosphereOn"
          aria-label="눈·벚꽃 효과"
          @click="toggleAtmosphere"
        ><span class="when-light" aria-hidden="true">벚꽃</span><span class="when-dark" aria-hidden="true">눈</span></button>
        <button class="home-theme-btn" aria-label="라이트/다크 테마 전환" @click="isDark = !isDark">
          <span class="when-light" aria-hidden="true">◐</span><span class="when-dark" aria-hidden="true">◑</span>
        </button>
      </div>
    </header>

    <div
      v-if="mobileSidebarOpen"
      class="mobile-backdrop"
      @click="mobileSidebarOpen = false"
    />

    <div class="home-body">
      <aside
        id="site-sidebar"
        class="home-sidebar"
        :class="{ collapsed: railCollapsed, 'mobile-open': mobileSidebarOpen, 'desktop-hidden': isFullWidth }"
      >
        <template v-if="!railCollapsed">
          <div class="sidebar-top">
            <span class="sidebar-label">VAULT</span>
            <button class="rail-toggle" aria-label="사이드바 접기" :aria-expanded="true" @click="railCollapsed = true">⟨</button>
          </div>
          <nav class="sidebar-mobile-nav">
            <a v-for="n in NAV" :key="n.link" :href="withBase(n.link)" :class="{ active: isNavActive(n) }">{{ n.label }}</a>
          </nav>
          <!-- 섹션 안: 해당 섹션 헤더(토글 아님) + 폴더 트리를 항상 펼쳐서 표시 -->
          <div v-if="currentGroupData" class="sidebar-group">
            <a class="sidebar-group-row sidebar-section-header" :href="withBase(currentGroupLink)">
              <span class="sidebar-group-label">{{ currentGroupData.label }}</span>
              <span class="sidebar-group-count">{{ String(currentGroupData.count).padStart(2, '0') }}</span>
            </a>
            <div class="sidebar-children">
              <SidebarNode
                v-for="item in currentGroupData.items"
                :key="itemKey(item)"
                :node="item"
                :depth="1"
                :open="openItem === itemKey(item)"
                @toggle="toggleItem(itemKey(item))"
              />
            </div>
          </div>
          <!-- 섹션 밖(홈, Lounge 등): 전체 그룹 아코디언 -->
          <template v-else>
          <div v-for="g in data.groups" :key="g.key" class="sidebar-group">
            <button class="sidebar-group-row" :aria-expanded="openGroup === g.key" @click="toggleGroup(g.key)">
              <span class="caret" aria-hidden="true">{{ openGroup === g.key ? '▾' : '▸' }}</span>
              <span class="sidebar-group-label">{{ g.label }}</span>
              <span class="sidebar-group-count">{{ String(g.count).padStart(2, '0') }}</span>
            </button>
            <div v-if="openGroup === g.key" class="sidebar-children">
              <SidebarNode
                v-for="item in g.items"
                :key="itemKey(item)"
                :node="item"
                :depth="1"
                :open="openItem === itemKey(item)"
                @toggle="toggleItem(itemKey(item))"
              />
            </div>
          </div>
          </template>
        </template>
        <template v-else>
          <button class="rail-toggle rail-toggle-collapsed" aria-label="사이드바 펼치기" :aria-expanded="false" @click="railCollapsed = false">⟩</button>
        </template>
      </aside>

      <main class="home-main" :class="{ 'home-main-full': isFullWidth }">
        <HomeContent v-if="isHome" :data="data" @open-search="paletteOpen = true" />
        <LoungeContent v-else-if="isLounge" />
        <div v-else class="vp-doc doc-content" :class="{ 'meditate-content': isMeditate, 'diary-content': isDiary }">
          <NoteMeta v-if="isNote" />
          <Content />
          <NotePager v-if="isNote" />
        </div>
      </main>

      <aside v-if="!isFullWidth && tocHeaders.length" class="home-toc">
        <div class="toc-label">ON THIS PAGE</div>
        <a
          v-for="h in tocHeaders"
          :key="h.slug"
          :href="'#' + h.slug"
          class="toc-link"
          :class="['toc-level-' + h.level, { active: activeSlug === h.slug }]"
        >{{ h.title }}</a>
      </aside>
    </div>

    <CommandPalette
      v-if="paletteOpen"
      :items="data.searchIndex"
      @close="paletteOpen = false"
    />
    <Snow />
  </div>
</template>

<style scoped>
.home-shell {
  min-height: 100vh;
  background: var(--home-bg);
  color: var(--home-text);
}

/* 테마에 따라 둘 중 하나만 보임 (VitePress가 첫 페인트 전에 html.dark를 붙임) */
.when-dark {
  display: none;
}
html.dark .when-dark {
  display: inline;
}
html.dark .when-light {
  display: none;
}

.home-header,
.home-sidebar,
.home-toc {
  font-family: var(--home-mono);
}

.home-header {
  position: sticky;
  top: 0;
  z-index: 20;
  height: 57px;
  display: flex;
  align-items: center;
  padding: 0 32px;
  border-bottom: 1px dotted var(--home-dot);
  background: var(--home-bg);
}
.home-header-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.home-icon {
  display: flex;
  align-items: center;
  color: var(--home-text);
}
.home-icon svg {
  width: 28px;
  height: 28px;
}
.home-brand {
  font-family: var(--home-mono);
  font-size: 13px;
  color: var(--home-text);
  text-decoration: none;
  white-space: nowrap;
}
.home-nav {
  display: flex;
  gap: 22px;
  margin-left: 56px;
}
.home-nav a {
  color: var(--home-muted);
  text-decoration: none;
  font-size: 14px;
}
.home-nav a:hover {
  color: var(--home-text);
  text-decoration: underline;
}
/* 현재 메뉴 표시 */
.home-nav a.active {
  color: var(--home-text);
  font-weight: 700;
  text-decoration: underline;
}
.home-header-right {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  margin-left: auto;
  gap: 10px;
}
.home-header-right button {
  white-space: nowrap;
}
.home-search-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  border: 1px dotted var(--home-dot);
  background: none;
  color: var(--home-text);
  padding: 6px 10px;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
.home-search-btn:hover,
.home-theme-btn:hover {
  background: var(--home-panel);
}
.kbd {
  font-family: var(--home-mono);
  font-size: 11px;
  color: var(--home-faint);
}
.home-theme-btn {
  min-width: 32px;
  height: 32px;
  border: 1px dotted var(--home-dot);
  background: none;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  color: var(--home-text);
}
/* 눈/벚꽃 토글: 켜짐은 실선, 꺼짐은 점선 + 흐리게 */
.home-fx-btn {
  padding: 0 10px;
  border-style: solid;
}
.home-fx-btn.off {
  border-style: dotted;
  color: var(--home-faint);
}

.home-body {
  display: flex;
}

.home-sidebar {
  width: 268px;
  flex-shrink: 0;
  position: sticky;
  top: 57px;
  height: calc(100vh - 57px);
  overflow-y: auto;
  padding: 20px 16px;
  border-right: 1px dotted var(--home-dot);
  transition: width 0.18s ease;
}
.home-sidebar.collapsed {
  width: 64px;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 20px 0;
}
@media (min-width: 768px) {
  .home-sidebar.desktop-hidden {
    display: none;
  }
}
.sidebar-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}
.sidebar-label {
  font-family: var(--home-mono);
  font-size: 11px;
  letter-spacing: 0.08em;
  color: var(--home-faint);
}
.rail-toggle {
  border: 1px dotted var(--home-dot);
  background: none;
  font-family: inherit;
  width: 24px;
  height: 24px;
  cursor: pointer;
  color: var(--home-muted);
}
.sidebar-mobile-nav {
  display: none;
}

.sidebar-group {
  margin-bottom: 4px;
}
.sidebar-group-row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 4px;
  background: transparent;
  border: none;
  font-family: inherit;
  cursor: pointer;
  color: var(--home-text);
  text-align: left;
}
/* 섹션 헤더: 토글이 아닌 링크라 밑줄/포인터 보정 */
.sidebar-section-header {
  text-decoration: none;
  padding-left: 4px;
}
.caret {
  color: var(--home-faint);
  font-size: 11px;
  width: 10px;
}
.sidebar-group-label {
  flex: 1;
  font-size: 13px;
  font-weight: 600;
}
.sidebar-group-count {
  font-family: var(--home-mono);
  font-size: 11px;
  color: var(--home-faint);
}
.sidebar-children {
  display: flex;
  flex-direction: column;
  margin-left: 18px;
  border-left: 1px dotted var(--home-dot);
  padding-left: 10px;
}

.home-main {
  flex: 1;
  max-width: 920px;
  padding: 56px 40px;
  border-left: 1px dotted var(--home-dot);
}
.home-main-full {
  max-width: none;
  padding: 0;
  border-left: none;
}

.doc-content {
  padding-bottom: 40px;
}
.meditate-content {
  padding-bottom: 0;
}

.home-toc {
  width: 220px;
  flex-shrink: 0;
  position: sticky;
  top: 57px;
  height: fit-content;
  max-height: calc(100vh - 57px);
  overflow-y: auto;
  padding: 56px 24px;
  display: none;
}
@media (min-width: 1280px) {
  .home-toc {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
}
.toc-label {
  font-family: var(--home-mono);
  font-size: 11px;
  letter-spacing: 0.08em;
  color: var(--home-faint);
  margin-bottom: 8px;
}
.toc-link {
  font-size: 13px;
  line-height: 1.5;
  color: var(--home-muted);
  text-decoration: none;
  padding: 3px 0;
  border-left: 2px solid transparent;
  padding-left: 10px;
}
.toc-link:hover {
  color: var(--home-text);
}
.toc-link.active {
  color: var(--home-text);
  border-left-color: var(--home-text);
  font-weight: 600;
}
.toc-link.toc-level-3 {
  padding-left: 22px;
  font-size: 12.5px;
}

/* 모바일 햄버거 버튼 (데스크톱에서는 숨김) */
.mobile-menu-btn {
  display: none;
  border: none;
  background: none;
  cursor: pointer;
  padding: 6px;
  margin-right: 4px;
}
.burger {
  display: block;
  width: 18px;
  height: 13px;
  position: relative;
}
.burger span {
  position: absolute;
  left: 0;
  width: 100%;
  height: 2px;
  background: var(--home-text);
  border-radius: 1px;
  transition: transform 0.2s ease, opacity 0.2s ease, top 0.2s ease;
}
.burger span:nth-child(1) { top: 0; }
.burger span:nth-child(2) { top: 5.5px; }
.burger span:nth-child(3) { top: 11px; }
.burger.open span:nth-child(1) { top: 5.5px; transform: rotate(45deg); }
.burger.open span:nth-child(2) { opacity: 0; }
.burger.open span:nth-child(3) { top: 5.5px; transform: rotate(-45deg); }

.mobile-backdrop {
  display: none;
}

@media (max-width: 767px) {
  .mobile-menu-btn {
    display: flex;
    align-items: center;
  }
  .home-header {
    padding: 0 12px;
  }
  .home-nav {
    display: none;
  }
  .home-search-btn .kbd {
    display: none;
  }

  .mobile-backdrop {
    display: block;
    position: fixed;
    inset: 57px 0 0 0;
    background: rgba(0, 0, 0, 0.45);
    z-index: 25;
  }

  .home-sidebar {
    position: fixed;
    top: 57px;
    left: 0;
    height: calc(100vh - 57px);
    width: min(80vw, 300px);
    background: var(--home-bg);
    z-index: 30;
    transform: translateX(-100%);
    transition: transform 0.2s ease;
    border-right: 1px dotted var(--home-dot);
  }
  .home-sidebar.mobile-open {
    transform: translateX(0);
  }
  /* 모바일에서는 데스크톱 전용 아이콘-접기 버튼을 숨기고, 열고 닫기는 햄버거로만 */
  .rail-toggle {
    display: none;
  }
  /* 상단 nav가 숨겨지므로, 사이드바 드로어 위쪽에 같은 링크를 대신 보여줌 */
  .sidebar-mobile-nav {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-bottom: 14px;
    padding-bottom: 14px;
    border-bottom: 1px dotted var(--home-dot);
  }
  .sidebar-mobile-nav a {
    padding: 5px 4px;
    font-size: 13px;
    font-weight: 600;
    color: var(--home-muted);
    text-decoration: none;
  }
  .sidebar-mobile-nav a:hover {
    color: var(--home-text);
  }
  .sidebar-mobile-nav a.active {
    color: var(--home-accent);
    font-weight: 600;
  }

  .home-main {
    max-width: 100%;
    padding: 24px 16px;
    border-left: none;
  }
  .home-main.home-main-full {
    padding: 0;
  }

  .home-toc {
    display: none !important;
  }
}

/* 아주 좁은 폰(≤360px): 헤더가 넘치지 않게 간격을 줄이고 글자 이름은 숨김 (아이콘이 홈 링크) */
@media (max-width: 360px) {
  .home-header-left,
  .home-header-right {
    gap: 6px;
  }
  .home-brand {
    display: none;
  }
  .home-search-btn,
  .home-fx-btn {
    padding-left: 8px;
    padding-right: 8px;
  }
}
</style>
