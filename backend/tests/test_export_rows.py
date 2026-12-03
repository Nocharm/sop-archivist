"""결과 Excel 행 짓기(순수) — build_restructuring_rows의 다섯 경우와 구간 나누기(N11-T1 · AC1), 출력 언어(AC2), 그림만 든
묶음(AC5), 흐린 칸(N11-R2), Documents · Info 시트(N11-R4 · R5), 바뀌지 않음에 따른 Change summary(N10-R8)."""

from dataclasses import replace
from datetime import datetime

from app.clock import KST
from app.sop.export_rows import (
    build_natural_key,
    BundleSnapshot,
    ExportStamp,
    SnapDocument,
    SnapGroup,
    SnapLine,
    SnapMapping,
    SnapNode,
    build_documents_sheet,
    build_info_sheet,
    build_restructuring_rows,
    build_simple_description,
    count_export,
    resolve_groups,
)

_ids = iter(range(1000, 100_000))


def line(text: str, *, lang: str = "en", kind: str = "sentence", hidden: int = 0, icons: tuple = ()) -> SnapLine:
    return SnapLine(
        id=next(_ids), kind=kind, lang=lang, text=text, number_hidden_len=hidden, is_noise=False, icon_tokens=icons,
    )


def group(key: str, *lines: SnapLine) -> SnapGroup:
    return SnapGroup(id=next(_ids), key=key, lines=lines)


WI = SnapDocument(id=20, side="tobe", status="ready", kind="WI", doc_no="WI-QA-0201", version="1.0", title="Balance Operation", file_name="SYNTHETIC_WI.docx")
SOP = SnapDocument(id=21, side="tobe", status="ready", kind="SOP", doc_no="SOP-QA-0301", version="2.0", title="Weighing", file_name="SYNTHETIC_SOP.docx")
NODES = {
    node.id: node
    for node in (
        SnapNode(101, 20, None, "chapter", "Chapter 1", (1,)),
        SnapNode(102, 20, 101, "step", "1.1", (1, 1)),
        SnapNode(103, 20, 101, "step", "1.2", (1, 2)),
        SnapNode(104, 20, None, "chapter", "Chapter 3", (3,)),
        SnapNode(105, 20, None, "chapter", "Chapter 2", (2,)),
        SnapNode(106, 20, 105, "step", "2.1", (2, 1)),
        SnapNode(107, 21, None, "clause", "6.1.2", (6, 1, 2)),
    )
}
SAME = group("7.4.1", line("7.4.1 Check the calibration label on the balance before use.", hidden=5), line("7.4.1 저울의 교정 표시를 확인한다.", lang="ko", hidden=5))
SPLIT_HEAD, SPLIT_TAIL = line("7.4.2 Zero the balance after warm-up.", hidden=5), line("Clean the pan with a soft brush.")
SPLIT = group("7.4.2", SPLIT_HEAD, SPLIT_TAIL)
MANY = group("7.5", line("7.5 Record the result in the logbook.", hidden=3))
GONE = group("7.6", line("7.6 Set up the label printer.", hidden=3))
OPEN = group("8.1", line("8.1 Report any deviation to the supervisor.", hidden=3))
PICTURE = group("(front)", line("", kind="figure", lang="neutral"), line("Figure 1 Synthetic balance", kind="caption"))
ASIS = SnapDocument(
    id=10, side="asis", status="ready", kind="SOP", doc_no="SOP-QA-0101", version="3", title="Balance", file_name="SYNTHETIC_asis.docx",
    groups=(PICTURE, SAME, SPLIT, MANY, GONE, OPEN),
)
MAPPINGS = (
    SnapMapping(1, "group", SAME.id, "node", 102, 0),
    SnapMapping(2, "group", SPLIT.id, "node", 103, 0),
    SnapMapping(3, "line", SPLIT_TAIL.id, "node", 104, 0, justification_extra="Cleaning moved to Chapter 3."),
    SnapMapping(4, "group", MANY.id, "node", 106, 0),
    SnapMapping(5, "group", MANY.id, "node", 107, 1, change_summary="Retention period added."),
    SnapMapping(6, "group", GONE.id, "deleted", None, 0),
)


