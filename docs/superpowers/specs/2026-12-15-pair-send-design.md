# 여럿 고른 보내기 — 1:1 차례로 짝짓기 · 여럿 고름 띠 (설계)

> 상태: 설계(2026-12-15). 시안은 아티팩트 "여럿:여럿 1:1 보내기" 4판(사용자 답 db `answers/main` · `v2` · `v3` · `v4`). main에 머지되면 결정만 제품 명세 §2.3으로 옮기고 이 문서는 지운다(`docs/README.md` "문서 정리 정책").

## 1. 왜

배정 화면에서 As-is N개와 To-be M개를 함께 고르고 보내면 지금은 **곱하기**다 — As-is 하나하나가 To-be 전부로 가서(Split) N×M 행이 생긴다. 두 문서의 문단 차례가 같을 때(새 SOP가 옛 SOP를 거의 그대로 옮긴 절) 사람이 바라는 것은 **차례대로 1:1**인데, 지금은 문단마다 한 번씩 보내야 한다. 또 Send 탭은 여럿을 골라도 커서 문단 하나만 보여서 5:5와 5:1이 글자까지 같다 — 무엇을 골랐는지 모른 채 보낸다.

## 2. 정한 것 (사용자 답, 2026-12-15)

| # | 결정 | 출처 |
|---|---|---|
| P1 | 여럿:여럿(양쪽 모두 2개 이상)에서 Enter · **Send** · **Also to…**는 **보내기 창**을 연다. 창에서 **Pair in order (1:1)**이 기본으로 골라져 있어 Enter 한 번 더로 보낸다. 다른 선택지는 **Every to every**(지금의 곱하기) | main.enter=modal, nxm=default11 |
| P2 | 수가 달라도 단추를 막지 않는다. 짝 없는 쪽의 기본은 **그대로 두기**(As-is는 Unassigned로 남고, To-be는 받지 않음) | mismatch, main.leftover=leave |
| P3 | 창 안 고치기 도구는 둘 — **↓ 밀기**(그 칸부터 그쪽만 한 행씩 내림, Shift+누르기는 당김) · **⇅ 스왑**(To-be끼리만 — 아래 행과, 또는 체크한 두 행끼리). 행 단추 + 체크한 행 일괄 도구 둘 다 | main.tools=both, memo, v2.swapside=tobe |
| P4 | 밀어서 빈 칸은 메뉴 두 가지 — **Not sent**(짝 없이 둠) · **Join ⟨위 행⟩ above**(위 행과 묶음 → 1:2 또는 2:1, 아래는 이어서 1:1) | v3 memo, v4.join=ok |
| P5 | 이미 보낸 것이 끼어 있으면 창 위에 「n already sent」 줄과 **Replace** · **Skip it** · **Add**. 기본은 연 단추의 뜻 — Send/Enter면 Replace, Also to…/Ctrl+Enter면 Add. 행에는 지금 보낸 곳을 `now → X`로(Replace면 지울 것이라 빨간 줄) | v3.sentdefault=byButton |
| P6 | 고른 덩어리 테두리 왼쪽 위에 수 뱃지 — 「5 paragraphs」 · 「3 lines」 | main.badge=words |
| P7 | 여럿 고르는 동안(5:5 · 1:N · N:1 모두) Send 탭 위쪽이 **진한 띠**(톤 B — 상단 막대의 chrome 색): 큰 수(As-is → To-be), 쪽마다 문서 이름과 고른 목록(이미 보낸 As-is에 `sent`), 끝 줄에 Enter가 무엇을 하는지 | v2.tone=B, 사용자 요청 |
| P8 | 여럿 고르는 동안 추천(SUGGESTED)은 숨긴다. N:1 · N:N은 섹션 글 · SENT TO까지 비우고 「한 문단을 고르면 다시 나온다」 한 줄. 1:N은 As-is 하나라 글과 SENT TO는 남긴다(Enter가 그것을 바꾸므로) | v2 memo, 4판 시안 |
| P9 | 줄 단위도 같다 — 한 문단 안의 줄 여럿 : To-be 줄 여럿이면 같은 창(줄과 문단을 섞어 고르는 일은 지금처럼 없다) | main.lines=now |
| P10 | 1:N · N:1은 창 없이 지금처럼 바로 보낸다 | 시안 ② |
| P11 | 항목이 매우 많거나 글이 매우 긴 경우도 함께 시험해 구현한다 | v4 memo |
| P12 | **As-is는 Tree 차례로 고정**, 고치기 도구는 To-be 칸에만 — ↓ 밀기(Shift 당기기) · ⇅ 바꾸기 · ⤒ 위 행에 얹기(1:2, 한 칸에 쌓임) · ⤓ 떼기. P3의 As-is 밀기와 P4의 1:2 Join을 대신한다(2:1은 P4 그대로 — 빈 To-be 칸에서 Join). 글쇠 `]` 밀기 · `[` 얹기(Shift는 각각 당기기 · 떼기). As-is보다 남는 To-be는 맨 아래 **Not sent** | 2026-12-15 시안 "As-is 고정" db answers/latest q1~q3 = a |

