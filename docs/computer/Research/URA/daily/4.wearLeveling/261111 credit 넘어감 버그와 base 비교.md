---
tags:
  - computer/Research
date: 2026-11-11
---
[[261109 공간 나누기와 cold GC 동작]] 이후 기록이다. 팀 공통 실험 도구를 검토해 workload만 빌려 오기로 했고, 임계값을 바꿔 실험을 돌리다 서버가 죽은 버그를 찾아 고쳤다. 그 뒤 dyn+static과 base(WL 끔)를 같은 workload 5개로 돌려 비교했다.

## 한 줄 요약

`write_credits`가 `uint32_t`라 꽉 찬 cold GC 뒤 0에서 넘어가 GC가 멈추던 버그를 고쳤고, base와 비교하니 cold가 있는 workload에서 최대 erase가 크게 줄었다(seq5 100 → 17). seq는 그 대가로 시간이 28~57% 늘었고, hotcold90은 평균 비용 없이 꼬리 지연만 약 2배가 됐다.

## 팀 공통 실험 도구

보민님 쪽에서 만든 `wl_experiment_script.sh`, `fio_results.py`, `analyze_my_wl.py`를 받았다 (`바탕 화면/wl_team_experiments`).

| 항목 | 팀 도구 |
|---|---|
| 순서 | rmmod → dmesg 수집 → insmod → 프리필 → 측정 → rmmod |
| 프리필 | 순차 256KiB, 논리 용량 90% (바이트로 계산, 256KiB 정렬) |
| workload | `seq_hot20`, `rand_uniform90`, `rand_hotcold90` (`zoned:80/20:20/80`) |
| 쓰기량, 반복 | 각 10GiB, seed 1234/1235/1236 |
| 내부 통계 | rmmod 때 커널 로그(`CONV_METRICS`, `CONV_WEAR` 8192줄)로 수집 |

우리는 line별 erase를 rmmod 전에 debugfs CSV로 받는 구조라 이 도구를 그대로 쓰지 않고, **workload 세 개와 쓰기량만 빌려 오고 실행과 측정은 우리 방식**으로 하기로 했다.

- GC 복사 page는 따로 세지 않는다. erase 합계로 계산한다: `복사 page ≈ 64 × (erase 합계 + 8190) − host 쓰기 page`.
- GC 횟수 = erase 합계다. GC 한 번에 line(= block) 하나를 지우고, 모듈을 올릴 때 erase가 0에서 시작하기 때문이다.
- 랜덤 workload는 `norandommap=1`이라 **복원 추출**이다. 보민님 도구도 같다.

## 바뀐 설정

10GiB 안에서 static이 돌게 하려고 임계값을 낮췄다. 실제 SSD의 P/E 한계(수천 회)에 비하면 짧은 실험이라, 장기 동작을 압축해서 보는 것으로 설명한다.

| 매크로 | 전 | 후 | 이유 |
|---|---|---|---|
| `WL_THRESHOLD` | 16 | **8** | seq20에서 10GiB 안에 cold GC가 시작되도록 |
| `WL_LEVEL_WIDTH` | 4 | **2** | 구간 폭이 4면 실제 기준이 8~11로 작동. 2면 8~9 |
| `WL_DYNAMIC` | 없음 | **추가** | 0이면 free 리스트를 원본처럼 FIFO로 (baseline용) |

`WL_NR_LEVELS`는 64 그대로라 MLQ가 구분하는 차이는 2 × 64 = 128이다.

## 실행 도구

`MECCA/4.wearleveling/fio`에 만들었다.

| 파일 | 하는 일 |
|---|---|
| `fio_precond.sh` | 프리필 (순차 256k, 90%) |
| `fio_seq90.sh`, `fio_seq5.sh` | 확인용: cold 없음 / cold 약 85% |
| `fio_seq20.sh`, `fio_rand90.sh`, `fio_hotcold90.sh` | 팀 workload와 같은 패턴 |
| `run_case.sh` | case 하나: insmod → 프리필 → `erase_pre.csv` → 측정 → `erase_post.csv` → rmmod → `kernel.log` |
| `run_all.sh` | 여러 case를 이어서. sudo 인증 유지 |

- CSV가 8193줄이 아니면 rmmod 하지 않고 멈춘다.
- 결과는 case마다 `results/<workload>_<날짜시간>/`에 `erase_pre.csv`, `erase_post.csv`, `precond.json`, `wl_*.json`, `kernel.log`, `run.log`로 남는다.
- `RESULT_DIR=경로 sh run_all.sh`로 결과 폴더를 바꿀 수 있다.
- 서버에서는 `tmux` 안에서 돌린다. 접속이 끊겨도 계속 돈다.

