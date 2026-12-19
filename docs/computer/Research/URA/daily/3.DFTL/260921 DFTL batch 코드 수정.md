---
tags:
  - computer/Research
date: 2026-09-21
---
## 요약
기존 batch 코드가 별로여서 수정했습니다.
CMT 다 돌면서 같은 page 인지 확인했었는데, 
굳이 그렇게 안하고 그룹 위치 어차피 계산되니 그룹 부분만 순회하는 걸로 변경했습니다.


## 배경

[260824 DFTL 구현](260824%20DFTL%20구현.md)에서 짠 `cmt_flush_victim`(batch update 스캔)이 "같은 그룹만 찾는다"는 로직 자체는 맞았지만, 그걸 찾는 방법이 **CMT 전체(`list_for_each_entry`)를 매번 순회**하는 방식이라 O(CMT 크기)짜리 비효율이 있었음. eviction마다 최대 16384개를 순회하는 게 `spin_lock`을 잡은 채로 실행되다 보니, 실제 tail latency에 그 비용이 그대로 찍혔음. 이번에 배열 인덱스 기반 그룹 슬라이스 순회(O(GROUP_SIZE))로 바꾸고 그 전후/on-off를 비교함.

## 수정 코드 (Before / After)

**Before** — `cmt_flush_victim` 안에서 CMT 전체를 리스트로 순회, `#if ENABLE_SLRU` 분기마다 따로 처리:

```c
#if ENABLE_BATCH
	struct cmt_entry *iter;
	uint64_t victim_vpn = (victim - conv_ftl->maptbl) / GROUP_SIZE;

	#if ENABLE_SLRU
		list_for_each_entry(iter, &conv_ftl->probationary_head, link) {
			if (iter->dirty_bit && ((iter - conv_ftl->maptbl) / GROUP_SIZE == victim_vpn)) {
				iter->dirty_bit = false;
				conv_ftl->cmt_batch_flush_count++;
			}
		}
		list_for_each_entry(iter, &conv_ftl->protected_head, link) {
			if (iter->dirty_bit && ((iter - conv_ftl->maptbl) / GROUP_SIZE == victim_vpn)) {
				iter->dirty_bit = false;
				conv_ftl->cmt_batch_flush_count++;
			}
		}
	#else
		list_for_each_entry(iter, &conv_ftl->cmt_lru_head, link) {
			if (iter->dirty_bit && ((iter - conv_ftl->maptbl) / GROUP_SIZE == victim_vpn)) {
				iter->dirty_bit = false;
				conv_ftl->cmt_batch_flush_count++;
			}
		}
	#endif
#endif
```

**After** — 어느 그룹의 LPN들인지는 계산으로 이미 알고 있으니, `maptbl` 배열에서 그 범위만 직접 순회 (SLRU 여부와 무관, 분기 자체가 없어짐):

```c
#if ENABLE_BATCH
	struct cmt_entry *iter;
	uint64_t victim_vpn = (victim - conv_ftl->maptbl) / GROUP_SIZE;
	uint64_t group_start = victim_vpn * GROUP_SIZE;
	uint64_t group_end = group_start + GROUP_SIZE;

	for (uint64_t i = group_start; i < group_end; i++) {
		iter = &conv_ftl->maptbl[i];
		if (iter->is_cache && iter->dirty_bit) {
			iter->dirty_bit = false;
			conv_ftl->cmt_batch_flush_count++;
		}
	}
#endif
```

핵심 변화: **순회 범위가 CMT 전체(최대 16384개) → 정확히 GROUP_SIZE개(1024개)로 고정.** 어떤 entry가 flush 대상인지(같은 그룹 && 캐시에 있음 && dirty) 판정 로직 자체는 동일 — "무엇을 하는가"는 그대로, "어떻게 찾는가"만 바뀜.

---

## 요약 1 — batch 수정 전후 비교 (둘 다 BATCH=1, SLRU=0)

조건: SIZE=256M, IO_SIZE=1024M, zipf:0.9

| 지표 | 1차 (수정 전) | 2차 (수정 후) | 개선 배율 |
| --- | --- | --- | --- |
| cmt_hit_count | 190071 | 190071 | - |
| cmt_miss_count | 72904 | 72904 | - |
| hit rate | 72.28% | 72.28% | - |
| cmt_batch_flush_count | 81944 | 81944 | - |
| p50 | 11712 ns | 15040 ns | 0.78배 (악화) |
| p90 | 111104 ns | 68096 ns | **1.63배** |
| p99 | 118272 ns | 79360 ns | **1.49배** |
| p99.9 | 211968 ns | 85504 ns | **2.48배** |
| p99.99 | 280576 ns | 104960 ns | **2.67배** |
| p99.999 | 1269760 ns | 224256 ns | **5.66배** |
| p99.9999 | 1646592 ns | 872448 ns | **1.89배** |

