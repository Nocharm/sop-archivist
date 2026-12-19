"""AI 보조 순위의 순수 규칙 — 응답 읽기(깨진 JSON · 모르는 id · 겹침 · 4개 이상 · 빈 순위, N12-T3), 합치기(AI 먼저 · 겹침 빼기 ·
모두 3, N12-R7), 프롬프트 꼴(N12-R4), 입력 해시(N12-R3), 줄까지 고르기(사용자 결정 2026-12-15 줄 추천 Q6 B)."""

import pytest

from app.sop.ai.rank_rules import (
    LINE_PROMPT,
    READING_NOTE,
    SYSTEM_PROMPT,
    PromptCandidate,
    PromptExample,
    PromptParagraph,
    RankResult,
    build_rank_instructions,
    build_rank_payload,
    compute_basis_hash,
    compute_input_hash,
    format_example_line,
    merge_ai_candidates,
    parse_rank_reply,
    pick_ai_reason_lines,
)

REQUEST = {7: (101, 102, 103, 104, 105), 8: (201, 202)}


# --- N12-T3 parse_rank_reply ---


@pytest.mark.parametrize("text", ["", "not json", "{", '{"items": "x"}', "[1, 2]", '{"items": [}'])
def test_a_broken_reply_is_invalid_as_a_whole(text: str) -> None:
    assert parse_rank_reply(text, REQUEST) is None


def test_the_first_balanced_object_is_read_even_with_words_around_it() -> None:
    text = 'Sure! {"items":[{"paragraph_id":7,"ranking":[103,101],"deleted_likely":false,"note":"a } in text"}]} bye {"x":1}'

    assert parse_rank_reply(text, REQUEST) == {7: RankResult(ranking=(103, 101), deleted_likely=False)}


def test_unknown_paragraphs_and_ids_are_dropped_and_three_are_kept() -> None:
    text = (
        '{"items":['
        '{"paragraph_id":7,"ranking":[999,104,104,true,"101",103,102,101],"deleted_likely":"yes"},'
        '{"paragraph_id":9,"ranking":[901],"deleted_likely":true},'
        '{"paragraph_id":7,"ranking":[105]},'
        '{"paragraph_id":8,"ranking":[101],"deleted_likely":true}'
        "]}"
    )

    found = parse_rank_reply(text, REQUEST)

    assert found == {
        7: RankResult(ranking=(104, 103, 102), deleted_likely=False),  # 모르는 id · 겹침 · 형이 다른 값을 빼고 셋까지, 처음 온 답
        8: RankResult(ranking=(), deleted_likely=True),  # 다른 묶음의 후보 id는 버린다
    }


def test_an_empty_ranking_without_deleted_is_no_suggestion() -> None:
    found = parse_rank_reply('{"items":[{"paragraph_id":8,"ranking":[],"deleted_likely":false}]}', REQUEST)

    assert found is not None and found[8].is_empty
    assert not RankResult(ranking=(), deleted_likely=True).is_empty


# --- N12-R7 merge_ai_candidates ---


TEXT = [(1, ("text",)), (2, ("text",)), (3, ("prev",)), (4, ("text",)), (5, ("text",))]


def test_ai_first_then_text_without_duplicates_three_in_all() -> None:
    merged = merge_ai_candidates(TEXT, (4, 2))

    assert merged == [(4, ("ai",)), (2, ("ai", "text")), (1, ("text",))]


def test_ai_keeps_the_text_and_prev_tags_of_the_top_three() -> None:
    assert merge_ai_candidates(TEXT, (3,)) == [(3, ("ai", "prev")), (1, ("text",)), (2, ("text",))]


def test_no_ranking_leaves_the_text_order() -> None:
    assert merge_ai_candidates(TEXT, ()) == [(1, ("text",)), (2, ("text",)), (3, ("prev",))]
    assert merge_ai_candidates([], (9,)) == [(9, ("ai",))]


