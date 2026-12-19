// vault(docsRoot) 파일 색인과 후보 랭킹을 wikilink / obsidianEmbed 가 공유한다.
// 색인은 docsRoot 별로 프로세스당 한 번만 만든다. (Node/SSR 전용)
import fs from 'node:fs'
import path from 'node:path'

const SKIP_DIRS = new Set(['.vitepress', 'node_modules', 'public'])
const cache = new Map() // docsRoot -> { assets, notes }

export const norm = (p) => path.resolve(p).replace(/\\/g, '/')

// docsRoot 아래 파일을 basename(소문자) 기준으로 색인. assets: 비-md, notes: md
function buildIndex(root) {
  const assets = new Map()
  const notes = new Map()
  const add = (map, key, full) => {
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(full)
  }
  const walk = (dir) => {
    let entries
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const full = path.join(dir, e.name)
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) walk(full)
      } else if (e.isFile()) {
        const key = e.name.toLowerCase()
        add(key.endsWith('.md') ? notes : assets, key, full)
      }
    }
  }
  walk(root)
  return { assets, notes }
}

export function getVaultIndex(docsRoot) {
  const root = path.resolve(docsRoot)
  if (!cache.has(root)) cache.set(root, buildIndex(root))
  return cache.get(root)
}

// 두 폴더의 공통 디렉터리 접두사 길이(세그먼트 수)
function commonPrefixLen(a, b) {
  const sa = norm(a).split('/')
  const sb = norm(b).split('/')
  let i = 0
  while (i < sa.length && i < sb.length && sa[i].toLowerCase() === sb[i].toLowerCase()) i++
  return i
}

// 같은 폴더 > 그 폴더의 assets > 공통 디렉터리 접두사가 가장 긴 후보
export function pickBest(cands, noteDir) {
  if (cands.length <= 1) return cands[0] || null
  const nd = norm(noteDir).toLowerCase()
  const score = (c) => {
    const d = norm(path.dirname(c)).toLowerCase()
    if (d === nd) return Infinity
    if (d === nd + '/assets') return Number.MAX_SAFE_INTEGER
    return commonPrefixLen(path.dirname(c), noteDir)
  }
  return cands.slice().sort((x, y) => score(y) - score(x))[0]
}

// basename 색인에서 target(경로 포함 가능)에 맞는 파일 찾기
export function resolveFromIndex(map, target, noteDir) {
  const t = target.replace(/\\/g, '/')
  const cands = map.get(t.split('/').pop().toLowerCase()) || []
  if (!cands.length) return null

  if (t.includes('/')) {
    // 노트 폴더 기준 상대 경로 우선
    const rel = norm(path.resolve(noteDir, t)).toLowerCase()
    const hit = cands.find((c) => norm(c).toLowerCase() === rel)
    if (hit) return hit
    // 경로 접미사 일치
    const suffix = '/' + t.replace(/^\/+/, '').toLowerCase()
    return pickBest(cands.filter((c) => norm(c).toLowerCase().endsWith(suffix)), noteDir)
  }
  return pickBest(cands, noteDir)
}

// 현재 노트의 절대 경로 (env.relativePath 우선, 없으면 env.path)
export function getNotePath(state, docsRoot) {
  const env = state.env || {}
  const root = path.resolve(docsRoot)
  return env.relativePath ? path.join(root, env.relativePath) : env.path || ''
}

// 헤딩 텍스트 -> 앵커. VitePress(1.6) 내부 slugify를 그대로 옮겨 와서 헤딩 id와 똑같이 만든다
// (VitePress가 이 함수를 export하지 않음 — 버전 올릴 때 node_modules/vitepress의 slugify와 비교할 것)
const rControl = /[\u0000-\u001f]/g
const rSpecial = /[\s~`!@#$%^&*()\-_+=[\]{}|\\;:"'“”‘’<>,.?/]+/g
const rCombining = /[̀-ͯ]/g
function slugifyHeading(text) {
  const slug = text
    .normalize('NFKD')
    .replace(rCombining, '')
    .replace(rControl, '')
    .replace(rSpecial, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/^(\d)/, '_$1')
    .toLowerCase()
  return encodeURIComponent(slug)
}

// 노트 이름으로 .md 파일 찾기. 못 찾으면 null
export function resolveNote(docsRoot, name, noteDir) {
  const withExt = name.toLowerCase().endsWith('.md') ? name : `${name}.md`
  // 명시적 상대 경로(../Folder/note)는 기존 동작 유지
  const direct = path.resolve(noteDir, withExt)
  try {
    if (fs.statSync(direct).isFile()) return direct
  } catch {}
  return resolveFromIndex(getVaultIndex(docsRoot).notes, withExt, noteDir)
}

// [[target#anchor]] 의 target 부분(앵커 포함)을 링크 href 로 변환
export function wikiHref(state, docsRoot, rawTarget) {
  const hashAt = rawTarget.indexOf('#')
  const name = (hashAt === -1 ? rawTarget : rawTarget.slice(0, hashAt)).trim()
  const heading = hashAt === -1 ? '' : rawTarget.slice(hashAt + 1).trim()
  const anchor = heading ? '#' + slugifyHeading(heading) : ''

  // [[#Heading]]: 같은 노트 내 앵커
  if (!name) return anchor ? state.md.normalizeLink(anchor) : ''

  const notePath = getNotePath(state, docsRoot)
  const noteDir = notePath ? path.dirname(notePath) : path.resolve(docsRoot)
  const file = resolveNote(docsRoot, name, noteDir)

  if (!file) {
    // 못 찾으면 기존 동작 유지 -> VitePress dead link 검사에서 보고됨
    return state.md.normalizeLink((name.toLowerCase().endsWith('.md') ? name : `${name}.md`) + anchor)
  }
  let rel = path.relative(noteDir, file).replace(/\\/g, '/')
  if (!rel.startsWith('.')) rel = './' + rel
  return state.md.normalizeLink(rel + anchor)
}
