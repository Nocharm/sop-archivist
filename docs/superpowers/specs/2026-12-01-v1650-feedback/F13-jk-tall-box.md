# F13 — 표가 크면 J/K 이동이 안 됨 (버그)
> 먼저 [`00-common.md`](00-common.md)를 읽는다(메타 · 전역 제약 G1~G16 · 브랜치 표 · 끌어 놓기 규칙 §5). 그림은 [`visual.html#F13`](visual.html#F13) — 장면을 여러 장으로 펼친 참고용이고, 어긋나면 이 글이 기준이다.

| 브랜치 | 요구 | 의존 | 크기 | 스키마 | 상태 |
|---|---|---|---|---|---|
| `fix/assign-jk-tall-box` | F13-R1~R4 | — | 소 | 없음 | 승인 |

**근거**: 12-01 추가 피드백 1. **결정 [U]**: 02 g1-tall(위끝 맞춤 + J는 다음 박스).
**현재 동작(사실)**: `moveRow`(UAP:1616-1656) → `scrollToUnit` · `revealFarElement`(UAP:210-236)가 `assign-paper-unit-`만 찾아 `-piece-`로 그려진 표를 놓침. 큰 박스는 가운데 맞춤(`FE/lib/paper-model.ts:362` `shouldRecenter`). 위끝 규칙은 `reveal-scroll.ts` `getRevealScrollTop`에 이미 있음.

**요구**
- **F13-R1** 표 조각도 찾는다.
- **F13-R2** 화면보다 큰 박스는 위끝을 화면 위에 맞춘다.
- **F13-R3** J를 한 번 더 누르면 다음 박스. 표 안은 스크롤로.
- **F13-R4** Old · New, 한 단 · 양 단 모두.

**수용 기준**: 극단 자료 큰 표에서 J/K로 위끝이 보이고 다음 J로 다음 박스.
