import fs from 'node:fs'
import path from 'node:path'

const isHidden = (name) => name === 'assets' || name.startsWith('_') || name === 'index.md'

// 순번 접두사(1~3자리 숫자 + `.`/`-`/`_`/공백)만 지움: `01. Java 소개` → `Java 소개`, `1.기초` → `기초`
// 4자리 이상 숫자로 시작하면 날짜로 보고 그대로 둠: `260720 온라인`, `0509_MIRO_...`, `261030`
// 사이드바·타일·섹션 랜딩·이전/다음·검색 인덱스의 제목이 모두 이 함수에서 나옴 (파일·폴더 공통)
const titleFromFilename = (name) => {
  const base = name.replace(/\.md$/, '')
  return base.replace(/^\d{1,3}[-._\s]+/, '') || base
}

function listEntries(dirAbs, excludeDirs = []) {
  if (!fs.existsSync(dirAbs)) return []
  return fs.readdirSync(dirAbs, { withFileTypes: true })
    .filter(e => !isHidden(e.name))
    .filter(e => !(e.isDirectory() && excludeDirs.includes(e.name)))
}

// 폴더 안에서 (번호순으로) 가장 먼저 오는 문서 하나를 찾아 그 폴더의 진입점으로 사용
function firstDocIn(dirAbs, urlPrefix) {
  const entries = listEntries(dirAbs).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
  for (const e of entries) {
    if (e.isDirectory()) {
      const nested = firstDocIn(path.join(dirAbs, e.name), `${urlPrefix}/${e.name}`)
      if (nested) return nested
    } else if (e.name.endsWith('.md')) {
      return `${urlPrefix}/${e.name.replace(/\.md$/, '')}`
    }
  }
  return null
}

// group의 바로 아래 항목만 (프로젝트 카드 등에서 사용) — 폴더면 폴더 안 첫 문서로, 파일이면 그 파일로 링크
function topLevelItems(dirAbs, urlPrefix, excludeDirs = []) {
  return listEntries(dirAbs, excludeDirs).map(e => {
    if (e.isDirectory()) {
      const link = firstDocIn(path.join(dirAbs, e.name), `${urlPrefix}/${e.name}`)
      return { title: e.name, link: link ?? `${urlPrefix}/${e.name}/` }
    }
    return { title: titleFromFilename(e.name), link: `${urlPrefix}/${e.name.replace(/\.md$/, '')}` }
  })
}

// 사이드바 전체 트리(재귀) — 폴더는 children을 갖고, 자기 자신도 폴더 안 첫 문서로 링크됨
function buildTree(dirAbs, urlPrefix, excludeDirs = []) {
  return listEntries(dirAbs, excludeDirs)
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
    .map(e => {
      if (e.isDirectory()) {
        const childDir = path.join(dirAbs, e.name)
        const childPrefix = `${urlPrefix}/${e.name}`
        const children = buildTree(childDir, childPrefix)
        const link = firstDocIn(childDir, childPrefix)
        if (!link) return null // 문서가 하나도 없는 빈 폴더는 사이드바에서 제외
        return { title: titleFromFilename(e.name), link, children }
      }
      if (!e.name.endsWith('.md')) return null // 이미지 등 문서가 아닌 파일 제외
      return { title: titleFromFilename(e.name), link: `${urlPrefix}/${e.name.replace(/\.md$/, '')}` }
    })
    .filter(Boolean)
}

// 재귀적으로 모든 .md 문서를 수집 (검색 팔레트 / 최근 노트 / 개수 집계용)
function collectDocs(dirAbs, urlPrefix, group, excludeDirs = [], acc = []) {
  for (const e of listEntries(dirAbs, excludeDirs)) {
    const full = path.join(dirAbs, e.name)
    if (e.isDirectory()) {
      collectDocs(full, `${urlPrefix}/${e.name}`, group, [], acc)
    } else if (e.name.endsWith('.md')) {
      const stat = fs.statSync(full)
      acc.push({
        title: titleFromFilename(e.name),
        link: `${urlPrefix}/${e.name.replace(/\.md$/, '')}`,
        group,
        mtimeMs: stat.mtimeMs,
        abs: full,
        fileName: e.name,
      })
    }
  }
  return acc
}