def snapshot(*documents: SnapDocument, mappings: tuple[SnapMapping, ...] = MAPPINGS, lang: str = "en") -> BundleSnapshot:
    return BundleSnapshot(
        bundle_id=1, code="BND-0001", title="SYNTHETIC bundle", output_lang=lang,
        default_justification="Synthetic: per-instrument SOPs regrouped.", documents=documents, nodes=NODES,
        mappings=mappings,
    )


def texts(rows: list) -> list[list[str]]:  # noqa: ANN001 -- SheetRow 목록
    return [[cell.text for cell in row.cells] for row in rows]


def test_five_groups_make_seven_rows() -> None:
    rows = build_restructuring_rows(snapshot(ASIS, WI, SOP))

    reason = "Synthetic: per-instrument SOPs regrouped."
    assert texts(rows) == [
        ["SOP-QA-0101", "3", "7.4.1", "Check the calibration label on the balance before use.", "WI-QA-0201", "Balance Operation", "Chapter 1, 1.1", "", reason],
        ["SOP-QA-0101", "3", "7.4.2", "Zero the balance after warm-up.", "WI-QA-0201", "Balance Operation", "Chapter 1, 1.2", "", reason],
        ["SOP-QA-0101", "3", "7.4.2", "Clean the pan with a soft brush.", "WI-QA-0201", "Balance Operation", "Chapter 3", "", f"{reason}\nCleaning moved to Chapter 3."],
        ["SOP-QA-0101", "3", "7.5", "Record the result in the logbook.", "WI-QA-0201", "Balance Operation", "Chapter 2, 2.1", "", reason],
        ["SOP-QA-0101", "3", "7.5", "Record the result in the logbook.", "SOP-QA-0301", "Weighing", "6.1.2", "Retention period added.", reason],
        ["SOP-QA-0101", "3", "7.6", "Set up the label printer.", "Deleted", "", "Deleted", "", reason],
        ["SOP-QA-0101", "3", "8.1", "Report any deviation to the supervisor.", "", "", "", "", ""],
    ]
    # 묶음의 첫 행이 굵은 위 테두리, 같은 묶음의 다음 행은 가는 테두리 · 미배정 행은 매핑이 없다
    assert [row.kind for row in rows] == ["group_start", "group_start", "in_group", "group_start", "in_group", "group_start", "group_start"]
    assert [row.meta.mapping_id for row in rows] == [1, 2, 3, 4, 5, 6, None]


def test_shared_cells_are_marked_for_the_preview_only() -> None:
    rows = build_restructuring_rows(snapshot(ASIS, WI, SOP))

    # 7.4.2 둘째 행: 글과 사유가 달라 SOP No. · Ver. · Step No.만, 7.5 둘째 행(1:다): 글 · 사유까지 같다
    assert [row.meta.shared_cols for row in rows] == [[], [], [0, 1, 2], [], [0, 1, 2, 3, 8], [], []]
    assert not any(cell.faint for row in rows for cell in row.cells)  # 파일 모양에는 흐림이 없다


def test_a_different_middle_line_makes_its_own_run() -> None:
    first, middle, last = line("1.1 First step.", hidden=3), line("Middle step."), line("Last step.")
    runs = group("1.1", first, middle, last)
    document = SnapDocument(id=11, side="asis", status="ready", kind="SOP", doc_no="SOP-QA-0102", version="1", title="", file_name="x.docx", groups=(runs,))
    mappings = (SnapMapping(1, "group", runs.id, "node", 102, 0), SnapMapping(2, "line", middle.id, "deleted", None, 0))

    rows = build_restructuring_rows(snapshot(document, WI, mappings=mappings))

    assert [(row[3], row[6]) for row in texts(rows)] == [
        ("First step.", "Chapter 1, 1.1"), ("Middle step.", "Deleted"), ("Last step.", "Chapter 1, 1.1"),
    ]