## 3. 서버 — op `pairs` 하나

### 3.1 왜 새 op인가

짝마다 `set` op를 보내면 `MAX_OPS = 10`에 걸리고, 저장을 나누면 Ctrl+Z가 짝마다 따로 된다. Batch(`exact_match.send_exact_matches`)는 서버가 op를 지어 `apply_mapping_ops`를 한 번 부르지만, 짝은 사람이 창에서 정한 것이라 서버가 다시 판정할 것이 없다. 그래서 **저장 API(`POST /bundles/{id}/mappings/save`)에 op 종류 하나를 더한다** — 새 엔드포인트 · 새 되돌리기 없음, 다시 하기(`redo-model`)도 명령을 그대로 다시 세우니 그대로 된다.

### 3.2 꼴

```python
class PairItem(_StrictModel):
    sources: Annotated[list[SourceIn], Field(min_length=1, max_length=MAX_TARGETS)]   # 2:1 Join이면 둘
    targets: Targets                                                                  # 1:2 Join이면 둘

class PairOp(_StrictModel):
    """짝마다 그 As-is의 대상을 바꾸거나(set) 더한다(add) — 사람이 창에서 정한 짝 그대로(서버는 짝을 다시 정하지 않는다)."""
    op: Literal["pairs"]
    mode: Literal["set", "add"]
    items: Annotated[list[PairItem], Field(min_length=1, max_length=MAX_SOURCES)]
    justification_extra / justification_base / origin   # SetOp와 같다 — 사유는 모든 짝에
```

- 한 As-is 대상은 한 op의 짝 하나에만 — 겹치면 422(`pair_source_repeated`, `raise_rule` + `rule.pair_source_repeated` en · ko). 같은 대상의 set이 둘이면 뒤가 앞을 지워 사람이 본 것과 달라진다.
- 짝마다 행 수(출발 × 대상)의 합은 `MAX_PAIR_ROWS = 4000` 아래(최악 묶음 1,300 문단 × 1:2 여유) — 넘으면 422 `pair_rows_over`.
- `apply_mapping_ops` 맨 앞에서 `pairs`를 짝마다 `SetOp` · `AddOp`로 **펼친다**(`_expand_pair_ops`) — 뒤의 검사(`_check_sources` · 대상 꼴 · To-be 문단 · 줄) · 새로 더함 표시 지우기 · 기록 · 예시 새로 고침이 그대로 돈다. 저장 한 번 = 기록 한 줄 = 되돌리기 한 번.
- 짝마다 `flush`는 출발이 겹치지 않으니 필요 없다 — 펼친 op가 `pairs`에서 왔으면 마지막에 한 번만(긴 묶음에서 2,000번 flush를 피한다, 4절 시험으로 잰다).
- Skip it은 화면이 그 짝을 싣지 않는 것이다(서버 일 없음). Every to every는 지금의 `set` · `add` op(대상 20 상한 그대로).
- 표 · 그림 게이트(사용자 결정 2026-12-15 — 안 A): 고른 **줄**에 표 줄 · 오브젝트 시작 줄이 끼면(`paragraph-model.shouldAskObjectGate`) 창의 **Pair in order를 끄고** 까닭 한 줄(「표 · 그림 줄이 끼어 1:1로 보낼 수 없습니다 — 표를 먼저 보내거나 Every to every」), Every to every는 지금처럼 게이트를 묻는다. 게이트는 고른 줄을 오브젝트 하나로 묶는 길이라 줄마다 짝지으면 다른 일을 한다. 문단 단위 짝(표 · 그림 문단 포함)은 상관없다. 표 덩어리를 창에서 한 행으로 접는 안(C)은 실제로 자주 부딪치면 따로 스텝.