## 버그: 서버가 죽음

seq5를 돌리던 중 측정 시작 약 20~30초 뒤 fio에 I/O 에러가 나고 커널 오류가 났다.

```
RIP: 0010:advance_write_pointer+0x1a3/0x280 [nvmev]
CR2: 0000000000000000
note: nvmev_dispatche[54055] exited with irqs disabled
nvme nvme1: Disabling device after reset failure: -19
```

- `advance_write_pointer()`가 `get_next_free_line()`이 돌려준 NULL을 읽다가 죽었다. **free 리스트가 비었다.**
- NVMeVirt 처리 스레드가 죽어서 호스트 nvme 드라이버가 장치를 껐고, 서버를 재부팅해야 했다.

### 원인 찾기

| 확인 | 결과 |
|---|---|
| 서버 코드가 로컬과 다른가 | 아님. md5가 같음 |
| 실험용 메모리 예약 (`/proc/cmdline`) | `memmap=256G$128Gi`. 128G~384G 예약이라 우리 영역(128G~130G)을 덮음 |
| 커널 코드를 그대로 옮긴 Python 모델 | 첫 실행을 erase 합계까지 똑같이 재현했지만, seq5는 죽지 않음 |
| 모델에 `uint32_t` 넘어감을 넣음 | **서버와 같은 시점(약 1.28G)에 free 0으로 죽음** |

### 원인

```c
struct write_flow_control {
	uint32_t write_credits;      // 음수가 없음
	uint32_t credits_to_refill;
};
```

| 순서 | 일 | `write_credits` |
|---|---|---|
| 1 | 꽉 찬 cold line(ipc 0)을 GC → credit을 0만 채움 | 0 |
| 2 | 다음 쓰기에서 1 감소 | **4294967295** |
| 3 | `write_credits <= 0`이 거짓 → GC를 안 함 | 약 42억 |
| 4 | 사용자 쓰기가 free line을 다 씀 → NULL | |

원본은 victim이 항상 힙에서 나와 `ipc ≥ 1`이라 credit이 0 밑으로 갈 일이 없었다. 꽉 찬 line을 victim으로 뽑는 건 우리 static이 처음이라 숨어 있던 문제가 드러났다. 261108에서 지운 `if (victim_line->ipc > 0)`이 우연히 이 넘어감을 막고 있었다.

### 수정

`write_credits`를 `int32_t`로 바꾸는 방법도 있지만, "0 밑으로 내려가야 GC가 돈다"는 동작에 기대는 게 불안해서 **cold GC 바로 뒤에 평소 GC를 같이 하는 방식**으로 고쳤다. `uint32_t`는 그대로 둔다.

```c
static void foreground_gc(struct conv_ftl *conv_ftl)
{
	if (should_gc_high(conv_ftl)) {
		do_gc(conv_ftl, true);

		/* WL Modded: a cold victim frees little or no space, reclaim one more line now */
		if (conv_ftl->lm.wl_cold_picked)
			do_gc(conv_ftl, true);

		/* WL Modded: never refill 0, write_credits is unsigned and would wrap */
		if (conv_ftl->wfc.credits_to_refill == 0)
			conv_ftl->wfc.credits_to_refill = 1;
	}
}
```

- 마지막 GC가 늘 평소 GC라 credit이 그 victim의 `ipc`(1 이상)로 채워진다.
- cold GC가 없으면 원본과 완전히 같다.
- `do_gc()`의 credit 줄은 원본(`credits_to_refill = victim_line->ipc;`)으로 둔다.

고친 코드로 seq5를 다시 돌려 `min=6 max=17 total=60072`를 얻었고, 모델 예측과 정확히 같았다.

## 실험 결과

모두 프리필 90% 뒤 측정 10G, seed 1234. 결과는 `MECCA/4.wearleveling/2. 실험결과/`에 있다.

| 빌드 | `WL_DYNAMIC` | `WL_THRESHOLD` | 폴더 |
|---|---|---|---|
| base (원본 동작) | 0 | 100000 | `base/` |
| dyn (static만 끔) | 1 | 100000 | 아직 안 돌림 |
| dyn+static | 1 | 8 | `dynstatic_T8/` |

