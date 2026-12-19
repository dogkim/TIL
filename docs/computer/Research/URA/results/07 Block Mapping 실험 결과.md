---
tags:
  - computer/Research
date: 2026-11-20
---
# Block Mapping 구현과 실험 결과

NVMeVirt 기반 naive block mapping 구현과 page mapping(원본 `conv_ftl`) 비교

## 목차

1. **block mapping 개요**: 주소 변환, `woff`와 offset, 쓰기 요청 처리 과정, merge
2. **실험**: 목적과 조건 → 워크로드 → 측정 항목 → 결과와 해석
3. **정리**: 매핑 메모리와 성능의 관계
4. **한계와 다음 단계**

**실험 결과** ① WAF ② 쓰기 처리량 ③ 쓰기 지연 시간 ④ 정렬이 어긋난 256k 쓰기 ⑤ 읽기

**부록** A. 구현: 바꾼 코드의 구성, 원래 알고리즘과 바뀐 점  B. block별 erase 분포

<div style="page-break-after: always;"></div>

## 1. block mapping 개요

### 주소 변환

![[bm_addr.png|720]]

- page mapping: 4KB page마다 엔트리 1개 (`maptbl[lpn]`, 8바이트 × 524,288칸 = 4MiB)
- block mapping: block(256KB)마다 엔트리 1개
	(`bmap[lbn]`, 4바이트 × 8,192칸 = 32KiB)
- block 안 page 위치(offset)는 고정. 매핑 표는 block 번호만 바꿈

### 값이 어디서 오나

| 값 | 뜻 | 어디서 오나 (코드) |
|---|---|---|
| `slba` | 호스트가 보낸 시작 주소 (512B 단위) | `cmd->rw.slba` |
| `lpn` | 4KB page 번호 | `lba / 8` |
| `lbn` **(추가)** | 논리 block 번호 | `lpn / 64` |
| `offset` `a`~`b` **(추가)** | block 안 page 위치 (LBN 구간 시작~끝) | `lpn % 64` |
| `bmap[lbn]` **(추가)** | 그 LBN이 든 물리 block 번호. 첫 쓰기·merge 때 바뀜 | `conv_ftl->bmap` |
| `line->woff` **(추가)** | 그 block에서 다음에 쓸 수 있는 offset | `struct line` 필드 |
| `line->lbn` **(추가)** | 그 block에 든 LBN (현재는 기록만) | `struct line` 필드 |

### `woff`와 offset

**block마다 `woff`가 있고, 쓰기는 그 `woff`를 따라 앞으로만 진행.**
offset ≥ `woff`면 그 block에 이어 쓰기, 아니면 새 block으로 merge.

```
LBN 3 → block 200  [■■■■■■□□ … □]   woff = 6
LBN 7 → block 512  [■■□□□□□□ … □]   woff = 2
```

|         | offset | `woff` |
| ------- | ------ | ------ |
| 뜻 | 데이터가 **들어가야 할** 칸 | 그 block에서 **아직 쓸 수 있는** 첫 칸 |
| 누구의 값 | 논리 page(LPN) | 물리 block (NAND block) |
| 계산 / 저장 | 요청마다 `LPN % 64`. `bm_write()` 지역 변수 `a`(구간 시작), `b`(구간 끝) | `struct line`에 저장 |
| 범위 | 0~63 | 0~64 (64 = block 꽉 참) |
| 변화 | 같은 LPN이면 항상 같음. merge로 block이 바뀌어도 그대로 | page를 쓰면 증가, erase하면 0 |
| 원래 코드 | 없음 (page는 아무 칸에나 감) | 전역 write pointer `wp->pg`가 비슷한 역할 |

**`woff`가 필요한 이유**

- NAND 제약: block 안에서는 앞 page부터 순서대로만 쓰기 가능, 쓴 page는 erase 전까지 재사용 불가
- page mapping: write pointer 하나가 block을 처음부터 순서대로 채움. 제약이 자동으로 지켜져 block별 위치 기억 불필요
- block mapping: 데이터가 offset으로 정해진 칸에 가야 하고 LBN마다 block이 다름. **block마다 "어디까지 썼나"를 따로 기억**해야 함 → `woff`

