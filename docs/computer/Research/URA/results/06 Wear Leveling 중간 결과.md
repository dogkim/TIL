---
tags:
  - computer/Research
date: 2026-11-13
---
# Wear Leveling

구현 과정 및 시행착오 
`daily/4.wearLeveling`
[[261106 wear leveling 구현 계획 완성본]]
[[261108 첫 실행과 credit 문제]]
[[261109 공간 나누기와 cold GC 동작]]
[[261111 credit 넘어감 버그와 base 비교]]

___

**간단 용어 정리**
**cold GC** : (GC마다 체크)
가장 많이 지워진 block과 가장 덜 지워진 block의 erase cnt 차이가 임계값(8)을 넘으면, 덜 지워진 block을 GC victim으로 강제로 골라 그 안의 valid 데이터(대부분 오래 안 바뀐 cold 데이터)를 다른 block으로 옮기고 지우는 동작.

## 구현

| 항목                      | 내용                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------ |
| 환경                      | NVMeVirt `conv_ftl`, 1ch × 1LUN, `memmap_size=2G`, line 8192개 × 256KB(page 64개), OP 7%                 |
| Dynamic<br>wearleveling | free line을 erase cnt 순으로 관리. 사용자 쓰기는 가장 덜 닳은 line, GC 복사는 가장 많이 닳은 line에 쓴다                            |
| Static<br>wearleveling  | erase cnt 차이가 임계값(8)을 넘으면 MLQ로 오래 안 지워진 line을 찾아 GC victim으로 강제 선택한다. cold GC 직후 일반 GC를 이어서 해 공간을 되찾는다 |

### 원본 대비 바뀐 선택

| 원본 대비 바뀐 선택         | base (원본) | 구현                       |
| ------------------- | --------- | ------------------------ |
| write시 free line 선택 | FIFO      | erase cnt 최소             |
| GC 복사 목적지           | FIFO      | erase cnt 최대             |
| GC victim           | Greedy    | Greedy <br>+ 조건부 cold GC |

GC가 옮기는 valid 데이터는 오래 살아남은 cold 데이터일 가능성이 높아서, 많이 닳은 line(erase cnt 최대)에 담아 한동안 쉬게 한다. 이 규칙은 일반 GC와 cold GC 모두에 적용된다.

<div style="page-break-after: always;"></div>

### 자료구조

| 자료구조                | 들어 있는 line                      | 정렬 기준              | 쓰는 곳                                              |
| ------------------- | ------------------------------- | ------------------ | ------------------------------------------------- |
| free 리스트            | 빈 line                          | erase cnt 오름차순     | write는 맨 앞(erase 최소)<br>GC 복사는 맨 뒤(erase 최대)      |
| victim 힙 <br>(이진 힙) | closed line 중 <br>invalid가 있는 것 | vpc 오름차순           | 일반 GC (vpc 최소)                                    |
| MLQ <br>(64칸으로 구별)  | closed line 전부                  | erase cnt 구간 (폭 2) | cold GC<br>(가장 낮은 구간 앞 8개만 순회 후 <br>vpc 최소인 값 선택) |

closed line은 victim 힙과 MLQ에 동시에 들어 있고, 한쪽에서 뽑히면 다른 쪽에서도 바로 빠진다(힙은 `pos`, MLQ는 `list_del_init()`로 바로 제거).

### 구조 비교 (원본 vs 구현)

![[wl_struct_compare.png|720]]

<div style="page-break-after: always;"></div>

**write 경로**

| 단계                    | 원본                                             | 구현                                        |
| --------------------- | ---------------------------------------------- | ----------------------------------------- |
| 1. page 쓰기            | 지금 쓰는 line에 page를 채움. 덮어쓰기면 예전 page는 invalid   | 같음                                        |
| 2. line을 다 씀 (closed) | victim 힙(invalid 있음) 또는 full 리스트(전부 valid)에 넣음 | 같음 + **MLQ에도 넣음** (static 준비)             |
| 3. 새 line 받기          | free 리스트 맨 앞 (먼저 비워진 line, FIFO)               | free 리스트 맨 앞 = **erase cnt 최소** (dynamic) |

**GC 경로** (free line이 2개 이하로 떨어지면, 사용자 쓰기 일정량마다 한 번씩)

| 단계               | 원본                                        | 구현                                                                                                               |
| ---------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 1. victim 고르기    | victim 힙에서 vpc 최소 (Greedy)                | erase cnt 차이(최대 − 최소) > 8이면 MLQ 가장 낮은 구간 앞 8개 중 vpc 최소 (cold GC).<br>아니면 Greedy. 직전 GC가 cold GC면 Greedy (static) |
| 2. valid page 복사 | GC용 line에 복사. 새 line은 free 리스트 맨 앞 (FIFO) | 새 line은 free 리스트 맨 뒤 = **erase cnt 최대** (dynamic)                                                                |
| 3. victim 지우기    | erase cnt +1, free 리스트 맨 뒤로               | erase cnt +1, **erase cnt 순서 자리로**                                                                               |
| 4. 공간 되찾기        | 없음                                        | cold GC였으면 **바로 일반 GC를 한 번 더** (cold victim은 valid가 많아 공간이 거의 안 생김. 전부 valid면 0)                                 |