| workload | `rw` | 범위 | 분포 | cold 데이터 |
|---|---|---|---|---|
| seq90 | write | 90% | — | 없음 |
| seq5 | write | 5% | — | 약 6500 line |
| seq20 | write | 20% | — | 약 5360 line |
| rand90 | randwrite | 90% | 균등 | 없음 |
| hotcold90 | randwrite | 90% | `zoned:80/20:20/80` | 덜 갱신되는 영역 (20% 확률로 갱신) |

### 마모 분포

![line별 erase cnt 분포](../assets/wl_result_erase_hist.png)

| workload  | 빌드         | min    | max     | 차이     | 표준편차     | erase 0 line (그중 꽉 찬 cold) |     |
| --------- | ---------- | ------ | ------- | ------ | -------- | -------------------------- | --- |
| seq90     | base       | 0      | 6       | 6      | 2.13     | 1290 (0)                   |     |
|           | dyn+static | 0      | 6       | 6      | 2.13     | 1290 (0)                   |     |
| seq5      | base       | 0      | **100** | 100    | 21.45    | 7795 (6504)                |     |
|           | dyn+static | **6**  | **17**  | **11** | **2.27** | **0**                      |     |
| seq20     | base       | 0      | 26      | 26     | 10.04    | 6647 (5356)                |     |
|           | dyn+static | **3**  | **11**  | **8**  | **3.14** | **0**                      |     |
| rand90    | base       | 12     | 20      | 8      | 0.97     | 0                          |     |
|           | dyn+static | 12     | 19      | 7      | 0.96     | 0                          |     |
| hotcold90 | base       | 3      | 34      | 31     | 4.62     | 0                          |     |
|           | dyn+static | **14** | **24**  | **10** | **1.20** | 0                          |     |

### 비용

![비용|563](../assets/wl_result_cost.png)

| workload | GC(= erase) 합계 | 복사 page | 쓰기 증폭 | 측정 시간 | p99 | p99.9 |
|---|---|---|---|---|---|---|
| seq90 | 39660 → 같음 | 거의 0 | 1.00 | 212초, 같음 | 3.5ms | 3.5ms |
| seq5 | 39660 → 60072 (**+51.5%**) | 0 → 131만 | 1.00 → 1.50 | 212 → 333초 (**+57%**) | 3.5 → 6.9ms | 3.6 → 9.5ms |
| seq20 | 39660 → 49595 (**+25.1%**) | 0 → 64만 | 1.00 → 1.24 | 212 → 271초 (**+28%**) | 3.5ms, 같음 | 3.6 → 9.4ms |
| rand90 | 126769 → 같음 | 558만 | 3.13 | 739초, 같음 | 5.4ms | 5.5ms |
| hotcold90 | 132956 → 132559 (−0.3%) | 597만 → 595만 | 3.28 → 3.27 | 775 → 772초 | 5.4 → **10.3ms** | 5.5 → **10.8ms** |

### cold GC 횟수

따로 세지 않았지만 seq는 계산할 수 있다. seq의 평소 GC 수는 범위와 상관없이 같아서(39660), 늘어난 GC가 곧 꽉 찬 cold GC다.

| workload | 꽉 찬 cold GC | 확인 |
|---|---|---|
| seq5 | 20412번 | 복사 page 1306560 = 20412 × 64 |
| seq20 | 9935번 | 복사 page 636032 ≈ 9935 × 64 |
| hotcold90 | 알 수 없음 | GC 합계가 거의 같아서 빼기로는 안 나옴 |

## 해석

**1. cold가 없으면 static은 아무것도 안 한다 (seq90, rand90).** 차이가 임계값 8을 안 넘어서 cold GC가 0번이고, 결과가 base와 같다. rand90의 max 20 → 19는 dynamic(free line 정렬)의 작은 효과로 보인다.

**2. base는 생각보다 훨씬 한쪽으로 쏠린다.** seq5 base에서 한 번이라도 지워진 line은 **397개뿐**이고, 그 line들이 평균 약 100번씩 지워졌다(seq20은 1545개, 평균 25.7). 261109에서 "돌아가는 line은 hot + 빈 line + OP ≈ 1680개"로 계산했는데, 실제로는 그보다 훨씬 적은 line만 돌았다.

