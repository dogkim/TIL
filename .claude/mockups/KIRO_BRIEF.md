# TIL 사이트(VitePress) 홈·문서 페이지 전면 개편 브리프

작업 위치: `C:\Github\TIL` (VitePress, 소스는 `docs/.vitepress/`). 브랜치 `home-redesign`에서만 작업한다.
디자인 시안: `.claude/mockups/home-tci.html` (브라우저 목업. 링크는 전부 `#`, 데이터는 가짜). **이 시안의 모양·색·동작을 그대로 실제 사이트에 구현한다.** 시안을 먼저 읽어라.

## 디자인 방향
참고: The Creative Independent 같은 손으로 만든 느낌. "AI가 만든 템플릿" 느낌(그라데이션, 둥근 카드, 인디고/보라 포인트, 이모지)은 절대 쓰지 않는다.
- UI 글꼴은 모노스페이스: `'Nanum Gothic Coding', 'D2Coding', ui-monospace, monospace` (Google Fonts에서 Nanum Gothic Coding 로드).
- 버튼/칩/구분선은 점선(`1px dotted`) 테두리. 선택된 칩만 실선.
- 노트는 색 타일. 타일에는 제목과 날짜만 있다. 마우스를 올리면 `translate(-2px,-2px)` + `box-shadow: 4px 4px 0` 로 살짝 뜬다.
- 라이트: 배경 `#fffdf7`, 잉크 `#1c1a17`. 다크 모드는 유지: 배경 `#151412` 근처, 글자 `#f2eee4`, 점선은 밝은 색. 타일 색은 라이트/다크 동일.
- 섹션 색(고정): 철학 `#f0a500`(글자 어두운 잉크색), 기록 `#5e8c45`, 컴퓨터공학 `#2f6690`, 프로젝트 `#283470` (나머지는 흰 글자). CSS 변수 `--c-phil, --c-rec, --c-cs, --c-proj`.
- 링크 포인트색은 컴퓨터공학 파랑 계열 하나만(다크에서는 밝게). 기존 인디고 `--home-accent` 계열은 제거.
- 기존 `home.css`의 `--home-*` 변수는 VitePress 기본 변수(`--vp-c-*`)에 연결돼 있으므로, 이 변수 값을 새 팔레트로 바꾸면 문서 페이지도 같이 바뀐다. 변수 이름 체계는 유지해도 된다.

## 홈 (`HomeContent.vue`, `AppShell.vue`)
`docs/.vitepress/theme/components/HomeContent.vue`를 시안대로 다시 쓴다.
- 홈에는 사이드바가 없다(전체 폭). 문서 페이지는 사이드바를 그대로 유지한다.
- 위에서 아래로: 도트/고래 로고(아래 참고), `til.vault` 이름, 한 줄 소개, 필터 칩 줄, 타일 격자, 푸터.
- 한 줄 소개 문구: "공부한 것과 만든 것을 적어 두는 노트. 철학과 컴퓨터공학을 같이 배우는 대학생의 기록입니다."
- 칩 순서(무지개 순서): `전체`(기본 선택) · `철학` · `기록` · `컴퓨터공학` · `프로젝트` · `아무거나` · `검색`(둥근 칩).
  - 섹션 칩: 타일을 클라이언트에서 거른다(전체 노트 대상).
  - `아무거나`: **현재 선택된 칩 범위 안에서** 무작위 노트 하나로 이동한다(`withBase` 링크).
  - `검색`: 기존 `CommandPalette`를 연다(Ctrl K와 같은 상태). `AppShell`의 `paletteOpen`을 이벤트(`emit('open-search')`)로 연결.
- 타일 격자: 데스크톱 4열, ≤860px 2열, ≤420px 1열. 처음 24개만 그리고 "더 보기" 버튼으로 24개씩 늘린다. 타일 비율은 시안과 같게(`aspect-ratio: 1 / 1.08`).
- 맨 앞에는 고정 타일(흰 바탕, 점선 테두리, 검은 "고정:" 라벨, 제목 "이 사이트에 대해")을 둔다. 링크는 `/about`.
- 기존 홈의 프로젝트 카드 / 노트 섹션 카드 / 히어로 / `PROJECT_INFO` 상수는 삭제한다.

