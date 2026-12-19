# 3차 작업 브리프 (TIL 사이트, 브랜치 home-redesign): 남은 문제 마무리

앞선 개편(`KIRO_BRIEF.md`, `KIRO_BRIEF_2.md`, `KIRO_BRIEF_PIXEL.md`)이 이미 반영돼 있다. 같은 디자인 언어(모노 UI, 점선 테두리, 섹션 색 타일, `--c-phil/rec/cs/proj` 변수, 라이트/다크)를 그대로 쓴다.
금지: `docs/` 아래 노트(.md) 수정, `config.mjs`, `markdown-plugins/*`, `.obsidian/*`, `.claude/launch.json` 수정, git 명령, 패키지 설치. 아래 세 작업 범위만 고친다.

## 작업 1. 기록 타일 글자 대비
`theme/home.css`의 `--c-rec: #5e8c45` 위 흰 글자가 WCAG AA(일반 글자 4.5:1)에 못 미친다.
- 색상(초록 계열)과 분위기는 유지하면서 흰색(#fff) 대비가 4.5:1 이상이 되도록 `--c-rec`만 조금 어둡게 바꾼다. 대비 비율을 직접 계산해서 보고한다.
- 다크 모드에서 `--c-rec`를 다르게 정의하거나 글자색으로 쓰는 곳이 있으면 그쪽 대비도 확인한다.
- `TileGrid.vue:62` 근처의 관련 주석이 더 이상 맞지 않으면 함께 고친다.

## 작업 2. 검색창 키보드 조작 (`theme/components/CommandPalette.vue`)
- `ESC` 표시(`<span class="cp-esc" @click="close">`)를 키보드로 누를 수 있는 `<button type="button">`로 바꾸고 `aria-label="검색 닫기"`를 단다. 겉모습은 지금과 같게.
- 하단에 "↑↓ 이동"이라고 적혀 있지만 실제로는 없다. 구현한다.
  - 입력창에 포커스가 있는 상태에서 ↑/↓로 결과 항목 사이 강조 이동(끝에서 순환), Enter로 강조된 항목 열기, Esc로 닫기.
  - 검색어가 바뀌면 강조는 첫 항목으로 초기화. 결과가 없으면 아무 일도 하지 않음.
  - 강조된 항목은 목록 안에서 보이도록 스크롤(`scrollIntoView({ block: 'nearest' })`).
  - 마우스 호버도 강조를 옮긴다.
  - 접근성: 결과 목록 `role="listbox"`, 각 항목 `role="option"` + `aria-selected`, 입력창에 `aria-activedescendant`와 `aria-controls`.
  - 강조 스타일은 기존 호버 스타일과 같게.
- SSR에서 깨지지 않게(`window`/`document`는 마운트 후에만).

## 작업 3. 사이드바·목록 제목에서 날짜가 사라지는 문제
`sidebar/homeData.js`의 `titleFromFilename`이 `name.replace(/^\d+[-.\s]*/, '')`라서:
- `0509_MIRO_ComputerArchitecture` → `_MIRO_ComputerArchitecture`로 보이고,
- `260720 온라인`, `260722 온라인`처럼 날짜로 시작하는 노트가 전부 `온라인`으로 보여서 구분이 안 된다.

규칙을 이렇게 바꾼다.
- 순번 접두사만 지운다: **1~3자리 숫자 + 구분자**(`.`, `-`, `_`, 공백 중 하나 이상). 예: `01. Java 소개` → `Java 소개`, `07 Block Mapping 요약` → `Block Mapping 요약`, `1.기초`(폴더) → `기초`.
- **4자리 이상 숫자로 시작하면 그대로 둔다**(날짜): `260720 온라인`, `20260816 온라인`, `0509_MIRO_ComputerArchitecture`, `261030`은 원래 이름 그대로.
- 같은 제목 생성 로직이 사이드바 외에 다른 곳(타일, 섹션 랜딩, 이전/다음, 노트 메타, 검색 인덱스, `SidebarNode.vue` 등)에 따로 있으면 찾아서 같은 함수를 쓰게 통일한다.
- 정렬 순서(숫자 기준 정렬)는 바꾸지 않는다.

## 확인
- `npm run docs:build`가 성공해야 한다(SSR 오류 없음).

## 끝나면
바꾼 파일 목록, 작업별로 한 일(작업 1은 바꾼 색과 대비 비율 포함), 남긴 의심 지점, 확인하지 못한 것을 짧게 보고해라.
