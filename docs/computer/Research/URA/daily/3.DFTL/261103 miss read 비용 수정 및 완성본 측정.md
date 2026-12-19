---
tags:
  - computer/Research
date: 2026-11-03
---
결과 정리는 [[../../results/05 DFTL 실험 결과|05 DFTL 실험 결과]], 구현은 [[260824 DFTL 구현]] 참고.

## 오늘 한 것

1. `05 DFTL 실험 결과` 노트를 제출용으로 정리하다가, CMT miss의 read 시간이 0으로 들어가 있는 문제를 발견
2. 원인 확인 후 코드 수정
3. 수정한 코드(DFTL 완성본, batch와 SLRU 모두 켬)로 Baseline과 비교하는 실험 시작

## 발견한 문제: miss의 read 시간이 0

- `check_cmt_table()`은 miss마다 `flash_read_time = pg_rd_lat[CELL_TYPE_CSB]`를 더한다.
- 970 Pro 설정(`ssd_config.h`)은 MLC라서 `NAND_READ_LATENCY_CSB (0) //not used`로 되어 있다. 이 SSD에는 중간 비트(CSB) page가 없고, `get_cell`도 LSB/MSB만 돌려줘서 CSB 칸은 한 번도 읽히지 않는다.
- 로컬의 `ssd_config.h` 세 개(upstream, GC 공유자료 두 개)가 모두 같은 값이었다. 서버 파일은 직접 열어보지 못했다.
- 결과: miss의 매핑 page read 비용이 0이고, dirty victim flush의 write 비용(`pg_wr_lat` = 185µs)만 더해지고 있었다. 그래서 결과 1의 Baseline 대 DFTL 차이(−0.05%)는 오버헤드 측정이 아니라 동작 확인으로만 읽어야 한다.
- hit rate와 GMT write 횟수(결과 2, 3의 카운트)는 비용 모델과 무관해서 영향이 없다.
- DFTL 코드가 하필 CSB를 읽은 이유는 기록이 없어 모른다. 설정이 틀린 것이 아니라 읽는 칸이 틀렸다.

## 수정

### read 시간

```c
uint64_t flash_read_time = conv_ftl->ssd->sp.pg_rd_lat[CELL_TYPE_LSB];
```

- 값은 `NAND_READ_LATENCY_LSB` = 36013 − 6000 = 30,013ns.
- LSB를 고른 이유: 매핑 page가 LSB page인지 MSB page인지 정해져 있지 않다. MSB(42,013ns)보다 짧은 LSB를 써서 오버헤드를 작게 잡은 하한으로 한다. 두 값의 차이는 ±6µs 수준이다.
- `pg_4kb_rd_lat[LSB]`(29,760ns)와는 253ns 차이라 결과에 영향이 없다. page 단위 read 시간인 `pg_rd_lat`을 그대로 썼다.
- LSB와 MSB: 한 셀이 2비트를 저장하는 MLC에서 아래 비트가 LSB, 위 비트가 MSB이고, MSB를 읽는 데 조금 더 걸린다.

### batch 스캔

서버에 올릴 파일에서 batch update의 순회 방식이 수정 전 버전(CMT 전체 리스트 순회, O(CMT 크기))이었다. 9월 21일에 고친 방식(그룹 구간만 순회)으로 다시 바꿨다.

```c
#if ENABLE_BATCH
	uint64_t group_start = ((victim - conv_ftl->maptbl) / GROUP_SIZE) * GROUP_SIZE;
	uint64_t group_end = group_start + GROUP_SIZE;
	uint64_t i;

	for (i = group_start; i < group_end; i++) {
		struct cmt_entry *iter = &conv_ftl->maptbl[i];
		if (iter->is_cache && iter->dirty_bit) {
			iter->dirty_bit = false;
			conv_ftl->cmt_batch_flush_count++;
		}
	}
#endif
```

- 배열 인덱스로 같은 그룹(1024개)만 보므로 LRU와 SLRU 모두 같은 코드로 처리되고, `#if ENABLE_SLRU` 분기가 필요 없다.
- `MECCA\2.DFTL\구현\conv_ftl.c`(9월 28일)는 수정 전 코드가 들어 있는 옛 사본이었다. 최신 파일은 `MECCA\dftl\conv_ftl.c`로 옮겨 정리했다.

## latency 부과 규칙에서 확인한 것

