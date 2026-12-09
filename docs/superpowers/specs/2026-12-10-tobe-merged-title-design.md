# C4 합친 섹션의 제목 글 — 짧은 설계 메모 (2026-12-10)

> 1차 범위 스텝 C4 `fix/tobe-merged-title-text`. 정본은 넘김 MD §6(저장소에 복사하지 않는다) — 이 메모는 MD의 "설계 단계에서 정할 것" 1–4만 정한다. MD가 정한 규칙(읽을 때 계산 · 저장은 그대로 · 언어는 제목 칸의 언어 · 빈 제목 없음 · 되돌리면 섹션 제목 · 사슬 · 이름 제목도 같게 · 쓰는 곳 다섯 · Preview 원본 자리 그대로)은 그대로 따른다. main에 머지되면 지운다(`docs/README.md` 정리 정책).

목적: 섹션 합치기(demote — 앞 섹션 · 윗섹션, C3)로 숨긴 마디의 제목 `title_ko` · `title_en`이 사라지지 않게, 읽을 때 합친 곳 섹션 글의 그 마디가 있던 자리에 줄처럼 넣는다.

## 1. 읽기 길 — MD 권함 그대로

- `app/sop/tobe_live.py` `select_merged_titles(session, document_ids) -> {산 마디 id: [MergedTitle]}`. 숨긴 마디 행(`retired_edit_id`)과 그 합치기 기록(`tobe_edits.payload`의 `into_node_id` · `lines`)을 읽고, 숨긴 마디가 하나라도 있는 문서만 줄(id · 마디 · 언어 · kind · 차례 — 글 없이)을 더 읽고, 글은 옮긴 heading 줄만 따로 읽는다(제목 줄 판정용). 질의는 늘 셋까지(합친 적 없는 문서는 하나).
- 자리 셈은 순수 함수 `tobe_tree.place_merged_titles(retired, lines)`가 한다(아래 2 — 시험 표가 이 함수를 본다). `MergedTitle(merged_from, node_id, lang, text, order_index, node_order)` — `order_index`가 자리(줄 차례와 같은 축), `node_order`는 숨긴 마디의 나무 차례(같은 자리 제목끼리의 차례).
- 불변식(`test_invariants`): 숨긴 마디를 고르는 SQL(`retired_edit_id.is_not(None)`)은 `tobe_live.py` · `tobe_edit.py` · `tobe_reread.py`에만, `tobe_live.py` 안에서 마디 제목(`TobeNode.title_ko` · `title_en`)을 읽는 함수는 `select_merged_titles` 하나. `select(TobeNode…)` 허용 목록은 그대로(`tobe_live.py`가 이미 들어 있다).
- 기록이 없는 숨긴 마디(다시 읽기가 고침 기록을 지운 뒤 남은 것 — 생기지 않아야 한다)는 건너뛴다(기록과 inner join).

## 2. 자리 — MD 권함 + 언어별 · 제목 줄 · 집 차례

언어마다 따로 정한다(두 언어 세트는 문서의 다른 반쪽에 있어 "옮긴 첫 줄"이 언어마다 다르다).

1. 그 언어 제목이 빈 글자뿐이면 넣지 않는다.
2. 숨긴 마디가 옮긴 줄(기록 `lines`) 가운데 그 언어 첫 줄(차례가 가장 작은 것 — 자리 줄) **바로 앞**이고, 받는 마디는 **자리 줄이 지금 든 산 마디**다 — 합친 뒤 받는 섹션에서 새 섹션 시작 · 경계 옮기기로 그 줄이 다른 섹션으로 가면 제목도 따라간다(사슬은 자리 줄이 없을 때만 본다). 단, 그 첫 줄이 그 마디의 제목 줄(`tobe_tree.is_title_line` — 새 섹션 시작이 머리 줄을 제목으로 옮긴 섹션, T2)이면 넣지 않는다 — 합친 뒤 그 줄은 받는 섹션의 보통 줄로 이미 보인다(두 번 나오지 않게).
3. 옮긴 그 언어 줄이 없으면(제목뿐인 섹션) 나무 차례로 그 마디 다음 마디들 가운데 그 언어 줄을 가진 첫 마디의 첫 줄 바로 앞. 줄의 마디는 **집 차례**로 본다 — 지금 든 마디의 차례와, 그 줄을 옮긴 숨긴 마디들의 차례 가운데 가장 큰 것(합치기는 줄을 앞 마디로만 옮기므로 가장 뒤 마디가 원래 자리다). 그래야 제목뿐인 섹션 뒤의 섹션이 나중에 합쳐져도 제목이 그 섹션 글 앞에 남는다.
4. 그것도 없으면 맨 끝(`MERGED_TITLE_END`).
5. 사슬(자리 줄이 없는 3 · 4의 받는 곳): `into_node_id`가 숨긴 마디면 그 마디의 `into_node_id`로, 산 마디에 닿을 때까지(돌면 버린다).
6. 같은 자리면 제목이 줄보다 앞, 제목끼리는 `node_order` 차례.

시험 표(`tests/test_tobe_merged_titles.py` — 줄은 `(마디, 언어, 차례)`, 결과는 받는 섹션의 그 언어 글 차례):