victim 힙(nvmevirt `pqueue`)은 vpc가 같은 line끼리 순서를 바꾸지 않는다. pop 하면 마지막 원소가 맨 위로 올라와 그대로 머물러서, vpc 0인 line이 여러 개면 **가장 나중에 들어온 것부터** 꺼내진다. 그래서 오래된 빈 line은 계속 깔려 있고(seq90에서 erase 0, vpc 0인 line 1290개), 최근에 쓰인 몇 개 line만 반복해서 지워진다. 이 때문에 261109의 cold GC 시작 시점 계산(`T × H × 256KB`)도 실제보다 늦게 나온다. 모델에서 seq5의 cold GC는 6.6G가 아니라 약 1.1G에 시작했다.

**3. 꽉 찬 cold가 많으면 효과도 크고 비용도 크다 (seq5, seq20).** max를 1/6~1/2로, erase 0 line을 0개로 줄였다. 대신 꽉 찬 line을 통째로 복사해서 GC가 25~51% 늘고 시간이 28~57% 늘었다. p99.9의 약 9.5ms는 cold GC(복사 약 1.8ms + erase) 뒤 평소 GC(erase)가 이어진 흔적이다. erase 한 번이면 약 3.5ms다.

**4. hotcold90이 가장 좋은 결과다.** 차이 31 → 10, 표준편차 4.62 → 1.20, min 3 → 14인데 GC, 복사, 시간은 거의 그대로다. 덜 갱신되는 영역도 20% 확률로 쓰여 cold 후보에 invalid가 섞여 있었고, vpc가 작은 후보를 고르는 규칙 때문에 cold GC가 평소 GC 역할을 같이 했다. 비용은 꼬리 지연에만 나타났다. p99가 5.4 → 10.3ms로 약 2배다.

___
### 텅텅 설명집
왜 hot cold에서 유사한 GC cnt가 측정되는가??
-> cold line끼리 모이기 때문에 일반 GC의 효율이 올라가기 때문에..

hotcold90에서 사용자 쓰기 line 하나에는 자주 바뀌는 데이터(80%)와 가끔 바뀌는 데이터(20%)가 섞여 들어감.

```
사용자 line (처음):  [H H C H H H C H ...]   
시간이 지나면:       [x x C x x x C x ...]
Hot data는 다시 쓰여서 invalid로 변환
```

이 line이 GC victim이 되면, 살아남은 page는 대부분 C예요. 그 C들이 `gc_wp`로 옮겨져서 GC용 line에 모여요.

```
GC용 line:  [C C C C C C C C ...]   ← 결국 cold data끼리 모이게 됨
```

baseline에서도 평소 GC로 일어남. 대신 static wearleveling으로 인해 더욱 잘 나타남.

___

**5. 정정.** 261109에서 hotcold90이 rand90보다 복사가 6.6% 많은 걸 static 탓으로 봤지만, base hotcold90도 쓰기 증폭이 3.28로 같다. 그 차이는 분포 차이였다.

| 상황 | static 효과 | static 비용 |
|---|---|---|
| cold 없음 | 없음 | 없음 |
| 꽉 찬 cold가 많음 (seq5, seq20) | 매우 큼 | 큼 (GC·시간 +25~57%, p99.9 약 2.6배) |
| 덜 갱신되는 영역 (hotcold90) | 큼 | 평균 거의 0, p99 약 2배 |

## 아직 못 나눈 것

base와 dyn+static의 차이에는 dynamic과 static이 섞여 있다. seq는 line이 순서대로 돌아 dynamic 몫이 거의 없을 것이라 차이 대부분이 static이다. hotcold90에서 dynamic이 얼마나 기여했는지는 dyn 빌드(`WL_DYNAMIC 1`, `WL_THRESHOLD 100000`)를 돌려야 나눌 수 있다.

## 진행 상황

| 단계 | 상태 |
|---|---|
| credit 넘어감 버그 수정 (방법 1) | 완료, 서버 반영 |
| `WL_DYNAMIC` 스위치 | 완료, 서버 반영 |
| dyn+static (T=8) 5개 | 완료 |
| base 5개 | 완료 |
| dyn 5개 | 안 함 |
| 서버 `conv_ftl.h`를 `WL_DYNAMIC 1`, `WL_THRESHOLD 8`로 되돌리기 | 확인 필요 |
| 로컬 `구현`에 `WL_DYNAMIC` 반영 | 안 함 (서버가 최신) |
| 261109의 시작 시점 계산 고치기 | 안 함 (힙 순서 때문에 실제보다 늦게 나옴) |
| cold GC 카운터 (hotcold90용) | 안 함 |
| 보민님 결과와 비교 | 결과 받기 전 |
