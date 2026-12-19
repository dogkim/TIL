// Obsidian 임베드 ![[파일.png]] / ![[파일.png|586]] / ![[파일.png|586x300]] 를 image 토큰으로 변환.
// Obsidian처럼 파일명만으로 vault 어디서든 이미지를 찾는다(같은 폴더 > assets > 경로 접두사가 가장 긴 폴더).
// 이미지가 아닌 임베드(![[노트]])는 일반 [[위키링크]]처럼(이름으로 노트를 찾아) 링크로 렌더링한다.
// 색인/랭킹 코드는 vaultIndex.mjs 에서 위키링크 플러그인과 공유한다.
import path from 'node:path'
import { getVaultIndex, getNotePath, resolveFromIndex, wikiHref } from './vaultIndex.mjs'

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'bmp', 'avif'])

export function obsidianEmbedPlugin(md, { docsRoot }) {
  const root = path.resolve(docsRoot)
  const index = getVaultIndex(root).assets

  md.inline.ruler.before('image', 'obsidian_embed', function obsidianEmbed(state, silent) {
    const src = state.src
    const start = state.pos

    if (src.charCodeAt(start) !== 0x21 /* ! */) return false
    if (src.charCodeAt(start + 1) !== 0x5b || src.charCodeAt(start + 2) !== 0x5b) return false

    const end = src.indexOf(']]', start + 3)
    if (end === -1) return false

    const inner = src.slice(start + 3, end)
    if (!inner.trim() || inner.includes('\n')) return false

    const bar = inner.search(/(?<!\\)\|/)
    const target = (bar === -1 ? inner : inner.slice(0, bar)).trim().replace(/\\\|/g, '|')
    const extra = (bar === -1 ? '' : inner.slice(bar + 1)).trim().replace(/\\\|/g, '|')
    if (!target) return false

    const ext = path.extname(target).slice(1).toLowerCase()
    const isImage = IMAGE_EXTS.has(ext)

    // 현재 노트의 절대 경로
    const notePath = getNotePath(state, root)
    const noteDir = notePath ? path.dirname(notePath) : root

    if (!isImage) {
      // 노트 임베드: 위키링크와 동일하게 링크로 처리
      if (silent) return true
      const open = state.push('link_open', 'a', 1)
      open.attrs = [['href', wikiHref(state, root, target)]]
      open.markup = 'wikilink'
      state.push('text', '', 0).content = extra || target
      state.push('link_close', 'a', -1)
      state.pos = end + 2
      return true
    }

    const file = resolveFromIndex(index, target, noteDir)
    if (!file) {
      if (!silent) console.warn(`[obsidianEmbed] 이미지를 찾을 수 없음: ${notePath || '(unknown note)'} -> ![[${target}]]`)
      return false
    }
    if (silent) return true

    // 노트 폴더 기준 상대 경로 (./ 또는 ../ 로 시작)
    let rel = path.relative(noteDir, file).replace(/\\/g, '/')
    if (!rel.startsWith('.')) rel = './' + rel
    const url = state.md.normalizeLink(rel)

    // | 뒤 텍스트 해석: 숫자 / 숫자x숫자 는 크기, 그 외는 alt
    let alt = path.basename(target, path.extname(target))
    let width = null
    let height = null
    const m = /^(\d+)(?:x(\d+))?$/i.exec(extra)
    if (m) {
      width = m[1]
      height = m[2] || null
    } else if (extra) {
      alt = extra
    }

    const token = state.push('image', 'img', 0)
    token.attrs = [['src', url], ['alt', '']]
    if (width) token.attrs.push(['width', width])
    if (height) token.attrs.push(['height', height])
    token.children = []
    const text = new state.Token('text', '', 0)
    text.content = alt
    token.children.push(text)
    token.content = alt

    state.pos = end + 2
    return true
  })
}
