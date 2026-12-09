# 눈/벚꽃 입자 픽셀화 브리프

수정 대상은 딱 두 파일: `docs/.vitepress/theme/utils/snow.js`, `docs/.vitepress/theme/utils/cherryBlossom.js`.
다른 파일(특히 `Atmosphere.vue`, `AppShell.vue`, 노트 .md, config)은 수정 금지. git 명령 금지.

## 목표
지금은 부드러운 원/타원(그라데이션, 안티앨리어싱)이다. 사이트 로고가 픽셀 고래이므로 눈과 벚꽃도 "조금" 픽셀 느낌으로 바꾼다. 과하지 않게, 은은하게.

## 규칙
- 내보내는 함수 이름과 시그니처는 그대로 유지: `initSnowFlakes(count, width, height)`, `snowEffect(ctx, f, deltaTime, canvas)`, `initCherryPetals(count, width, height)`, `cherryEffect(ctx, f, deltaTime, canvas)`. `Atmosphere.vue`가 이 네 개를 그대로 호출한다.
- 그리기는 `ctx.fillRect`만 쓴다. 그라데이션·`arc`·`ellipse`·`rotate`·반투명 가장자리 금지. 좌표는 항상 픽셀 격자에 맞춰 반올림(`Math.round(x / P) * P`, 픽셀 한 칸 크기 `P`는 입자별 2~4px 중 정수).
- 눈(다크 모드에서 보임): 흰색. 대부분 한 칸짜리 정사각형(P×P), 큰 입자는 십자(+) 모양 5칸. 투명도는 입자마다 0.5~0.9 중 하나로 고정(그리는 중에 번지지 않게).
- 벚꽃(라이트 모드에서 보임): 연분홍. 배경이 `#fffdf7`이라 잘 보이도록 색은 `#f4a6b8`(진한 쪽)와 `#ffc9d4`(연한 쪽) 두 가지를 입자마다 섞는다. 꽃잎은 2×3칸 정도의 작은 픽셀 덩어리(모서리 한 칸 비운 모양). 회전은 연속 회전 대신 90도 단위로 뚝뚝 바뀌게(0.5~1초마다 한 번), 좌우 흔들림은 격자 단위로 움직이게.
- 낙하 속도, 흔들림, 화면 아래로 나가면 위에서 다시 나오는 동작, 입자 데이터 구조의 필드 이름은 가능한 한 그대로 둔다(필드를 추가하는 것은 괜찮음).
- 성능: 입자 하나당 `fillRect` 몇 번이면 충분하다. 매 프레임 객체를 새로 만들지 않는다.

## 끝나면
바뀐 내용을 3~5줄로 보고하고, 확인하지 못한 부분(브라우저 확인은 못 함)을 적어라.