___

<div style="page-break-after: always;"></div>

## 실험 설정

| 항목  | 값                                                                                             |
| --- | --------------------------------------------------------------------------------------------- |
| 프리필 | 순차 쓰기, `bs=256k`, 논리 용량 90%                                                                   |
| 측정  | `bs=4k`, QD1, `libaio`, `direct=1`, 측정 쓰기량 10GiB, seed 1234, `norandommap=1` (복원 추출)          |
| 비교  | base (`WL_DYNAMIC 0`, `WL_THRESHOLD 100000`) vs dyn+static (`WL_DYNAMIC 1`, `WL_THRESHOLD 8`) |
| 측정값 | rmmod 전 line별 erase cnt(debugfs CSV), fio JSON                                                |

| workload  | `rw`      | 범위  | 분포                  | cold 데이터                |
| --------- | --------- | --- | ------------------- | ----------------------- |
| seq90     | write     | 90% | —                   | 없음                      |
| seq5      | write     | 5%  | —                   | 약 6500 line (한 번도 안 바뀜) |
| seq20     | write     | 20% | —                   | 약 5360 line (한 번도 안 바뀜) |
| rand90    | randwrite | 90% | 균등                  | 없음                      |
| hotcold90 | randwrite | 90% | `zoned:80/20:20/80` | 덜 바뀌는 영역 (20% 확률로 갱신)   |

seq20, rand90, hotcold90 패턴은 팀 공통 workload와 동일

___

<div style="page-break-after: always;"></div>

## 결과

### 마모 분포

![[wl_result_erase_hist.png|640]]

| workload | base min / max | dyn+static min / max | erase 0 line | 표준편차 |
|---|---|---|---|---|
| seq90 | 0 / 6 | 0 / 6 | 1290 → 1290 | 2.13 → 2.13 |
| seq5 | 0 / **100** | **6 / 17** | **7795 → 0** | 21.45 → 2.27 |
| seq20 | 0 / 26 | **3 / 11** | **6647 → 0** | 10.04 → 3.14 |
| rand90 | 12 / 20 | 12 / 19 | 0 → 0 | 0.97 → 0.96 |
| hotcold90 | 3 / 34 | **14 / 24** | 0 → 0 | 4.62 → 1.20 |

<div style="page-break-after: always;"></div>

### 비용

![[wl_result_cost.png|640]]

| workload | erase cnt 합계 (= GC 횟수) | 측정 시간 | p99.9 완료 지연 |
|---|---|---|---|
| seq90 | 39,660 → 39,660 | 212 → 212 sec | 3.6 → 3.5 ms |
| seq5 | 39,660 → 60,072 (**+51%**) | 212 → 333 sec (**+57%**) | 3.6 → **9.5 ms** |
| seq20 | 39,660 → 49,595 (**+25%**) | 212 → 271 sec (**+28%**) | 3.6 → **9.4 ms** |
| rand90 | 126,769 → 126,769 | 739 → 739 sec | 5.5 → 5.5 ms |
| hotcold90 | 132,956 → 132,559 (−0.3%) | 775 → 772 sec | 5.5 → **11 ms** |

- GC 한 번에 line 하나를 지움
	erase cnt 합계 = GC 횟수. cold GC도 포함

- p50은 모든 경우 약 19µs다. 쓰기 버퍼(1MB)가 받아 주는 동안은 GC가 보이지 않고, 버퍼가 차서 GC를 기다린 쓰기만 꼬리에 나타난다.

- 꼬리 지연은 erase 한 번이면 약 3.5ms, cold GC(꽉 찬 line 복사 약 1.8ms) 후 일반 GC가 이어지면 약 9.5ms다.

<div style="page-break-after: always;"></div>

## 해석

**1. cold 데이터가 없는 경우 차이 없음 (seq90, rand90).**
erase cnt 차이가 임계값 8을 넘지 않아 cold GC가 0번. 
seq90은 line이 쓰인 순서대로 돌아서 free line 후보의 erase cnt가 비슷한 수준으로 유지,
	-> erase 순 정렬도 FIFO와 같은 순서, 분포가 base와 동일

**2. 원본 코드의 erase cnt 쏠림 확인**
seq5 base에서 한 번이라도 지워진 line은 8192개 중 **397개**뿐이고, 각각 약 100번씩 지워짐. GC가 약 4만 번 일어났지만 소수의 line만 서로 돌아가며 사용됨.