- hit은 0, miss는 `flash_read_time`, victim이 dirty면 거기에 `flash_write_time`을 더한다(read와 write 요청이 같은 함수와 같은 규칙).
- `flash_write_time` = `pg_wr_lat` = `NAND_PROG_LATENCY` = 185µs. 호스트 write가 NAND에 내려갈 때와 같은 page program 시간이다.
- Baseline(`ENABLE_DFTL=0`)은 `check_cmt_table()`이 즉시 0을 반환한다. 매핑 조회 비용만 0이고 호스트 데이터의 NAND 시간과 GC 비용은 그대로 들어간다.
- **write 요청은 CMT 시간이 NAND 발행 시각(`swr.stime`)에 더해지고, `WRITE_EARLY_COMPLETION=1`이라 호스트 latency에는 직접 반영되지 않는다.** read 요청은 완료 시각(`srd.stime`)에 바로 더해진다. 결과 1이 randwrite라서 CMT 비용이 안 보였던 이유로 추정한다.
- read 요청이 unmapped LPN을 읽으면 `continue`로 넘어가 latency가 0이 되므로, randread 전에 범위를 먼저 채워야 한다.

## 실험 설계 (결과 4)

결과 1~3은 그대로 두고, read 경로를 재는 실험을 결과 4로 추가한다.

| 항목 | 값 |
|---|---|
| 비교 | Baseline (`ENABLE_DFTL 0`) 대 DFTL 완성본 (`ENABLE_DFTL 1`, `ENABLE_BATCH 1`, `ENABLE_SLRU 1`) |
| 주소 범위 | 256M |
| 분포 | zipf 0.9, `--norandommap=1`, libaio, `iodepth=1`, `IO_SIZE=10G` |
| 워크로드 | randwrite 측정, 256M 순차 채우기, randread 측정 (같은 모듈 세션 안에서 순서대로) |
| 반복 | 각 1회 (시간 부족) |
| CMT | 16K entry (64MB 커버), `GROUP_SIZE` 1024 |

- 채우기(`--rw=write`)는 준비 단계이고 측정하지 않는다.
- 모듈을 중간에 내리면 채운 데이터가 사라지므로 세 단계 사이에 `rmmod`는 하지 않는다. hit/miss 로그는 `rmmod`할 때만 찍히므로 세 단계가 합쳐진 값이 나온다.
- 기대 효과: randread에서 miss 비율 약 26% × 30µs ≈ 평균 +8µs. randwrite에서는 차이가 거의 없을 것으로 예상.
- read 전용 워크로드에서는 flush가 거의 일어나지 않아 batch와 SLRU의 득실은 이 결과로 판단하지 않는다.

fio는 `one.sh`(randwrite), `two.sh`(채우기), `three.sh`(randread) 세 스크립트로 나눠 돌렸다. 결과는 `./logfiles/${NAME}_rw_summary.txt`, `${NAME}_rr_summary.txt` (`NAME`은 DFTL이면 `dftl`, Baseline이면 `base`).

## 진행 상황

### DFTL 완성본 (1 1 1) — 측정 완료

모듈 로드 후 randwrite, 채우기, randread를 연달아 실행하고 `rmmod`.

| 항목 | 값 |
|---|---|
| `gc_count` | **0** |
| `free_line_cnt` | 5,566 (전체 8,192) |
| `cmt_hit_count` | 4,003,964 |
| `cmt_miss_count` | 1,305,839 |
| 합계 | 5,309,803 |

- GC는 일어나지 않았다.
- 기대한 IO 수는 randwrite 2,621,440 + 채우기 65,536 + randread 2,621,440 = 5,308,416. 합계가 1,387 더 많은데, 앞서 확인한 프로빙 읽기 831에 약간의 읽기가 더해진 값으로 본다. 세 단계가 모두 실행됐다.
- 전체 hit rate는 약 75.4%이지만 세 단계를 합친 값이라 randread만의 hit rate는 알 수 없다.

fio 결과 (`MECCA\dftl\5. 최종`, 각 2,621,440 IO, 1회):

| latency (ns) | randwrite | randread |
|---|---|---|
| 평균 | 22,315.4 | 82,318.2 |
| p1 | 14,016 | 68,096 |
| p10 | 14,400 | 69,120 |
| p30 | 14,784 | 70,144 |
| p50 | 15,168 | 80,384 |
| p70 | 15,680 | 82,432 |
| p80 | 16,512 | 98,816 |
| p90 | 68,096 | 111,104 |
| p95 | 75,264 | 111,104 |
| p99 | 79,360 | 113,152 |
| p99.9 | 83,456 | 119,296 |

