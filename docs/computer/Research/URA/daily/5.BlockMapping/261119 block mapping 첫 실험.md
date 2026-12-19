---
tags:
  - computer/Research
date: 2026-11-19
---
# 블럭 단위 매핑 구현과 실험

## 0. 논리주소와 물리주소

```
논리 주소: (LBN 3, page offset 10)
물리 주소: (line 200, page offset 10)   ← offset은 그대로
```

```c
pgs_per_line = 64;              // 실험 설정: line = block 1개 = 256KB

lbn    = lpn / pgs_per_line;
offset = lpn % pgs_per_line;

line   = bmap[lbn];             // 논리 block → 물리 line
ppa    = bm_off2ppa(line, offset);
```

- 매핑 단위는 NVMeVirt의 **line**이다. 1ch × 1LUN 설정이라 line = block 1개.
- 매핑 테이블 `bmap`은 line 수(8192칸)만큼. page mapping(`maptbl`, 약 52만 칸)의 1/64.

![주소 변환: 호스트 LBA에서 물리 page까지](../assets/bm_addr.png)

### 값이 어디서 오나

| 값                   | 원래 코드에 있었나                                                    | 뜻                                     | 어디서 오나 (코드)                                                               | 언제 바뀌나                                    |
| ------------------- | ------------------------------------------------------------ | ------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------- |
| `slba`              | **있음**. `conv_write()`도 같은 값을 씀                                | 호스트가 보낸 시작 주소 (512B 단위)               | NVMe 명령 `cmd->rw.slba`                                                    | 요청마다                                      |
| `lpn`               | **있음**. `conv_write()`의 `start_lpn`, `local_lpn`과 같은 계산          | 4KB page 번호                           | `bm_write()`: `lba / secs_per_pg` (÷ 8)                                   | 요청마다                                      |
| `lbn`               | **새로 추가**. 원래는 page 단위라 block 번호를 계산하지 않음                     | 논리 block 번호                           | `bm_write()`: `local_lpn / pgs_per_line` (÷ 64)                           | 요청마다                                      |
| `offset` (`a`, `b`) | **새로 추가**. 원래는 page가 아무 칸에나 가서 block 안 위치가 의미 없음              | block 안 page 위치. LBN 구간의 처음이 `a`, 끝이 `b` | `bm_write()`: `a = local_lpn % pgs_per_line`. 다음 page가 같은 `lbn`이면 `b`를 늘림 | 요청마다                                      |
| `bmap[lbn]`         | **새로 추가**. 원래는 `maptbl[lpn]` (lpn → ppa, page마다 한 칸)            | 그 `lbn`을 담고 있는 line id                | `conv_ftl->bmap` 배열 (`init_bmap()`에서 전부 `BM_UNMAPPED`)                    | 첫 쓰기와 merge 때 새 line으로 (`bm_write_run()`) |
| `line->woff`        | **새로 추가**. 원래는 전역 write pointer(`wp->pg`, `gc_wp->pg`)가 비슷한 역할 | 그 line에서 다음에 쓸 수 있는 offset            | `struct line`의 필드. line마다 하나                                              | 아래 표                                      |
| `line->lbn`         | **새로 추가**. 원래는 page마다 `rmap[ppa]`(ppa → lpn)로 역매핑               | 그 line에 든 `lbn`                       | `struct line`의 필드                                                         | 할당 때 `lbn`, erase 때 `BM_UNMAPPED`         |

**`woff`가 바뀌는 곳**

| 함수 | 바뀌는 값 | 이유 |
|---|---|---|
| `init_lines()` | 0 | 처음엔 모든 line이 빈 상태 |
| `bm_program_page()` | `offset + 1` | page 하나를 쓰면 그 다음 칸부터 쓸 수 있음 |
| `bm_close_oneshot()` | 다음 oneshot page 경계 (8의 배수)로 올림 | 반쯤 찬 oneshot page를 NAND에 쓰면 남은 칸은 못 씀 |
| `bm_erase_line()` | 0 | erase하면 다시 처음부터 쓸 수 있음 |

`offset`은 **호스트 요청에서 매번 새로 계산**되고, `woff`는 **line에 저장돼 있다가 쓸 때마다 갱신**된다. 둘을 비교하는 곳은 `bm_write_run()`의 `if (old && a >= old->woff)` 한 줄이다.

