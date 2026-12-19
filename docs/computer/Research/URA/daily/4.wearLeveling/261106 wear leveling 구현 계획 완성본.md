---
tags:
  - computer/Research
date: 2026-11-06
---
랩 공지(2026-10)의 시험 이후 과제 ① wear leveling 구현의 최종 계획이다. 처음 계획은 [[261030 static wear leveling 구현 계획]], 배경 개념(P/E cycle, RBER, LDPC)은 [[261002 온라인 (LDPC 포함)]] 참고. 달라진 점은 아래 표에 따로 적었다.

## 한 줄 요약

평소에는 greedy GC를 그대로 쓰고, 빈 line을 고를 때 erase를 보며, 마모 차이가 임계값을 넘을 때만 cold line을 victim으로 뽑는다.

## 목표

- line별 erase 횟수 **편차(max−min, 표준편차)를 줄인다.**
- 그 **비용**(복사 page 수, WAF, latency)을 정량화한다.
- 이후 과제: ② block-level mapping 구현, ③ GC 특성 변화 관찰.

## 용어

| 용어 | 뜻 |
|---|---|
| P/E cycle 수 = erase count | 블록을 지운 횟수. 코드에서는 `erase_cnt` |
| dynamic wear leveling | **새로 쓸 곳**을 고를 때 덜 닳은 line부터 사용 |
| static wear leveling | **cold 데이터를 옮겨서** 안 닳는 line을 다시 쓰게 함 |
| write amplification | 복사로 늘어나는 추가 쓰기 (비용 지표) |

MLFQ와의 대응: 낮은 우선순위 프로세스의 기아(starvation)를 priority boost로 푸는 것처럼, cold data가 앉은 line은 **erase 기회를 못 받는 기아 상태**이고 cold victim 선택이 그걸 끌어올린다.

## 실험 환경

| 항목 | 값 |
|---|---|
| 베이스 코드 | `nvmevirt-main`의 `conv_ftl`, DFTL 없음 |
| Kbuild | `CONFIG_NVMEVIRT_SSD`만 켬 |
| `ssd_config.h` | `MECCA/1.GC/GC 공유 자료` 버전 |
| 구조 | 파티션 1, 1ch × 1LUN, plane 1 |
| erase latency, write buffer | 3.5ms, `GLOBAL_WB_SIZE` 1MB |
| OP | 7% |
| insmod | `memmap_start=128G memmap_size=4G cpus=7,8` |

`memmap_size=4G`면 line은 **8192개**, line 하나는 **블록 1개, 512KB, 128 page**이다(코드 기준 계산값).

## 전체 흐름

![wear leveling 쓰기와 GC 흐름](../assets/wl_algorithm_flow.png)

## 선택 기준

| 고르는 것 | 기준 | 분류 |
|---|---|---|
| write의 새 line | free line 중 erase 최소 | Dynamic |
| GC 복사 목적지 | free line 중 erase 최대 | Static |
| 평소 GC victim | 힙에서 vpc 최소 | 기존 greedy |
| 임계값 초과 시 GC victim | MLQ 최소 구간 앞 8개 중 vpc 최소 | Static |

### Cold 판단

```
max_erase - line->erase_cnt > WL_THRESHOLD
```

데이터가 실제로 cold인지 재지는 않고, **오래 안 지워진 line에 cold 데이터가 있다고 추정**한다. 임계값을 넘은 동안에는 cold를 연속으로 뽑지 않아서 cold와 평소 GC가 번갈아 돈다. cold line은 지워도 공간이 거의 늘지 않기 때문이다.

## line 상태와 자료구조

free는 그냥 erase 정렬이고  
닫힌 라인은 MLQ랑 이진힙

![line 상태 변화와 자료구조](../assets/wl_line_structures.png)

