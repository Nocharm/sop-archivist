# B4 To-be 다시 읽기 — 짧은 설계 메모 (2026-12-10)

> 1차 범위 계획(`docs/superpowers/plans/2026-12-09-scope1-tobe-paragraphs.md`) 스텝 B4 `feat/tobe-reread`. 정본은 넘김 MD B §4(iCloud OCR본, 저장소에 복사하지 않는다) — 이 메모는 MD가 비워 둔 곳만 정한다. MD가 정한 것(마디 id 지키기 · 첫 줄이 간 섹션으로 옮기기 · 옮길 곳 없으면 지우기 · 구조 고침 지우기 · 바뀐 것 없으면 쓰지 않기 · 창의 전후 그림 · 숫자 줄)은 그대로 따른다. main에 머지되면 지운다(`docs/README.md` 정리 정책).

목적: 고친 읽기 규칙(B1 · B2 · T2)을 이미 올린 To-be 문서에 맞춘다 — 원본을 다시 올리지 않고 저장된 추출로 나무를 다시 짓는다.

## 1. 자리

| 무엇 | 자리 |
|---|---|
| 저장된 추출 → `ExtractResult` | `app/sop/tobe_reread.py` `load_extract_result(session, document_id)` — 마지막 추출의 블록(모든 칸) · 표 · 그림(`doc_images`의 부분 이름마다 하나), `warnings=()` |
| 다시 짓기 계획(순수) | `app/sop/tobe_reread_rules.py` `plan_reread(old_nodes, old_lines, mappings, draft, output_lang)` → 마디 고쳐 쓰기 · 넣기 · 지우기, 매핑 옮기기 · 합치기 · 지우기, 미리 보기 행 · 숫자, `changed`. 미리 보기와 쓰기가 이 한 함수의 값을 쓴다 |
| 서비스 | `tobe_reread.reread_tobe(session, ctx, *, revision, apply, actor)` — 묶음 쓰기 꼴(K1) |
| API | `POST /api/documents/{id}/tobe-reread`, 권한은 문서 쓰기(owner · editor — 구조 고침과 같음) |
| 화면 | 문서 줄 단추 ↻(To-be · Ready · 쓰기 권한) → 다시 읽기 창 `reread-modal.tsx`, 모델 `lib/reread-model.ts` |

## 2. 빈 곳에 정한 것

1. **옛 추출 거절** — 추출기 11부터 블록 · 표 · 그림이 같다(`extract/types.py` 주석). 마지막 추출의 `extractor_version`이 11보다 낮으면 409 `reread_old_extraction`(새 규칙 코드, en · ko) — 그때는 다시 올리기. 운영은 12-07에 비우고 추출기 12로만 올렸다.
2. **옛 줄 → 새 줄 짝** — 열쇠 `(block_seq, lang)`, 같은 열쇠가 여럿이면 그 열쇠 안 차례(k번째 ↔ k번째, 없으면 첫째). 제목 줄(`load_title_line_ids`)도 줄이다 — 새 섹션 시작의 머리 줄은 원래 섹션으로 돌아가고 매핑도 따라간다.
3. **사라지는 마디의 "첫 줄"** — 그 마디 바로 아래 줄 가운데 `order_index`가 가장 작은 것(언어 무관). 바로 아래 줄이 없으면 옮길 곳이 없다(MD: 지운다). 새 줄의 섹션은 `find_section_node`(초안은 `parent_path`로), 섹션이 없으면 지운다.
4. **숨긴 마디(`retired_edit_id`)** — 옛 마디로 똑같이 센다. 같은 경로가 새 초안에 있으면 되살아난다(`retired_edit_id = NULL`). 섹션 수 "전"은 보이는 마디만 센다.
5. **B5 칸**(`join_split_chapters` · `split_candidates`) — B5가 미룸(D2)이라 API에 두지 않는다. B5가 오면 본문 칸 하나를 더한다.
6. **바뀐 것 없음** — 마디(경로 · 윗경로 · level · label · number_parts · 두 제목 · 차례 · is_section · 숨김 없음)와 줄(경로 · 언어 · kind · 글 · 차례 · block_seq · icon_tokens), 나무 경고가 같고 구조 고침이 없으면 `changed: false`, 아무것도 쓰지 않는다.
7. **쓰는 차례** — 남는 마디 고쳐 쓰기 → 새 마디 넣기 → 윗마디 잇기 → **새 줄 넣기 → 옛 줄 지우기**(sqlite는 끝 id를 다시 쓰므로 새 줄을 먼저 넣어야 줄 id 최댓값이 반드시 커진다 — 추천 색인 해시의 재료, §3) → 매핑 옮기기 · 합치기 · 지우기 → 사라지는 마디 지우기 → `tobe_edits` 지우기 → 나무 경고 갈기 → revision + 1 → 기록 → 예시 새로 고침.
8. **나무 경고** — `tobe_tree.TREE_WARNING_KINDS` = `duplicate_path` · `no_sections` · `suspicious_section_number`. 다시 읽기는 이 셋만 떼고 새 초안 것을 단다(변경 추적 · 출력 언어 경고는 그대로).
9. **매핑 position** — 옮기거나 합친 As-is 대상마다 그 대상의 마디 행을 (position, id) 차례로 0부터 다시 매긴다.
10. **기록** `document.tobe_reread` — `{document_id, nodes_before, nodes_after, edits_removed, moved: [{mapping_id, source_kind, source_id, from_node_id, to_node_id, mode: moved | same}], removed: n, removed_sources?, document_name?}`(원문 글 없이). Target removed(D25)는 `document.delete`와 이 기록의 `removed_sources`를 함께 재료로 읽는다(`mappings._load_target_removals` — 판정 함수는 그대로).
11. **미리 보기 행** — 바뀌는 마디만: `added`(새 초안에만) · `removed`(옛 나무에만) · `changed`(같은 경로인데 level · label · 제목 · is_section · 윗경로가 다름). 차례는 새 나무 차례, 사라지는 마디는 옛 나무에서 바로 앞의 남는 마디 행 뒤. 행 칸: `path · label(format_node_label) · title(묶음 출력 언어, 없으면 다른 언어) · mappings`, after에는 `moved_in`(옮겨 오는 매핑 수), before에는 `moved_out`. 응답은 앞 `MAX_REREAD_ROWS = 200`행과 `more_rows`(넘친 수), 창은 처음 8행 + "나머지 n곳 더 보기".
12. **숫자** — `sections_before · sections_after · mappings_kept · mappings_moved · mappings_merged · mappings_removed · edits_removed`.