## 1. read

```
Host read LPN
→ LBN, offset 계산
→ bmap[LBN]에서 line 조회
→ (line, offset) page가 VALID면 NAND read
```

- 코드: `bm_read()` → `bm_lookup()`
- 같은 flash page에 있는 page는 묶어서 한 번에 읽는다 (원래 `conv_read()`와 같음).

## 2. write

### 원래 알고리즘(page mapping)과 바뀐 점

| 단계 | 원래 `conv_write()` | 바뀐 `bm_write()` |
|---|---|---|
| 쓸 위치 | write pointer(`wp`)가 가리키는 **아무 빈 page** | `bmap[lbn]` line의 **정해진 offset** |
| 옛 데이터 | `mark_page_invalid()`로 invalid 표시만 | 같은 offset에 다시 못 쓰므로 line째로 옮김 (merge) |
| 매핑 갱신 | `maptbl[lpn]` = 새 page | `bmap[lbn]` = 새 line (첫 쓰기, merge 때만) |
| 처리 단위 | page 하나씩 | LBN 구간 (같은 `lbn`에 속한 연속 page) |
| 복사 시점 | 나중에 GC가 victim의 valid page를 옮김 | 덮어쓸 때 바로 (merge) |
| 빈 공간 회수 | free line이 2개 이하면 GC (`foreground_gc()`) | merge 끝에 옛 line을 바로 erase. GC 없음 |
| 위치 기억 | 전역 write pointer 2개 (`wp`, `gc_wp`) | line마다 `woff` |

### `woff`와 offset

**두 값은 서로 다른 것을 가리킨다**

| | offset | `woff` |
|---|---|---|
| 한 줄 뜻 | 이 데이터가 **들어가야 할** 칸 | 이 line에서 **아직 쓸 수 있는** 첫 칸 |
| 누구의 값 | 논리 page(LPN)의 값 | 물리 line(NAND block)의 값 |
| 계산 / 저장 | 요청마다 `LPN % 64`로 계산. `bm_write()`의 지역 변수 `a`(구간 시작), `b`(구간 끝) | `struct line`에 저장돼 계속 남음 |
| 범위 | 0~63 | 0~64 (64면 line이 꽉 참) |
| 바뀌나 | 같은 LPN이면 항상 같음. merge로 line이 바뀌어도 그대로 | page를 쓰면 늘고, erase하면 0 |
| 원래 코드 | 없음 (page는 아무 칸에나 감) | 전역 write pointer `wp->pg`가 비슷한 역할 |

**왜 `woff`가 필요한가**

- NAND 규칙 두 가지
	- 한 번 쓴 page는 erase 전까지 다시 쓸 수 없다
	- block 안에서는 앞 page부터 순서대로만 쓸 수 있다
- page mapping은 write pointer 하나가 line을 처음부터 끝까지 순서대로 채운다. 규칙이 저절로 지켜져서 line마다 위치를 기억할 필요가 없었다
- block mapping은 데이터가 offset으로 정해진 칸에 가야 하고, LBN마다 다른 line을 쓴다. 그래서 **line마다 "어디까지 썼나"를 따로 기억**해야 규칙을 지킬 수 있다. 그게 `woff`

**비교 규칙**

```c
if (old && a >= old->woff)   // 구간의 첫 offset a가 woff 이상이면
	→ ① 이어 쓰기            //   아직 안 지나간 칸: 그대로 씀
else
	→ ③ merge                //   이미 지나간 칸: 새 line으로 옮겨 씀
```

- 구간 `a`~`b`는 연속이고 커지는 순서라 첫 offset `a`만 보면 된다. `a ≥ woff`면 `a`~`b` 전부 `woff` 이상
- offset이 `woff`보다 크면 사이 칸은 건너뛴다(skip). 그 칸은 erase 전까지 못 쓴다
- `offset < woff`인 칸은 데이터가 있는 칸(덮어쓰기)일 수도, 건너뛴 빈 칸일 수도 있다. 어느 쪽이든 이미 지나간 칸이라 merge

![woff와 offset 비교](../assets/bm_woff.png)

**한 LBN의 `woff` 따라가기**

LBN 3에 4k 쓰기가 차례로 5번 올 때