| line 상태 | 들어 있는 구조 | 정렬 기준 | 용도 |
|---|---|---|---|
| Free | free 리스트 | erase 순 | 다음에 쓸 line 선택 |
| 쓰는 중 | 없음 (`wp`, `gc_wp`가 가리킴) | 없음 | 쓰기 |
| 닫힘, invalid 있음 | MLQ + 이진 힙 | 구간별 / `vpc` | 평소 GC, cold 선택 |
| 닫힘, 가득 참 | MLQ + `full_line_list` | 구간별 / 없음 | cold 선택 |

- **free 리스트:** `mark_line_free()`에서 앞부터 순회해 자기보다 erase가 큰 line 앞에 넣는다. 맨 앞이 최소, 맨 뒤가 최대다.
- **MLQ:** 닫힌 line을 erase 구간별 리스트로 관리한다. 구간은 `erase_cnt / 4`, 칸은 `구간 % 64`다. 칸은 순환하고, 구간 번호는 `wl_min_level`에 순환 없이 저장한다.
- **제거:** 뽑힌 line은 양쪽 구조에서 모두 뺀다. 힙은 `line->pos`, 리스트는 `list_del_init()`이라 순회가 없다.
- **MLQ 범위:** `4 × 64 = 256`이 line 간 최대 차이보다 커야 한다. 넘으면 칸이 겹쳐 후보를 놓칠 수 있지만, 실제 `erase_cnt`로 다시 확인해서 임계값 판단은 틀리지 않는다.

## 코드 변경

### 매크로와 데이터

| 이름 | 위치 | 값, 용도 |
|---|---|---|
| `WL_LEVEL_WIDTH` | `conv_ftl.h` | 4, 구간 폭 |
| `WL_NR_LEVELS` | `conv_ftl.h` | 64, 칸 수 |
| `WL_THRESHOLD` | `conv_ftl.h` | 16 (시작값) |
| `WL_COLD_SCAN` | `conv_ftl.h` | 8, 비교할 line 수 |
| `erase_cnt`, `level_entry` | `struct line` | erase 횟수, MLQ 연결 |
| `wl_levels[]`, `wl_min_level` | `line_mgmt` | MLQ 머리, 최소 구간 |
| `max_erase`, `wl_cold_picked` | `line_mgmt` | 최대 erase, 연속 금지 표시 |

### 함수

| 함수 | 변경 |
|---|---|
| `init_lines()` | 새 필드와 MLQ 초기화 |
| `get_next_free_line()` | `io_type` 추가, GC는 맨 뒤(erase 최대) |
| `wl_level_add()` | 닫힌 line을 MLQ에 추가 (새 함수) |
| `advance_write_pointer()` | line을 다 썼을 때 `wl_level_add()` |
| `wl_pick_cold_line()` | 최소 구간에서 cold 후보 찾기 (새 함수) |
| `select_victim_line()` | cold 먼저 시도, 평소 GC는 MLQ에서도 제거 |
| `mark_line_free()` | `erase_cnt++`, `max_erase` 갱신, 정렬 삽입 |
| `do_gc()` | `ipc`가 0이면 `credits_to_refill` 유지 |
| `remove_lines()` | rmmod 때 erase 요약 출력 |

전체 line 값 읽기는 FTL과 분리해 `wl_debug.c`, `wl_debug.h`에 두었다. 수정 지점은 `WL Modded`, 측정 코드는 `WL Debug Modded`로 검색한다.

## 결과 확인

순서는 fio 끝 → `cat`으로 저장 → `rmmod`이다. `rmmod` 후에는 값이 사라진다.

```bash
sudo cat /sys/kernel/debug/nvmev_wl/erase_cnt > erase_run1.csv
```

```bash
sudo rmmod nvmev
```

```bash
sudo dmesg | grep "line erase count"
```

| 출력 | 내용 |
|---|---|
| CSV | `part,line,erase_cnt,vpc` line별 값 |
| rmmod 로그 | `lines`, `min`, `max`, `total` |