## 타일 데이터 (`docs/.vitepress/sidebar/homeData.js`)
`buildHomeData` 반환값에 `tiles` 배열을 추가한다. (기존 필드 `groups`, `searchIndex`, `recentNotes`, `stats`는 `SectionLanding.vue` 등이 쓰므로 **그대로 두고** 필드만 추가.)
- 전체 문서(`everyDoc`)를 대상으로, 항목은 `{ title, link, section, date }`.
- `section` 값: `'phil' | 'rec' | 'cs' | 'proj'` (그룹 Philosophy/Records/Computer Science/Projects에 대응).
- `date` 결정 순서: ① 프론트매터 `date`(파일 앞부분만 읽어 정규식으로 `date:` 추출, `YYYY-MM-DD`) ② 파일명 앞의 날짜(`YYMMDD`, `YYYYMMDD`, `YYYY-MM-DD` 형태, 예: `260827 바이브 코딩 창업캠프.md` → 2026-08-27) ③ 파일 수정시간(mtime). 이 날짜 내림차순으로 정렬한다. (mtime만 쓰면 git checkout 때 순서가 깨진다.)
- 프로젝트 타일 제목은 `프로젝트이름 · 노트제목` (링크 `/computer/project/<프로젝트이름>/...`에서 추출).
- 타일에 표시하는 날짜 형식: `2026년 12월 9일`.
- 새 의존성 설치 금지. `fs`, `path`만 사용.

## 상단 헤더 (`AppShell.vue`)
- 메뉴: 왼쪽 로고 + `til.vault`. 오른쪽 `소개`(/about), `라운지`(/lounge/), `검색 Ctrl K`, **눈/벚꽃 효과 토글 버튼**, 테마 토글. 기존 `Projects / Computer Science / Philosophy / Records` 상단 메뉴 4개는 제거한다(홈의 칩이 대신함).
- 모바일 햄버거 메뉴 안의 `sidebar-mobile-nav`도 같은 메뉴로 맞춘다.
- 그 메뉴 제거로 `currentGroup` 계산이 `NAV`의 `group` 매핑에 기대고 있다(섹션 index 페이지에서 사이드바 그룹 결정). **이 동작은 깨지면 안 된다.** 섹션 index 페이지(`/computer/`, `/philosophy/`, `/records/`, `/computer/project/`)가 여전히 해당 섹션 사이드바를 보여주도록 `group` 매핑은 별도 상수로 남긴다.
- 문서 페이지의 사이드바(재귀 트리 `SidebarNode`), 목차(ON THIS PAGE), 이전/다음(`NotePager`), 노트 메타(`NoteMeta`)는 구조 그대로 두고 스타일만 새 팔레트·모노 UI로 바꾼다. 사이드바에서 현재 문서 항목은 형광 노랑(`#fff200`, 글자 `#1c1a17`) 배경으로 강조한다.
- **본문 글꼴은 바꾸지 않는다**: `.vp-doc` 본문은 기존(Pretendard), 일기(`.diary-content`)는 기존 MaruBuri. 헤더, 사이드바, 목차, 날짜·태그, 제목(h1~h3), 칩은 모노. 코드블록·표는 기존 동작 유지.

## 눈/벚꽃 효과 토글 (`Atmosphere.vue`)
- 지금은 홈(`frontmatter.layout === 'home'`)에서만 라이트=벚꽃, 다크=눈이 내린다. 이 동작은 그대로 유지한다.
- 헤더에 토글 버튼을 만들고 상태는 `localStorage`(키 `til-atmosphere`)에 저장한다. **기본값은 켜짐**. 꺼져 있으면 캔버스를 그리지 않고 애니메이션 루프도 멈춘다. SSR에서 `localStorage`를 건드리지 않게 `onMounted`에서만 읽는다.
- 캔버스는 `pointer-events: none`이어서 타일 클릭을 막으면 안 된다.