const toDate = (ms) => (ms ? new Date(ms).toISOString().slice(0, 10) : '')

// 최상위 항목 아래의 문서 수(count)와 가장 최근 수정일(updated)을 덧붙임 — 기존 필드는 그대로 유지
function annotateItem(item, mtimeByLink) {
  let count = 0
  let latest = 0
  const walk = (node) => {
    if (node.children?.length) {
      node.children.forEach(walk)
    } else if (mtimeByLink.has(node.link)) {
      count++
      latest = Math.max(latest, mtimeByLink.get(node.link))
    }
  }
  walk(item)
  return { ...item, count, updated: toDate(latest) }
}

// ---- 홈 타일용 날짜/섹션 계산 ----
const pad2 = (n) => String(n).padStart(2, '0')

function isValidYmd(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

// ① 프론트매터 date: 파일 앞부분만 읽어서 YYYY-MM-DD 추출
function dateFromFrontmatter(abs) {
  let fd
  try {
    fd = fs.openSync(abs, 'r')
    const buf = Buffer.alloc(2048)
    const n = fs.readSync(fd, buf, 0, buf.length, 0)
    const head = buf.toString('utf8', 0, n).replace(/^\uFEFF/, '')
    const fm = head.match(/^---\r?\n([\s\S]*?)\r?\n---/)
    if (!fm) return ''
    const m = fm[1].match(/^date:\s*["']?(\d{4})-(\d{2})-(\d{2})/m)
    if (m && isValidYmd(+m[1], +m[2], +m[3])) return `${m[1]}-${m[2]}-${m[3]}`
  } catch {
    // 읽기 실패 시 다음 후보로
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
  return ''
}

// ② 파일명 앞의 날짜: YYYY-MM-DD, YYYYMMDD, YYMMDD
function dateFromFileName(fileName) {
  const base = fileName.replace(/\.md$/, '')
  let m = base.match(/^(\d{4})-(\d{2})-(\d{2})(?!\d)/)
  if (m && isValidYmd(+m[1], +m[2], +m[3])) return `${m[1]}-${m[2]}-${m[3]}`
  m = base.match(/^(\d{4})(\d{2})(\d{2})(?!\d)/)
  if (m && isValidYmd(+m[1], +m[2], +m[3])) return `${m[1]}-${m[2]}-${m[3]}`
  m = base.match(/^(\d{2})(\d{2})(\d{2})(?!\d)/)
  if (m && isValidYmd(2000 + +m[1], +m[2], +m[3])) return `20${m[1]}-${m[2]}-${m[3]}`
  return ''
}

// ③ mtime (로컬 날짜)
function dateFromMtime(ms) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

const SECTION_BY_GROUP = {
  Philosophy: 'phil',
  Records: 'rec',
  'Computer Science': 'cs',
  Projects: 'proj',
}

function tileTitle(doc) {
  // 안전장치: 제목이 비면 파일명을 그대로 씀 (titleFromFilename은 날짜 파일명을 지우지 않으므로 보통 비지 않음)
  const title = doc.title || doc.fileName.replace(/\.md$/, '')
  if (doc.group === 'Projects') {
    const m = doc.link.match(/^\/computer\/project\/([^/]+)\/.+/)
    if (m) return `${m[1]} · ${title}`
  }
  return title
}

// 강의 자막 원본은 홈 타일에서만 뺀다 (사이드바·검색에는 그대로 남음)
const HIDDEN_FROM_TILES = ['/Raw-Transcripts/']

function buildTiles(docs) {
  return docs
    .filter(d => !HIDDEN_FROM_TILES.some(p => d.link.includes(p)))
    .map(d => ({
      title: tileTitle(d),
      link: d.link,
      section: SECTION_BY_GROUP[d.group],
      date: dateFromFrontmatter(d.abs) || dateFromFileName(d.fileName) || dateFromMtime(d.mtimeMs),
      mtimeMs: d.mtimeMs,
    }))
    .sort((a, b) => (a.date === b.date ? b.mtimeMs - a.mtimeMs : a.date < b.date ? 1 : -1))
    .map(({ title, link, section, date }) => ({ title, link, section, date }))
}

export function buildHomeData(docsRoot) {
    const computerDir = path.join(docsRoot, 'computer')
    const projectDir = path.join(computerDir, 'project')
    const philosophyDir = path.join(docsRoot, 'philosophy')
    const recordDirs = [
      { name: 'TOEIC', abs: path.join(docsRoot, 'TOEIC'), url: '/TOEIC' },
      { name: 'Certifications', abs: path.join(docsRoot, 'Certifications'), url: '/Certifications' },
      { name: 'External-Activities', abs: path.join(docsRoot, 'External-Activities'), url: '/External-Activities' },
      { name: 'club', abs: path.join(docsRoot, 'club'), url: '/club' },
      { name: 'Study-Methods', abs: path.join(docsRoot, 'Study-Methods'), url: '/Study-Methods' },
      { name: 'Diary', abs: path.join(docsRoot, 'Diary'), url: '/Diary' },
    ]

    const groups = [
      {
        key: 'projects',
        label: 'Projects',
        items: buildTree(projectDir, '/computer/project'),
        docs: collectDocs(projectDir, '/computer/project', 'Projects'),
      },
      {
        key: 'cs',
        label: 'Computer Science',
        items: buildTree(computerDir, '/computer', ['project']),
        docs: collectDocs(computerDir, '/computer', 'Computer Science', ['project']),
      },
      {
        key: 'philosophy',
        label: 'Philosophy',
        items: buildTree(philosophyDir, '/philosophy'),
        docs: collectDocs(philosophyDir, '/philosophy', 'Philosophy'),
      },
      {
        key: 'records',
        label: 'Records',
        items: recordDirs.map(r => ({
          title: r.name,
          link: firstDocIn(r.abs, r.url) ?? `${r.url}/`,
          children: buildTree(r.abs, r.url),
        })),
        docs: recordDirs.flatMap(r => collectDocs(r.abs, r.url, 'Records')),
      },
    ].map(g => {
      const mtimeByLink = new Map(g.docs.map(d => [d.link, d.mtimeMs]))
      return {
        key: g.key,
        label: g.label,
        count: g.docs.length,
        items: g.items.map(item => annotateItem(item, mtimeByLink)),
        // 그룹별 최근 노트 5개
        recent: [...g.docs]
          .sort((a, b) => b.mtimeMs - a.mtimeMs)
          .slice(0, 5)
          .map(d => ({ title: d.title, link: d.link, date: toDate(d.mtimeMs) })),
      }
    })

    const everyDoc = [
      ...collectDocs(projectDir, '/computer/project', 'Projects'),
      ...collectDocs(computerDir, '/computer', 'Computer Science', ['project']),
      ...collectDocs(philosophyDir, '/philosophy', 'Philosophy'),
      ...recordDirs.flatMap(r => collectDocs(r.abs, r.url, 'Records')),
    ]

    const recentNotes = [...everyDoc]
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .slice(0, 6)
      .map(d => ({
        title: d.title,
        link: d.link,
        group: d.group,
        date: new Date(d.mtimeMs).toISOString().slice(0, 10),
      }))

    const lastUpdatedMs = everyDoc.reduce((max, d) => Math.max(max, d.mtimeMs), 0)

    const projectCount = topLevelItems(projectDir, '/computer/project').length

    return {
      groups,
      searchIndex: everyDoc.map(d => ({ title: d.title, link: d.link, group: d.group })),
      recentNotes,
      tiles: buildTiles(everyDoc),
      stats: {
        noteCount: everyDoc.length,
        projectCount,
        lastUpdated: lastUpdatedMs ? new Date(lastUpdatedMs).toISOString().slice(0, 10) : '-',
      },
    }
}