### 3.3 API 계약 · 문서

`docs/architecture/api-contract.md` 매핑 저장 절에 op `pairs` 한 줄, `docs/architecture/backend.md` 5.7에 펼치기 한 줄.

## 4. 화면

### 4.1 순수 모델 `lib/pair-send-model.ts` (새 파일, 시험)

- `PairRow = { asis: SourceRef | null; tobe: TargetInput | null; joined: boolean }` — joined는 「위 행과 묶음」.
- `buildPairRows(sources, targets)` — Tree 차례로 나란히(남는 쪽은 짝 없는 행).
- `pushDown(rows, at, side)` · `pullUp(rows, at, side)` · `swapTobe(rows, a, b)` · `setGap(rows, at, "none" | "join")` — 모두 새 배열.
- `listPairItems(rows, sentChoice, sentIds)` → `PairItem[]`(joined 행은 위 짝에 합침, Skip it이면 이미 보낸 출발 빼기, 짝 없는 행 빼기).
- `summarizePairs(rows)` — 창 위 작은 글(「5 pairs」 · 「7.1 → 2 · 3 pairs · 1 left over」)과 경고(Split이 되는 As-is, 남는 As-is).
- 이미 보낸 것인지는 서버가 푼 `ParagraphState.targets`(줄이면 `line_targets`)가 비었는지만 본다 — 판정 사본 아님.

### 4.2 여럿 고름 띠 `components/assign/multi-pick-head.tsx` (새 파일)

- `pick-panel.tsx`가 양쪽 고른 수 중 하나라도 2 이상이면 지금 머리(`assign-panel-head`) 대신 그린다. 색은 `--chrome` · `--chrome-ink` · `--chrome-line` 토큰(다크는 토큰이 바꾼다).
- 쪽마다 문서별로 묶은 목록 — 많으면 띠 안에서 굴림(최대 높이 고정), 긴 제목은 한 줄 말줄임 + `useDelegatedTip`.
- 끝 줄: 1:N 「Enter sends 7.1 to all 3 (Split)」, N:1 「Enter sends all 5 to 1.2」, N:N 「Enter opens Pair in order (1:1)」 — 이미 보낸 것이 있으면 「replaces …」 · Ctrl+Enter 「adds」.
- 아래 몸통은 P8대로 — `recommend-list`를 그리지 않고, N:1 · N:N은 빈 줄 하나.
- testid: `assign-multi-head` · `assign-multi-count` · `assign-multi-asis-<id>` · `assign-multi-tobe-<id>`.

### 4.3 수 뱃지

`paragraph-tree.tsx`의 고른 덩어리 첫 줄(`data-sel-first`)에 「n paragraphs」 · 「n lines」 — 덩어리마다(Ctrl로 떨어진 덩어리는 각자 수, 문서 경계에서 끊긴 덩어리도 각자). 수는 그 덩어리의 줄 수. 표시는 CSS(`::before` + `data-sel-count`)라 이펙트가 늘지 않는다.

### 4.4 보내기 창 `components/assign/pair-send-dialog.tsx` (새 파일)