<div style="page-break-after: always;"></div>

**비교 규칙**

- 요청은 먼저 같은 `lbn`의 연속 page 묶음(LBN 구간)으로 나뉨. `a`, `b`는 구간의 첫·마지막 offset
- 구간 분할과 세 경우(① 이어 쓰기, ② 첫 쓰기, ③ merge)의 전체 흐름은 다음 절 "쓰기 요청 처리 과정"

```c
if (old && a >= old->woff)   // 구간의 첫 offset a가 woff 이상
	→ ① 이어 쓰기            //   아직 안 지나간 칸: 그대로 씀
else
	→ ③ merge                //   이미 지나간 칸: 새 block으로 옮겨 씀
```

- 구간 `a`~`b`는 연속·증가 순서라 첫 offset `a`만 비교. `a ≥ woff`면 `a`~`b` 전부 `woff` 이상
- offset > `woff`면 사이 칸은 건너뜀(skip). 그 칸은 erase 전까지 사용 불가
- `offset < woff`인 칸은 데이터가 있는 칸(덮어쓰기) 또는 건너뛴 빈 칸. 어느 쪽이든 이미 지나간 칸이라 merge

![[bm_woff.png|720]]

<div style="page-break-after: always;"></div>

**한 LBN의 `woff` 따라가기**

LBN 3에 4k 쓰기 5번이 차례로 오는 경우

| 순서 | 쓰는 offset | 쓰기 전 (block, `woff`) | 비교 | 처리 | 쓴 뒤 (block, `woff`) |
|---|---|---|---|---|---|
| 1 | 0 | `bmap[3]` 비어 있음 | — | ② 첫 쓰기. 빈 block 200 할당 | block 200, 1 |
| 2 | 1 | block 200, 1 | 1 ≥ 1 | ① 이어 쓰기 | block 200, 2 |
| 3 | 5 | block 200, 2 | 5 ≥ 2 | ① 이어 쓰기. 2~4 건너뜀 | block 200, 6 |
| 4 | 3 | block 200, 6 | **3 < 6** | ③ merge. block 201에 0, 1 복사 → 3 호스트 데이터 → 5 복사. block 200 erase | block 201, 6 (block 200은 0) |
| 5 | 6 | block 201, 6 | 6 ≥ 6 | ① 이어 쓰기 | block 201, 7 |

- 4번은 **덮어쓰기가 아닌데도 merge.** offset 3은 3번에서 건너뛴 빈 칸이지만 이미 지나간 칸
- 4번의 새 block에서 2, 4번 칸은 옛 block에도 데이터가 없어 복사 없이 건너뜀. 복사는 0, 1, 5 세 page

**`woff`가 바뀌는 곳**

| 함수 | 바뀌는 값 | 이유 |
|---|---|---|
| `init_lines()` | 0 | 처음엔 모든 block이 빈 상태 |
| `bm_program_page()` | `offset + 1` | page 하나를 쓰면 그 다음 칸부터 쓰기 가능 |
| `bm_close_oneshot()` | 다음 oneshot page 경계(8의 배수)로 올림 | 반쯤 찬 oneshot page를 NAND에 쓰면 남은 칸 사용 불가 |
| `bm_erase_line()` | 0 | merge 끝에 옛 block을 erase하면 처음부터 다시 쓰기 가능 |

- `offset`: 호스트 요청마다 새로 계산. `woff`: block에 저장, 쓸 때마다 갱신
- 비교 위치: `bm_write_run()`의 `if (old && a >= old->woff)`

<div style="page-break-after: always;"></div>

### 쓰기 요청 처리 과정

![[bm_split.png|720]]

![[bm_flow.png|720]]

