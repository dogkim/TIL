---
tags:
  - computer/Research
date: 2026-11-02
---
# DFTL 실험 결과

## DFTL 개요

### 왜 DFTL인가

- block-level 매핑(하이브리드 FTL)은 data block과 log block의 매핑 단위가 달라서 GC 때 비싼 full merge가 너무 자주 발생한다.
- page-level 매핑은 이 문제가 없지만 매핑 테이블 전체를 SRAM에 올리기에는 너무 크다.
- DFTL은 매핑 테이블 전체를 flash(storage)에 두고, 자주 쓰는 일부만 SRAM에 캐싱한다. 캐싱이 가능한 것은 워크로드의 temporal locality 덕분이다.

### 구조: GMT, CMT, GTD

| 이름 | 위치 | 역할 |
|---|---|---|
| GMT (Global Mapping Table) | flash | 전체 LPN→PPN 매핑. Translation Block들에 저장되며, out-of-place update로 물리적 위치가 계속 바뀌어 흩어진다 |
| CMT (Cached Mapping Table) | SRAM | 자주 쓰는 매핑의 일부만 캐싱 |
| GTD (Global Translation Directory) | SRAM (원본은 flash의 고정 위치) | GMT의 translation page가 flash 어디에 있는지 기록 |

CMT와 GTD는 SRAM의 고정 공간에 있다. 이 구현에서는 GTD를 구현하지 않았다(아래 "구현" 참고).

![[dftl_overview_arch.png|640]]

### 주소 변환 (Algorithm 1)

LPN 요청이 오면 CMT를 먼저 확인한다. 있으면(hit) 바로 끝나고, 없으면(miss) GTD로 GMT에서 매핑을 가져와 CMT에 넣는다. CMT가 가득 차 있으면 먼저 LRU로 victim을 골라 내보내는데, victim이 dirty이면(CMT에 들어온 뒤 값이 바뀌어 GMT에 아직 반영되지 않았으면) GMT를 갱신해야 하고, 그러면 GMT의 위치가 바뀌므로 GTD도 같이 고친다.

![[dftl_address_translation_flow.png|560]]

### GC와 CMT 갱신 시점

SSD에는 데이터를 쓰고 있는 Current Data Block과 GMT를 쓰고 있는 Current Translation Block이 있다. GC가 시작되면 victim block을 고르고, 종류에 따라 다음과 같이 처리한다.

![[dftl_gc_flow.png|640]]

CMT가 바뀌는 때는 두 가지다.

1. write 요청으로 LPN에 할당된 PPN이 바뀔 때
2. GC가 valid page를 옮길 때 (lazy copying)

- **Lazy copying**: GC가 data page를 옮길 때 GMT는 건드리지 않고 CMT만 바꿨다가, 그 entry가 CMT에서 나갈 때 GMT를 갱신한다.
- **Batch update**: 한 translation page 안의 여러 LPN을 갱신해야 할 때 한 번에 몰아서 처리한다.

![[dftl_batch_update.png|640]]

## 목적

NVMeVirt의 `conv_ftl`에 DFTL의 CMT(Cached Mapping Table)를 구현하고 다음 네 가지를 측정한다.

1. CMT를 넣은 DFTL이 이상적인 page-level FTL(Baseline)과 비교해 이상 없이 동작하는가
2. CMT hit rate가 주소 범위와 워크로드의 쏠림(zipf θ)에 따라 어떻게 달라지는가
3. batch update(같은 GMT 번역 페이지 그룹의 dirty entry를 한 번에 clean 처리)가 실제로 효과가 있는가
4. miss의 매핑 page read 비용을 반영한 DFTL 완성본(batch와 SLRU 포함)이 Baseline 대비 read latency를 얼마나 늘리는가

## 요약

- zipf 0.9(hit rate 74%)에서 DFTL과 Baseline의 평균 latency 차이이고, p99.9까지 percentile 차이는 −0.9%~+1.4% 이내다. 다만 이 실험은 miss 때 더하는 매핑 페이지 read 시간이 0으로 설정된 상태라서, 오버헤드를 측정한 것이 아니라 dirty victim flush(write) 비용만 반영한 동작 확인으로 읽어야 한다.