| 순서 | 쓰는 offset | 쓰기 전 (line, `woff`) | 비교 | 처리 | 쓴 뒤 (line, `woff`) |
|---|---|---|---|---|---|
| 1 | 0 | `bmap[3]` 비어 있음 | — | ② 첫 쓰기. 빈 line 200 할당 | line 200, 1 |
| 2 | 1 | line 200, 1 | 1 ≥ 1 | ① 이어 쓰기 | line 200, 2 |
| 3 | 5 | line 200, 2 | 5 ≥ 2 | ① 이어 쓰기. 2~4는 건너뜀 | line 200, 6 |
| 4 | 3 | line 200, 6 | **3 < 6** | ③ merge. line 201에 0, 1 복사 → 3 호스트 데이터 → 5 복사. line 200 erase | line 201, 6 (line 200은 0) |
| 5 | 6 | line 201, 6 | 6 ≥ 6 | ① 이어 쓰기 | line 201, 7 |

- **offset은 끝까지 같다.** offset 3은 line 200에서도 line 201에서도 3번째 칸
- **`woff`는 line을 따라간다.** merge 뒤에는 새 line의 `woff`를 보고, 옛 line은 erase돼서 0
- 4번은 **덮어쓰기가 아닌데도 merge**다. offset 3은 3번에서 건너뛴 빈 칸이지만 이미 지나갔다
- 4번의 새 line에서 2, 4번 칸은 옛 line에도 데이터가 없어서 복사하지 않고 건너뛴다. 복사는 0, 1, 5 세 page


| 경우 | 조건 | 처리 |
|---|---|---|
| ① 이어 쓰기 | 매핑 있음, `offset ≥ woff` | 같은 line 뒤쪽에 바로 씀 |
| ② 첫 쓰기 | 매핑 없음 | 빈 line 할당 후 그 offset에 씀 |
| ③ merge | 매핑 있음, `offset < woff` | 아래 순서 |

![요청을 logical block 단위로 나누기](../assets/bm_split.png)

![쓰기 처리 흐름](../assets/bm_flow.png)

### ③ merge (overwrite)

line 100에 `[A][B][C][D]`가 있고 B를 B′로 바꿀 때:

```
1. 빈 line 200 할당
2. line 100에서 A, C, D 읽기
3. line 200에 [A][B′][C][D]를 같은 offset으로 순서대로 쓰기
4. bmap[LBN]: 100 → 200
5. line 100을 바로 erase → free 리스트로
```

![merge 예시](../assets/bm_merge.png)

- 코드: `bm_write()` → `bm_write_run()`
- **별도 GC가 없다.** 옛 line은 merge 끝에 바로 지운다 (valid page가 0이라 기다릴 이유가 없음).
- merge 조건은 덮어쓰기가 아니라 `offset < woff`다. 빈 block에 offset 20을 쓴 뒤 offset 5를 써도 merge가 된다.
- 한 요청에서 같은 LBN에 속하는 연속 page(LBN 구간)는 묶어서 처리한다. 요청 하나가 LBN당 merge 최대 1번.

### merge 비용 (line = 64 page)

| 요청 | 호스트 page | 복사 page | NAND에 쓴 page | WAF |
|---|---|---|---|---|
| 4k 덮어쓰기 | 1 | 63 | 64 | **64** |
| 256k 덮어쓰기 (block 정렬) | 64 | 0 | 64 | **1** |

256k는 block을 통째로 덮어써서 복사가 없다 (switch merge와 같음).

## 3. 실제 수정 지점

`BM Modded`로 검색. 원래 page mapping 함수(`conv_write`, `conv_read`, `do_gc`)는 그대로 두고 새 함수를 추가했다.

