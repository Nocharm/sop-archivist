"""다시 읽기에서 남는 줄 · 문단 · 매핑의 판정(app.sop.carry_rules, 순수) — 똑같이 나온 것만 남고 짐작해 옮기지 않는다."""

from dataclasses import replace

from app.sop.carry_rules import CarriedRow, DocumentLoss, StoredLine, find_broken_undo, is_row_carried, match_structure, split_rows
from app.sop.paragraphs import ParsedDocument, ParsedLine, ParsedParagraph


def _parsed(*lines: tuple[int, str, bool], kinds: tuple[str, ...] = ("clause", "clause", "clause")) -> ParsedDocument:
    """(문단 차례, 글, 숨김) 줄들 — 줄마다 제 블록 하나."""
    rows = [
        ParsedLine(
            order_index=index, part="body", kind="sentence", lang="en", text=text, number=None, number_hidden_len=0, number_source=None,
            hidden=hidden, paragraph_index=paragraph, block_seq=index, xml_path=f"p[{index}]", table_index=None, row_index=None,
            col_index=None, icon_tokens=[], spans=[[index, 0, len(text)]], is_ref=False,
        )
        for index, (paragraph, text, hidden) in enumerate(lines)
    ]
    used = max(row.paragraph_index for row in rows) + 1
    return ParsedDocument(lines=rows, paragraphs=[ParsedParagraph(index, 1, str(index), kinds[index]) for index in range(used)], tables=[])


def _stored(parsed: ParsedDocument) -> list[StoredLine]:
    """그 파싱을 저장한 모습 — 줄 id는 100부터, 문단 id는 10부터."""
    return [
        StoredLine(
            id=100 + index, paragraph_id=10 + line.paragraph_index, object_paragraph=False, kind=line.kind, text=line.text,
            hidden=line.hidden, block_seq=line.block_seq, xml_path=line.xml_path, row_index=None, col_index=None,
            spans=[list(span) for span in line.spans],
        )
        for index, line in enumerate(parsed.lines)
    ]


def _row(source: tuple[str, int], target: tuple[str, int | None]) -> CarriedRow:
    kind, target_id = target
    return CarriedRow(
        1, *source, kind, target_id if kind == "paragraph" else None, target_id if kind == "line" else None,
    )


def test_same_parse_keeps_everything() -> None:
    parsed = _parsed((0, "a", False), (0, "b", False), (1, "c", False))

    carry = match_structure(_stored(parsed), parsed)

    assert (carry.line_ids, carry.paragraph_ids) == ({0: 100, 1: 101, 2: 102}, {0: 10, 1: 11})
    assert (carry.mappable_lines, carry.mappable_paragraphs) == ({100, 101, 102}, {10, 11})


def test_a_paragraph_that_is_split_or_merged_is_not_carried_but_its_lines_are() -> None:
    old = _stored(_parsed((0, "a", False), (0, "b", False), (1, "c", False)))
    split = _parsed((0, "a", False), (1, "b", False), (2, "c", False))
    merged = _parsed((0, "a", False), (0, "b", False), (0, "c", False))

    assert match_structure(old, split).paragraph_ids == {2: 11}
    assert match_structure(old, merged).paragraph_ids == {}
    assert match_structure(old, merged).mappable_lines == {100, 101, 102}


def test_a_line_with_another_text_or_place_is_another_line() -> None:
    parsed = _parsed((0, "a", False), (0, "b", False))
    old = _stored(parsed)

    assert match_structure([old[0], replace(old[1], text="b!")], parsed).line_ids == {0: 100}
    assert match_structure([old[0], replace(old[1], spans=[[1, 0, 9]])], parsed).line_ids == {0: 100}


def test_lines_with_the_same_key_pair_up_only_when_the_counts_agree() -> None:
    parsed = _parsed((0, "a", False), (0, "a", False))
    parsed.lines[1].spans, parsed.lines[1].block_seq, parsed.lines[1].xml_path = parsed.lines[0].spans, 0, parsed.lines[0].xml_path
    old = _stored(parsed)

    assert match_structure(old, parsed).line_ids == {0: 100, 1: 101}
    assert match_structure(old[:1], parsed).line_ids == {}


def test_what_the_new_rules_hide_loses_its_mapping_and_a_hand_hidden_line_does_not_matter() -> None:
    shown = _parsed((0, "a", False), (0, "b", False), (1, "c", False))
    hides = _parsed((0, "a", False), (0, "b", True), (1, "c", True))

    carry = match_structure(_stored(shown), hides)
    assert (carry.mappable_lines, carry.mappable_paragraphs) == ({100}, {10})  # 11은 보이는 줄이 없어졌다
    assert match_structure(_stored(hides), hides).mappable_paragraphs == {10, 11}  # 처음부터 숨어 있던 문단은 그대로다
    assert match_structure(_stored(hides), shown).mappable_paragraphs == {10, 11}


def test_a_hand_made_object_is_not_the_same_paragraph() -> None:
    parsed = _parsed((0, "a", False))
    old = [replace(line, object_paragraph=True) for line in _stored(parsed)]

    carry = match_structure(old, parsed)

    assert carry.paragraph_ids == {0: 10} and carry.mappable_paragraphs == frozenset()