- **+9.5%**: miss의 read 비용(약 30µs)을 반영한 DFTL 완성본의 randread 평균 latency가 Baseline(75.1µs)보다 7.2µs 높다(82.3µs). miss 때 붙는 약 30µs가 p80 이후 구간에 그대로 나타난다. 같은 조건의 randwrite에서는 차이가 +0.05%로, write 요청에서는 CMT 비용이 호스트 latency에 반영되지 않는다.

- hit rate는 CMT 대비 주소 범위와 접근의 쏠림으로 정해진다. CMT 64MB에 주소 범위 2G를 올렸을 때 uniform과 zipf 0.9의 hit rate이고, uniform은 `CMT ÷ 주소 범위` 공식과 정확히 맞는다.

-  batch update는 실제 GMT write를 크게 줄인다. 쏠림(θ=0, 0.5, 0.9)과 상관없이 99.4~99.5% 줄었다.


## 구현

기존 `maptbl`(`struct ppa` 배열)을 CMT 상태를 담은 `struct cmt_entry` 배열로 바꾸고, hit/miss/eviction/batch update 판정과 latency 계산을 역할별 함수로 나눴다. GTD(Global Translation Directory)는 구현하지 않았다. SRAM 접근은 flash 접근에 비해 무시할 수 있다는 DFTL 논문의 전제를 따라 실제 flash 반영 비용만 모델링했다.

```c
struct cmt_entry {
    struct ppa ppa;
    bool dirty_bit;
    bool is_cache;
    bool in_protected;   // SLRU용
    struct list_head link;
};
```

**latency 부과 규칙**

| 상황                              | 부과되는 latency                       |
| ------------------------------- | ---------------------------------- |
| Hit                             | 0                                  |
| Miss, eviction 없음               | flash_read_time                    |
| Miss, eviction 있음(victim clean) | flash_read_time                    |
| Miss, eviction 있음(victim dirty) | flash_read_time + flash_write_time |

**값을 이렇게 잡은 이유**: DFTL이 flash에 하는 일은 translation page 읽기 1회(miss)와 쓰기 1회(dirty victim flush)뿐이고, 이는 호스트 데이터 읽기·쓰기와 같은 종류의 NAND 동작이다. 그래서 시뮬레이터가 호스트 IO에 부과하는 NAND 시간표를 그대로 쓴다.

| 값                  | 설정                                        | 근거                                                                                                |
| ------------------ | ----------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `flash_read_time`  | `pg_rd_lat[CELL_TYPE_LSB]` ≈ 30.0µs       | 호스트가 flash page를 읽을 때 부과하는 NAND 시간과 같은 동작이다. <br>매핑 page가 LSB page인지 MSB page(41.8µs)인지는 정해져 있지 않아서, 둘 중 짧은 LSB 값을 사용했다 |
| `flash_write_time` | `pg_wr_lat` = `NAND_PROG_LATENCY` = 185µs | 호스트 write가 NAND에 내려갈 때와 같은 page program 시간이다                                                      |

- hit(SRAM)은 flash 접근 대비 무시할 수 있어서 0으로 둔다(DFTL 논문의 전제와 같다).
- Baseline(`ENABLE_DFTL=0`)은 매핑 조회 비용이 전부 0인 이상적인 FTL이다.  GC 비용은 그대로 들어간다.

**코드 구조**: `check_cmt_table()`은 흐름(hit, miss, victim eviction, insert)만 맡고, 각 단계는 헬퍼로 나눴다.

- `cmt_on_hit`: hit 시 순서 갱신 (LRU는 맨 앞으로 이동, SLRU는 probationary에서 protected로 승격)
- `cmt_evict_victim`: victim 선정과 eviction
- `cmt_flush_victim`: victim이 dirty면 flush하고 batch update 수행
- `cmt_insert`: 새 entry 삽입

**추가 구현**