| 위치 | 바꾼 내용 |
|---|---|
| `conv_ftl.h` | `BLK_MAPPING` 매크로 (1 = block, 0 = page). `struct line`에 `lbn`, `woff`, `pend_user`, `erase_cnt` 추가. `bmap`, `bm_stats` 추가 |
| `conv_init_ftl()` | `BLK_MAPPING 1`이면 `maptbl`, `rmap`, write pointer 대신 `bmap`만 만듦 |
| `bm_lookup()`, `bm_read()` | block 매핑 조회 후 offset으로 PPA 계산 |
| `bm_write()`, `bm_write_run()` | 요청을 logical block 단위로 나누고, LBN 구간마다 이어 쓰기 / 첫 쓰기 / merge |
| `bm_program_page()` | page 하나 쓰고 `woff = offset + 1` |
| `bm_read_for_merge()`, `bm_erase_line()` | merge 때 옛 line 읽기, 옛 line erase |
| `conv_proc_nvme_io_cmd()` | `BLK_MAPPING` 값으로 `bm_*` / `conv_*` 선택 |
| `bm_debug.c` | debugfs `nvmev_bm/erase_cnt`로 line별 `erase_cnt, vpc, ipc` CSV |

## 4. NVMeVirt에서 신경 쓴 것

- **line과 block:** 파티션 1, 1ch, 1LUN으로 두어 line = block. 코드는 line 단위로 매핑한다.
- **성능 모델:** merge의 read, program, erase를 전부 `ssd_advance_nand()`에 넣었다. NVMeVirt는 실제 데이터를 LBA 위치에 저장하므로, 비용을 넣지 않으면 block mapping이어도 시간이 안 늘어난다.
- **write buffer:** NAND 쓰기 단위는 oneshot page(32KB = page 8개)다. 원래 코드는 oneshot page가 항상 호스트 page 8개라 버퍼를 8개씩 비운다. block mapping은 oneshot page 안에 호스트 page, merge 복사 page, 건너뛴 빈 page가 섞이므로, 호스트 page 수(`pend_user`)를 세어 그만큼만 비운다. 복사 page는 버퍼를 거치지 않는다.

## 5. 실험 설정

| 항목 | 값 |
|---|---|
| 베이스 코드 | `nvmevirt-main`의 `conv_ftl` |
| 구조 | 파티션 1, 1ch × 1LUN, plane 1 |
| insmod | `memmap_start=128G memmap_size=2G cpus=7,8` |
| line | 8192개, block 1개 = 256KB = 64 page |
| OP, write buffer, erase | 7%, 1MB, 3.5ms |
| 비교 | 같은 코드에서 `BLK_MAPPING 0` (page mapping, greedy GC) |
| 프리필 | 256k 순차 쓰기, 90% |
| 측정 | fio, QD1, 범위 90%, 1G |

### 워크로드

| 이름 | rw | bs | 보려는 것 |
|---|---|---|---|
| seqw4k | write | 4k | block보다 작은 순차 덮어쓰기. block은 4k마다 merge |
| seqw256k | write | 256k | block과 같은 크기. block도 복사 0 (대조군) |
| randw4k | randwrite | 4k | 랜덤 덮어쓰기. page는 GC, block은 merge |
| seqr4k | read | 4k | 읽기 경로 확인 |
| randr4k | randread | 4k | 읽기 경로 확인 |

- 4k 쓰기는 block mapping에서 요청마다 merge(program 64 page + erase)가 걸려 약 5.2ms(측정)라 측정량을 1G로 줄였다.
- NVMeVirt는 매핑 조회 비용이 0이라 읽기는 page와 block의 차이가 거의 없을 것으로 예상한다. 읽기 차이는 DFTL과 비교할 때 보인다.

## 6. WAF 계산

```
NAND에 쓴 page = 측정 구간 erase 수 × 64 + (끝 Σ(vpc+ipc) − 시작 Σ(vpc+ipc))
WAF            = NAND에 쓴 page / 호스트가 쓴 page
```

- 괄호 항은 측정 전후에 **써 있지만 아직 erase 안 된 page**의 차이다. 프리필 뒤 남아 있는 빈 line(약 330MB)을 보정한다.
- erase 수만으로 계산하면 1G 측정에서 page mapping WAF가 낮게 나온다 (seqw256k에서 0.683).
- block mapping은 rmmod 때 직접 센 값도 출력한다: `user_pgs, merges, copy_pgs, erases, WAFx100`. 단 **모듈을 올린 뒤 누적값이라 프리필이 섞여 있다**. 아래 결과는 프리필분(호스트 page 440,768, 첫 쓰기 6,887번, merge·복사·erase 0)을 뺀 측정 구간 값이다.

## 7. 결과