def test_the_output_language_picks_the_line_and_falls_back_for_an_english_only_document() -> None:
    english_only = SnapDocument(
        id=12, side="asis", status="ready", kind="SOP", doc_no="SOP-QA-0103", version="1", title="", file_name="y.docx",
        groups=(group("2.1", line("2.1 English only line.", hidden=3)),),
    )

    rows = build_restructuring_rows(snapshot(ASIS, english_only, WI, SOP, lang="ko"))

    assert texts(rows)[0][3] == "저울의 교정 표시를 확인한다."
    assert texts(rows)[-1][:4] == ["SOP-QA-0103", "1", "2.1", "English only line."]


def test_a_group_of_a_figure_and_its_caption_has_no_row_and_figures_never_show() -> None:
    resolved = resolve_groups(snapshot(ASIS, WI, SOP))
    rows = build_restructuring_rows(snapshot(ASIS, WI, SOP))

    assert resolved[0].group.key == "(front)" and resolved[0].state == "empty" and resolved[0].runs == ()
    assert "Figure 1 Synthetic balance" not in {cell.text for row in rows for cell in row.cells}


def test_documents_are_ordered_by_number_then_upload() -> None:
    later = SnapDocument(id=5, side="asis", status="ready", kind="SOP", doc_no="", version="1", title="", file_name="SYNTHETIC_AAA.docx", groups=(group("1.1", line("A line.")),))
    rejected = SnapDocument(id=6, side="asis", status="rejected", kind="SOP", doc_no="SOP-QA-0000", version="", title="", file_name="r.doc")

    rows = build_restructuring_rows(snapshot(ASIS, later, rejected, WI, SOP))

    # 번호가 없으면 파일 이름에서 확장자를 뗀 것으로 적고 그 글로 줄 세운다. 읽지 못한 문서는 행이 없다
    assert [row[0] for row in texts(rows)] == ["SOP-QA-0101"] * 7 + ["SYNTHETIC_AAA"]


def test_simple_description_drops_the_number_marks_icons_and_cuts_long_text() -> None:
    assert build_simple_description(line("7.4.1 Press  the key.", hidden=5, icons=({"at": 12, "md5": "x"},))) == "Press [icon] the key."
    assert build_simple_description(line("=SUM(1) as text")) == "=SUM(1) as text"
    long = build_simple_description(line("a" * 400))
    assert len(long) == 301 and long.endswith("…")


def test_simple_description_uses_the_icon_name_when_there_is_one() -> None:
    # N06: 묶음 > 사전 이름이 있으면 `[이름]`, 없으면 `[icon]`
    tokens = ({"at": 0, "md5": "a"}, {"at": 5, "md5": "b"})

    assert build_simple_description(line("Wear gloves.", icons=tokens), {"a": "Caution"}) == "[Caution]Wear [icon]gloves."


