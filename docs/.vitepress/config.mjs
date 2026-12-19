import { defineConfig } from 'vitepress'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { buildHomeData } from './sidebar/homeData'
import mathjax3 from 'markdown-it-mathjax3'
import { wikiLinkPlugin } from './markdown-plugins/wikilink.mjs'
import { obsidianEmbedPlugin } from './markdown-plugins/obsidianEmbed.mjs'
import { strongLenientPlugin } from './markdown-plugins/strongLenient.mjs'

const docsRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

export default defineConfig({
  lang: 'ko-KR',
  title: 'Today I Learned',
  base: '/TIL/',

  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: '/TIL/favicon.svg' }],
  ],

  markdown: {
    lineNumbers: true, //코드 박스 줄 표시
    breaks: true, //개행문자 enter변환 <\br>
    headers: true, //page.headers 채우기 (우측 소제목 목차용)
    config: (md) => {
      md.use(mathjax3)
      md.use(wikiLinkPlugin, { docsRoot })
      md.use(strongLenientPlugin)
      md.use(obsidianEmbedPlugin, { docsRoot })
      // <br> 뒤에 붙는 개행문자가 pre-wrap 때문에 공백 한 칸(들여쓰기)으로 보이는 걸 막음
      md.renderer.rules.softbreak = () => '<br>'
      md.renderer.rules.hardbreak = () => '<br>'
    }
  },

  themeConfig: {
    // 커스텀 AppShell(헤더+사이드바)이 모든 페이지를 감싸므로,
    // VitePress 기본 테마의 nav/sidebar/logo 설정은 더 이상 쓰지 않음.
    homeData: buildHomeData(docsRoot),
  },
})