- 요청을 logical block 단위로 분할(같은 `lbn`의 연속 page = LBN 구간), 구간마다 세 경우 중 하나로 처리
	- ① 이어 쓰기, ② 첫 쓰기: 추가 비용 없음
- ③ merge: 나머지 valid page를 새 block으로 옮기고 옛 block을 erase. 별도 GC 없이 merge가 그 역할

<div style="page-break-after: always;"></div>

### merge

![[bm_merge.png|720]]

| 요청 | 호스트 page | 복사 page | NAND에 쓴 page | WAF |
|---|---|---|---|---|
| 4k 덮어쓰기 | 1 | 63 | 64 | **64** |
| 256k 덮어쓰기 (block 정렬) | 64 | 0 | 64 | **1** |

- 256k: block 전체를 덮어써 복사 없음 (switch merge와 같음)
- 순차 4k: block이 이미 차 있으면 매번 merge라 WAF 64

<div style="page-break-after: always;"></div>

## 2. 실험

### 실험 목적

- block mapping: 매핑 메모리를 크게 줄이는 대신 작은 쓰기마다 block 전체를 옮기는 구조
- 메모리 감소량과 성능 손실을 같은 코드의 page mapping과 비교

| 확인하려는 것 | 측정 항목 | 구조에서 예상되는 결과 |
|---|---|---|
| ① 작은 쓰기의 비용 | WAF | 4k는 64, block 크기(256k)면 1. 순차·랜덤 무관 |
| ② 쓰기 성능 | 처리량, IOPS | 요청당 merge 1번이라 IOPS가 요청 크기와 무관 |
| ③ 쓰기 지연 | p50, p99 | page는 buffer 덕에 p50이 µs, block은 모든 요청이 ms |
| ④ 정렬의 영향 | WAF, 처리량, p50 | 256k가 block 경계에 걸치면 merge 2번 → WAF 2 |
| ⑤ 읽기 성능 | IOPS, 지연 | 동일. NVMeVirt는 매핑 조회 비용 0 |

### 실험 조건

| 항목           | 설정                                                     | 설명                                                                   |
| ------------ | ------------------------------------------------------ | -------------------------------------------------------------------- |
| 장치           | NVMeVirt, `memmap_size=2G`                             | 논리 약 1.87GiB, 물리 2GiB. OP 7%                                         |
| 구조           | 파티션 1, 1ch × 1LUN, plane 1                             | block = 256KB = page 64개, block 8,192개. 코드의 `struct line` = block 1개 |
| NAND         | program 185µs, erase 3.5ms, 채널 800MB/s                 | oneshot page 32KB(page 8개) 단위 program                                |
| write buffer | 1MB, early completion                                  | buffer에 들어가면 호스트에 완료 응답                                              |
| 비교 대상        | page, block                                            | page: `BLK_MAPPING 0` (원본, greedy GC). block: `BLK_MAPPING 1`        |
| 사전 준비        | 256k 순차 쓰기로 90% 채움                                     | 측정 중 쓰기를 전부 덮어쓰기로 만들기 위함. block mapping도 이때는 첫 쓰기라 merge 없음          |
| 실험 순서        | 빌드 → insmod → 프리필 → erase CSV → 측정 → erase CSV → rmmod | case마다 모듈 새로 올림 (`run_all.sh`)                                       |
| 부하           | fio, QD1, 범위 90%, 1G                                   | block 4k 쓰기가 요청당 약 5ms라 10G 대신 1G                                    |

<div style="page-break-after: always;"></div>

### 워크로드

**이름 읽는 법**: `seq` / `rand` (주소 순서) + `w` / `r` (쓰기 / 읽기) + 요청 크기

- 요청 크기 = fio `bs`(block size) = 명령 하나가 담는 데이터 양. NAND block과는 다른 개념
	- 4k: 요청 하나 = page 1개
	- 256k: 요청 하나 = page 64개 = block 1개 크기. NVMe 명령 하나의 최대 크기(MDTS)도 256KB