## 로고 (`SiteIcon.vue`)
- 지금 아이콘(큰 SVG 소용돌이 경로)은 고래처럼 보인다. 이를 **귀여운 픽셀 고래**로 교체한다. 16×16 격자, 단색 `currentColor`, `shape-rendering="crispEdges"`, 둥글둥글한 몸통과 위로 솟은 꼬리, 작은 눈 한 칸, 머리 위 물줄기 두세 칸. 헤더에서는 28px, 홈 상단에서는 크게(약 88px) 쓴다.
- 파일 하나(`SiteIcon.vue`)만 바꾸면 되도록 하고, 크기는 부모에서 CSS로 정한다.

## 라운지 (모음 페이지)
- 상단 메뉴 `라운지` → `/lounge/` (새 파일 `docs/lounge/index.md`). 홈처럼 사이드바 없는 전체 폭, 같은 타일 스타일.
- 항목은 한 곳의 배열에 모은다: `docs/.vitepress/theme/lounge.js` 에 `export default [{ title, description, link, color }]`. 지금은 항목 하나: `{ title: '명상', description: '잠깐 쉬어 가는 곳', link: '/meditate', color: 'proj' }`. 항목을 추가할 때 이 배열 한 줄만 고치면 된다.
- 새 컴포넌트 `LoungeContent.vue` 또는 `HomeContent`와 공유하는 `TileGrid.vue`로 만들어도 좋다(중복 최소화).
- 기존 `docs/meditate.md`와 `MeditateWidget.vue`는 **경로·내용 그대로 둔다**(링크가 깨지면 안 됨). 사이드바 숨김 동작도 유지.

## 소개 페이지
- 새 파일 `docs/about.md`. 간단한 초안: 한 줄 소개 + "경북대학교 철학과 본전공 · 컴퓨터공학 복수전공" 정도의 짧은 글. 사용자가 나중에 직접 고친다고 주석 없이 평문으로만 쓴다. 개인정보(전화번호, 주민번호 등)는 넣지 않는다.

## 기록 섹션 설명
- `docs/records/index.md` 소개 문장에 일기를 포함시킨다: "동아리 활동, 대외활동, 자격증/어학 준비, 공부법, 일기 기록입니다."

## 건드리면 안 되는 것
- `docs/` 아래의 기존 노트(.md)와 `docs/.vitepress/config.mjs`, `docs/.vitepress/markdown-plugins/*`, `.obsidian/*`, `.claude/*` 는 수정 금지(작업 트리에 사용자의 미커밋 변경이 많다). 새로 만들 파일은 위에 적은 `docs/about.md`, `docs/lounge/index.md`, `theme/lounge.js` 와 theme 컴포넌트·CSS 뿐이다.
- `git` 명령, 패키지 설치, 노트 삭제·이동 금지.
- `CommandPalette.vue`, `NotePager.vue`, `SectionLanding.vue`, `MeditateWidget.vue`의 기능은 유지(스타일 변수 영향만 허용).

## 완료 기준 (직접 확인할 수는 없으니 코드로 보장)
1. 홈에서 칩이 타일을 거르고, `아무거나`가 현재 칩 범위의 무작위 노트로 이동, `검색`이 팔레트를 연다.
2. 홈은 사이드바 없음, 문서는 사이드바 있음, 라운지는 사이드바 없음.
3. 섹션 index 페이지에서도 사이드바 섹션이 정상.
4. 다크 모드 전환 시 배경·글자만 반전되고 타일 색은 그대로.
5. 눈/벚꽃 토글이 저장·복원되고 꺼지면 애니메이션 정지.
6. 모바일 폭에서 타일 2열(≤420px 1열), 사이드바는 기존 햄버거 방식.
7. 콘솔 에러 없음, SSR(`npm run docs:build`)에서 `window`/`localStorage` 접근 에러 없음.
작업을 마치면 바꾼 파일 목록과 확인 못 한 부분을 짧게 보고해라.