def test_documents_and_info_sheets() -> None:
    warned = SnapDocument(
        id=13, side="asis", status="ready", kind="SOP", doc_no="SOP-QA-0104", version="4", title="Warned", file_name="w.docx",
        warnings=({"kind": "tracked_changes_accepted", "detail": {"total": 7}}, {"kind": "no_output_language_lines", "detail": {}}),
    )
    suspicious = SnapDocument(
        id=22, side="tobe", status="ready", kind="WI", doc_no="WI-QA-0202", version="1", title="Odd", file_name="o.docx",
        warnings=({"kind": "suspicious_section_number", "detail": {"count": 1}},), template_score=33,
    )
    shot = snapshot(warned, ASIS, suspicious, WI, SOP)

    documents = texts(build_documents_sheet(shot).rows)
    rows = build_restructuring_rows(shot)
    info = dict(
        (row[0], row[1])
        for row in texts(build_info_sheet(shot, count_export(resolve_groups(shot), rows), ExportStamp("qa.member", datetime(2026, 12, 4, 9, 5, tzinfo=KST), "1.7.29")).rows)
    )

    assert documents[0] == ["Side", "Doc No.", "Ver.", "Title", "Kind", "Template score", "Warnings", "Plants", "Instruments"]
    assert [row[:2] for row in documents[1:]] == [
        ["As-is", "SOP-QA-0101"], ["As-is", "SOP-QA-0104"], ["To-be", "SOP-QA-0301"], ["To-be", "WI-QA-0201"], ["To-be", "WI-QA-0202"],
    ]
    assert documents[2][6] == "Tracked changes accepted (7) · Other language only"
    assert documents[5][5:7] == ["33", "Check section numbers · Old format kept as To-be"]  # 옛 꼴 점수의 To-be(N05)
    assert documents[1][5] == ""  # As-is에는 점수를 쓰지 않는다
    assert info["Bundle"] == "BND-0001" and info["Output language"] == "en" and info["Exported at (KST)"] == "2026-12-04 09:05"
    assert info["App version"] == "1.7.29" and info["Exported by"] == "qa.member"
    assert (info["Groups"], info["Assigned"], info["Split"], info["Unassigned"], info["Deleted rows"], info["N/A rows"]) == ("5", "3", "1", "1", "1", "0")
    assert (info["Changed rows"], info["Changed rows without summary"]) == ("0", "0")  # 판정하지 않은 행은 세지 않는다
    assert info["Unnamed icons"] == "0"  # 이름 없는 아이콘 종류 수(N06) — 묶음을 읽을 때 셈한 값


def _with_states(*states: str | None) -> tuple[SnapMapping, ...]:
    return tuple(replace(mapping, unchanged_state=state) for mapping, state in zip(MAPPINGS, states, strict=True))


def test_change_summary_follows_the_unchanged_state() -> None:
    # 1 같음 · 2 바뀜(요약 없음) · 3 바뀜(요약 없음) · 4 바뀜(요약 없음) · 5 바뀜(사람 글) · 6 Deleted(판정 없음)
    mappings = _with_states("same", "changed", "changed", "changed", "changed", None)

    english = [row[7] for row in texts(build_restructuring_rows(snapshot(ASIS, WI, SOP, mappings=mappings)))]
    korean = [row[7] for row in texts(build_restructuring_rows(snapshot(ASIS, WI, SOP, mappings=mappings, lang="ko")))]

    assert english == ["", "Revised", "Revised", "Revised", "Retention period added.", "", ""]
    assert korean[:5] == ["", "수정", "수정", "수정", "Retention period added."]


def test_a_same_row_leaves_the_summary_out_even_if_text_was_written() -> None:
    # 사람이 "바뀌지 않음"으로 되돌렸으면 남은 글은 나가지 않는다(U4)
    mappings = _with_states("changed", "changed", "changed", "changed", "same", None)

    rows = texts(build_restructuring_rows(snapshot(ASIS, WI, SOP, mappings=mappings)))

    assert rows[4][7] == ""


def test_info_counts_changed_rows_and_those_without_a_summary() -> None:
    shot = snapshot(ASIS, WI, SOP, mappings=_with_states("same", "changed", "changed", "same", "changed", None))
    rows = build_restructuring_rows(shot)

    info = dict(
        (row[0], row[1])
        for row in texts(build_info_sheet(shot, count_export(resolve_groups(shot), rows), ExportStamp("qa.member", datetime(2026, 12, 4, 9, 5, tzinfo=KST), "1.7.29")).rows)
    )

    assert (info["Changed rows"], info["Changed rows without summary"]) == ("3", "2")


