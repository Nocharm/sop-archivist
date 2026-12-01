# F11 — 결과물 Excel: 첨부 9열 + Tracking 시트, 파싱 태그 없음
> 먼저 [`00-common.md`](00-common.md)를 읽는다(메타 · 전역 제약 G1~G16 · 브랜치 표 · 끌어 놓기 규칙 §5). 그림은 [`visual.html#F11`](visual.html#F11) — 장면을 여러 장으로 펼친 참고용이고, 어긋나면 이 글이 기준이다.

| 브랜치 | 요구 | 의존 | 크기 | 스키마 | 상태 |
|---|---|---|---|---|---|
| `feat/excel-attachment` | F11-R1~R11 | F10 · T/F 양식 확정 | 대 | 없음 | 승인(양식 확정 뒤) |

**근거**: #11 · #12 · #18 · #22 · #23 · #24 · #25 · #26, 슬라이드 6(실제 SOP 예시 — 원본은 저장소에 넣지 않는다), 회의 결정 2.
**결정 [U]**: 01 p8-step(가장 가까운 번호) · p8-pair(한 행 EN↵KO) · p8-table(캡션 한/영 나눠 표 행에만) · p8-sys(Tracking 시트) · p8-desc(Old 원문 그대로), 02 메모 f(파싱 태그 빼기). **양식은 T/F 메일로 확정한 뒤 반영**(메일 초안은 사용자가 가지고 있음 — 이 세션 범위 밖).

**현재 동작(사실)**: 20열(`BE/sop/sheet_model.py:41-68`: Row · Old doc · Ver. · Location · Unit ID · Old text · Destination · New doc · New doc title · Place · No. · New text · AI suggestion · Change · Remark · Status · Confirmed by · Confirmed at · Group ID · Checks). Location = `§절 · Paragraph/Table n · R C · p.N`(`outputs.py` `_format_place` 1037-1068). 표 행 글 = 캡션 + `[3x2]`이고 캡션 행이 또 나온다(`_format_source_text` 1073-1084). 짝은 같은 Row 두 행(`_build_old_group` 1331-1347). 번호 칸 값은 `numbering.get_number`에 이미 있음(문단 Excel Section No.가 씀). 미리보기도 같은 코드.

**요구**
- **F11-R1** 첫 시트 9열: As-is **SOP No.** · **Ver.** · **Step No.** · **Simple Description** / To-be **Doc No.** · **Title** · **Step No.** · **Change summary** · **Justification**.
- **F11-R2** Step No. = 번호 칸 값(`1.1C` · `7.8` · `C-1`). 번호 없는 문단은 가장 가까운 위 번호(꼴은 메일 확정, 예시 `Note of 7.8`).
- **F11-R3** 한/영 짝은 한 행에 EN↵KO.
- **F11-R4** 표: 한 행, Step No. = 표 이름(F10), Description = 캡션 한/영(줄바꿈). 표째(F4)면 칸 행 없음. 캡션 행이 따로 나오지 않는다.
- **F11-R5** Simple Description = Old 원문 그대로.
- **F11-R6** Justification = 지금의 Remark(#12). '내 최근 Remark' 불러 쓰기는 그대로.
- **F11-R7** 첫 시트에 `[3x2]` · `R 9 C 2` · `Paragraph n` · `p.N` · Unit ID를 내지 않는다.
- **F11-R8** Tracking 시트: Row · Unit ID · Location · AI suggestion · Status · Confirmed by · Confirmed at · Group ID · Checks(#11의 세 열 포함).
- **F11-R9** 삭제 줄은 취소선 + 사유 그대로, '제외(제목)'(F8)은 취소선 없이.
- **F11-R10** To-be 자리 이름은 F5-R2 꼴(파싱 자리 대신).
- **F11-R11** Space 미리보기도 같은 코드.

**수용 기준**: 합성 자료로 슬라이드 6과 같은 모양 / 짝 한 행 / 표 한 행, 캡션 한 번 / Tracking 시트 / 미리보기 = 내려받은 파일.
**시험**: `sheet_model` 열 시험, 합성 묶음 골든 파일 [B].