| 경우 | 나무 · 줄 | 고침 | 받는 섹션 글 |
|---|---|---|---|
| 앞 섹션에 합침 | S1(10,11) · S2(20,21) | S2→S1 | 10 · 11 · **T2** · 20 · 21 |
| 윗섹션에 합침 | P(10) ⊃ C(20,21) | C→P | 10 · **TC** · 20 · 21 |
| 제목뿐인 섹션 | S1(10,11) · S2() · S3(30) | S2→S1 | 10 · 11 · **T2**(끝) |
| 잇달아 둘(제목뿐) | S1(10) · S2() · S3() · S4(40) | S2→S1, S3→S1 | 10 · **T2** · **T3** |
| 잇달아 둘(줄 있음) | S1(10) · S2(20) · S3(30) | S2→S1, S3→S1 | 10 · **T2** · 20 · **T3** · 30 |
| 제목뿐 뒤 섹션도 합침 | S1(10) · S2() · S3(30) · S4(40) | S2→S1, S3→S1 | 10 · **T2** · **T3** · 30 |
| 사슬 | S1(10) · S2(20) · S3(30) | S3→S2, S2→S1 | 10 · **T2** · 20 · **T3** · 30 |
| 두 언어 | S2(ko 20 · en 120) | S2→S1 | ko: … **T2ko** · 20 / en: … **T2en** · 120 |
| 제목 줄이 있다 | S2 첫 ko 줄이 제목 줄 | S2→S1 | ko 제목 줄 없음(그 줄이 보인다), en은 넣는다 |
| 빈 제목 | S2 title_en "" | S2→S1 | en 제목 줄 없음 |
| 자리 줄이 다른 섹션으로 | S1(10) · S2(20,21) | S2→S1, 20부터 새 섹션 N | S1: 10 / N: **T2** · 20 · 21 |
| 되돌리기 | 위 아무것 | 되돌림 | 제목 줄 사라짐(섹션 제목으로) |

## 3. 잇는 순수 함수 — MD 권함 그대로

- `tobe_tree.merge_title_lines(lines, merged_titles, lang)` — 줄(`order_index`가 있는 것) 목록에 그 언어(None이면 둘 다) 제목을 자리대로 끼운 목록.
- `build_section_text(..., merged_titles=None)`에 인자를 더해 한 곳에서 부른다 — 섹션 범위(`list_section_nodes`)의 마디마다 `merged_titles[마디 id]`를 모아 `merge_title_lines`. 추천 점수 글(`section_rank.build_section_score_text`) · Batch 같은 글(`exact_match`) · 화면 줄(`tobe.load_node_lines`) · 예시 첫 줄(`examples.load_node_briefs`)이 이 인자로 받는다.
- 바뀌지 않음 `CompareInputs`는 `list_subtree_nodes`로 마디마다 제목 · 줄을 잇는 꼴이라, 마디마다의 견줄 줄을 지을 때(`unchanged._load_tobe`) 같은 `merge_title_lines`로 끼운다 — 제목 줄은 `CompareLine(id=None)`(마디 제목 줄과 같은 꼴, Change summary도 같은 줄을 본다).
- 쓰는 쪽은 `MergedTitle`을 `isinstance`로 가른다(줄 id · 블록 · 아이콘이 없다).
- **보일 언어는 저장된 줄로만 고른다**(`tobe_tree.pick_text_lang` — 화면 줄 · 추천 점수 글 · 예시 첫 줄): 출력 언어 줄이 없으면 다른 언어 줄로 대신 보이는 규칙(1차 D6)을 합친 제목 하나가 막지 않게, 언어를 고른 뒤 그 언어의 제목을 더한다(부분 마디처럼 두 언어 제목이 같거나 relabel이 다른 언어 제목을 채운 경우).

## 4. 화면 줄 꼴 — MD 권함 그대로

- `/tobe-nodes/{id}/lines`의 줄: `id: null` · `kind: "merged_title"` · `merged_from: <숨긴 마디 id>` · `node_id`(받는 산 마디) · `lang` · `text` · `icon_tokens: []` · `edge: null` · `can_promote: false` · `place: null`, `hidden`은 보통 줄과 같은 규칙(출력 언어 고르기). 다른 줄은 `merged_from: null`.
- 화면(`tobe-tree.tsx` `NodeLines`)은 `kind`만 읽어 꼬리표 **Merged title**(ko "합친 제목")와 글을 그린다 — ⋯ 메뉴 · 오른쪽 클릭 · Preview 짚기 · 찾기 칠이 없다. 줄 고르기(`readItemId`)는 null이라 펼친 줄 고르기에 들지 않는다. testid `assign-tobe-merged-title-<merged_from>-<lang>`.

## 5. 범위 밖(그대로 둔 곳)

- `/tobe` 나무의 `n_lines` · `head_text`, 찾기용 `/tobe/lines`, Preview 원본 자리(`tobe_places`) — MD 목록 밖. 찾기 줄은 `line_id`가 필요한 꼴이라 넣지 않는다.
- 저장 · Alembic · 고침 기록 꼴은 바꾸지 않는다. 다시 읽기는 고침 기록을 지우므로 제목 줄도 사라진다(B4 그대로).