FTL 안의 매핑이 맞는지는 fio verify로 확인하기 어렵다. NVMeVirt가 데이터를 LBA 위치에 저장하는 것으로 알고 있기 때문이다(코드 미확인).

## 실험 계획

| 단계 | 내용 |
|---|---|
| 1. 비교 대상 | baseline, dynamic, dynamic + static |
| 2. 워크로드 | zipf 0.9를 기본으로, 균일 랜덤 등 추가 |
| 3. 공통 fio | `randwrite`, `bs=4k`, QD1, 전체 순차 채운 뒤 측정 |
| 4. 고정 | 같은 총 쓰기량, OP, 설정 |
| 5. 지표 | erase max, max−min, 표준편차, WAF, latency percentile |
| 6. 임계값 | 16, 32, 64, 128을 비교 |

- **WAF:** `(total × 128) / 사용자 쓰기 page 수`. line이 128 page일 때의 값이다.
- **쓰기량:** 차이가 임계값까지 벌어질 만큼 충분해야 한다. 차이는 쓰기량에 따라 커지므로 보고서에 함께 적는다.
- **임계값 근거:** fio 결과만으로는 정할 수 없다. NAND 수명(P/E cycle) 가정에서 시작해 실험의 비용으로 조정한다.
- **latency:** `WRITE_EARLY_COMPLETION`이 1이라 버퍼에 여유가 있으면 NAND 지연이 안 보인다. GC가 버퍼를 막을 때 드러나는지 p99 이상을 본다.

## 261030 계획에서 바뀐 점

| 항목 | 261030 계획 | 완성본 |
|---|---|---|
| 이동 방식 | 별도 `wl_migrate()` | GC victim 선택에 통합 |
| 복사 위치 | 전용 `wl_wp` (`WL_IO`) | 기존 `gc_wp` |
| GC 복사 목적지 | erase 최소, migration만 최대 | GC 복사 전부 erase 최대 |
| 트리거 | 닳은 free − 덜 닳은 written, N번마다 + 쿨다운 | `max_erase` − cold 후보, GC마다 + 연속 금지 |
| 후보 탐색 | written line 선형 탐색 | MLQ |
| free line 선택 | 선형 탐색 | 넣을 때 정렬 |
| line 상태 필드 | FREE/OPEN/WRITTEN | 없음, MLQ에는 닫힌 line만 |

`gc_wp`를 쓰므로 cold 데이터와 평소 GC 복사 데이터가 한 line에 섞인다. 복사량이 크게 나오면 `wl_wp` 분리를 다시 비교한다.

## 진행 상황

| 단계 | 상태 |
|---|---|
| Kbuild, `erase_cnt` | 코드 완료 |
| Dynamic (free 리스트 정렬) | 코드 완료 |
| MLQ, cold 선택 (Static) | 코드 완료 |
| 읽기 함수 (`wl_debug`) | 코드 완료 |
| `ssd_config.h` 복사 | 안 함 |
| 커널 빌드, 실제 실행 | 안 함 |
| baseline, dynamic 비교용 빌드 | 안 함 |
| static 횟수 통계 (`moved_lines`, `moved_pgs`) | 넣지 않음 |

## 미정 사항

- `WL_THRESHOLD`, `WL_COLD_SCAN`, 구간 폭과 칸 수의 최종 값
- cold 비중: 지금은 cold와 평소 GC가 1:1
- cold 판별에 쓴 순서(age)를 추가할지
- 비교 실험의 총 쓰기량

## 이후 과제

- **block-level mapping:** page → block 매핑 교체라 FTL의 read, write, GC를 거의 다 바꿔야 한다. 순수 block mapping과 hybrid(log block)를 어디까지 만들지는 교수님과 논의한다.
- **GC 특성 변화:** page 매핑의 복사가 block 매핑에서는 **병합**(switch / partial / full)으로 바뀐다. 병합 종류는 [[../../results/04 DFTL 논문 정리|04 DFTL 논문 정리]] 참고.
