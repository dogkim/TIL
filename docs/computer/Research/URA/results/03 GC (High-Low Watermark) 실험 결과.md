---
tags:
  - computer/Research
date: 2026-09-04
---
# High/Low Watermark GC 실험

## 목적

`gc_thres_lines`(low)와 `gc_thres_lines_high`(high) 두 임계값을 분리해, GC를 "필요할 때 조금씩" 처리할지 "몰아서 한 번에" 처리할지에 따라 free line 변화와 latency 패턴이 어떻게 달라지는지 검증한다.

## 구현

```c
static void foreground_gc(struct conv_ftl *conv_ftl)
{
    if (should_gc_high(conv_ftl)) {
        while (should_gc(conv_ftl)) {          // low(gc_thres_lines) 밑으로 내려갈 때까지 반복
            if (do_gc(conv_ftl, true) != 0)    // victim 없으면 중단
                break;
        }
    }
    // low 단독으로는 GC를 실행하지 않는다
}
```

- **기존**: high에 걸려 GC가 여러 번 필요해도 `GC 발생 → 다른 작업 → GC 발생` 순서
- **변경 후**: high에 도달했을 때만 `GC 모두 처리 → 다른 작업` 순서로, high~low 사이를 한 번에 몰아서 처리
- low 단독으로 1회씩 돌리는 opportunistic GC는 제거했다. 남겨두면 free line이 low 근처에서 계속 보충되어 high까지 내려가지 않고, 몰아치는 구간 자체가 생기지 않는다(low=134에서 `gc_count`가 218 → 350으로 늘고 free_line_cnt가 134 근처에 머묾).

## 측정 방법

fio를 `--output-format=json`으로 실행해 결과의 `job_start`(에폭 ms)를 시작 시각으로 쓴다. dmesg의 커널 타임스탬프(부팅 이후 초)와는 기준이 달라서 `uptime -s`(부팅 시각)로 같은 좌표계로 환산하고, GC 로그의 발생 시점을 "`seq_gc_invoke` 시작 이후 경과 시간"으로 계산한다. `/proc/uptime`을 손으로 찍는 방식은 명령어 입력 지연 때문에 오차가 생겨서 쓰지 않는다.

## 결과

조건: high=2 고정, low=2/134/268, seq 워크로드. 2번 반복했고 수치가 완전히 같았다.

| low | free_line_cnt(최종) | write_credits | victim_line_cnt | gc_count |
|---|---|---|---|---|
| precondition 직후 | 535 | — | 0 | 0 |
| 2 | 3 | 192 | 532 | 218 |
| 134 | 51 | 192 | 484 | 266 |
| 268 | 52 | 192 | 483 | 267 |

- low=2는 기존 구조와 `gc_count` 218까지 일치해서 회귀가 없다.
- low=134와 low=268의 최종 `free_line_cnt`(51, 52)가 거의 같다. low가 달라도 최종 상태는 비슷하게 수렴한다.

### 시간축에서 본 GC 패턴

| low | GC 패턴 | 소요 시간 |
|---|---|---|
| 2 | 약 32ms 간격으로 GC가 1건씩 계속 발생, `free_line_cnt`가 전 구간에서 2로 고정 | — |
| 134 | `seq_gc_invoke` 시작 후 약 **11.98초**, **16.26초**에 정확히 두 번 burst. `free_line_cnt`가 2에서 134까지 수직으로 상승 | 약 **1.06ms** (132회 GC) |
| 268 | 약 **11.96초**에 한 번 burst. 2에서 268까지 수직으로 상승 | 약 **2.05ms** (267회 GC) |

- burst 하나는 수 ms로 매우 짧다. while 루프가 다른 작업 없이 GC만 연속으로 처리하기 때문이다.
- 처리할 line 수에 거의 비례해서 길어진다. line당 약 8μs로 두 경우가 일관된다(1.06ms÷132 ≈ 8.0μs, 2.05ms÷267 ≈ 7.7μs).
- low=134의 두 burst는 모양(기울기, 폭)이 거의 같고 간격(약 4.3초)도 일정해서, opportunistic GC 없이 워크로드의 쓰기 속도만으로 free line이 소진되는 주기가 일정하다는 것을 보여준다.

### latency와의 대응

- low=2: GC 진입부터 latency가 상승해서 유지된다.
- low=134: 약 400~500ms의 큰 latency 스파이크가 두 번, free_line burst도 두 번이다.
- low=268: 스파이크가 한 번(약 10⁶us로 다른 두 실험보다 훨씬 큼), burst도 한 번이다.

스파이크 횟수와 free_line burst 횟수가 정확히 대응한다.

**latency**
![[seq_gc_low2_lat 1.png]] ![[seq_gc_low134_lat 1.png]] ![[seq_gc_low268_lat.png]]

**free_line_cnt (시간축 보정 후)**
![[GC_low2_freeLine_corrected_timing.png]]
![[GC_low134_freeLine_corrected_timing.png]]
![[GC_low268_freeLine_corrected_timing.png]]

**burst 확대**
![[GC_burst_zoom_low134_first.png]] ![[GC_burst_zoom_low134_second.png]]
![[GC_burst_zoom_low268.png]]

## 결론

- Watermark 구조(high 도달 시 low까지 while로 몰아서 GC)는 의도한 대로 "필요할 때만 몰아서 처리"하는 패턴을 안정적으로 만든다.
- low를 낮게 잡으면 자주·작게, 높게 잡으면 드물게·크게 몰아친다는 트레이드오프가 그래프와 정확한 시각으로 확인됐다. 일정 수준 이상(134, 268)에서는 최종 상태가 low 값에 덜 민감해진다.
- 다음에는 burst 간격(약 4.3초)이 `--bs`나 `--size`를 바꿨을 때 어떻게 변하는지 볼 수 있다.