**결론**: hit/miss/hit rate/batch_flush_count는 완전히 동일 — 스캔 방식 변경이 캐시 로직 자체엔 영향 없음을 재확인. batch 스캔을 `list_for_each_entry`(O(CMT 크기)) → 배열 인덱스 그룹 슬라이스(O(GROUP_SIZE))로 바꾼 뒤 **tail latency(p90 이상)가 1.5~5.7배 개선**됨. 다만 p50은 오히려 소폭 늘었는데, 두 실행 사이 dmesg 타임스탬프가 774761→84497로 리셋된 걸 보아 재부팅 등 서버 환경 차이 영향일 가능성이 있어 추가 확인 필요.

---

## 요약 2 — 수정된 batch 기준 ON/OFF 비교 (둘 다 스캔 수정 후, SLRU=0)

조건: SIZE=256M, IO_SIZE=1024M, zipf:0.9

| 지표 | 2차 (BATCH=1) | 3차 (BATCH=0) | 차이 (batch on 기준) |
| --- | --- | --- | --- |
| cmt_hit_count | 190071 | 190071 | - |
| cmt_miss_count | 72904 | 72904 | - |
| hit rate | 72.28% | 72.28% | - |
| cmt_batch_flush_count | 81944 | 0 | - |
| p50 | 15040 ns | 15168 ns | 0.8% 개선 |
| p90 | 68096 ns | 68096 ns | 동일 |
| p99 | 79360 ns | 79360 ns | 동일 |
| p99.9 | 85504 ns | 87552 ns | 2.4% 개선 |
| p99.99 | 104960 ns | 112128 ns | 6.8% 개선 |
| p99.999 | 224256 ns | 203776 ns | 10.1% **악화** |
| p99.9999 | 872448 ns | 897024 ns | 2.8% 개선 |

**결론**: 스캔 버그를 고치고 나니 batch on/off 차이는 대부분 구간에서 미미함 (p50~p99는 사실상 동일). p99.9~p99.9999에서는 batch=1이 대체로 소폭 유리하지만, p99.999 한 구간만 오히려 batch=0이 나음 — 뚜렷한 개선이라기보다는 노이즈 수준의 차이로 보임. 이 코드의 batch update는 "victim 자신의 flush 비용은 그대로 두고, 그룹 동료들의 *미래* flush 비용만 없애주는" 구조라, 그 절감 효과가 체감되려면 batch로 clean 처리된 entry가 나중에 실제로 다시 evict되어야 하는데, 이번 1회 실행에서는 그 기회가 많지 않았을 수 있음 — 여러 번 반복 실행해서 재현성을 확인할 필요가 있음.

---

## 요약 3 — batch=1 재현성 확인 (2차 vs 4차, 둘 다 동일 조건 반복)

조건: SIZE=256M, IO_SIZE=1024M, zipf:0.9, SLRU=0, BATCH=1

| percentile | 2차 | 4차 | 차이 |
| --- | --- | --- | --- |
| p1 | 13632 ns | 13888 ns | +1.9% |
| p5 | 14016 ns | 14272 ns | +1.8% |
| p10 | 14144 ns | 14528 ns | +2.7% |
| p20 | 14400 ns | 14784 ns | +2.7% |
| p30 | 14656 ns | 14912 ns | +1.7% |
| p40 | 14784 ns | 15168 ns | +2.6% |
| p50 | 15040 ns | 15424 ns | +2.6% |
| p60 | 15296 ns | 15552 ns | +1.7% |
| p70 | 15552 ns | 15808 ns | +1.6% |
| p80 | 16768 ns | 17280 ns | +3.1% |
| p90 | 68096 ns | 66048 ns | -3.0% |
| p95 | 75264 ns | 72192 ns | -4.1% |
| p99 | 79360 ns | 78336 ns | -1.3% |
| p99.9 | 85504 ns | 83456 ns | -2.4% |
| p99.99 | 104960 ns | 102912 ns | -2.0% |
| p99.999 | 224256 ns | 191488 ns | -14.6% |
| p99.9999 | 872448 ns | 1187840 ns | **+36.2%** |

**결론**: 같은 조건(batch=1)을 반복 실행했는데도 p1~p99.99 구간은 ±1~4% 수준으로 비교적 안정적인 반면, **p99.999와 p99.9999는 2차 대비 각각 -14.6%, +36.2%로 크게 요동침** — 지난번 예상대로 이 구간(샘플 2~3개)은 batch on/off 차이보다 실행 간 노이즈 자체가 훨씬 큼을 확인. 즉 요약 2에서 봤던 "p99.999에서 batch가 10% 악화"라는 관측은, batch=1을 두 번만 돌려도 이 정도(-14.6%)로 흔들리는 노이즈 범위 안에 있다는 뜻 — **p99.999 이상 구간으로 batch on/off를 비교하는 건 신뢰할 수 없다**는 게 재현 실험으로 확인됨. p99.9까지는 상대적으로 신뢰 가능.