- **Lazy copying**: GC가 valid page를 옮길 때도 `gc_write_page()`에서 `check_cmt_table()`을 일반 write와 똑같이 호출한다. CMT hit이면 flash 반영을 evict 시점까지 미룬다.
- **Batch update**: victim이 dirty일 때 같은 `GROUP_SIZE`(1024) 그룹의 다른 dirty entry도 함께 clean 처리한다. 처음에는 CMT 전체 리스트를 순회했다가 O(CMT 크기)라서 tail latency가 크게 튀었고, `maptbl`에서 해당 그룹 구간만 훑는 방식(O(GROUP_SIZE))으로 고쳤다. 아래 결과는 모두 고친 뒤의 값이다.
- **Segmented LRU**: probationary/protected 두 구역으로 나눠 재사용된 entry만 보호한다(`ENABLE_SLRU`). 결과 1~3에는 쓰지 않았고 결과 4에서 켰다.
- 모든 CMT 조작은 `spin_lock`으로 감싼다.

**튜닝 매크로** (`conv_ftl.c` 최상단)

```c
#define ENABLE_DFTL 1                // 0이면 Baseline
#define CMT_MAX_ENTRIES (16 * 1024)  // 16384 entry (64MB 커버)
#define GROUP_SIZE 1024              // batch 그룹 크기
#define ENABLE_BATCH 1               // 1이면 batch update
#define ENABLE_SLRU 0                // 1이면 Segmented LRU
```

## 실험 조건

- 환경: NVMeVirt `conv_ftl`(총 8192 line). SSD 모델·채널/LUN 구성·`memmap_size`: (기입 필요)
- fio: 4KB randwrite, libaio, `iodepth=1`, `IO_SIZE=10G`, `--norandommap=1`
- CMT 16K entry(64MB 커버), 조건마다 모듈을 새로 올려 카운터를 초기화
- 결과 1~3은 miss의 read 시간이 0인 코드로 측정했고, 결과 4는 `flash_read_time`을 `pg_rd_lat[CELL_TYPE_LSB]`(약 30.0µs)로 고친 코드로 측정했다. 결과 4의 조건은 해당 절에 따로 적었다.
- `IO_SIZE`는 처음 1G였지만 p99.9 이상의 샘플이 모자라 10G로 늘렸다(총 IO 약 262만 개)
- latency 비교(Baseline 대 DFTL, BATCH=1 대 BATCH=0)는 조건당 2회 반복해서 평균을 썼다. hit/miss와 GMT write 카운트는 fio의 `randrepeat`(기본값 true) 때문에 같은 조건에서 같은 LPN 시퀀스가 재현되어 값이 항상 같으므로 1회만 실행했다.

## 측정 유의사항

- hit/miss 카운터에 커널과 udev가 보내는 프로빙 read가 고정 831회 섞인다(모듈을 올릴 때 약 275회, fio 종료 후 약 556회). 코드의 오류나 GC와는 무관하고 IO 262만 개 대비 0.03%다.
- p99.9는 샘플이 약 2,600개, p99.99는 약 260개, p99.9999는 2~3개라 같은 조건을 반복해도 크게 달라진다(p99.9999는 최대 4.5배). 그래서 표에는 p99.9까지만 넣었다.

## 결과

### 1. 동작 확인: Baseline vs DFTL

batch와 SLRU를 끈 기본 CMT를 CMT 로직이 전혀 없는 Baseline(`ENABLE_DFTL=0`)과 비교했다. zipf 0.9, 주소 범위 256M, 2회 평균이다. zipf 0.9는 hit rate 74%로, DFTL이 겨냥하는 "재방문이 잦은 워크로드"를 대표해서 골랐다. locality가 없으면 모든 접근이 miss라 CMT가 의미를 갖지 못한다.

| latency (ns) | Baseline | DFTL | 차이 |
|---|---|---|---|
| 평균 | 22,149.9 | 22,138.0 | −0.05% |
| p1 | 13,888 | 13,888 | 0.0% |
| p5 | 14,208 | 14,144 | −0.5% |
| p10 | 14,336 | 14,336 | 0.0% |
| p20 | 14,592 | 14,592 | 0.0% |
| p30 | 14,848 | 14,720 | −0.9% |
| p40 | 15,040 | 14,912 | −0.9% |
| p50 | 15,232 | 15,168 | −0.4% |
| p60 | 15,424 | 15,360 | −0.4% |
| p70 | 15,616 | 15,552 | −0.4% |
| p80 | 16,256 | 16,416 | +1.0% |
| p90 | 68,608 | 68,096 | −0.7% |
| p95 | 73,216 | 74,240 | +1.4% |
| p99 | 78,336 | 78,336 | 0.0% |
| p99.9 | 82,944 | 82,944 | 0.0% |