- `_off4k`: fio `--offset=4k`. 요청 크기는 그대로, 시작 위치만 4KB 밀림
- 공통: QD1, 범위 90%(`--size`), 총 I/O 1G(`--io_size`), 랜덤은 복원추출(`norandommap=1`)

| 워크로드 | 패턴 | 보려는 것 |
| ------- | --- | ------- |
| seqw4k | 4k 순차 덮어쓰기 | block보다 작은 순차 쓰기. block은 4k마다 merge |
| seqw256k | 256k 순차 덮어쓰기 | block과 같은 크기. block도 복사 0 (대조군) |
| seqw256k_off4k | 256k 순차 덮어쓰기, `--offset=4k` | 요청마다 logical block 두 개에 걸침. 정렬의 영향 (결과 ④) |
| randw4k | 4k 랜덤 덮어쓰기 (균등) | page는 GC, block은 merge |
| seqr4k | 4k 순차 읽기 | 읽기 경로 확인 |
| randr4k | 4k 랜덤 읽기 (균등) | 읽기 경로 확인 |

### 측정 항목

| 항목 | 뜻 | 단위 | 해석 |
|---|---|---|---|
| WAF | NAND에 쓴 page ÷ 호스트가 쓴 page | 배 | 낮을수록 좋음. 최소 1 |
| 처리량 | 1초 동안 쓴(읽은) 양 | MB/s | 높을수록 좋음 |
| IOPS | 1초 동안 처리한 요청 수 | 회/초 | 높을수록 좋음 |
| p50, p99 지연 시간 | 요청을 짧은 순으로 세웠을 때 50%째, 99%째 값 | µs, ms | 낮을수록 좋음 |
| merge, 복사 page | block mapping 내부 통계 (프리필분 제외) | 회, page | 낮을수록 좋음 |

**WAF 계산**: `NAND에 쓴 page = 측정 구간 erase × 64 + (끝 Σ(vpc+ipc) − 시작 Σ(vpc+ipc))`

- 괄호 항: 프리필 뒤 남은 빈 block 보정
- erase만 세면 1G 측정에서 page WAF가 낮게 나옴 (seqw256k에서 0.683)

<div style="page-break-after: always;"></div>

### 결과 ①: WAF

![[bm_waf.png|640]]

> 4k = 요청 하나에 page 1개 (block의 1/64)  
> 256k = 요청 하나에 page 64개 (block 1개 크기)

**결과**
- block: seqw4k 64.000, randw4k 63.998, seqw256k 1.000
- page: seqw4k 1.000, seqw256k 1.000, randw4k 2.590

| case | 매핑 | 호스트 page | 복사 page | merge | erase | WAF |
|---|---|---|---|---|---|---|
| seqw4k | page | 262,144 | 0 | — | 2,796 | 1.000 |
| seqw4k | block | 262,144 | 16,515,072 | 262,144 | 262,144 | 64.000 |
| seqw256k | page | 262,144 | 0 | — | 2,796 | 1.000 |
| seqw256k | block | 262,144 | 0 | 4,096 | 4,096 | 1.000 |
| randw4k | page | 262,144 | 416,764 | — | 9,306 | 2.590 |
| randw4k | block | 262,144 | 16,514,522 | 262,142 | 262,142 | 63.998 |

**해석**

- 예상과 일치. block mapping WAF ≈ **block 크기 ÷ 요청 크기** (64 ÷ 1, 64 ÷ 64)
- 블록 매핑은 주소 순서와 무관하게 4k면 순차(seqw4k)든 랜덤(randw4k)이든 쓰기마다 merge라 WAF 64.
- block mapping의 erase 수 = merge 수. merge 1번에 erase 1번, GC(`do_gc()`)는 0번
- page randw4k 2.59: 1G만 써서 GC 없는 초반이 섞인 값.

<div style="page-break-after: always;"></div>

### 결과 ②: 쓰기 처리량

![[bm_write_bw.png|640]]