**원인** (개인 추측)
victim 힙(nvmevirt `pqueue`)이 vpc가 같은 line끼리는 자리를 바꾸지 않는다는 점 +
같은 vpc 사이에서는 가장 최근에 들어온 line부터 꺼낸다는 점

1. seq에서는 line이 쓰인 뒤 한 바퀴(범위를 다 쓸 때까지) 동안 valid로 남았다가, 통째로 invalid(vpc 0)가 되어 힙 맨 위에 들어감
2. GC는 힙 맨 위, 즉 방금 invalid가 된 line을 꺼내 지움.
	지운 line은 곧 다시 쓰이고, 한 바퀴 뒤 다시 맨 위로 올라옴
3. 그래서 한 바퀴 분량의 line(seq5 약 383개 + free line 몇 개 ≈ 397개)만 계속 돈다.

순환하지 않는 밖의 line은 끝까지 유지

| 순환 밖 line                   | 개수   | vpc | 왜 순환에 못 꼈나                                           | 무엇이 해결하나                                    |
| --------------------------- | ---- | --- | ---------------------------------------------------- | ------------------------------------------- |
| **vpc 0인데 못 낀 line**        | 1290 | 0   | GC 후보(힙)에는 있지만, 힙이 같은 vpc를 **최근 것부터** 꺼내서 차례가 안 옴    | 힙에서 같은 vpc를 **오래된 것부터** 고르게 하면 해결 (복사 비용 0) |
| **vpc가 높아서(64) 안 들어간 line** | 6504 | 64  | 데이터가 한 번도 안 바뀌어서 invalid가 없음. GC 후보(힙)에 **아예 못 들어감** | **static wear leveling**(cold 데이터 이동)만 해결   |

<div style="page-break-after: always;"></div>
**3. hotcold90에서 GC 횟수가 비슷한 이유.**
cold GC 한 번은 손해지만, 일반 GC의 효율이 올라가 상쇄.
hot/cold 분리는 base의 일반 GC에서도 일어나지만, static이 오래된 line을 골라 옮기면서 더 강하게 나타남

**실제 데이터**

|            | GC 횟수   | GC당 평균 복사 |
| ---------- | ------- | --------- |
| base       | 132,956 | 44.9 page |
| dyn+static | 132,559 | 44.9 page |

**python으로 돌려본 시뮬레이션 값**

|                     | GC 횟수         | GC당 평균 복사(vpc)        |
| ------------------- | ------------- | --------------------- |
| base: 일반 GC         | 133,057       | 44.9 page             |
| dyn+static: cold GC | 22,779 (17%)  | **50.1 page** (손해)    |
| dyn+static: 일반 GC   | 109,307 (83%) | **43.7 page** (효율 향상) |
| dyn+static: 전체      | 132,086       | 44.8 page             |

1. cold GC는 erase가 적은 line을 고르므로 Greedy가 고를 line보다 valid가 많다.
2. 오래된 line에 남은 valid는 대부분 cold 데이터라, `gc_wp`로 옮기면 cold 데이터끼리 GC용 line에 모인다.
3. 사용자 line에는 hot 데이터가 더 많이 남아 금방 invalid가 되고, 일반 GC victim의 valid가 줄어든다.
4. 일반 GC가 cold GC보다 약 5배 많아서 작은 이득이 손해를 거의 다 메운다.

```
사용자 line (처음):  [H H C H H H C H ...]   
시간이 지나면:       [x x C x x x C x ...]
Hot data는 다시 쓰여서 invalid로 변환

GC용 line:  [C C C C C C C C ...]   ← 결국 cold data끼리 모이게 됨
```

<div style="page-break-after: always;"></div>

## 결론

1. cold 데이터가 있으면 static wear leveling이 erase 쏠림을 크게 줄인다. 최대 erase cnt가 seq5 100 → 17, seq20 26 → 11, hotcold90 34 → 24로 줄고, 한 번도 안 지워진 line이 없어진다.
2. cold 데이터가 없으면 동작하지 않고 비용도 없다.
3. 비용은 cold 데이터의 성격에 따라 다르다. 완전히 안 바뀌면 GC와 처리 시간이 25~57% 늘고, 가끔 바뀌면 평균 비용은 거의 0이고 꼬리 지연(p99.9)만 약 2배가 된다.

## 한계와 다음 단계

| 한계                                                   | 다음 단계                                                    |
| ---------------------------------------------------- | -------------------------------------------------------- |
| base와 dyn+static 비교라 dynamic과 static 효과가 섞여 있음       | static만 끈 빌드(`WL_DYNAMIC 1`, `WL_THRESHOLD 100000`)로 분리  |
| victim 힙이 같은 vpc를 최근 것부터 꺼내(LIFO) 일반 GC가 소수 line에 쏠림 | 같은 vpc면 erase cnt가 적은 line부터 고르도록 힙 비교를 바꿔 비교 (복사량은 그대로) |