![[dftl_baseline_vs_dftl.png|640]]

- p99.9까지 Baseline과의 차이가 −0.9%~+1.4% 이내다. 다만 miss의 read 시간이 0이라 오버헤드 측정으로는 쓸 수 없다(결과 4와 아래 "수정한 사항과 남은 한계" 참고).
- 일부 구간(p5~p70, p90)에서는 Baseline이 DFTL보다 최대 0.9% 느렸고 p80(+1.0%), p95(+1.4%)에서는 반대였다. DFTL이 Baseline보다 빠를 수는 없으므로 양쪽 모두 측정 오차로 보며, 원인은 특정하지 못했다.
- 같은 조건을 반복해도 평균이 0.4%(Baseline), 0.9%(DFTL) 달랐다.
- p99.99 이상은 +2.2~2.4%였지만 샘플이 260개 이하라 노이즈로 판단했다.

### 2. hit rate는 무엇으로 정해지나

CMT를 64MB로 고정하고 fio의 주소 범위만 바꿨다. 60M는 CMT에 전부 들어가는 경우이고 64M는 CMT와 같은 크기다.

| 주소 범위 | CMT의 배수 | uniform | zipf 0.9 |
|---|---|---|---|
| 60M | 0.9 | 99.41% | 99.54% |
| 64M | 1 | 99.36% | 99.36% |
| 128M | 2 | 49.81% | 85.71% |
| 256M | 4 | 24.91% | 74.00% |
| 512M | 8 | 12.45% | 64.32% |
| 1G | 16 | 6.22% | 56.31% |
| 2G | 32 | 3.13% | 49.65% |

![[dftl_size_hitrate_zipf09.png|640]]
![[dftl_size_hitrate_zipf09_linear.png|640]]

- uniform의 hit rate는 `CMT ÷ 주소 범위`와 같다. 주소 범위가 2배가 될 때마다 정확히 절반이 된다(256M에서 이론 25%, 실측 24.91%).
- zipf 0.9는 접근이 소수의 hot 주소에 몰려서 범위를 넓혀도 천천히 떨어진다. 2G에서 uniform과 약 16배 차이다.
- 모든 실행에서 hit+miss가 fio가 보낸 IO 수(2,621,440)에 측정 노이즈 831을 더한 2,622,271과 일치했다.
- CMT 크기를 바꾸는 방향의 스윕은 uniform에서는 위 표와 같은 정보다(비율 하나로 정해지므로). zipf에서는 같은 비율이어도 값이 달라질 수 있고, 이상적 상한(상위 C개 주소가 차지하는 접근 비율)을 이론으로 계산하면 비율 1/32에서 최대 3.3%p 차이가 난다. 이 값은 측정이 아니라 계산이다.

### 3. batch update의 효과

write 100%, 주소 범위 256M, SLRU 끔. `cmt_gmt_write_count`는 victim이 dirty라서 실제로 일어난 GMT write 횟수다. 같은 조건이면 값이 매번 정확히 같아서 노이즈가 없는 지표다.

| θ | BATCH=0 | BATCH=1 | 감소 |
|---|---|---|---|
| 0 (uniform) | 1,952,427 | 8,832 | −99.5% |
| 0.5 | 1,626,260 | 7,872 | −99.5% |
| 0.9 | 665,147 | 3,712 | −99.4% |

![[dftl_theta_gmt_count_bar.png|560]]

- hit/miss 수는 batch와 무관하게 같다. batch는 캐시 판정에 관여하지 않는다.
- GMT write가 θ와 무관하게 99% 넘게 줄어든다. θ가 커질수록 감소 폭이 미세하게 줄어드는데(−99.55%, −99.52%, −99.44%), batch가 clean 처리한 entry가 evict되기 전에 다시 write되어 dirty로 돌아가는 효과로 보이며 그 크기는 작다.

