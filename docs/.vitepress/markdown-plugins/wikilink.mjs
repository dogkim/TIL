// Obsidian 스타일 위키링크 [[대상]] / [[대상|표시텍스트]] / [[대상#헤딩]] / [[#헤딩]] 를 실제 링크로 변환.
// 대상 노트는 Obsidian처럼 해석한다:
//   1) 현재 노트 폴더 기준 상대 경로(`대상.md`)가 존재하면 그대로 사용(../Folder/노트 같은 명시적 경로 유지)
//   2) 아니면 docsRoot 아래 모든 .md 를 이름(대소문자 무시)으로 찾는다. `/` 포함 시 경로 접미사로 매칭.
//      후보가 여럿이면 같은 폴더 > 공통 디렉터리 접두사가 가장 긴 폴더 순.
//   3) 못 찾으면 기존처럼 `대상.md` 로 두어 VitePress dead link 검사가 보고하게 한다.
// 결과는 현재 노트 폴더 기준 상대 경로(./ 또는 ../) + 앵커로 만들어 normalizeLink 를 거치므로,
// VitePress의 상대경로 .md 링크 처리(클린 URL, base 적용 등)를 그대로 재사용한다.
// `![[파일.png]]`(이미지 임베드)는 건드리지 않는다 — 앞 글자가 `!`면 스킵.
import { wikiHref } from './vaultIndex.mjs'

export function wikiLinkPlugin(md, { docsRoot }) {
  md.inline.ruler.before('link', 'wikilink', function wikilink(state, silent) {
    const src = state.src
    const start = state.pos

    if (src.charCodeAt(start) !== 0x5b /* [ */) return false
    if (src.charCodeAt(start + 1) !== 0x5b) return false
    if (start > 0 && src.charCodeAt(start - 1) === 0x21 /* ! */) return false // ![[image]]는 제외

    const end = src.indexOf(']]', start + 2)
    if (end === -1) return false

    const inner = src.slice(start + 2, end)
    if (!inner.trim()) return false

    if (silent) return true

    const bar = inner.indexOf('|')
    let target = (bar === -1 ? inner : inner.slice(0, bar)).trim()
    let label = (bar === -1 ? inner : inner.slice(bar + 1)).trim()
    // 일부 노트에서 `\|`로 이스케이프된 표기도 함께 지원
    target = target.replace(/\\\|/g, '|')
    label = label.replace(/\\\|/g, '|') || target
    // 기본 라벨은 원래 대상 텍스트(.md 제외)
    if (bar === -1) label = label.replace(/\.md$/i, '')

    const openToken = state.push('link_open', 'a', 1)
    openToken.attrs = [['href', wikiHref(state, docsRoot, target)]]
    openToken.markup = 'wikilink'

    const textToken = state.push('text', '', 0)
    textToken.content = label

    state.push('link_close', 'a', -1)

    state.pos = end + 2
    return true
  })
}
