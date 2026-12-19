# computer/URA/results 이력

`daily/`의 일지들을 바탕으로 실험별 최종 결과만 순번(01~07)으로 정리한 폴더. 시행착오와 중간 기록은 `daily/`에 남기고 여기에는 확정된 결과만 둔다.

- 01~03: NVMeVirt 기반 GC(Garbage Collection) 정책 실험. 기초 검증, FIFO vs Greedy, High/Low Watermark(시간축을 보정한 최종 결과)
- 04: DFTL 논문 정리 (Templates/Paper.md 서식, 목차는 한글로 번역)
- 05: DFTL 실험 결과. Baseline 비교, 주소 범위별 hit rate, batch update의 GMT write 감소를 한 노트로 합침
- 06: Wear Leveling 중간 결과 (2026-11-13). dynamic + static wear leveling과 원본(base)을 workload 5개로 비교. dynamic/static 분리 실험 전 단계
- 07: Block Mapping 실험 결과 (2026-11-20). naive block mapping과 page mapping(원본)을 workload 5개로 비교. DFTL 발표 자료(`MECCA/2.DFTL/DFTL_experiment_slides.pdf`) 구성을 따름

링크 정리(2026-10-08): 폴더 재구성 후 깨진 위키링크 경로 수정.

결과 정리(2026-11-02): 시행착오 단계였던 기존 03(Watermark 1~3차)과 04(시간축 보정 재검증)를 03 하나로 합치고, 기존 05·06을 04·05로 당겼다. 기존 07·08(DFTL batch update, CMT vs Baseline)은 새 실험 결과와 함께 06 하나로 합쳤고, 실행하지 않은 계획 노트(기존 09)는 뺐다. 지운 노트는 `MECCA/_results_백업_2026-11-02`에 보관.

결과 정리(2026-11-13): 3인 교차검증 노트(기존 04)를 빼고 03의 링크를 지웠다. 기존 05·06·07을 04·05·06으로 당기고, daily 노트의 링크도 새 이름으로 고쳤다. 지운 노트는 `MECCA/_results_백업_2026-11-13`에 보관.