def test_merge_keeps_the_heading_the_ai_put_first() -> None:
    # AI가 고른 차례는 다시 세우지 않는다 — 장 제목을 1위로 냈으면 그 자식이 셋 안에 있어도 제목이 1위(사용자 결정 2026-12-15 재점검)
    merged = merge_ai_candidates([(2, ("text",)), (5, ("text",))], (1, 2))

    assert merged == [(1, ("ai",)), (2, ("ai", "text")), (5, ("text",))]


# --- N12-R4 프롬프트 ---


def test_example_lines_name_the_new_section_or_deleted() -> None:
    long_text = "a" * 400

    node = format_example_line(PromptExample("weigh the sample", "paragraph", "WI", "Chapter 2, 2.1", "Weigh"))
    deleted = format_example_line(PromptExample(long_text, "deleted", None, "", ""))
    dirty = format_example_line(PromptExample("old\x00 text", "deleted", None, "", ""))

    assert node == 'OLD: weigh the sample → NEW: WI Chapter 2, 2.1 "Weigh"'
    assert deleted == f"OLD: {'a' * 300} → Deleted"
    assert dirty == "OLD: old� text → Deleted"  # 저장 못 하는 글자는 replace_unstorable_chars를 거친다


def test_the_payload_carries_paragraphs_with_their_candidates() -> None:
    group = PromptParagraph(
        id=7, doc_kind="SOP", text="x" * 700,
        candidates=(PromptCandidate(id=101, doc_no="WI-QA-0201", label="Chapter 1, 1.1", title="Level", head="h" * 200, level=2, children=3),),
    )

    payload = build_rank_payload([PromptExample("t", "deleted", None, "", "")], [group])

    assert payload["task"] == "section_rank" and payload["examples"] == ["OLD: t → Deleted"]
    (sent,) = payload["paragraphs"]  # type: ignore[misc]
    assert sent["id"] == 7 and sent["doc_kind"] == "SOP" and len(sent["text"]) == 600
    assert sent["candidates"] == [
        {"id": 101, "doc_no": "WI-QA-0201", "label": "Chapter 1, 1.1", "title": "Level", "head": "h" * 150, "level": 2, "children": 3},
    ]
    assert "most specific paragraph" in SYSTEM_PROMPT  # 작은 단위 먼저(사용자 결정 2026-12-15)
    assert SYSTEM_PROMPT.startswith("You help restructure SOP documents.") and SYSTEM_PROMPT.endswith("Answer with JSON only.")


# --- N12-R3 입력 해시 ---


def test_the_hash_follows_the_content_not_the_order_or_ids() -> None:
    example = ("weigh the sample", "paragraph", "WI", "Chapter 2, 2.1", "Weigh")
    base = compute_input_hash("weigh the sample", [(1, "a"), (2, "b")], [example])

    # 앞 묶음 가산으로 후보 차례만 바뀌거나, 같은 확정이 새 id로 다시 쓰여도 같은 질문이다
    assert base == compute_input_hash("weigh the sample", [(2, "b"), (1, "a")], [example])
    assert len({
        base,
        compute_input_hash("weigh the sample!", [(1, "a"), (2, "b")], [example]),
        compute_input_hash("weigh the sample", [(1, "a"), (3, "b")], [example]),
        compute_input_hash("weigh the sample", [(1, "a"), (2, "c")], [example]),
        compute_input_hash("weigh the sample", [(1, "a"), (2, "b")], [(*example[:3], "Chapter 3", "Weigh")]),
        compute_input_hash("weigh the sample", [(1, "a"), (2, "b")], []),
    }) == 6


# --- 줄까지 고르기 (사용자 결정 2026-12-15 줄 추천 Q6 B) ---


