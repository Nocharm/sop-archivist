"""변경 추적 수락(N2-R3) — 요소 종류마다 고친 나무(N2-T1)와, 합성 변경 추적 DOCX를 끝까지 읽은 글 · 번호 · 경고(N2-T2 · AC1 · AC2)."""

from xml.etree.ElementTree import Element

import pytest
from defusedxml.ElementTree import fromstring

from app.sop.extract.docx_reader import RevisionCounts, _accept_revisions, read_docx
from app.sop.extract.types import ExtractedWarning, ExtractionRejected
from tests.docx_factory import (
    NAMESPACES,
    build_docx,
    deleted,
    format_changed,
    inserted,
    make_list,
    mark,
    move_range,
    moved_paragraph,
    p,
    run,
    tracked_paragraph,
)
from tests.test_sop_docx_reader import LIMITS

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def _accept(body_xml: str) -> tuple[Element, RevisionCounts]:
    root = fromstring(f"<w:body {NAMESPACES}>{body_xml}</w:body>")
    counts = _accept_revisions(root)
    return root, counts


def _texts(root: Element) -> list[str]:
    """문단마다 보이는 글(w:t) — 지운 글(w:delText)은 수락 뒤 남지 않는다."""
    return ["".join(node.text or "" for node in para.iter(f"{W}t")) for para in root.iter(f"{W}p")]


def _tags(root: Element) -> set[str]:
    return {element.tag.removeprefix(W) for element in root.iter()}


# --- N2-T1: 요소 종류마다 한 사례 ---


def test_insertion_keeps_its_runs_in_place() -> None:
    root, counts = _accept(tracked_paragraph(run("Weigh ") + inserted("the sample") + run(" now")))

    assert _texts(root) == ["Weigh the sample now"]
    assert "ins" not in _tags(root)
    assert counts == RevisionCounts(insertions=1)


def test_deletion_drops_its_runs() -> None:
    root, counts = _accept(tracked_paragraph(run("Record") + deleted(" twice") + run(" the value")))

    assert _texts(root) == ["Record the value"]
    assert {"del", "delText"}.isdisjoint(_tags(root))
    assert counts == RevisionCounts(deletions=1)


def test_move_keeps_the_new_place_only() -> None:
    body = (
        move_range("moveFrom", "move1", moved_paragraph("moveFrom", "Moved line"))
        + p("Middle")
        + move_range("moveTo", "move1", moved_paragraph("moveTo", "Moved line"))
    )

    root, counts = _accept(body)

    assert _texts(root) == ["Middle", "Moved line"]
    assert {"moveFrom", "moveTo", "moveFromRangeStart", "moveFromRangeEnd", "moveToRangeStart", "moveToRangeEnd"}.isdisjoint(
        _tags(root)
    )
    assert counts == RevisionCounts(moves=1)


def test_move_without_range_names_counts_the_new_places() -> None:
    root, counts = _accept(moved_paragraph("moveFrom", "Old place") + moved_paragraph("moveTo", "New place"))

    assert _texts(root) == ["New place"]
    assert counts == RevisionCounts(moves=1)


@pytest.mark.parametrize(
    "change_xml",
    [
        "<w:pPr><w:jc w:val=\"center\"/><w:pPrChange {a}><w:pPr/></w:pPrChange></w:pPr>" + run("Centered"),
        run("Centered", "<w:b/><w:rPrChange {a}><w:rPr/></w:rPrChange>"),
        "<w:pPr><w:numPr><w:numId w:val=\"1\"/><w:numberingChange {a} w:original=\"1.\"/></w:numPr></w:pPr>" + run("Centered"),
    ],
    ids=["pPrChange", "rPrChange", "numberingChange"],
)
def test_format_change_records_are_dropped(change_xml: str) -> None:
    attrs = 'w:id="9" w:author="SYNTHETIC" w:date="2026-12-01T00:00:00Z"'
    root, counts = _accept(f"<w:p>{change_xml.format(a=attrs)}</w:p>")

    assert _texts(root) == ["Centered"]
    assert {"pPrChange", "rPrChange", "numberingChange"}.isdisjoint(_tags(root))
    assert counts == RevisionCounts(format_changes=1)