---

1차 256M의 공간 전체를 1024M만큼 순회 zipf:0.9 (SLRU 끄고, BATCH만 켬)
[774761.972353] NVMeVirt: tt_lines: 8192
[774761.972356] NVMeVirt: full_line_cnt: 0
[774761.972358] NVMeVirt: free_line_cnt: 7934
[774761.972359] NVMeVirt: write_credits: 1024
[774761.972360] NVMeVirt: victim_line_cnt: 256

[774761.972361] NVMeVirt: cmt_max_cnt: 16384
[774761.972363] NVMeVirt: cmt_current_cnt: 16384

**72.28%**
[774761.972365] NVMeVirt: cmt_hit_count: 190071
[774761.972366] NVMeVirt: cmt_miss_count: 72904
[774761.972367] NVMeVirt: cmt_batch_flush_count: 81944

"1.000000" : 10688,
"5.000000" : 10944,
"10.000000" : 11072,
"20.000000" : 11200,
"30.000000" : 11328,
"40.000000" : 11584,
"50.000000" : 11712,
"60.000000" : 11840,
"70.000000" : 12096,
"80.000000" : 12480,
"90.000000" : 111104,
"95.000000" : 115200,
"99.000000" : 118272,
"99.900000" : 211968,
"99.990000" : 280576,
"99.999000" : 1269760,
"99.999900" : 1646592

2차 256M의 공간 전체를 1024M만큼 순회 zipf:0.9 (SLRU 끄고, BATCH만 켬)
BATCH 수정 후
[84497.508415] NVMeVirt: tt_lines: 8192
[84497.508421] NVMeVirt: full_line_cnt: 0
[84497.508425] NVMeVirt: free_line_cnt: 7934
[84497.508428] NVMeVirt: write_credits: 1024
[84497.508431] NVMeVirt: victim_line_cnt: 256

[84497.508434] NVMeVirt: cmt_max_cnt: 16384
[84497.508438] NVMeVirt: cmt_current_cnt: 16384

[84497.508442] NVMeVirt: cmt_hit_count: 190071
[84497.508445] NVMeVirt: cmt_miss_count: 72904
[84497.508448] NVMeVirt: cmt_batch_flush_count: 81944

"1.000000" : 13632,
"5.000000" : 14016,
"10.000000" : 14144,
"20.000000" : 14400,
"30.000000" : 14656,
"40.000000" : 14784,
"50.000000" : 15040,
"60.000000" : 15296,
"70.000000" : 15552,
"80.000000" : 16768,
"90.000000" : 68096,
"95.000000" : 75264,
"99.000000" : 79360,
"99.900000" : 85504,
"99.990000" : 104960,
"99.999000" : 224256,
"99.999900" : 872448

3차 256M의 공간 전체를 1024M만큼 순회 zipf:0.9 (SLRU, BATCH 모두 끔)
[84997.102869] NVMeVirt: tt_lines: 8192
[84997.102874] NVMeVirt: full_line_cnt: 0
[84997.102875] NVMeVirt: free_line_cnt: 7934
[84997.102877] NVMeVirt: write_credits: 1024
[84997.102878] NVMeVirt: victim_line_cnt: 256

[84997.102880] NVMeVirt: cmt_max_cnt: 16384
[84997.102882] NVMeVirt: cmt_current_cnt: 16384

[84997.102883] NVMeVirt: cmt_hit_count: 190071
[84997.102885] NVMeVirt: cmt_miss_count: 72904
[84997.102886] NVMeVirt: cmt_batch_flush_count: 0

"1.000000" : 13760,
"5.000000" : 14144,
"10.000000" : 14272,
"20.000000" : 14528,
"30.000000" : 14784,
"40.000000" : 14912,
"50.000000" : 15168,
"60.000000" : 15296,
"70.000000" : 15552,
"80.000000" : 16768,
"90.000000" : 68096,
"95.000000" : 75264,
"99.000000" : 79360,
"99.900000" : 87552,
"99.990000" : 112128,
"99.999000" : 203776,
"99.999900" : 897024

4차 batch on

"1.000000" : 13888,
"5.000000" : 14272,
"10.000000" : 14528,
"20.000000" : 14784,
"30.000000" : 14912,
"40.000000" : 15168,
"50.000000" : 15424,
"60.000000" : 15552,
"70.000000" : 15808,
"80.000000" : 17280,
"90.000000" : 66048,
"95.000000" : 72192,
"99.000000" : 78336,
"99.900000" : 83456,
"99.990000" : 102912,
"99.999000" : 191488,
"99.999900" : 1187840