- `Modal size="xl"`. 위 두 갈래(Pair in order / Every to every), 이미 보냄 줄(P5), 표(As-is · → · To-be · 행 단추 ↓ · ⇅, 체크칸), 일괄 도구, 경고, 아래 Cancel · Send n pairs.
- 글쇠(사용자 확인 2026-12-15): Enter = 보내기, Esc = 닫기, Space = 커서 행 체크, ↑/↓ = 행 옮기기, `[`/`]` = 밀기 왼쪽/오른쪽(커서 행), `S` = 스왑. 설명서 `{#assign-keys}` 표에 함께.
- **전환 효과(사용자 요청 2026-12-15 — 기능을 눈으로 알게)**: 밀기는 그쪽 칸들이 한 행 아래로 미끄러지고 빈 칸이 점선으로 열린다, 당기기는 반대. 스왑은 두 To-be 칸이 서로의 자리로 엇갈려 옮겨 간다. Join은 행이 위 행 쪽으로 붙으며 왼쪽 세로 줄이 이어지고 `1:2` 꼬리표가 나타난다. Skip it은 그 행이 흐려지고 To-be 칸이 「not sent」로 바뀐다. 두 갈래 전환은 짝 표 ↔ 칩 표가 행 높이를 맞춘 채 바뀐다. 움직임은 공용 `components/ui/motion.tsx`(`useFlip`)만 쓰고 새 이펙트 파일을 두지 않는다, 움직임 줄이기 설정이면 바로 바뀐다. 1,000행이 넘으면 보이는 행에만 건다.
- 큰 목록: 행은 `content-visibility: auto` + `contain-intrinsic-size`(이펙트 없이 보이는 행만 그린다), 글은 한 줄 말줄임 + 툴팁. 1,300행에서 열기 · 밀기가 100ms 안인지 잰다.
- 보내면 쓰기 줄에 `save` 명령 하나(op `pairs` 또는 `set`/`add`), 창을 닫고 커서는 두 쪽 고름을 푼 첫 As-is로. 응답 전 칩(`PendingPick`)은 지금 대상 하나 꼴이라 짝마다 다른 대상을 싣게 넓힌다(출발 → 대상 표) — 어렵거나 무거우면 짝 보내기는 응답 뒤에 칩이 서게 둔다.

### 4.5 이어 붙이는 곳

- `assign-board.send`: 고른 As-is ≥ 2이고 To-be ≥ 2이면 창을 연다(mode는 누른 단추). 1:N · N:1은 지금 길 그대로.
- `assign-keys.ts`: Enter · Ctrl+Enter 표의 설명 줄 고침. 창이 열린 동안 배정 글쇠를 듣지 않는다(`Modal` 포커스 가둠).
- i18n en · ko, 설명서 `assign` 조각(여럿 고르기 · 보내기 창), `docs/qa/feature-map.md` 배정 줄, 스모크 `scripts/smoke/assign.mjs` 단계 하나(5:5 1:1 보내기 → 칩 다섯 → Ctrl+Z 한 번에 모두 풀림), 연습 장면은 이번에 더하지 않는다.

## 5. 시험

- backend `tests/test_mappings_pairs.py`: 1:1 다섯 짝 → 행 다섯 · 기록 한 줄 · 되돌리기 한 번에 모두, add 모드는 옛 대상 남김, 1:2 · 2:1 Join, 겹친 출발 422, 행 상한 422, 줄 출발 · 줄 대상, 새로 더함 표시가 짝으로 지워짐, **1,300 짝 한 번 저장 시간**(최악 묶음 — 기준을 잰 뒤 상한을 적는다).
- frontend `pair-send-model.test.ts`: 나란히 · 밀기 · 당기기 · 스왑 · Join · Skip · 남는 쪽, 2,000행 모델 계산 시간.
- 화면: 데모 묶음 5:5 · 1:3 · 5:1, **극단 자료**(`seed_v2_extremes` 긴 제목 · 최악 묶음 `--worst`의 1,300 문단을 한 번에 고르기)에서 띠 · 창 · 뱃지 겹침 · 넘침을 `pw-overlap-audit` · 손 스크린숏으로.

## 6. 브랜치 (차례로)

| 스텝 | 브랜치 | 한 문장 | 화면에서 확인 |
|---|---|---|---|
| 1 | `feat/pair-send-1-multi-head` | 여럿 고르면 진한 띠 · 수 뱃지 · 추천 숨김 | 고르기만 해도 보임(보내기는 그대로 곱하기) |
| 2 | `feat/pair-send-2-op` | 저장 API에 op `pairs` | API 시험 · 계약 문서(화면 변화 없음) |
| 3 | `feat/pair-send-3-dialog` | 여럿:여럿 보내기 창(1:1 · 곱하기 · 밀기 · 스왑 · Join · 이미 보냄) | Enter 두 번 1:1 |

## 7. 가정

- 보낸 뒤 고름을 풀고 커서는 첫 As-is에 둔다(말 없으면 된 것).