def test_table_format_change_records_are_dropped() -> None:
    attrs = 'w:id="9" w:author="SYNTHETIC" w:date="2026-12-01T00:00:00Z"'
    table = (
        f"<w:tbl><w:tblPr><w:tblPrChange {attrs}><w:tblPr/></w:tblPrChange></w:tblPr>"
        f'<w:tblGrid><w:gridCol w:w="100"/><w:tblGridChange w:id="10"><w:tblGrid/></w:tblGridChange></w:tblGrid>'
        f"<w:tr><w:trPr><w:trPrChange {attrs}><w:trPr/></w:trPrChange></w:trPr>"
        f"<w:tc><w:tcPr><w:tcPrChange {attrs}><w:tcPr/></w:tcPrChange></w:tcPr>{p('Cell')}</w:tc></w:tr></w:tbl>"
        f"<w:sectPr><w:sectPrChange {attrs}><w:sectPr/></w:sectPrChange></w:sectPr>"
    )

    root, counts = _accept(table)

    assert _texts(root) == ["Cell"]
    assert counts == RevisionCounts(format_changes=5)


def test_range_markers_are_dropped() -> None:
    attrs = 'w:id="9" w:author="SYNTHETIC" w:date="2026-12-01T00:00:00Z"'
    markers = "".join(
        f"<w:customXml{kind}RangeStart {attrs}/><w:customXml{kind}RangeEnd w:id=\"9\"/>" for kind in ("Del", "Ins")
    )

    root, counts = _accept(f"<w:p>{markers}{run('Kept')}</w:p>")

    assert _texts(root) == ["Kept"]
    assert {"customXmlDelRangeStart", "customXmlDelRangeEnd", "customXmlInsRangeStart", "customXmlInsRangeEnd"}.isdisjoint(
        _tags(root)
    )
    assert counts == RevisionCounts()


def test_deleted_cell_goes_and_inserted_cell_keeps_its_content() -> None:
    table = (
        "<w:tbl><w:tr>"
        f"<w:tc><w:tcPr>{mark('cellDel')}</w:tcPr>{p('Gone')}</w:tc>"
        f"<w:tc><w:tcPr><w:cellIns w:id=\"7\" w:author=\"SYNTHETIC\"/></w:tcPr>{p('New cell')}</w:tc>"
        "</w:tr></w:tbl>"
    )

    root, counts = _accept(table)

    assert _texts(root) == ["New cell"]
    assert len(list(root.iter(f"{W}tc"))) == 1
    assert {"cellDel", "cellIns"}.isdisjoint(_tags(root))
    assert counts == RevisionCounts(insertions=1, deletions=1)


def test_deleted_row_goes() -> None:
    table = f"<w:tbl><w:tr><w:trPr>{mark('del')}</w:trPr><w:tc>{p('Old row')}</w:tc></w:tr><w:tr><w:tc>{p('Row')}</w:tc></w:tr></w:tbl>"

    root, counts = _accept(table)

    assert _texts(root) == ["Row"]
    assert counts == RevisionCounts(deletions=1)


def test_deleted_paragraph_mark_with_text_left_keeps_the_paragraph() -> None:
    # 문단을 합치지 않는다 [D] — 표지만 지운다
    root, counts = _accept(tracked_paragraph(run("First half"), mark_kind="del") + p("Second half"))

    assert _texts(root) == ["First half", "Second half"]
    assert "del" not in _tags(root)
    assert counts == RevisionCounts(deletions=1)  # 문단 기호 지움도 수락한 변경이다


def test_deleted_paragraph_with_nothing_left_goes() -> None:
    root, counts = _accept(p("Before") + tracked_paragraph(deleted("Whole line"), mark_kind="del") + p("After"))

    assert _texts(root) == ["Before", "After"]
    assert counts == RevisionCounts(deletions=1)


def test_inserted_paragraph_mark_is_unmarked() -> None:
    root, counts = _accept(tracked_paragraph(inserted("New line"), mark_kind="ins"))

    assert _texts(root) == ["New line"]
    assert {"ins", "rPr"} & _tags(root) == {"rPr"}
    assert counts == RevisionCounts(insertions=1)


def test_mark_only_changes_are_counted_once() -> None:
    # 글 없이 문단 기호만 지운 빈 줄 · 문단 기호만 더한 빈 줄 · 더한 행 — 글 쪽 변경이 없으면 표지가 그 변경 하나다
    body = (
        tracked_paragraph("", mark_kind="del")
        + tracked_paragraph(run("Kept"), mark_kind="ins")
        + f"<w:tbl><w:tr><w:trPr>{mark('ins')}</w:trPr><w:tc>{p('New row')}</w:tc></w:tr></w:tbl>"
        + f"<w:tbl><w:tr><w:trPr>{mark('ins')}</w:trPr><w:tc>{tracked_paragraph(inserted('Typed row'))}</w:tc></w:tr></w:tbl>"
    )

    root, counts = _accept(body)

    assert _texts(root) == ["Kept", "New row", "Typed row"]
    assert counts == RevisionCounts(insertions=3, deletions=1)


