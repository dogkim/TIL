---
tags:
  - computer/Research
date: 2026-10-30
---
랩 공지(2026-10)의 시험 이후 과제는 ① wear leveling을 **정적(static) 방식**으로 구현 → ② block-level mapping 구현 → ③ GC 특성 변화 관찰이다. 이 노트는 ①의 구현 계획이다. 배경 개념(P/E cycle, RBER, LDPC)은 [[261002 온라인 (LDPC 포함)]] 참고.

## 목표

- line별 erase 횟수 **편차(max−min, 표준편차)를 줄인다.**
- static 방식: 한 번 쓰고 안 바뀌는 **cold data가 앉은 덜 닳은 line**의 데이터를 **닳은 line으로 migration**해서, 그 덜 닳은 line이 다시 쓰이게(그래서 닳게) 만든다.
- 성공 기준: wear leveling 켜기/끄기에서 erase_cnt 편차가 줄고, 그 **비용**(migration 횟수, 추가로 복사한 page 수)이 정량화될 것.

## 용어

| 용어 | 뜻 |
|---|---|
| P/E cycle 수 = erase count | 블록을 지운 횟수. 코드에서는 `erase_cnt` |
| dynamic wear leveling | **새로 쓸 곳**을 고를 때 덜 닳은 블록부터 사용 |
| static wear leveling | **cold 데이터를 이동**시켜서 안 닳는 블록을 풀어줌 (이번 과제) |
| cold data migration | 위의 이동. 두 블록 내용을 맞바꾸는 형태면 swap |
| write amplification | migration으로 늘어나는 추가 쓰기 (비용 지표) |

MLFQ와의 대응: 낮은 우선순위 프로세스가 CPU를 못 받는 기아(starvation)를 priority boost로 푸는 것처럼, cold data가 앉은 line은 **erase 기회를 못 받는 기아 상태**이고 migration이 그걸 끌어올려주는 역할.

## 설계 결정

| 항목           | 결정                                                                           | 이유                                                                                    |
| ------------ | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| 베이스 코드       | **upstream 기본 코드**(`nvmevirt-main`), DFTL 없이                                 | 새 기능은 기본 코드에서 시작하는 게 원칙. block mapping 과제와도 같은 베이스                                    |
| 설정           | `ssd_config.h`를 GC 실험 때 설정(1ch×1LUN, erase 3.5ms, 작은 write buffer)으로         | GC 타이밍을 이전 실험과 맞춤                                                                     |
| 관리 단위        | **line**                                                                     | `do_gc()`가 victim line 하나를 모든 ch/LUN에서 **같이 erase**하므로 한 line의 block들은 항상 같은 erase 횟수 |
| erase_cnt 위치 | `struct line`에 `erase_cnt` 추가, `mark_line_free()`에서 `++`                     | 선택 키로 쓰기 편함. 기존 `blk->erase_cnt`(`mark_block_free`)와 같은 값이라 디버그 시 assert로 비교          |
| free line 선택 | 호스트 쓰기, GC 복사 모두 **최소 erase_cnt** free line                                  | 어차피 최소만 꺼냄. 최대는 migration 목적지를 고를 때만 필요                                               |
| 트리거          | **임계치** (아래)                                                                 | GC는 쓰기 경로의 `foreground_gc()`에서만 호출되고 백그라운드 경로가 없어서 idle 방식은 의미 없음                     |
| migration 방식 | cold line을 `do_gc` 루프로 비우고, 복사는 **전용 write pointer**(`WL_IO`)로 닳은 free line에 | `gc_wp`가 한 line을 채우는 중일 때 목적지를 바꾸면 line이 누수됨                                          |

### 트리거

```
Δ = (가장 닳은 free line의 erase_cnt) − (가장 덜 닳은 written line의 erase_cnt)
GC N번마다 검사, Δ > T 이고 쿨다운이 끝났으면 migration 1회
```

- 전체 `max − min`을 그대로 쓰지 않는 이유: 덜 닳은 **free** line은 호스트 쓰기가 곧 가져다 쓰고(dynamic이 해결), 가장 닳은 line이 hot 데이터가 앉은 written line이면 migration 목적지가 될 수 없다. Δ는 "cold 데이터를 지금보다 T 넘게 더 닳은 line에 올릴 수 있다"는 **실제 이득**을 뜻함.
- **쿨다운/속도 제한**: cold line이 여러 개면 migration 하나로 Δ가 안 줄어서 검사마다 연속 발동할 수 있음. 총 이동 횟수는 쓰기 횟수가 아니라 **cold line 수**에 비례하고, 한 번 옮긴 데이터는 다시 후보가 되지 않음.
- 파라미터: T, N(검사 주기), 쿨다운. T는 baseline 격차를 본 뒤 정함.
- migration 1회의 비용: cold line 하나 복사(최대 `pgs_per_line` page) + erase 1회.

## 구현 단계

upstream `conv_ftl.c` 기준 위치: `get_next_free_line`(196), `__get_wp`(212), `prepare_write_pointer`(224), `advance_write_pointer`(243), `select_victim_line`(673), `mark_line_free`(770), `do_gc`(781), `foreground_gc`(843).

