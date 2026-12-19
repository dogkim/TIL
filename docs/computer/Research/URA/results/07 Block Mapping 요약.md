---
tags:
  - computer/Research
date: 2026-11-24
---
# Block Mapping 실험 요약

NVMeVirt naive block mapping vs page mapping(원본 `conv_ftl`). 전체 내용: [[07 Block Mapping 실험 결과]]

## 1. block mapping 동작

![[bm_addr.png|640]]

- 매핑 단위: page mapping은 4KB page마다(`maptbl[lpn]`, 4MiB), block mapping은 block(256KB = page 64개)마다(`bmap[lbn]`, 32KiB) → **메모리 1/128**
- block 안 page 위치(offset = `lpn % 64`)는 고정. 매핑 표는 block 번호만 바꿈
- block마다 `woff`(다음에 쓸 수 있는 칸)를 둠. offset ≥ `woff`면 같은 block에 이어 쓰기, 아니면 **merge**

![[bm_merge.png|640]]

- merge = 빈 block에 64 page 전부 새로 쓰기(호스트 데이터 + 옛 block에서 복사) → 옛 block erase
- 4k 덮어쓰기: 호스트 1 + 복사 63 → WAF 64. 정렬된 256k: 호스트 64 + 복사 0 → WAF 1
- 별도 GC 없음. merge가 GC 역할

<div style="page-break-after: always;"></div>
## 2. 실험 조건

| 항목 | 설정 |
|---|---|
| 장치 | NVMeVirt 2GB, 1ch × 1LUN, block = 256KB = page 64개, OP 7% |
| NAND | program 185µs, erase 3.5ms, 채널 800MB/s, oneshot page 32KB |
| 부하 | fio QD1, 범위 90%를 256k 순차로 미리 채운 뒤 1G 측정 (모든 쓰기가 덮어쓰기) |
| 비교 | 같은 코드의 `BLK_MAPPING` 0(page) / 1(block) |

| 워크로드 | 패턴 | 보려는 것 |
|---|---|---|
| seqw4k / randw4k | 4k 순차 / 랜덤 쓰기 | block보다 작은 쓰기 |
| seqw256k | 256k 순차 쓰기 | block과 같은 크기 (대조군) |
| seqw256k_off4k | 256k, 시작만 4KB 밀림 | block 경계 정렬의 영향 |
| seqr4k / randr4k | 4k 순차 / 랜덤 읽기 | 읽기 |

## 3. 결과

### ① WAF

![[bm_waf.png|560]]

- block: 4k는 순차·랜덤 모두 **64**, 256k는 1. page: 1, 2.59(랜덤, GC 복사), 1
- block mapping WAF ≈ block 크기 ÷ 요청 크기. 주소 순서와 무관
<div style="page-break-after: always;"></div>
### ② 쓰기 처리량

![[bm_write_bw.png|560]]

> block IOPS: 4k 190, 256k 189 (같음) → 처리량은 요청 크기에 비례

- block: 4k **0.74MB/s** (page의 1/81), 256k 47.3MB/s (page의 79%)
- 요청 하나 = merge 1번 = 64 page 쓰기 1.81ms + erase 3.5ms = **5.31ms** → 예상 188 IOPS, 측정 189·190
- 256k에서 page가 빠른 이유: page는 측정 초반 빈 block 약 1,300개를 erase 없이 씀. block은 merge마다 즉시 erase

### ③ 쓰기 지연

![[bm_write_latency.png|640]]

- page 4k p50 17~18µs (write buffer가 받고 바로 완료). block 4k는 **p50부터 5.21ms**
- block은 꼬리 지연이 아니라 모든 요청이 느림

<div style="page-break-after: always;"></div>


### ④ 정렬이 어긋난 256k

![[bm_align.png|640]]

- `--offset=4k`로 요청마다 block 두 개에 걸침 → **merge 2배**: WAF 2, 처리량 22.3MB/s (정렬 대비 0.47배), p50 11.08ms
- page는 정렬과 무관. 실제 파일시스템은 256KB 정렬을 보장하지 않음

### ⑤ 읽기

- IOPS 약 12,200, p50 79µs로 page와 block이 같음 (차이 0.5% 이내)
- 이 설정에서는 매핑 조회 비용이 0이라 작은 매핑 테이블의 이점이 안 보임. DFTL처럼 매핑을 다 못 올리는 경우와 비교해야 드러남

## 4. 정리

![[bm_memory_vs_perf.png|560]]

> 막대 = block 처리량 ÷ page 처리량. 점선 = page mapping 100%

- 메모리 1/128의 대가는 워크로드에 따라 0~99%
- block mapping 비용은 **요청이 건드린 block 수**(요청 크기와 정렬)로 결정. 정렬된 큰 순차 쓰기와 읽기만 있으면 쓸 만하지만, 작은 쓰기나 어긋난 쓰기가 섞이면 크게 손해
- block erase도 merge마다 발생해 page의 약 94배 (seqw4k). 순환하는 일부 block에 몰림 (최대 201회)

## 5. 한계와 다음 단계

- 1G 측정이라 page가 초반 erase 생략으로 유리. 길게 쓰면 seqw4k 1.2% → 약 1.6%, seqw256k 79% → 약 100%로 예상 (미측정)
- 구현이 merge마다 옛 block을 즉시 erase. erase를 미루면 초반 차이 해소 예상
- 4k merge의 옛 block 읽기(약 0.6ms)가 측정에 안 보이는 이유는 확인 필요
- 다음: hybrid(log block), DFTL과 읽기 비교