## 3. 둘레

- **추천 색인**: `recommend._read_tobe_hash`에 문서마다 `max(tobe_lines.id)`를 더한다(줄을 넣는 쓰기는 업로드와 다시 읽기뿐).
- **AI 제안 · 매핑 되돌리기**: 그대로(사라진 마디는 후보에서 떨어지고, 되돌리기는 `_has_lost_references` · 지금 행 대조가 막는다) — 시험으로 확인만.
- **`test_invariants`**: 다시 읽기는 숨긴 마디까지 읽어야 하니 `select(TobeNode…)` 예외 목록에 `tobe_reread.py`를 까닭과 함께.
- **바뀌지 않음**: `unchanged.py`의 줄 마디 제목 건너뛰기(`LEVEL_LINE`)를 걷는다(T2 메모). v2.3.13 전에 올린 WI To-be는 다시 읽어야 줄 마디 제목이 비고 판정이 맞는다 — CHANGELOG 배포 메모에 굵게.
- **화면**: 창은 열면 `apply: false`를 받아 그린다. [다시 읽기]는 지워지는 매핑이 있으면 위험 색, 누르면 바로 쓴다(창이 확인이다). 쓰고 나면 문서 목록을 다시 받는다. 바뀐 것이 없으면 "바뀌는 것이 없습니다" + [닫기]만.
- **설명서**: Documents에 "다시 읽기" 한 절(언제 · 무엇이 남고 지워지나 · 추출기가 바뀐 고침은 다시 올리기). 그림은 정식 업데이트 때.

## 4. 확인

- 같은 추출 시험: 합성 To-be(WI · SOP, 최악 포함)를 업로드 길로 넣고 `build_tobe_tree(read_docx)` = `build_tobe_tree(load_extract_result)`.
- 계획 시험(순수): 같은 경로 → id 그대로 · 사라진 마디 → 첫 줄 섹션으로 옮김 · 같은 대상이 이미 있으면 합침 · 줄 없으면 지움 · 바뀐 것 없음.
- API 시험: 구조 고침 있는 문서 → 고침 지워짐 · 숨긴 마디 되살아남, revision · 기록, Target removed, 색인 해시 바뀜, 매핑 되돌리기 `undo_conflict`, 옛 추출 409, As-is 문서 409.
- 화면: 모델 vitest, Documents 스모크에 다시 읽기 단계 하나.
- 실사례(SOP-00052 84 → 107 등)는 맥에 문서가 없어 못 잰다 — :4444에서 사용자가 다시 읽기 창 숫자를 본다.

## 브랜치 끝 검토로 더한 것(2026-12-10)

- **합치기가 옮긴 매핑은 제자리로** — 지워지는 합치기(demote) 고침의 기록 `moved_mappings`(mode moved)마다, 되살아나는 마디와 받아 간 앞 섹션이 모두 남고 그 대상의 행이 아직 앞 섹션에 있으며 되살아나는 마디에는 없을 때만 되살아나는 마디로 옮긴다(늦은 고침부터 — 되돌리기와 같은 뜻). 숫자 · 행에는 옮김으로 센다.
- **줄 짝의 언어 폴백** — `(block_seq, lang)`에 새 줄이 없으면(새 규칙이 그 블록을 다른 언어로 읽음 — B2) 같은 블록의 첫 새 줄로.
- **제 줄이 없는 마디** — 자손 가운데 첫 줄(order_index 가장 작은)로 옮길 곳을 찾는다. 자손에도 줄이 없을 때만 지운다.
- **쓰기 revision은 미리 보기의 것** — 창은 미리 보기 응답의 `bundle_revision`을 보낸다(그 뒤 다른 쓰기가 있었으면 409 → 미리 보기를 다시 받는다).
- **알려진 한계** — 마디는 경로로만 지킨다. 새 규칙이 같은 번호 마디를 앞에 더해 옛 `6.1`의 글이 `6.1#2`로 밀리면 `6.1`의 id · 매핑은 새 첫 `6.1`에 남는다(라벨 · 제목이 같으면 행도 없다). 지금 고친 규칙(B1 · B2 · T2)은 번호를 겹치게 만들지 않아 두고, 생기면 첫 줄 블록 대조를 더한다.
