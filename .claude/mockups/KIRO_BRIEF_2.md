# 2차 작업 브리프 (TIL 사이트, 브랜치 home-redesign)

앞선 개편(`.claude/mockups/KIRO_BRIEF.md`, 시안 `home-tci.html`)이 이미 반영돼 있다. 같은 디자인 언어(모노 UI, 점선 테두리, 섹션 색 타일, `--c-phil/rec/cs/proj` 변수, 라이트/다크)를 그대로 쓴다.
금지: `docs/` 아래 기존 노트(.md) 수정(아래에 명시한 파일 제외), `config.mjs`, `markdown-plugins/*`, `.obsidian/*`, `.claude/launch.json` 수정, git 명령, 패키지 설치.

## 작업 1. 프로젝트 소개 카드 되살리기
이전 홈에 있던 프로젝트 소개 카드(설명, 연도·역할, 기술 태그)가 개편으로 사라졌다. 포트폴리오 용도라 Projects 섹션 안에서 되살린다.
- 데이터는 한 곳에: `docs/.vitepress/theme/projects.js` (`export default { imfoster: {...}, Zing: {...} }` 형태, 키는 `docs/computer/project/` 아래 폴더 이름). 새 프로젝트를 추가할 때 이 파일만 고치면 되게 한다. 내용은 아래 값을 그대로 쓴다.
  - imfoster: year '2026.08', role 'Solo', description '대학 공지·채용 정보를 크롤링해 개인 맞춤 알림을 보내는 자동화 봇.', tags ['Python','FastAPI','PostgreSQL']
  - Zing: year '2026.08', role '2인 개발 (FE 제외 전반)', description '일기 기반 매칭으로 교환학생과 한국 학생을 자동 번역으로 이어주는 소셜 앱.', tags ['Expo','TypeScript','Supabase']
- 새 컴포넌트 `theme/components/ProjectShowcase.vue`: `theme.homeData.groups`의 `projects` 그룹 `items`(제목, link, count, updated)에 `projects.js` 정보를 합쳐 카드로 그린다. `projects.js`에 정보가 있는 프로젝트를 앞에, 나머지(AWS-PBL, ChessBoxing, LabStep 등)는 뒤에 두고 노트 개수·업데이트 날짜만 표시. 카드 스타일은 점선 테두리 + 프로젝트 색(`--c-proj`) 위주, 호버 시 살짝 뜨는 효과는 홈 타일과 동일. 태그는 작은 점선 칩.
- `docs/computer/project/index.md`에서 `<SectionLanding group-key="projects" />` 바로 위(소개 문장 아래)에 `<ProjectShowcase />`를 넣는다. 컴포넌트는 `theme/index.js`에서 `app.component`로 등록한다(기존 컴포넌트 등록 방식과 같게).

## 작업 2. 소개 페이지 보강 (`docs/about.md`)
현재는 두 줄짜리 초안이다. 아래 정보만 사용해 읽기 좋게 확장한다. **여기 없는 사실은 지어내지 않는다.** 개인정보(전화, 주소, 학번 등) 금지.
- 경북대학교 철학과 본전공 · 컴퓨터공학(플랫폼소프트웨어전공) 복수전공, Daegu, KR
- 이 사이트: 공부한 것과 만든 것을 적어 두는 노트. 섹션 안내(철학, 컴퓨터공학, 프로젝트, 기록=동아리·대외활동·자격증·어학·공부법·일기)와 라운지 링크.
- 연락: wherry03@knu.ac.kr (이전 홈 푸터에 이미 공개돼 있던 주소)
- 프로젝트로 가는 링크(`/computer/project/`).
짧은 문단과 목록 위주, 군더더기 없는 담백한 말투.

## 작업 3. 코드 점검 (읽고 고치기)
다음 파일을 처음부터 꼼꼼히 읽고 버그·접근성·SSR 문제를 찾아 고친다: `AppShell.vue`, `HomeContent.vue`, `TileGrid.vue`, `LoungeContent.vue`, `Atmosphere.vue`, `utils/atmosphereState.js`, `sidebar/homeData.js`의 `tiles` 관련 코드.
점검 항목: SSR/하이드레이션 불일치(`window`, `localStorage`, `Math.random`을 렌더링 중에 쓰는 곳), 키보드로 칩·버튼 조작 가능 여부, `aria-pressed`/`aria-label`, 다크 모드에서 대비가 부족한 텍스트, 모바일 헤더 폭 넘침, 홈에서 `아무거나`가 필터 범위를 정확히 쓰는지, 타일이 0개일 때의 빈 상태. 고친 것은 목록으로, 고치지 않고 남긴 의심 지점은 이유와 함께 보고한다. 범위를 넘는 큰 구조 변경은 하지 말고 보고만 한다.

## 끝나면
바꾼 파일 목록, 고친 문제, 남긴 의심 지점, 확인하지 못한 것을 짧게 보고해라.
