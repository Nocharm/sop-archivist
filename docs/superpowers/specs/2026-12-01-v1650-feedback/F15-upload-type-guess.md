# F15 — 업로드 때 SOP/WI를 알아서 골라 두기
> 먼저 [`00-common.md`](00-common.md)를 읽는다(메타 · 전역 제약 G1~G16 · 브랜치 표 · 끌어 놓기 규칙 §5). 그림은 [`visual.html#F15`](visual.html#F15) — 장면을 여러 장으로 펼친 참고용이고, 어긋나면 이 글이 기준이다.

| 브랜치 | 요구 | 의존 | 크기 | 스키마 | 상태 |
|---|---|---|---|---|---|
| `feat/upload-type-guess` | F15-R1~R3 | — | 소 | 없음 | 승인 |

**근거**: 12-01 추가 피드백 4, 02 메모 all(정렬이 아니라 종류 드롭다운의 처음 값). **결정 [U]**: 04 f15-up(번호 머리 + 이름 속 낱말).
**현재 동작(사실)**: `FE/lib/upload-model.ts` `addPickedFiles`가 `docType: "sop"` 고정(:58), `FE/components/documents/upload-modal.tsx:323-350`.
**요구**
- **F15-R1** 처음 값: 파일 이름의 번호가 `WI-`로 시작하거나 이름에 `WI` · `Work Instruction` · `작업지침`이 있으면 WI, 아니면 SOP(낱말은 대소문자 무시 [D]).
- **F15-R2** 사람이 드롭다운으로 바꿀 수 있다.
- **F15-R3** 파일 이름에서 번호를 읽는 규칙이 서버 파일 이름 읽기와 따로면 사본 대조에 넣는다.
**수용 기준**: 합성 파일 이름 넷(`SYNTHETIC_WI-XX-0102_….docx` · 이름에 Work Instruction · 작업지침 · 그냥 SOP).