def test_line_picks_keep_numbers_of_shown_lines_only() -> None:
    text = (
        '{"items":[{"paragraph_id":7,"ranking":[101,102],"deleted_likely":false,"line_picks":['
        '{"id":101,"lines":[3,1,3,0,9,true,"2"]},'  # 범위 밖 · bool · 글자 · 겹침은 버리고 작은 차례로
        '{"id":101,"lines":[2]},'  # 같은 후보 둘째는 버린다
        '{"id":102,"lines":[1]},'  # 줄을 싣지 않은 후보
        '{"id":103,"lines":[]},'  # 빈 목록은 "맞는 줄 없음 · 대부분" — 빈 고름으로 남긴다(줄 칸을 끈다)
        '{"id":104,"lines":"1"},'
        '{"id":105,"lines":[0,9]}'  # 번호가 다 버려졌으면 답이 없는 것
        ']}]}'
    )

    found = parse_rank_reply(text, REQUEST, {7: {101: 4, 103: 2, 104: 5, 105: 3}})

    assert found == {7: RankResult(ranking=(101, 102), deleted_likely=False, line_picks={101: (1, 3), 103: ()})}


def test_line_picks_are_ignored_when_no_lines_were_shown() -> None:
    text = '{"items":[{"paragraph_id":7,"ranking":[101],"deleted_likely":false,"line_picks":[{"id":101,"lines":[1]}]}]}'

    assert parse_rank_reply(text, REQUEST) == {7: RankResult(ranking=(101,), deleted_likely=False)}
    assert parse_rank_reply(text, REQUEST, {8: {201: 3}})[7].line_picks == {}  # type: ignore[index]


def test_shown_lines_go_numbered_into_the_candidate() -> None:
    group = PromptParagraph(
        id=7, doc_kind="SOP", text="t",
        candidates=(
            PromptCandidate(id=101, doc_no="WI", label="1.1", title="Level", head="h", lines=("Wipe the case.", "x" * 200)),
            PromptCandidate(id=102, doc_no="WI", label="1.2", title="Dry", head="h"),
        ),
    )

    (sent,) = build_rank_payload([], [group])["paragraphs"]  # type: ignore[misc]

    assert sent["candidates"][0]["lines"] == [{"n": 1, "text": "Wipe the case."}, {"n": 2, "text": "x" * 120}]
    assert "lines" not in sent["candidates"][1]


def test_line_instructions_only_when_lines_are_asked() -> None:
    assert build_rank_instructions(with_lines=False) == [SYSTEM_PROMPT, READING_NOTE]
    system, note = build_rank_instructions(with_lines=True)
    assert LINE_PROMPT in system and system.endswith("Answer with JSON only.")
    assert '"line_picks"' in note and '"line_picks"' not in READING_NOTE


def test_the_line_mode_changes_the_hash_and_off_keeps_the_old_one() -> None:
    args = ("weigh the sample", [(1, "a")], [])

    assert compute_input_hash(*args) == compute_input_hash(*args, line_mode=False)
    assert compute_input_hash(*args) != compute_input_hash(*args, line_mode=True)


def test_ai_reason_lines_follow_the_body_order_and_drop_lines_gone() -> None:
    assert pick_ai_reason_lines([14, 12, 99], [11, 12, 13, 14]) == (12, 14)
    assert pick_ai_reason_lines([99], [11, 12]) == ()


def test_basis_hash_follows_the_text_the_allowed_documents_and_the_ranked_targets_only() -> None:
    base = compute_basis_hash("Check the level.", [2, 1], [(11, "a"), (12, "b")])

    assert base == compute_basis_hash("Check the level.", [1, 2], [(12, "b"), (11, "a")])  # 차례는 보지 않는다
    assert base != compute_basis_hash("Check the level!", [1, 2], [(11, "a"), (12, "b")])  # As-is 글
    assert base != compute_basis_hash("Check the level.", [1], [(11, "a"), (12, "b")])  # To-be 문서 거름
    assert base != compute_basis_hash("Check the level.", [1, 2], [(11, "a"), (12, "")])  # 답이 가리킨 문단이 사라짐 · 글 바뀜
    assert base != compute_input_hash("Check the level.", [(11, "a"), (12, "b")], [])  # 입력 해시와 섞이지 않는다