def test_document_whose_only_change_removed_empty_lines_is_warned() -> None:
    body = p("Keep") + tracked_paragraph("", mark_kind="del") + tracked_paragraph("", mark_kind="del") + p("Also keep")

    result = read_docx(build_docx(body), LIMITS)

    assert [block.text for block in result.blocks] == ["Keep", "Also keep"]
    assert [(warning.kind, warning.detail["deletions"]) for warning in result.warnings] == [("tracked_changes_accepted", 2)]


def test_footnote_whose_reference_was_deleted_is_not_read() -> None:
    reference = '<w:r><w:footnoteReference w:id="{n}"/></w:r>'
    deleted_reference = f'<w:del w:id="5" w:author="SYNTHETIC">{reference.format(n=2)}</w:del>'
    body = tracked_paragraph(run("Body") + reference.format(n=1) + deleted_reference)

    result = read_docx(build_docx(body, footnotes=[p("Kept note"), p("Dropped note")]), LIMITS)

    texts = [block.text for block in result.blocks]
    assert "Kept note" in texts and "Dropped note" not in texts


def test_deletion_inside_an_insertion_goes() -> None:
    nested = f'<w:ins w:id="1" w:author="SYNTHETIC">{run("Kept ")}{deleted("dropped")}</w:ins>'

    root, counts = _accept(tracked_paragraph(nested))

    assert _texts(root) == ["Kept "]
    assert counts == RevisionCounts(insertions=1, deletions=1)


def test_alt_chunk_is_still_rejected() -> None:
    data = build_docx('<w:altChunk r:id="rIdAltChunk1"/>' + p("Body"), alt_chunks=["<html><body>x</body></html>"])

    with pytest.raises(ExtractionRejected) as caught:
        read_docx(data, LIMITS)

    assert caught.value.code == "alt_chunk"


# --- N2-T2: 합성 변경 추적 DOCX를 끝까지 (삽입 2 · 삭제 3 · 이동 1 · 서식 바꿈 1) ---

DECIMAL = [("decimal", "%1.")]


def _build_tracked_docx() -> bytes:
    body = (
        tracked_paragraph(run("Weigh the sample") + inserted(" carefully"))  # 삽입 1
        + tracked_paragraph(run("Record the value") + deleted(" twice"))  # 지움 1
        + tracked_paragraph(run("Step A"), num_id=1)
        + tracked_paragraph(run("Step B"), num_id=1)
        + tracked_paragraph(deleted("Step removed"), mark_kind="del", num_id=1)  # 지움 2 — 번호를 먹지 않는다
        + tracked_paragraph(run("Step C"), num_id=1)
        + move_range("moveFrom", "move1", moved_paragraph("moveFrom", "Moved line"))  # 이동 1
        + p("Closing note")
        + move_range("moveTo", "move1", moved_paragraph("moveTo", "Moved line"))
        + tracked_paragraph(inserted("Inserted paragraph"), mark_kind="ins")  # 삽입 2
        + tracked_paragraph(format_changed("Bold now"))  # 서식 바꿈 1
    )
    header = tracked_paragraph(run("SOP-QA-0101") + deleted(" DRAFT"))  # 지움 3 — 머리말도 수락한다
    return build_docx(body, headers=[header], numbering=make_list(0, DECIMAL, [1]))


def test_tracked_docx_reads_as_all_accepted() -> None:
    result = read_docx(_build_tracked_docx(), LIMITS)

    texts = [block.text for block in result.blocks]
    assert texts == [
        "Weigh the sample carefully",
        "Record the value",
        "1. Step A",
        "2. Step B",
        "3. Step C",
        "Closing note",
        "Moved line",
        "Inserted paragraph",
        "Bold now",
        "SOP-QA-0101",
    ]
    assert not any("removed" in text or "twice" in text or "DRAFT" in text for text in texts)


def test_tracked_docx_warns_with_the_counts() -> None:
    result = read_docx(_build_tracked_docx(), LIMITS)

    accepted = [warning for warning in result.warnings if warning.kind == "tracked_changes_accepted"]
    assert accepted == [
        ExtractedWarning(
            "tracked_changes_accepted",
            None,
            {"insertions": 2, "deletions": 3, "moves": 1, "format_changes": 1, "total": 7},
        )
    ]


def test_clean_docx_has_no_tracked_changes_warning() -> None:
    result = read_docx(build_docx(p("Plain")), LIMITS)

    assert all(warning.kind != "tracked_changes_accepted" for warning in result.warnings)
