<script setup>
import { computed } from 'vue'
import { useData, withBase } from 'vitepress'
import projects from '../projects.js'

const { theme } = useData()

const hasInfo = (name) => Object.prototype.hasOwnProperty.call(projects, name)

// projects 그룹의 최상위 항목(title = 폴더 이름, link, count, updated)에 projects.js 소개를 합침
const items = computed(() => {
  const group = theme.value.homeData?.groups?.find(g => g.key === 'projects')
  return group?.items ?? []
})

// 소개가 있는 프로젝트: projects.js에 적은 순서대로 앞에
const featured = computed(() => {
  const order = Object.keys(projects)
  return items.value
    .filter(it => hasInfo(it.title))
    .sort((a, b) => order.indexOf(a.title) - order.indexOf(b.title))
    .map(it => ({ ...it, info: projects[it.title] }))
})

// 나머지: 원래(폴더 이름) 순서로 뒤에, 노트 개수·업데이트 날짜만
const others = computed(() => items.value.filter(it => !hasInfo(it.title)))
</script>

<template>
  <div v-if="items.length" class="ps">
    <div v-if="featured.length" class="ps-grid">
      <a v-for="p in featured" :key="p.link" class="ps-card" :href="withBase(p.link)">
        <div class="ps-head">
          <h3 class="ps-name">{{ p.title }}</h3>
          <span v-if="p.info.year" class="ps-year">{{ p.info.year }}</span>
        </div>
        <div class="ps-body">
          <p v-if="p.info.description" class="ps-desc">{{ p.info.description }}</p>
          <p v-if="p.info.role" class="ps-role">역할 · {{ p.info.role }}</p>
          <ul v-if="p.info.tags?.length" class="ps-tags" aria-label="기술 스택">
            <li v-for="t in p.info.tags" :key="t">{{ t }}</li>
          </ul>
          <div class="ps-meta">
            <span>노트 {{ p.count }}개</span>
            <span v-if="p.updated">업데이트 {{ p.updated }}</span>
          </div>
        </div>
      </a>
    </div>

    <div v-if="others.length" class="ps-grid ps-grid-small">
      <a v-for="p in others" :key="p.link" class="ps-card ps-card-small" :href="withBase(p.link)">
        <div class="ps-head">
          <h3 class="ps-name">{{ p.title }}</h3>
        </div>
        <div class="ps-body">
          <div class="ps-meta">
            <span>노트 {{ p.count }}개</span>
            <span v-if="p.updated">업데이트 {{ p.updated }}</span>
          </div>
        </div>
      </a>
    </div>
  </div>
</template>

<style scoped>
/* .vp-doc 안에 들어가므로 a/p/h3/ul 기본 스타일을 이 컴포넌트 안에서만 되돌림 */
.ps {
  margin: 28px 0 8px;
  font-family: var(--home-mono);
}
.ps-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 20px;
}
.ps-grid-small {
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  margin-top: 20px;
}

.ps-card {
  display: flex;
  flex-direction: column;
  border: 1px dotted var(--home-dot);
  background: var(--home-bg);
  color: var(--home-text);
  text-decoration: none;
  font-weight: 400;
  transition: transform 0.12s;
}
.ps-card:hover,
.ps-card:focus-visible {
  color: var(--home-text);
  transform: translate(-2px, -2px);
  box-shadow: 4px 4px 0 #1c1a17;
}
.ps-card:focus-visible {
  outline: 2px solid var(--c-proj);
  outline-offset: 2px;
}
html.dark .ps-card:hover,
html.dark .ps-card:focus-visible {
  box-shadow: 4px 4px 0 #f2eee4;
}
html.dark .ps-card:focus-visible {
  outline-color: var(--home-text);
}

/* 프로젝트 색 띠: 라이트/다크 같은 색, 흰 글자 */
.ps-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  background: var(--c-proj);
  color: #fff;
}
.ps-name {
  margin: 0;
  padding: 0;
  border: none;
  font-family: var(--home-mono);
  font-size: 15px;
  font-weight: 700;
  line-height: 1.4;
  letter-spacing: 0;
  color: inherit;
  overflow-wrap: anywhere;
}
.ps-year {
  flex-shrink: 0;
  font-size: 12px;
}

.ps-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
}
.ps-desc,
.ps-role {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.6;
}
.ps-role {
  color: var(--home-muted);
}
.ps-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.ps-tags li {
  margin: 0;
  padding: 1px 8px;
  border: 1px dotted var(--home-dot);
  font-size: 12px;
  line-height: 1.6;
}
.ps-meta {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 4px 12px;
  margin-top: auto;
  padding-top: 8px;
  border-top: 1px dotted var(--home-dot);
  font-size: 12px;
  color: var(--home-muted);
}
.ps-card-small .ps-meta {
  padding-top: 0;
  border-top: none;
}
</style>