같은 조건의 latency(BATCH=1 대 BATCH=0, 각 2회 평균, 음수는 batch가 빠름):

| | uniform | θ=0.5 | θ=0.9 |
|---|---|---|---|
| p90 | −2.8% | +1.5% | +1.5% |
| p95 | −2.0% | +0.7% | +1.4% |
| p99 | −0.6% | +0.6% | +1.3% |

- uniform에서는 batch가 빠르고 θ가 크면 오히려 느려지는 경향으로 보이지만, batch와 무관한 p1~p80 구간도 반복마다 최대 0.9% 달라져서 1% 안팎의 차이는 노이즈와 구분되지 않는다. 방향을 단정하지 않는다.
- GMT write는 거의 사라지는데 latency에는 이득이 안 보이는 이유의 후보는 victim이 dirty일 때마다 같은 그룹의 1024 entry를 훑는 CPU 비용이다. 이득은 clean 처리한 entry가 evict될 때까지 다시 write되지 않아야 실현되는 조건부인 반면, 이 비용은 매번 내는 고정비다. 아직 분리해서 확인하지 못했다.

### 4. read 비용을 반영한 DFTL 완성본 vs Baseline

 DFTL 완성본을 Baseline과 비교했다.

- **비교**: Baseline과 DFTL 완성본(`ENABLE_BATCH=1`, `ENABLE_SLRU=1`), CMT 16K entry

- **fio**: zipf 0.9, 주소 범위 256M, `IO_SIZE=10G`(262만 IO), libaio, `iodepth=1`, `--norandommap=1`

- **순서**: 모듈을 올린 뒤 같은 세션에서 randwrite 측정, 256M 순차 write(채우기, 측정하지 않음), randread 측정. 채우기를 하는 이유는 안 쓴 LPN을 읽으면 latency가 0으로 잡히기 때문이다.
- 각 조건 1회 측정. 두 조건 모두 `gc_count`는 0이고 `free_line_cnt`는 5,566으로 같았다.

**randread (Baseline 대 DFTL 완성본)**

| latency (ns) | Baseline | DFTL | 차이 |
|---|---|---|---|
| 평균 | 75,146.0 | 82,318.2 | +9.5% |
| p1 | 68,096 | 68,096 | 0.0% |
| p10 | 69,120 | 69,120 | 0.0% |
| p30 | 69,120 | 70,144 | +1.5% |
| p50 | 71,168 | 80,384 | +12.9% |
| p60 | 80,384 | 81,408 | +1.3% |
| p70 | 81,408 | 82,432 | +1.3% |
| p80 | 81,408 | 98,816 | +21.4% |
| p90 | 82,432 | 111,104 | +34.8% |
| p95 | 82,432 | 111,104 | +34.8% |
| p99 | 84,480 | 113,152 | +33.9% |
| p99.9 | 94,720 | 119,296 | +25.9% |

![[dftl_final_randread.png|640]]

miss가 나면 그 요청의 latency가 설정한 값(`flash_read_time` = 30.0µs)만큼 오른다. 

Baseline의 읽기 latency는 LSB page를 읽을 때(약 69µs)와 MSB page를 읽을 때(약 81µs) 두 값에 몰려 있고, DFTL에서 miss가 난 요청은 각각에 약 30µs가 더해져 약 99µs와 111µs가 된다고 해석함.

| page 종류 | Baseline           | DFTL, miss      | 차이       |
| ------- | ------------------ | --------------- | -------- |
| LSB     | 약 69.1µs (p10~p30) | 약 98.8µs (p80)  | 약 29.7µs |
| MSB     | 약 81.4µs (p70~p80) | 약 111.1µs (p90) | 약 29.7µs |


- **평균은 30µs × miss 비율만큼 오른다.** 평균 차이 7.2µs를 30.0µs로 나누면 약 24%로, DFTL 로그의 miss 비율 24.6%와 가깝다(randwrite, 채우기, randread 세 단계를 합친 값). 즉 miss의 read 비용이 read 요청의 호스트 latency에 그대로 반영된다.