2026-11-19 실행. block mapping 18:28 ~ 19:17, page mapping 19:19 ~ 19:23. 결과 파일은 `MECCA/5.blockmapping/결과/{block,page}/`.

### 한눈에

| case | page WAF | block WAF | page 처리량 | block 처리량 | block / page |
|---|---|---|---|---|---|
| seqw4k | 1.000 | **64.000** | 59.9MB/s | 0.74MB/s | **1/81** |
| seqw256k | 1.000 | 1.000 | 59.9MB/s | 47.3MB/s | 0.79 |
| randw4k | 2.590 | **64.000** | 18.2MB/s | 0.74MB/s | **1/25** |
| seqr4k | 읽기 | 읽기 | 47.8MB/s | 47.9MB/s | 1.00 |
| randr4k | 읽기 | 읽기 | 47.6MB/s | 47.5MB/s | 1.00 |

- block mapping은 **4k 쓰기에서 WAF 64**. 순차든 랜덤이든 같다.
- 요청이 block 크기(256k)면 block mapping도 WAF 1.
- 읽기는 page와 block이 같다 (NVMeVirt는 매핑 조회 비용이 0).

### WAF

![쓰기 워크로드별 WAF](../assets/bm_waf.png)

**측정 구간 내부 통계 (프리필 뺀 값)**

| case | 매핑 | 호스트 page | 복사 page | merge | erase | WAF |
|---|---|---|---|---|---|---|
| seqw4k | page | 262,144 | 0 | — | 2,796 | 1.000 |
| seqw4k | block | 262,144 | 16,515,072 | 262,144 | 262,144 | 64.000 |
| seqw256k | page | 262,144 | 0 | — | 2,796 | 1.000 |
| seqw256k | block | 262,144 | 0 | 4,096 | 4,096 | 1.000 |
| randw4k | page | 262,144 | 416,764 | — | 9,306 | 2.590 |
| randw4k | block | 262,144 | 16,514,522 | 262,142 | 262,142 | 63.998 |

- page의 복사 page = NAND에 쓴 page − 호스트 page (CSV 보정 계산). block은 커널 통계에서 프리필분을 뺀 값.
- block seqw4k: 4k 쓰기 262,144번이 전부 merge, 복사가 정확히 262,144 × 63.
- block randw4k: merge가 2번 적은 건 프리필 끝의 덜 찬 block 하나에 첫 쓰기 1번, 이어 쓰기 1번이 일어났기 때문 (`new_blk_runs` 6,888 − 6,887 = 1, `append_runs` = 1).
- page randw4k 2.59는 1G만 써서 처음 약 330MB는 빈 line에 GC 없이 쓴 값이 섞여 있다. 10G로 돌린 wear leveling base(rand90)는 3.10이었다.

### 쓰기 처리량

![쓰기 처리량](../assets/bm_write_bw.png)

- block 4k 쓰기는 요청 하나에 merge 1번(program 64 page + erase 1번, 약 5.2ms)이 걸려서 IOPS 190, 0.74MB/s.
- 같은 5.2ms 동안 256k는 64배를 쓰므로 47.3MB/s. block mapping의 처리량은 요청 크기에 비례한다.
- page seqw256k(59.9MB/s)가 block(47.3MB/s)보다 빠른 건, page는 처음 약 330MB를 빈 line에 erase 없이 썼기 때문이다. 둘 다 page 64개당 erase 1번이라 정상 상태에서는 같아진다 (p50이 둘 다 5.21ms).

### 쓰기 latency

![쓰기 latency p50, p99](../assets/bm_write_latency.png)

| case | 매핑 | 평균 | p50 | p99 | p99.99 |
|---|---|---|---|---|---|
| seqw4k | page | 58µs | 18µs | 3.52ms | 3.56ms |
| seqw4k | block | 5.24ms | 5.21ms | 5.41ms | 5.87ms |
| seqw256k | page | 4.09ms | 5.21ms | 5.21ms | 5.28ms |
| seqw256k | block | 5.20ms | 5.21ms | 5.28ms | 5.28ms |
| randw4k | page | 208µs | 17µs | 5.41ms | 5.47ms |
| randw4k | block | 5.24ms | 5.21ms | 6.52ms | 6.59ms |