> 4k = 요청 하나에 page 1개 (block의 1/64),  256k = 요청 하나에 page 64개 (block 1개 크기)
> block IOPS: 4k 190, 256k 189 (같음) → 처리량은 요청 크기에 비례 (0.74 vs 47.3MB/s, 64배)

**결과**

| case     | page     | block               | block / page |
| -------- | -------- | ------------------- | ------------ |
| seqw4k   | 59.9MB/s | 0.74MB/s (IOPS 190) | **1/81**     |
| seqw256k | 59.9MB/s | 47.3MB/s (IOPS 189) | 0.79         |
| randw4k  | 18.2MB/s | 0.74MB/s (IOPS 190) | **1/25**     |

**예상 값과 유사**
- 요청 하나 = merge 1번 = (새 block write) + (옛 block erase)
	- oneshot page 하나 쓰기 = 
		채널 전송 (32KB ÷ 800MB/s ≈ 41µs) + program 185µs = 226µs
	- 새 block 쓰기 (64 page = oneshot page 8개) = 8 × 226µs ≈ 1.81ms
	- 옛 block 지우기 = erase 3.5ms (기본 설정 값)
	- 합 = 1.81ms + 3.5ms = **5.31ms** → 1초 ÷ 5.31ms ≈ 188 IOPS (측정 189·190)

**해석**
- block은 4k와 256k의 **IOPS가 같음** (190, 189). 요청당 merge 1번, merge 시간은 요청 크기와 거의 무관
- 따라서 block mapping 처리량은 요청 크기에 비례 (4k는 256k의 1/64)

- seqw256k에서 block이 느린 이유: **erase 시점 차이**. p50은 둘 다 5.21ms로 같고 평균만 다름 (page 4.09ms, block 5.20ms)
	- block: merge마다 옛 block을 즉시 erase
	- page: free block이 남아 있는 약 1,300번은 erase 없이 씀 → 평균만 낮춤. 그 뒤로는 block과 같음
	- IO size(`--io_size`)를 늘리면 처음 1,300번의 비중이 작아져 차이가 줄어들 것으로 예상

<div style="page-break-after: always;"></div>

### 결과 ③: 쓰기 지연 시간

![[bm_write_latency.png|720]]

> 4k = 요청 하나에 page 1개 (block의 1/64),  256k = 요청 하나에 page 64개 (block 1개 크기)

**결과**

| case | 매핑 | 평균 | p50 | p99 | p99.99 |
|---|---|---|---|---|---|
| seqw4k | page | 58µs | 18µs | 3.52ms | 3.56ms |
| seqw4k | block | 5.24ms | 5.21ms | 5.41ms | 5.87ms |
| seqw256k | page | 4.09ms | 5.21ms | 5.21ms | 5.28ms |
| seqw256k | block | 5.20ms | 5.21ms | 5.28ms | 5.28ms |
| randw4k | page | 208µs | 17µs | 5.41ms | 5.47ms |
| randw4k | block | 5.24ms | 5.21ms | 6.52ms | 6.59ms |

**해석**
- page 4k p50 17~18µs: write buffer가 받고 바로 완료. GC나 erase로 buffer가 찰 때만 p99에 ms
- block 4k는 **p50부터 5.21ms**: 쓰기마다 merge라 buffer가 항상 참. 꼬리 지연이 아니라 모든 요청이 느림
- 256k는 page, block 모두 p50 5.21ms: 요청 하나가 block 하나를 채우고 erase 1번 유발

<div style="page-break-after: always;"></div>

### 결과 ④: 정렬이 어긋난 256k 쓰기

- fio `--offset=4k`로 시작만 page 1개 밀면 256k 요청마다 logical block 두 개에 걸침 (예: LPN 1~64 = LBN 0의 offset 1~63 + LBN 1의 offset 0)
- 예상: 요청당 merge 1번 → 2번. WAF 2

![[bm_align.png|720]]

| 축 | 설명 |
|---|---|
| x축 | 정렬(offset 0, 기존 seqw256k) / 4k 어긋남(offset 4k) |
| y축 | 왼쪽부터 WAF, 처리량(MB/s), p50 지연(ms) |
| 막대 | 파랑 page, 주황 block |

