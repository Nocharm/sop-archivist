"""다시 읽기에서 남는 줄 · 문단 · 매핑의 판정(app.sop.carry_rules, 순수) — 똑같이 나온 것만 남고 짐작해 옮기지 않는다."""

from dataclasses import replace

from app.sop.carry_rules import CarriedRow, StoredLine, is_row_carried, match_structure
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