- page 4k의 p50은 17~18µs. write buffer(1MB)가 받아 주고 바로 완료(early completion)한다. GC나 erase로 버퍼가 찰 때만 ms 단위가 p99에 보인다.
- block 4k는 **p50부터 5.21ms**. 쓰기마다 merge가 걸려 버퍼가 항상 차 있다. 꼬리 지연이 아니라 모든 요청이 느리다.

### 읽기

| case | 매핑 | IOPS | 평균 | p50 | p99 |
|---|---|---|---|---|---|
| seqr4k | page | 12,237 | 75µs | 79µs | 85µs |
| seqr4k | block | 12,269 | 75µs | 79µs | 85µs |
| randr4k | page | 12,176 | 75µs | 79µs | 85µs |
| randr4k | block | 12,149 | 75µs | 79µs | 85µs |

- 차이 0.5% 이내. NVMeVirt는 매핑 조회가 DRAM 배열 접근이라 비용이 0이고, 데이터 위치도 같은 NAND read 1번이다.
- block mapping의 읽기 이점(작은 매핑 테이블)은 **DFTL처럼 매핑을 다 못 올리는 경우와 비교해야** 보인다.

### line별 erase 분포

![line별 erase 수](../assets/bm_erase_dist.png)

| case | 매핑 | 최대 | 0회 line | 분포 |
|---|---|---|---|---|
| seqw4k | page | 1 | 5,396 | 1회 2,796개 |
| seqw4k | block | **201** | 2,811 | 200회 이상 653개, 32회 3,464개, 1~29회 1,183개 |
| randw4k | page | 3 | 198 | 대부분 1~2회 |
| randw4k | block | 52 | 0 | 15~52회, 평균 32 |

- block seqw4k는 erase가 **일부 line에 몰린다**. 1G 순차 쓰기는 앞쪽 logical block 4,096개만 반복해서 덮어쓰고, 그 merge가 free line을 줄 세워 돌려 쓴다. 데이터가 그대로인 line(2,811개)은 한 번도 안 지워진다. wear leveling에서 본 "cold line은 erase를 못 받는다"와 같은 현상.
- 200회 무리와 32회 무리로 나뉘는 정확한 이유는 아직 확인하지 않았다.
- block randw4k는 모든 logical block이 골고루 merge돼 erase도 고르게 퍼진다.

## 8. 정리

| 항목 | Page mapping | Block mapping |
|---|---|---|
| Mapping 단위 | page (4KB) | line = block (256KB) |
| Mapping table 크기 | 약 52만 칸 | 8192칸 (1/64) |
| 덮어쓰기 | 아무 빈 page에 쓰고, 복사는 나중에 GC | 같은 offset에 써야 해서 바로 merge |
| 4k 쓰기 WAF (측정) | seq 1.00, rand 2.59 | seq 64.0, rand 64.0 |
| 4k 쓰기 처리량 (측정) | seq 59.9, rand 18.2MB/s | 0.74MB/s |
| 256k 쓰기 (측정) | WAF 1.00, 59.9MB/s | WAF 1.00, 47.3MB/s |
| 읽기 (측정) | 약 12.2K IOPS | 같음 |
| GC | greedy, vpc 최소 victim | 없음, merge 때 바로 erase |
| erase 분포 (seqw4k) | 최대 1 | 최대 201, 한쪽에 몰림 |

**배운 점**

- block mapping의 비용은 **요청 크기 ÷ block 크기**로 거의 결정된다. 4k는 WAF 64, 256k는 1. 순차인지 랜덤인지는 상관없다.
- 매핑 테이블은 1/64로 줄지만, 작은 쓰기가 많은 워크로드에서는 쓸 수 없는 수준이다 (처리량 1/25 ~ 1/81).
- 그래서 실제로는 작은 쓰기를 따로 받아 두는 hybrid(log block)가 나온다. 다음 단계 후보.

## 9. 남은 것

| 항목 | 상태 |
|---|---|
| seqw4k block erase가 200회와 32회 두 무리로 나뉘는 이유 | 확인 안 함 |
| page randw4k를 더 길게(10G) 돌려 정상 상태 WAF 보기 | 안 함 |
| DFTL과 읽기 비교 (block mapping의 읽기 이점) | 안 함 |
| hybrid(log block) 구현 | 교수님과 논의 |
