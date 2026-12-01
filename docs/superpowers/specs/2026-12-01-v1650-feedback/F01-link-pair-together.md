# F1 — 짝 한쪽만 골라 이어도 짝째 이어지게 (버그)
> 먼저 [`00-common.md`](00-common.md)를 읽는다(메타 · 전역 제약 G1~G16 · 브랜치 표 · 끌어 놓기 규칙 §5). 그림은 [`visual.html#F1`](visual.html#F1) — 장면을 여러 장으로 펼친 참고용이고, 어긋나면 이 글이 기준이다.

| 브랜치 | 요구 | 의존 | 크기 | 스키마 | 상태 |
|---|---|---|---|---|---|
| `fix/link-pair-together` | F1-R1~R6 | — | 중 | 없음 | 승인 |

**근거**: #9 "한쪽 언어만 매핑해도 다른 언어까지 완료", #19 "한/영 짝은 어느 쪽을 골라도 둘 다 그 스텝으로", 회의 결정 6.
**결정 [U]**: New가 한 언어뿐이면 짝 둘 다 그 문장에(01 p3-nopair). 짝 전체가 한 New에 붙어 있다 풀면 그 New와 같은 언어만 남김(02 b-r3, F2).

**현재 동작(사실)**
- `pickLinkUnits`(`FE/lib/classify-model.ts:356-379, 598-606`)가 고른 New 언어와 같은 Old만 남기고 나머지를 `release_unit_ids`로 보낸다 → **짝이 풀린다**(`BE/sop/decisions.py:384`, `:1611`).
- 한/영 짝 줄을 한 언어뿐인 New에 이을 때 남는 Unit은 확정 저장에서 빼고(`listLinkLeftovers` — 싫으면 422 `hold_required`) `release_unit_ids`로 보낸다(`frontend/CLAUDE.md` 핵심 구조).
- New 쪽은 짝 New가 있으면 함께 들어감(`FE/lib/assign-model.ts:37-43`, `addPartnerTargets` · `readLinkTargets` `UAP/link-command.ts:11`).
- 끌어 놓기도 같은 길: `dropLinkOn`(UAP:2909) → `buildPickBar` → `runLink`.

**요구**
- **F1-R1** Old 짝의 어느 한쪽을 골라 이어도 짝의 모든 Unit을 이음에 싣는다. 잇기 때문에 `release_unit_ids`로 짝 Unit을 보내지 않는다.
- **F1-R2** New에 같은 언어 짝(partner)이 있으면 언어끼리 잇는다(KO→KO, EN→EN).
- **F1-R3** New가 한 언어뿐이면 짝 둘 다 그 New에 잇고, 다른 언어는 '번역 이음'으로 표시한다(지금 표시 문구 재사용 [B]).
- **F1-R4** [D] 짝의 다른 쪽이 이미 다른 New에 이어져 있으면 그 이음도 이번 New로 옮긴다. 띠에 미리 보이고(예: "짝 EN도 C-7 → C-3으로 옮김") Enter로 확정한다.
- **F1-R5** 짝을 푸는 길은 '짝 풀기'(F2 R3 · F14) 하나뿐이다.
- **F1-R6** 이 규칙은 한 함수에 둔다(G10). 클릭 Enter · 끌기 · 추천 받기 · F3 · F4 · F6 · F18이 모두 그 함수를 부른다.

**수용 기준**
- **F1-AC1** KO만 있는 New에 짝을 이으면 두 Unit 모두 이어지고 짝이 남는다.
- **F1-AC2** KO/EN 짝인 New에 이으면 언어끼리 이어진다.
- **F1-AC3** 끌어 놓기(짝 카드)가 같은 결과다.
- **F1-AC4** `Ctrl+Z` 한 번에 두 Unit 모두 되돌아간다.
- **F1-AC5** 이미 풀린 짝은 저절로 다시 맺지 않는다(기존 자료 그대로).

**시험**: `classify-model.test.ts`에 R1~R4 표 시험(짝 · New 한 언어 · New 짝 · 다른 쪽 이음 있음). backend 잇기 저장 시험에 짝 두 Unit을 한 요청으로 받는 경우. 스모크 `assign`: 짝 잇기 단계.
**설명서**: '묶인 문장과 한/영 짝', '잇기' — "이어 갈 New 문장이 한 언어로만 있으면 그 언어의 Old 문장만 이어집니다"(MAN:611 부근)를 R1~R3로 바꾼다.