def _one_group_document(*lines: SnapLine, doc_no: str = "SOP-QA-0105", doc_id: int = 14) -> tuple[SnapDocument, SnapGroup]:
    found = group("3.1", *lines)
    document = SnapDocument(id=doc_id, side="asis", status="ready", kind="SOP", doc_no=doc_no, version="1", title="", file_name="z.docx", groups=(found,))
    return document, found


def test_a_line_row_with_the_same_target_keeps_its_own_text_in_the_run() -> None:
    # (a) 묶음 → Chapter 3, 둘째 줄은 같은 Chapter 3의 제 행(덧붙임 · 요약) — 구간은 하나, 글은 둘째 줄 행의 것까지
    first, second = line("3.1 First line.", hidden=3), line("Second line.")
    document, found = _one_group_document(first, second)
    mappings = (
        SnapMapping(1, "group", found.id, "node", 104, 0),
        SnapMapping(2, "line", second.id, "node", 104, 0, justification_extra="LINE EXTRA", change_summary="LINE SUMMARY"),
    )

    rows = texts(build_restructuring_rows(snapshot(document, WI, mappings=mappings)))

    assert len(rows) == 1
    assert rows[0][6:] == ["Chapter 3", "LINE SUMMARY", "Synthetic: per-instrument SOPs regrouped.\nLINE EXTRA"]


def test_the_group_text_stays_when_the_first_line_has_its_own_row_to_the_same_target() -> None:
    # (b) 묶음 → Chapter 3 + "GROUP EXTRA", 첫 줄은 같은 대상의 제 행(글 없음) — 묶음 행의 글이 사라지지 않는다. 같은 글은 한 번
    first, second, third = line("3.1 First line.", hidden=3), line("Second line."), line("Third line.")
    document, found = _one_group_document(first, second, third)
    mappings = (
        SnapMapping(1, "group", found.id, "node", 104, 0, justification_extra="GROUP EXTRA", change_summary="Same."),
        SnapMapping(2, "line", first.id, "node", 104, 0),
        SnapMapping(3, "line", third.id, "node", 104, 0, justification_extra="GROUP EXTRA", change_summary="Third changed."),
    )

    rows = build_restructuring_rows(snapshot(document, WI, mappings=mappings))

    assert len(rows) == 1 and rows[0].meta.mapping_id == 2
    assert texts(rows)[0][7:] == ["Same.\nThird changed.", "Synthetic: per-instrument SOPs regrouped.\nGROUP EXTRA"]


def test_an_out_of_scope_row_reads_na() -> None:
    document, found = _one_group_document(line("3.1 Out of scope line.", hidden=3))

    rows = texts(build_restructuring_rows(snapshot(document, WI, mappings=(SnapMapping(1, "group", found.id, "na", None, 0),))))

    assert rows[0][4:7] == ["N/A", "", "N/A"]
    assert rows[0][8] == "Synthetic: per-instrument SOPs regrouped."


def test_document_numbers_sort_naturally_in_both_sheets() -> None:
    ten, _ = _one_group_document(line("3.1 Ten.", hidden=3), doc_no="SOP-QA-10", doc_id=30)
    nine, _ = _one_group_document(line("3.1 Nine.", hidden=3), doc_no="SOP-QA-9", doc_id=31)
    shot = snapshot(ten, nine, WI)

    assert [row[0] for row in texts(build_restructuring_rows(shot))] == ["SOP-QA-9", "SOP-QA-10"]
    assert [row[1] for row in texts(build_documents_sheet(shot).rows)[1:3]] == ["SOP-QA-9", "SOP-QA-10"]


def test_natural_key_never_fails_on_unusual_digits() -> None:
    """위 첨자 · 다른 문자 체계의 숫자 · 아주 긴 숫자 덩어리도 열쇠를 만든다(받기가 500이 되지 않게)."""
    for label in ["²", "SOP-²", "SOP-٣", "SOP-" + "9" * 5000, "", "SOP-QA-0101"]:
        build_natural_key(label)
    assert build_natural_key("SOP-9") < build_natural_key("SOP-10")