- **randwrite**: 기존 DFTL 기본형(read 비용 0, batch/SLRU 끔)의 평균 22,138 대비 +0.8%로 노이즈 수준이고 percentile도 거의 같다. write 경로는 early completion이라 read 비용을 넣어도 호스트 latency가 안 바뀐다는 예상과 맞다.
- **randread**: p1~p40이 약 69~71µs, p50~p70이 약 80~82µs, p80 약 99µs, p90 이상 약 111µs로 계단 모양이다. 앞의 두 계단은 hit일 때 LSB page(약 69µs)와 MSB page(약 81µs) 읽기의 차이(약 12µs)이고, 뒤의 두 계단은 각각에 miss 비용 약 30µs가 더해진 값(99, 111)으로 읽힌다. miss 비용이 read 요청의 호스트 latency에 반영된다는 것이 분포로 확인된다.
- 평균 82.3µs를 hit 평균(약 75µs)과 miss 비율(약 25%) × 30µs로 풀어도 맞는다.

### Baseline (`ENABLE_DFTL 0`) — 측정 완료

`ENABLE_DFTL 0`으로 클린 빌드 후 같은 세 단계를 `NAME=base`로 돌렸다.

| 항목 | 값 |
|---|---|
| `gc_count` | 0 |
| `free_line_cnt` | 5,566 (DFTL과 같음, 같은 양을 썼다는 간접 확인) |
| `cmt_hit_count`, `cmt_miss_count` | 0, 0 (`ENABLE_DFTL 0`이면 카운터가 올라가지 않음) |

### Baseline 대 DFTL 완성본

| | Baseline | DFTL | 차이 |
|---|---|---|---|
| randread 평균 | 75,146.0 ns | 82,318.2 ns | **+7,172 ns (+9.5%)** |
| randwrite 평균 | 22,303.7 ns | 22,315.4 ns | +0.05% |

![[dftl_final_randread.png|640]]

![[dftl_final_randwrite.png|640]]

- **randread**: Baseline은 약 69~71µs와 약 80~82µs 두 계단(LSB와 MSB page 읽기)이고, DFTL은 거기에 miss 비용 약 30µs가 더해진 두 계단(약 99µs, 약 111µs)이 p80 이후에 추가로 나타난다. p90 이후 차이가 +34% 안팎으로 가장 크다.
- 평균 차이 7,172ns ÷ 30,013ns ≈ 23.9%로, 이 비율만큼 miss가 있었다는 뜻이다. 전체 로그의 miss 비율 24.6%(세 단계 합산)와 가깝다.
- **randwrite**: 평균과 percentile 모두 ±1.5% 안이라 노이즈 수준이다. write 요청에서는 CMT 비용이 호스트 latency에 반영되지 않는다는 예상과 같다.
- 각 조건 1회 측정이라 randwrite의 ±1% 안팎 차이는 노이즈와 구분할 수 없다. randread의 +9.5%는 노이즈(0.4~0.9%)보다 훨씬 커서 한 번으로도 방향이 분명하다.
- read 전용 워크로드라 flush가 거의 없어서 batch와 SLRU의 득실은 이 결과로 판단하지 않는다.

## 겪은 문제

- 서버에 올릴 파일이 어느 버전인지 헷갈렸다. `MECCA\2.DFTL\구현\conv_ftl.c`는 9월 28일 옛 사본(batch 수정 전)이었고, 최신 파일은 `dftl\conv_ftl.c`(오늘 수정)였다. 최신본을 `MECCA\dftl`로 옮겼다.
- `one.sh`를 에디터에서 저장하지 않아 `./one.sh`가 아무 일 없이 바로 끝났다. 저장 후 정상 실행. `./logfiles` 폴더가 없으면 fio의 `--output`이 실패하므로 스크립트에 `mkdir -p`를 넣었다.
- 스크립트 실행 권한은 `chmod +x one.sh two.sh three.sh`로 줬다.
- 서버를 다른 사람이 쓰는지는 `w`, `ps aux | grep fio`, `lsmod | grep nvmev`로 확인한다.

## 앞으로

1. (완료) 네 개의 summary 파일 정리, `05 DFTL 실험 결과`에 결과 4와 그래프 추가
2. 서버의 `ssd_config.h`에서 `NAND_READ_LATENCY_CSB` 값을 직접 확인 (`grep -n "NAND_READ_LATENCY_CSB" ssd_config.h`)
3. 환경 정보(`insmod` 옵션의 `memmap_start`, `memmap_size`, `cpus`, 채널/LUN 구성)를 노트의 실험 조건에 기입