**결과**

| case | 매핑 | merge | WAF | 처리량 | p50 |
|---|---|---|---|---|---|
| 정렬 | block | 4,096 | 1.000 | 47.3MB/s | 5.21ms |
| 4k 어긋남 | block | **8,192** | **2.000** | **22.3MB/s** | **11.08ms** |
| 정렬 / 어긋남 | page | — | 1.000 / 1.000 | 59.9 / 59.9MB/s | 5.21 / 5.21ms |

**해석**

- block: **merge가 2배** → WAF·erase 2배, 처리량 약 1/2, 지연 약 2배. 예상과 일치
- page: 정렬과 무관 (logical block 경계가 없음)
- 지연 11.08ms는 merge 2번(10.6ms)보다 0.5ms 김. 복사 page 읽기로 추정
- 실제 파일시스템은 256KB 정렬을 보장하지 않으므로 seqw256k의 WAF 1은 최선의 경우

<div style="page-break-after: always;"></div>

### 결과 ⑤: 읽기

| case    | 매핑    | IOPS   | 평균   | p50  | p99    |
| ------- | ----- | ------ | ---- | ---- | ------ |
| seqr4k  | page  | 12,237 | 75µs | 79µs | 84.5µs |
| seqr4k  | block | 12,269 | 75µs | 79µs | 84.5µs |
| randr4k | page  | 12,176 | 75µs | 79µs | 84.5µs |
| randr4k | block | 12,149 | 75µs | 79µs | 84.5µs |

**해석**

- 예상대로 동일 (차이 0.5% 이내). 매핑 조회는 DRAM 배열 접근이라 비용 0, 데이터 읽기는 둘 다 NAND read 1번
- 순차·랜덤도 동일. 1ch × 1LUN, QD1이라 병렬성이 없어 주소 패턴이 읽기 시간에 무관
- block mapping의 읽기 이점(작은 매핑 테이블)은 **DFTL처럼 매핑을 다 못 올리는 경우와 비교해야** 드러남

<div style="page-break-after: always;"></div>

## 3. 정리: 매핑 메모리와 성능의 관계

![[bm_memory_vs_perf.png|640]]

| 축 | 설명 |
|---|---|
| x축 | block 처리량 ÷ page 처리량 (%). 같은 워크로드는 요청 크기가 같아 IOPS 비율과 동일 |
| y축 | 워크로드. 위 쓰기 4개, 아래 읽기 2개 |
| 점선 | page mapping = 100% |

- 매핑 메모리 4MiB → 32KiB (1/128). 엔트리 수 1/64 × 엔트리 크기 1/2 (`struct ppa` 8바이트 → `uint32_t` 4바이트)

**해석**
- block mapping 비용은 요청이 block 몇 개를 건드리느냐로 거의 결정 (요청 크기와 정렬). 정렬된 큰 순차 쓰기와 읽기만 있으면 사용 가능, 작은 쓰기나 어긋난 쓰기가 섞이면 크게 손해

<div style="page-break-after: always;"></div>

### 1G 측정의 한계와 정상 상태 예상
- 1G 측정에서 차이가 더 벌어진 이유: erase 시점
	- block: merge마다 옛 block을 바로 erase. 빈 block이 남아 있어도 erase
	- page: 빈 block(측정 시작 때 약 1,300개)이 바닥날 때까지 erase를 미룸 → 초반에만 page가 앞섬
- 길게 쓰면 (정상 상태, 계산값·미측정): page의 erase 없는 초반 비중이 사라져 page도 block 하나를 쓸 때마다 erase

| 워크로드 | 1G 측정 | 정상 상태 예상 | 근거 |
|---|---|---|---|
| seqw4k | 1.2% | 약 1.6% (1/64) | page: 64 page마다 5.31ms, block: 4k마다 5.31ms |
| randw4k | 4.1% | 약 5% (1/20) | page WAF 2.59 → 약 3.1 (06 WL base 10G) |
| seqw256k_off4k | 37% | 약 48% | page 5.31ms vs block 11.08ms |
| seqw256k | 79% | 약 100% | 둘 다 요청마다 5.31ms (p50 동일) |
| 읽기 | 100% | 100% | 변화 없음 |