- p1~p40과 p60~p70의 +1.3~1.5%는 한 구간(bin) 차이이고 노이즈 수준이다. p99.99 이상은 샘플이 적어 표에서 뺐다.

**randwrite (같은 세션)**

| latency (ns) | Baseline | DFTL | 차이 |
|---|---|---|---|
| 평균 | 22,303.7 | 22,315.4 | +0.05% |
| p50 | 15,296 | 15,168 | −0.8% |
| p90 | 69,120 | 68,096 | −1.5% |
| p95 | 74,240 | 75,264 | +1.4% |
| p99 | 79,360 | 79,360 | 0.0% |
| p99.9 | 82,432 | 83,456 | +1.2% |

![[dftl_final_randwrite.png|640]]

- 평균과 percentile 모두 노이즈 범위 안이다. write 요청은 CMT 시간이 NAND 발행 시각에만 더해지고 `WRITE_EARLY_COMPLETION=1`이라 호스트 latency에 직접 반영되지 않기 때문으로 해석한다. 이는 코드를 읽고 세운 해석이며, 패널티를 키워 확인하지는 않았다.

**한계**
- read 전용 워크로드이므로 flush가 거의 일어나지 않는다. batch와 SLRU를 켰지만 그 득실은 이 결과로 판단할 수 없다.
- read와 write를 섞은 워크로드, CMT 크기 스윕, 각 조건의 반복 측정은 하지 않았다.

## 결론

DFTL은 설계대로 동작한다. hit rate와 batch update의 효과는 이론대로 나왔고, CMT miss의 비용은 읽기 요청에서 정확히 나타났다. 다만 write 요청의 효과는 이번 측정 방식으로는 확인하지 못했다(아래 "오류" 참고).

1. **hit rate는 `CMT ÷ 주소 범위`로 정해진다.**
   - uniform은 이 공식과 정확히 맞는다. 주소 범위가 2배가 될 때마다 hit rate가 절반이 된다.
   - zipf 0.9는 접근이 일부 주소에 몰려서 범위가 넓어져도 천천히 떨어진다. 256M에서 uniform은 24.9%, zipf 0.9는 74.0%다. (결과 2)

2. **batch update는 GMT write를 99.4~99.5% 줄인다.**
   - 쏠림(θ=0, 0.5, 0.9)과 상관없이 같은 폭으로 줄었다. (결과 3)

3. **miss가 나면 읽기 latency가 설정한 값(30µs)만큼 정확히 오른다.**
   - DFTL 완성본의 randread 평균이 Baseline 75.1µs에서 82.3µs로 +9.5%(+7.2µs) 늘었다.
   - 이 증가량은 miss 비율 약 24%와 맞고, 결과 2의 zipf 0.9, 256M(miss 26%)과 같은 범위다. 조건이 달라 교차 확인 수준으로만 본다. (결과 4)

**다음 단계**
1. `WRITE_EARLY_COMPLETION=0`으로 write를 재측정해서 write 경로의 miss와 flush 비용, batch의 latency 이득을 확인한다.
2. read와 write를 섞은 워크로드, CMT 크기 스윕(8K~64K)으로 hit rate를 latency로 환산한다.

## 오류

**write latency가 Baseline과 같게 나온 것은 DFTL의 효과가 없어서가 아니라 측정 방식의 문제로 보인다.**

- randwrite에서 DFTL과 Baseline의 차이가 ±1.5% 이내로 노이즈 수준이었다. (결과 1, 4)

- write 요청은 CMT 비용(miss 30µs, dirty flush 185µs)이 NAND 쓰기 시작 시각에만 더해지고, `WRITE_EARLY_COMPLETION=1`이라 호스트가 write buffer 적재 시점에 완료를 받는다. 그래서 CMT 비용이 호스트 latency에 반영되지 않는 것으로 해석했다.
- batch가 GMT write를 99% 줄여도 latency에 이득이 안 보인 것도 같은 이유일 수 있다.

- 확인 방법: `WRITE_EARLY_COMPLETION=0`으로 바꿔 write를 다시 측정한다.