**0. 준비**: 매크로 `ENABLE_WL`, `WL_THRESHOLD`(T), `WL_CHECK_INTERVAL`(N), `WL_COOLDOWN`. 설정은 위 표대로.

**1. erase_cnt와 관측 (먼저)**
- `struct line`에 `erase_cnt` 추가, `mark_line_free()`에서 `++`
- `remove_lines()`에서 line별 min/max/평균/표준편차와 분포 출력
- GC N번마다 `GC 횟수, max, min` 한 줄 로그 (시간에 따른 격차 변화를 그래프로)
- **이 단계만으로 wear leveling을 끈 baseline의 격차가 보이고, T를 정할 수 있다.**

**2. free line 선택을 erase_cnt 기준으로**
- `get_next_free_line(conv_ftl, io_type)`가 최소 erase_cnt free line을 고름. 처음엔 `free_line_list` 선형 탐색(line 8192개, 할당은 line당 한 번이라 충분)
- 호출부 `prepare_write_pointer`, `advance_write_pointer`가 이미 `io_type`을 알고 있어서 인자만 전달

**3. migration 전용 write pointer**
- `ssd.h`의 enum(`USER_IO=0`, `GC_IO=1`)에 `WL_IO` 추가, `conv_ftl`에 `wl_wp`, `__get_wp()`에 분기
- `WL_IO`일 때 `get_next_free_line`은 **최대 erase_cnt** free line을 고름. wl_wp는 첫 migration 때 만듦(미리 점유하지 않기)
- `gc_write_page`를 io_type을 받게 일반화하거나 복제. `nand_cmd.type`은 `ssd.c`가 쓰지 않으니 타이밍에는 영향 없음

**4. `wl_migrate()`**
- line에 **상태 필드**(FREE / OPEN / WRITTEN) 추가: `get_next_free_line`→OPEN, line이 가득 차면→WRITTEN, `mark_line_free`→FREE
- cold 후보 = WRITTEN 중 최소 erase_cnt. 열린 line(`wp`, `gc_wp`, `wl_wp`의 curline)은 제외
- 큐에서 빼기: victim PQ면 `pqueue_remove`, `full_line_list`면 `list_del` + `full_line_cnt--`
- `do_gc`의 flashpg 루프를 `gc_line(line)`으로 분리해 재사용
- **함정**: `do_gc`가 `wfc.credits_to_refill`을 바꾸고 `gc_count++`를 함 → migration에서는 건드리지 않기
- 목적지가 `cold.erase_cnt + T`보다 안 닳았으면 skip

**5. 트리거 연결**: `foreground_gc()` 끝에서 위 트리거 검사 후 `wl_migrate()` 호출

## 측정과 검증

- **불변식**: `rmmod` 시 `free + written + open = tt_lines` (큐 동기화 누락 검출)
- **조건**: GC가 충분히 일어나는 세팅. GC 실험 때처럼 `memmap_size`를 작게(4G), fio `--size`를 용량의 약 88%(3G)로. 당시 5분에 GC 132,731건이었고 line 8192개라서 line당 평균 erase는 약 16회 수준(추정)
- **워크로드**: zipf 0.9 (hot/cold가 갈려야 static이 필요한 상황이 만들어짐)
- **지표**: erase_cnt의 max−min과 표준편차(켜기/끄기), migration 횟수, migration으로 복사한 page 수 ÷ 호스트 쓰기량, latency percentile
- T, N, 쿨다운을 바꿔가며 격차 감소 대 비용 곡선

## 미정 사항

- **free line 선택 자료구조**: 선형 탐색으로 시작. 후보는 priority queue(키를 `erase_cnt`와 쓴 순서의 조합으로), rbtree, MLQ. 성능은 line 8192개 규모에서 차이가 없어서 구현 단순성으로 판단. MLQ(MLFQ에서 착안)는 구간 설계가 필요해서 나중에 같은 인터페이스(`pick_lowest`, `insert`, `remove`)로 갈아끼워 비교하는 대상으로 보류. 구간은 폭 W가 spread에 맞춰 커지는 **유동적 범위** 설계(M개 고정 큐, 격차가 `M·W`를 넘으면 W를 2배로 하고 rebuild)를 생각해둠
- **cold 판별에 쓴 순서(age) 활용 여부**: GC 실험 코드의 `write_seq`(line 할당 시 번호)를 가져오면 "erase가 적고 오래된 line"을 고를 수 있음
- T, N, 쿨다운의 값

## 이후 과제

- **block-level mapping**: page → block 매핑 교체라 FTL 핵심(read/write/GC)을 거의 다 바꿔야 하고, DFTL/CMT는 필요 없어짐(별도 버전). 순수 block mapping vs hybrid(log block)를 어디까지 만들지가 교수님과 논의할 지점
- **GC 특성 변화 관찰**: page 매핑의 GC(valid page 복사)가 block 매핑에서는 **병합**(switch / partial / full)으로 바뀜. 병합 종류는 [[../../results/04 DFTL 논문 정리|04 DFTL 논문 정리]]에 정리. 지표는 병합 종류별 횟수, 복사 page 수(쓰기 증폭), erase 분포, latency percentile을 seq/random/zipf로 비교