- 길게 써도 4k 쓰기는 page의 1/20 이하. block mapping의 근본 비용은 그대로

<div style="page-break-after: always;"></div>

## 4. 한계와 다음 단계

| 항목                                                  | 상태                              |
| --------------------------------------------------- | ------------------------------- |
| 4k merge에서 옛 block 읽기 시간이 측정에 안 보이는 이유              | 확인 필요                           |
| seqw4k block erase가 200회와 32회 두 무리로 나뉘는 이유          | 확인 완료: FIFO free list 순환 (부록 B) |
| 어긋난 256k에서 지연이 merge 2번보다 0.5ms 긴 이유 (옛 block 읽기인지) | 확인 필요                           |
| page randw4k를 10G로 돌려 정상 상태 WAF 보기                  | 안 함                             |
| 빈 block이 남은 동안 erase 생략                             | 안 함. 쓰기 지연에서 erase 3.5ms 제거 예상  |

<div style="page-break-after: always;"></div>

## 부록 A: 구현

| 영역 | 구현 |
| --- | --- |
| 모드 | `conv_ftl.h`의 `BLK_MAPPING` (1 = block, 0 = 원래 page). 같은 코드로 비교 |
| 매핑 | `bmap[lbn]` → 물리 block 번호. `struct line`에 `lbn`, `woff`, `pend_user`, `erase_cnt` 추가 |
| 쓰기 | `bm_write()`가 LBN 구간으로 분할 → `bm_write_run()`이 이어 쓰기 / 첫 쓰기 / merge. merge = 옛 block 읽기 → 새 block 쓰기 → 옛 block erase |
| 읽기 | `bm_read()`: `bmap`으로 block, offset으로 page |
| 측정 | debugfs `nvmev_bm/erase_cnt` (block별 `erase_cnt, vpc, ipc`), rmmod 때 `block mapping stats` |

코드: `MECCA/5.blockmapping/구현`. 수정 지점은 `BM Modded`로 검색

| 단계 | 원래 `conv_write()` | 바뀐 `bm_write()` |
|---|---|---|
| 쓸 위치 | write pointer가 가리키는 빈 page | `bmap[lbn]` block의 정해진 offset |
| 옛 데이터 | invalid 표시만, 나중에 GC가 옮김 | 덮어쓸 때 block째로 옮김 (merge) |
| 빈 공간 회수 | free block 2개 이하면 GC | merge 끝에 옛 block 즉시 erase |
| 위치 기억 | 전역 write pointer 2개 | block마다 `woff` |

<div style="page-break-after: always;"></div>

## 부록 B: block별 erase 분포

![[bm_erase_dist.png|720]]

| case | 매핑 | 최대 | 0회 block | 분포 |
|---|---|---|---|---|
| seqw4k | page | 1 | 5,396 | 1회 2,796개 |
| seqw4k | block | **201** | 2,811 | 200회+ 653개, 32회 3,464개, 1~31회 1,264개 |
| randw4k | page | 3 | 198 | 대부분 1~2회 |
| randw4k | block | 52 | 0 | 평균 32 |

- block mapping은 merge마다 erase라 erase 총량이 page의 약 94배 (seqw4k 262,144 vs 2,796)
- block seqw4k: FIFO free list를 도는 약 1,306개 block에 erase 집중 (최대 201). 측정 범위 밖 LBN의 block은 0회. 같은 규칙의 시뮬레이션과 분포 일치
- page seqw4k 최대 1: 1G가 범위의 0.6바퀴라 다시 지워질 일 없음. 06 WL base(10G, 범위 5%)에서는 page도 최대 100까지 몰림
- block randw4k: LBN 순서가 무작위라 고르게 분포