def test_rows_look_only_at_the_side_that_was_read_again() -> None:
    parsed = _parsed((0, "a", False), (1, "b", False))
    carry = match_structure(_stored(parsed)[:1], parsed)  # 문단 10 · 줄 100만 남는다

    assert is_row_carried(_row(("document", 5), ("deleted", None)), "asis", carry)
    assert is_row_carried(_row(("paragraph", 10), ("paragraph", 999)), "asis", carry)
    assert not is_row_carried(_row(("paragraph", 11), ("paragraph", 10)), "asis", carry)
    assert not is_row_carried(_row(("line", 101), ("deleted", None)), "asis", carry)
    assert is_row_carried(_row(("paragraph", 999), ("paragraph", 10)), "tobe", carry)
    assert is_row_carried(_row(("added", 11), ("line", 100)), "tobe", carry)  # 표시도 지금 걸린 대상만 본다
    assert not is_row_carried(_row(("no_row", 10), ("paragraph", 11)), "tobe", carry)


def test_a_line_that_stops_being_content_loses_its_mapping() -> None:
    # 손으로 만든 오브젝트의 캡션 줄 — 다시 읽으면 보통 문단의 캡션이라 더는 보낼 줄이 아니다
    parsed = _parsed((0, "a", False), (0, "Table 1", False))
    parsed.lines[1].kind = "caption"
    old = _stored(parsed)

    assert match_structure(old, parsed).mappable_lines == {100, 101}  # 처음부터 내용이 아니던 줄(오브젝트 시작 줄)은 그대로다
    assert match_structure([old[0], replace(old[1], object_paragraph=True)], parsed).mappable_lines == {100}


def _split_ids(rows: list[CarriedRow], side: str) -> tuple[list[int], list[int]]:
    parsed = _parsed((0, "a", False), (1, "b", False))
    kept, lost = split_rows(rows, side, match_structure(_stored(parsed)[:1], parsed))  # 문단 10 · 줄 100만 남는다
    return [row.id for row in kept], [row.id for row in lost]


def test_an_exception_to_a_whole_document_mapping_never_falls_back_to_it() -> None:
    whole = replace(_row(("document", 5), ("deleted", None)), id=1)
    stays = replace(_row(("paragraph", 10), ("paragraph", 70)), id=2, source_document_id=5)
    changed = replace(_row(("paragraph", 11), ("paragraph", 71)), id=3, source_document_id=5)

    assert _split_ids([whole, stays], "asis") == ([1, 2], [])
    assert _split_ids([whole, stays, changed], "asis") == ([2], [1, 3])


def test_a_lost_target_takes_what_would_cover_for_it_but_nothing_below() -> None:
    def build(mapping_id: int, source: tuple[str, int], target: int, paragraph: int | None, document: int | None) -> CarriedRow:
        return replace(_row(source, ("paragraph", target)), id=mapping_id, source_paragraph_id=paragraph, source_document_id=document)

    beside = [build(1, ("paragraph", 7), 10, None, 5), build(2, ("paragraph", 7), 11, None, 5)]
    above = [build(1, ("document", 5), 10, None, None), build(2, ("paragraph", 7), 10, None, 5), build(3, ("line", 8), 11, 7, 5)]
    below = [build(1, ("paragraph", 7), 11, None, 5), build(2, ("line", 8), 10, 7, 5)]

    assert _split_ids(beside, "tobe") == ([], [1, 2])
    assert _split_ids(above, "tobe") == ([], [1, 2, 3])
    assert _split_ids(below, "tobe") == ([2], [1])


def _save(*sources: int, was: int | None = None) -> dict:
    """문단 sources를 건드린 저장 — was는 저장 앞에 가 있던 To-be 문단."""
    before = [] if was is None else [{"target_paragraph_id": was, "target_line_id": None}]
    return {"sources": [["paragraph", source] for source in sources], "before": before}


def test_only_the_saves_that_cannot_be_undone_leave_the_undo_order() -> None:
    loss = DocumentLoss(keys=frozenset({("paragraph", 1)}), paragraph_ids=frozenset({90}), line_ids=frozenset())
    saves = {
        10: _save(1), 11: _save(2), 12: _save(3), 13: _save(3, was=90), 14: _save(4), 15: _save(5), 16: _save(5, 6), 17: _save(7),
    }
    sends = {
        20: {"edits": [{"document_id": 8, "edit_id": 1}], "save_event_id": 16},
        21: {"edits": [{"document_id": 9, "edit_id": 2}], "save_event_id": 17},
        22: {"edits": [{"document_id": 8, "edit_id": 3}], "save_event_id": None},
        23: {"edits": [{"document_id": 9, "edit_id": 4}], "save_event_id": 10},
    }

    # 10 잃은 출발 · 13 없어진 곳을 되살림 · 12는 13과 같은 출발 · 16은 그 문서의 보내기 안 · 15는 16과 같은 출발 · 23은 안의 저장이 빠졌다
    assert find_broken_undo(saves, sends, 8, loss) == {10, 12, 13, 15, 16, 20, 22, 23}
