"""결과 Excel 행 짓기(순수) — build_restructuring_rows의 경우와 구간 나누기(N11-T1 · AC1), 숨은 줄(AC2), 그림만 든 문단(AC5), 흐린
칸(N11-R2), Documents · Info 시트(N11-R4 · R5), 바뀌지 않음에 따른 기계 Change summary(N10-R8)와 행의 사람 Justification(사용자 결정
2026-12-06 — 묶음 사유는 Info에만), 대상 문단마다 한 행(한 문단 모델 §7 — 같은 섹션 묶음 한 행 규칙은 없다)."""

from dataclasses import replace
from datetime import datetime

from app.clock import KST
from app.sop.export_rows import (
    BundleSnapshot,
    ExportStamp,
    SnapDocument,
    SnapLine,
    SnapMapping,
    SnapParagraph,
    SnapTargetLine,
    build_documents_sheet,
    build_info_sheet,
    build_natural_key,
    build_restructuring_rows,
    build_simple_description,
    count_changed_rows,
    count_export,
    list_row_sources,
    resolve_paragraphs,
)
from app.sop.sheet_model import find_shared_cols
from app.sop.unchanged_rules import make_compare_line

_ids = iter(range(1000, 100_000))


def line(
    text: str, *, lang: str = "en", kind: str = "sentence", hidden_len: int = 0, icons: tuple = (), hidden: bool = False
) -> SnapLine:
    return SnapLine(
        id=next(_ids), kind=kind, lang=lang, text=text, number_hidden_len=hidden_len, hidden=hidden, icon_tokens=icons,
    )


def para(label: str, *lines: SnapLine, kind: str = "clause", level: int = 3, title: str = "", name: str = "") -> SnapParagraph:
    return SnapParagraph(id=next(_ids), label=label, label_kind=kind, level=level, title=title, lines=lines, name=name)


def to_be(paragraph_id: int, label: str, kind: str, level: int, title: str = "", name: str = "") -> SnapParagraph:
    return SnapParagraph(id=paragraph_id, label=label, label_kind=kind, level=level, title=title, name=name)


# To-be WI — Chapter 1 > 1.1(글자 B · C) · 1.2, Chapter 2 > 2.1, Chapter 3(글자 I) 그리고 번호 없는 문단 하나. 문서 차례 그대로다
WI_PARAGRAPHS = (
    to_be(101, "Chapter 1", "chapter", 1), to_be(102, "1.1", "step", 2), to_be(201, "B", "letter", 3), to_be(202, "C", "letter", 3),
    to_be(103, "1.2", "step", 2), to_be(105, "Chapter 2", "chapter", 1), to_be(106, "2.1", "step", 2),
    to_be(104, "Chapter 3", "chapter", 1), to_be(203, "I", "letter", 2), to_be(301, "", "none", 2, "Cleaning notes"),
)
WI = SnapDocument(
    id=20, side="tobe", status="ready", kind="WI", doc_no="WI-QA-0201", version="1.0", title="Balance Operation",
    file_name="SYNTHETIC_WI.docx", paragraphs=WI_PARAGRAPHS,
)
SOP = SnapDocument(
    id=21, side="tobe", status="ready", kind="SOP", doc_no="SOP-QA-0301", version="2.0", title="Weighing", file_name="SYNTHETIC_SOP.docx",
    paragraphs=(to_be(107, "6.1.2", "clause", 3),),
)
SAME = para("7.4.1", line("7.4.1 Check the calibration label on the balance before use.", hidden_len=5), line("7.4.1 저울의 교정 표시를 확인한다.", lang="ko", hidden_len=5, hidden=True))  # 영어 묶음 — 한국어 줄은 파서가 숨겼다
SPLIT_HEAD, SPLIT_TAIL = line("7.4.2 Zero the balance after warm-up.", hidden_len=5), line("Clean the pan with a soft brush.")
SPLIT = para("7.4.2", SPLIT_HEAD, SPLIT_TAIL)
MANY = para("7.5", line("7.5 Record the result in the logbook.", hidden_len=3))
GONE = para("7.6", line("7.6 Set up the label printer.", hidden_len=3))
OPEN = para("8.1", line("8.1 Report any deviation to the supervisor.", hidden_len=3))
PICTURE = para("", line("", kind="figure", lang="neutral"), line("Figure 1 Synthetic balance", kind="caption"), kind="none", level=1)
ASIS = SnapDocument(
    id=10, side="asis", status="ready", kind="SOP", doc_no="SOP-QA-0101", version="3", title="Balance", file_name="SYNTHETIC_asis.docx",
    paragraphs=(PICTURE, SAME, SPLIT, MANY, GONE, OPEN),
)
MAPPINGS = (
    SnapMapping(1, "paragraph", SAME.id, "paragraph", 102, 0),
    SnapMapping(2, "paragraph", SPLIT.id, "paragraph", 103, 0),
    SnapMapping(3, "line", SPLIT_TAIL.id, "paragraph", 104, 0, justification_extra="Cleaning moved to Chapter 3."),
    SnapMapping(4, "paragraph", MANY.id, "paragraph", 106, 0),
    SnapMapping(5, "paragraph", MANY.id, "paragraph", 107, 1),
    SnapMapping(6, "paragraph", GONE.id, "deleted", None, 0),
)


# 대상 문단마다 견줄 To-be 줄(Change summary 재료) — 1.2는 낱말을 더했고, Chapter 3은 낱말 둘을 바꿨고, 2.1은 같은 글, 6.1.2는 뒤에 글을 더했다
TOBE_LINES = {
    102: (make_compare_line(None, "en", "Check the calibration label on the balance before use.", paragraph_id=102),),
    103: (make_compare_line(None, "en", "Zero the balance after a warm-up of 30 minutes.", paragraph_id=103),),
    104: (make_compare_line(None, "en", "Clean the pan with a dry cloth.", paragraph_id=104),),
    106: (make_compare_line(None, "en", "Record the result in the logbook.", paragraph_id=106),),
    107: (make_compare_line(None, "en", "Record the result in the logbook and keep it for 5 years.", paragraph_id=107),),
}


def snapshot(
    *documents: SnapDocument, mappings: tuple[SnapMapping, ...] = MAPPINGS, lang: str = "en", target_lines: dict | None = None,
    tobe_line_places: dict | None = None,
) -> BundleSnapshot:
    return BundleSnapshot(
        bundle_id=1, code="BND-0001", title="SYNTHETIC bundle", output_lang=lang,
        default_justification="Synthetic: per-instrument SOPs regrouped.", documents=documents, mappings=mappings,
        target_lines=TOBE_LINES if target_lines is None else target_lines, tobe_line_places=tobe_line_places or {},
    )


def texts(rows: list) -> list[list[str]]:  # noqa: ANN001 -- SheetRow 목록
    return [[cell.text for cell in row.cells] for row in rows]


def stamp() -> ExportStamp:
    return ExportStamp("qa.member", datetime(2026, 12, 4, 9, 5, tzinfo=KST), "1.7.29")


def info_of(shot: BundleSnapshot) -> dict[str, str]:
    rows = build_restructuring_rows(shot)
    return {row[0]: row[1] for row in texts(build_info_sheet(shot, count_export(resolve_paragraphs(shot), rows), stamp()).rows)}


def test_five_paragraphs_make_seven_rows() -> None:
    rows = build_restructuring_rows(snapshot(ASIS, WI, SOP))

    # 묶음 사유는 행에 넣지 않는다(Info에만) — Justification은 행의 사람 사유만. 판정하지 않은 행(unchanged_state None)의 Change summary는 빈칸.
    # As-is Step No.는 문단 label, 번호 없는 문단(그림만)은 행이 없다
    assert texts(rows) == [
        ["SOP-QA-0101", "3", "7.4.1", "Check the calibration label on the balance before use.", "WI-QA-0201", "Balance Operation", "Chapter 1, 1.1", "", ""],
        ["SOP-QA-0101", "3", "7.4.2", "Zero the balance after warm-up.", "WI-QA-0201", "Balance Operation", "Chapter 1, 1.2", "", ""],
        ["SOP-QA-0101", "3", "7.4.2", "Clean the pan with a soft brush.", "WI-QA-0201", "Balance Operation", "Chapter 3", "", "Cleaning moved to Chapter 3."],
        ["SOP-QA-0101", "3", "7.5", "Record the result in the logbook.", "WI-QA-0201", "Balance Operation", "Chapter 2, 2.1", "", ""],
        ["SOP-QA-0101", "3", "7.5", "Record the result in the logbook.", "SOP-QA-0301", "Weighing", "6.1.2", "", ""],
        ["SOP-QA-0101", "3", "7.6", "Set up the label printer.", "Deleted", "", "Deleted", "", ""],
        ["SOP-QA-0101", "3", "8.1", "Report any deviation to the supervisor.", "", "", "", "", ""],
    ]
    # 문단의 첫 행이 굵은 위 테두리, 같은 문단의 다음 행은 가는 테두리 · 미배정 행은 매핑이 없다
    assert [row.kind for row in rows] == ["group_start", "group_start", "in_group", "group_start", "in_group", "group_start", "group_start"]
    assert [row.meta.mapping_id for row in rows] == [1, 2, 3, 4, 5, 6, None]
    assert [row.meta.paragraph_id for row in rows] == [SAME.id, SPLIT.id, SPLIT.id, MANY.id, MANY.id, GONE.id, OPEN.id]


def test_shared_cells_are_marked_for_the_preview_only() -> None:
    rows = build_restructuring_rows(snapshot(ASIS, WI, SOP))

    # 7.4.2 둘째 행: 글과 사유가 달라 SOP No. · Ver. · Step No.만, 7.5 둘째 행(1:다): 글 · 사유까지 같다
    assert [row.meta.shared_cols for row in rows] == [[], [], [0, 1, 2], [], [0, 1, 2, 3, 8], [], []]
    assert not any(cell.faint for row in rows for cell in row.cells)  # 파일 모양에는 흐림이 없다


def test_shared_cols_compare_only_the_given_columns_with_the_row_right_above() -> None:
    assert find_shared_cols(["a", "1", "x"], None, (0, 1, 2)) == []  # 범위의 첫 행
    assert find_shared_cols(["a", "1", "x"], ["a", "2", "x"], (0, 1)) == [0]  # 고른 열만
    assert find_shared_cols(["a", "", "x"], ["b", "", "x"], (0, 1, 2)) == [1, 2]  # 빈 칸끼리도 같은 칸(결과 시트의 지금 규칙)


def test_rows_one_per_target_paragraph() -> None:
    # 한 구간이 같은 Chapter의 문단 둘(글자 B · C)로 가면 두 행이다(G1의 "I, J (Chapter 3)" 한 행 규칙은 없다)
    first, second = line("3.1 Open the balance door.", hidden_len=3), line("Place the weighing boat.")
    found = para("3.1", first, second)
    document = SnapDocument(id=14, side="asis", status="ready", kind="SOP", doc_no="SOP-QA-0105", version="1", title="", file_name="z.docx", paragraphs=(found,))
    mappings = tuple(
        SnapMapping(at + 1, "paragraph", found.id, "paragraph", target, at, justification_extra=f"Why {target}.")
        for at, target in enumerate((201, 202, 103))
    )

    shot = snapshot(document, WI, mappings=mappings)
    rows = build_restructuring_rows(shot)

    assert [row[6:] for row in texts(rows)] == [
        ["B (Chapter 1, 1.1)", "", "Why 201."], ["C (Chapter 1, 1.1)", "", "Why 202."], ["Chapter 1, 1.2", "", "Why 103."],
    ]
    # 남은 일 · Info가 세는 행도 같은 수다(build_restructuring_rows와 같은 차례 · 같은 수)
    assert len(list(list_row_sources(shot, resolve_paragraphs(shot)))) == len(rows) == 3


def test_an_unnumbered_to_be_paragraph_reads_the_step_no_above() -> None:
    first = line("3.1 First line.", hidden_len=3)
    found = para("3.1", first)
    document = SnapDocument(id=14, side="asis", status="ready", kind="SOP", doc_no="SOP-QA-0105", version="1", title="", file_name="z.docx", paragraphs=(found,))

    rows = texts(build_restructuring_rows(snapshot(document, WI, mappings=(SnapMapping(1, "paragraph", found.id, "paragraph", 301, 0),))))

    assert rows[0][4:7] == ["WI-QA-0201", "Balance Operation", "I (Chapter 3)"]  # 번호 없는 문단 위의 가장 가까운 번호 문단(글자 I)


def test_a_different_middle_line_makes_its_own_run() -> None:
    first, middle, last = line("1.1 First step.", hidden_len=3), line("Middle step."), line("Last step.")
    runs = para("1.1", first, middle, last)
    document = SnapDocument(id=11, side="asis", status="ready", kind="SOP", doc_no="SOP-QA-0102", version="1", title="", file_name="x.docx", paragraphs=(runs,))
    mappings = (SnapMapping(1, "paragraph", runs.id, "paragraph", 102, 0), SnapMapping(2, "line", middle.id, "deleted", None, 0))

    rows = build_restructuring_rows(snapshot(document, WI, mappings=mappings))

    assert [(row[3], row[6]) for row in texts(rows)] == [
        ("First step.", "Chapter 1, 1.1"), ("Middle step.", "Deleted"), ("Last step.", "Chapter 1, 1.1"),
    ]


def test_hidden_lines_make_no_rows_and_a_paragraph_of_hidden_lines_has_none() -> None:
    # 출력 언어를 고르는 일은 파서가 끝냈다(줄의 hidden) — 행은 보이는 줄만 읽는다. 영어 줄이 숨은 ko 묶음은 한국어 줄이 글이 된다
    korean = para("7.4.1", line("7.4.1 Check it.", hidden_len=5, hidden=True), line("7.4.1 확인한다.", lang="ko", hidden_len=5))
    gone = para("7.4.2", line("7.4.2 Hidden one.", hidden_len=5, hidden=True))
    document = SnapDocument(id=12, side="asis", status="ready", kind="SOP", doc_no="SOP-QA-0103", version="1", title="", file_name="y.docx", paragraphs=(korean, gone))

    shot = snapshot(document, WI, SOP, mappings=(), lang="ko")
    resolved = resolve_paragraphs(shot)

    assert [row[3] for row in texts(build_restructuring_rows(shot, resolved))] == ["확인한다."]
    assert [item.state for item in resolved] == ["unassigned", "empty"]  # 숨은 줄뿐인 문단은 진행 수 · Excel에서 빠진다


def test_a_paragraph_of_a_figure_and_its_caption_has_no_row_and_figures_never_show() -> None:
    resolved = resolve_paragraphs(snapshot(ASIS, WI, SOP))
    rows = build_restructuring_rows(snapshot(ASIS, WI, SOP))

    assert resolved[0].paragraph.label == "" and resolved[0].state == "empty" and resolved[0].runs == ()
    assert "Figure 1 Synthetic balance" not in {cell.text for row in rows for cell in row.cells}


def test_documents_are_ordered_by_number_then_upload() -> None:
    later = SnapDocument(id=5, side="asis", status="ready", kind="SOP", doc_no="", version="1", title="", file_name="SYNTHETIC_AAA.docx", paragraphs=(para("1.1", line("A line.")),))
    rejected = SnapDocument(id=6, side="asis", status="rejected", kind="SOP", doc_no="SOP-QA-0000", version="", title="", file_name="r.doc")

    rows = build_restructuring_rows(snapshot(ASIS, later, rejected, WI, SOP))

    # 번호가 없으면 파일 이름에서 확장자를 뗀 것으로 적고 그 글로 줄 세운다. 읽지 못한 문서는 행이 없다
    assert [row[0] for row in texts(rows)] == ["SOP-QA-0101"] * 7 + ["SYNTHETIC_AAA"]


def test_simple_description_drops_the_number_marks_icons_and_cuts_long_text() -> None:
    assert build_simple_description(line("7.4.1 Press  the key.", hidden_len=5, icons=({"at": 12, "md5": "x"},))) == "Press [icon] the key."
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
    old_format = SnapDocument(
        id=22, side="tobe", status="ready", kind="WI", doc_no="WI-QA-0202", version="1", title="Odd", file_name="o.docx",
        warnings=({"kind": "tracked_changes_accepted", "detail": {"total": 2}},), template_score=33,
    )
    shot = snapshot(warned, ASIS, old_format, WI, SOP)

    documents = texts(build_documents_sheet(shot).rows)
    info = info_of(shot)

    assert documents[0] == ["Side", "Doc No.", "Ver.", "Title", "Kind", "Template score", "Warnings", "Plants", "Instruments"]
    assert [row[:2] for row in documents[1:]] == [
        ["As-is", "SOP-QA-0101"], ["As-is", "SOP-QA-0104"], ["To-be", "SOP-QA-0301"], ["To-be", "WI-QA-0201"], ["To-be", "WI-QA-0202"],
    ]
    assert documents[2][6] == "Tracked changes accepted (7) · Other language only"
    assert documents[5][5:7] == ["33", "Tracked changes accepted (2) · Old format kept as To-be"]  # 옛 꼴 점수의 To-be(N05)
    assert documents[1][5] == ""  # As-is에는 점수를 쓰지 않는다
    assert info["Bundle"] == "BND-0001" and info["Output language"] == "en" and info["Exported at (KST)"] == "2026-12-04 09:05"
    assert info["App version"] == "1.7.29" and info["Exported by"] == "qa.member"
    assert (info["Paragraphs"], info["Assigned"], info["Split"], info["Unassigned"], info["Deleted rows"]) == ("5", "3", "1", "1", "1")
    assert (info["Changed rows"], info["Changed rows without justification"]) == ("0", "0")  # 판정하지 않은 행은 세지 않는다
    assert info["Bundle justification"] == "Synthetic: per-instrument SOPs regrouped."  # 묶음 사유는 Info에만
    assert info["Unnamed icons"] == "0"  # 이름 없는 아이콘 종류 수(N06) — 묶음을 읽을 때 셈한 값


def _with_states(*states: str | None) -> tuple[SnapMapping, ...]:
    return tuple(replace(mapping, unchanged_state=state) for mapping, state in zip(MAPPINGS, states, strict=True))


def _segments(row) -> list[tuple[str, str]]:  # noqa: ANN001 -- SheetRow
    cell = row.cells[7]
    return [(piece.kind, piece.text) for piece in cell.segments or ()]


def test_change_summary_is_computed_per_run_and_target_when_the_row_changed() -> None:
    # 1 같음 · 2~5 바뀜 · 6 Deleted(판정 없음). 1:다(7.5)는 대상마다 제 문단 글과 견준다. 바뀜인데 글이 같으면(2.1 — 사람이 바뀜으로 뒤집은 행)
    # 조각 대신 묶음 언어의 "Revised"(옛 D12 문구)
    mappings = _with_states("same", "changed", "changed", "changed", "changed", None)

    rows = build_restructuring_rows(snapshot(ASIS, WI, SOP, mappings=mappings))

    assert [_segments(row) for row in rows] == [
        [],
        [("same", "… balance after "), ("add", "a "), ("same", "warm-up "), ("add", "of 30 minutes"), ("same", ".")],
        [("same", "… with a "), ("del", "soft brush"), ("add", "dry cloth"), ("same", ".")],
        [],
        [("same", "… the logbook "), ("add", "and keep it for 5 years"), ("same", ".")],
        [],
        [],
    ]
    assert [row.cells[7].text for row in rows][3] == "Revised" and rows[3].cells[7].segments is None
    assert all(row.cells[7].text == "".join(text for _, text in _segments(row)) for row in rows if row.cells[7].segments)  # 칸 글 = 조각 글


def test_a_row_turned_changed_by_hand_reads_revised_in_the_bundle_language() -> None:
    mappings = _with_states("changed", None, None, None, None, None)

    english = build_restructuring_rows(snapshot(ASIS, WI, SOP, mappings=mappings))
    korean_lines = {**TOBE_LINES, 102: (*TOBE_LINES[102], make_compare_line(None, "ko", "저울의 교정 표시를 확인한다.", paragraph_id=102))}
    korean_same = replace(SAME, lines=tuple(replace(item, hidden=item.lang == "en") for item in SAME.lines))  # 한국어 묶음 — 영어 줄이 숨는다
    korean_asis = replace(ASIS, paragraphs=(PICTURE, korean_same, *ASIS.paragraphs[2:]))
    korean = build_restructuring_rows(snapshot(korean_asis, WI, SOP, mappings=mappings, lang="ko", target_lines=korean_lines))

    assert english[0].cells[7].text == "Revised" and korean[0].cells[7].text == "수정"


def test_a_run_mixing_a_paragraph_row_and_a_line_row_judges_the_justification_like_its_cell() -> None:
    # 문단 행(사유 있음)과 같은 대상의 줄 행(사유 없음)이 한 구간 — 칸에는 문단 행의 사유가 실리니 "사유 없음"이 아니다. 반대로 둘 다 비면
    # 한 행으로 센다(매핑 행 둘이 아니라 Excel 행 하나)
    first, second = line("3.1 First line.", hidden_len=3), line("Second line.")
    document, found = _one_paragraph_document(first, second)

    def count(paragraph_text: str) -> tuple[str, str]:
        mappings = (
            SnapMapping(1, "paragraph", found.id, "paragraph", 104, 0, justification_extra=paragraph_text, unchanged_state="changed"),
            SnapMapping(2, "line", second.id, "paragraph", 104, 0, unchanged_state="changed"),
        )
        shot = snapshot(document, WI, mappings=mappings)
        rows = build_restructuring_rows(shot)
        assert len(rows) == 1 and texts(rows)[0][8] == paragraph_text
        info = info_of(shot)
        return info["Changed rows"], info["Changed rows without justification"]

    assert count("Moved to Chapter 3.") == ("1", "0")
    assert count("") == ("1", "1")


def test_a_same_row_leaves_the_summary_out_even_if_the_paragraph_text_differs() -> None:
    # 사람이 "바뀌지 않음"으로 되돌렸으면(실효 상태 same) 문단 글이 달라도 빈칸이다(U4)
    mappings = _with_states("changed", "changed", "changed", "changed", "same", None)

    rows = build_restructuring_rows(snapshot(ASIS, WI, SOP, mappings=mappings))

    assert rows[4].cells[7].text == "" and rows[4].cells[7].segments is None


def test_info_counts_changed_rows_and_those_without_a_justification() -> None:
    info = info_of(snapshot(ASIS, WI, SOP, mappings=_with_states("same", "changed", "changed", "same", "changed", None)))

    # 바뀐 행 2 · 3 · 5 가운데 사람 사유가 있는 것은 3("Cleaning moved to Chapter 3.")뿐
    assert (info["Changed rows"], info["Changed rows without justification"]) == ("3", "2")


def _one_paragraph_document(*lines: SnapLine, doc_no: str = "SOP-QA-0105", doc_id: int = 14) -> tuple[SnapDocument, SnapParagraph]:
    found = para("3.1", *lines)
    document = SnapDocument(id=doc_id, side="asis", status="ready", kind="SOP", doc_no=doc_no, version="1", title="", file_name="z.docx", paragraphs=(found,))
    return document, found


def test_a_line_row_with_the_same_target_keeps_its_own_text_in_the_run() -> None:
    # (a) 문단 → Chapter 3, 둘째 줄은 같은 Chapter 3의 제 행(사유) — 구간은 하나, 사유는 둘째 줄 행의 것까지
    first, second = line("3.1 First line.", hidden_len=3), line("Second line.")
    document, found = _one_paragraph_document(first, second)
    mappings = (
        SnapMapping(1, "paragraph", found.id, "paragraph", 104, 0),
        SnapMapping(2, "line", second.id, "paragraph", 104, 0, justification_extra="LINE EXTRA"),
    )

    rows = texts(build_restructuring_rows(snapshot(document, WI, mappings=mappings)))

    assert len(rows) == 1
    assert rows[0][6:] == ["Chapter 3", "", "LINE EXTRA"]


def test_the_paragraph_text_stays_when_the_first_line_has_its_own_row_to_the_same_target() -> None:
    # (b) 문단 → Chapter 3 + "GROUP EXTRA", 첫 줄은 같은 대상의 제 행(사유 없음) — 문단 행의 사유가 사라지지 않는다. 같은 글은 한 번
    first, second, third = line("3.1 First line.", hidden_len=3), line("Second line."), line("Third line.")
    document, found = _one_paragraph_document(first, second, third)
    mappings = (
        SnapMapping(1, "paragraph", found.id, "paragraph", 104, 0, justification_extra="GROUP EXTRA"),
        SnapMapping(2, "line", first.id, "paragraph", 104, 0),
        SnapMapping(3, "line", third.id, "paragraph", 104, 0, justification_extra="GROUP EXTRA", unchanged_state="changed"),
    )

    rows = build_restructuring_rows(snapshot(document, WI, mappings=mappings))

    assert len(rows) == 1 and rows[0].meta.mapping_id == 2
    assert texts(rows)[0][8] == "GROUP EXTRA"
    # 덮는 행 가운데 하나라도 바뀜이면 구간의 세 줄 전부를 Chapter 3 문단 글과 견준다 — 맺은 To-be 줄이 없으니 세 줄 모두 빠짐
    assert _segments(rows[0]) == [
        ("del", "First line."), ("same", "\n"), ("del", "Second line."), ("same", "\n"), ("del", "Third line."),
    ]


def test_document_numbers_sort_naturally_in_both_sheets() -> None:
    ten, _ = _one_paragraph_document(line("3.1 Ten.", hidden_len=3), doc_no="SOP-QA-10", doc_id=30)
    nine, _ = _one_paragraph_document(line("3.1 Nine.", hidden_len=3), doc_no="SOP-QA-9", doc_id=31)
    shot = snapshot(ten, nine, WI)

    assert [row[0] for row in texts(build_restructuring_rows(shot))] == ["SOP-QA-9", "SOP-QA-10"]
    assert [row[1] for row in texts(build_documents_sheet(shot).rows)[1:3]] == ["SOP-QA-9", "SOP-QA-10"]


def test_natural_key_never_fails_on_unusual_digits() -> None:
    """위 첨자 · 다른 문자 체계의 숫자 · 아주 긴 숫자 덩어리도 열쇠를 만든다(받기가 500이 되지 않게)."""
    for label in ["²", "SOP-²", "SOP-٣", "SOP-" + "9" * 5000, "", "SOP-QA-0101"]:
        build_natural_key(label)
    assert build_natural_key("SOP-9") < build_natural_key("SOP-10")


def test_the_change_summary_reads_only_the_target_paragraph_lines() -> None:
    # 같은 As-is 줄이 To-be 글자 문단 B · C로 갔다 — 각 행은 제 문단의 줄만 견준다(옛 한 행 규칙처럼 합치지 않는다)
    first, second = line("3.1 Open the balance door.", hidden_len=3), line("Place the weighing boat.")
    document, found = _one_paragraph_document(first, second)
    mappings = tuple(
        SnapMapping(at + 1, "paragraph", found.id, "paragraph", target, at, unchanged_state="changed") for at, target in enumerate((201, 202))
    )
    lines = {
        201: (make_compare_line(7001, "en", "Open the balance door.", paragraph_id=201),),
        202: (make_compare_line(7002, "en", "Place the clean weighing boat.", paragraph_id=202),),
    }

    shot = snapshot(document, WI, mappings=mappings, target_lines=lines)
    rows = build_restructuring_rows(shot)

    assert [row[6] for row in texts(rows)] == ["B (Chapter 1, 1.1)", "C (Chapter 1, 1.1)"]
    assert ("del", "Place the weighing boat.") in _segments(rows[0])  # B에는 둘째 줄 글이 없다 — 빠짐
    assert any(kind == "add" and text.strip() == "clean" for kind, text in _segments(rows[1]))
    assert count_changed_rows(list_row_sources(shot, resolve_paragraphs(shot))) == (2, 2)



def test_asis_step_no_named() -> None:
    # As-is 번호 없는 문단에 이름이 있으면 As-is Step No.도 이름 꼴 — 이름 없는 번호 없는 문단은 빈칸 그대로
    rinse = para("", line("Rinse the rotor with water."), kind="none", level=3, name="Rinse")
    plain = para("", line("Dry the rotor."), kind="none", level=3)
    asis = replace(ASIS, paragraphs=(para("7.2", line("7.2 Disassembly", hidden_len=3), kind="clause", level=2), rinse, plain))

    rows = build_restructuring_rows(snapshot(asis, WI, SOP, mappings=()))

    assert [row[2] for row in texts(rows)] == ["7.2", "Rinse (7.2)", ""]


# --- 줄 대상(줄 단위 매핑 설계 §5.6) — 같은 To-be 문단의 줄은 한 행, Step No.는 줄 표지, Change summary는 고른 줄만 ---

# To-be 2.1(106)의 줄 셋(1) · 2) · 번호 없음)과 6.1.2(107)의 줄 하나 — 문서 차례(order)대로
STEP1, STEP2, NOTE, CLAUSE_LINE = 9101, 9102, 9103, 9201
LINE_PLACES = {
    STEP1: SnapTargetLine(paragraph_id=106, marker="1)", order=1),
    STEP2: SnapTargetLine(paragraph_id=106, marker="2)", order=2),
    NOTE: SnapTargetLine(paragraph_id=106, marker="", order=3),
    CLAUSE_LINE: SnapTargetLine(paragraph_id=107, marker="", order=1),
}
LINE_TEXTS = {
    106: (
        make_compare_line(9100, "en", "2.1 Weighing", paragraph_id=106),
        make_compare_line(STEP1, "en", "1) Record the result in the logbook.", paragraph_id=106),
        make_compare_line(STEP2, "en", "2) Sign the logbook.", paragraph_id=106),
        make_compare_line(NOTE, "en", "Keep the logbook for 5 years.", paragraph_id=106),
    ),
    107: (make_compare_line(CLAUSE_LINE, "en", "Record the result in the logbook.", paragraph_id=107),),
}


def _to_lines(*targets: tuple[str, int], state: str | None = None) -> tuple[SnapMapping, ...]:
    """MANY(7.5) 문단 → 대상들 — ("line", 줄 id) · ("paragraph", 문단 id)."""
    return tuple(
        SnapMapping(
            at + 1, "paragraph", MANY.id, kind, target if kind == "paragraph" else None, at,
            target_line_id=target if kind == "line" else None, unchanged_state=state,
        )
        for at, (kind, target) in enumerate(targets)
    )


def _line_rows(*targets: tuple[str, int], state: str | None = None) -> list:  # noqa: ANN401 -- SheetRow 목록
    asis = replace(ASIS, paragraphs=(MANY,))
    return build_restructuring_rows(snapshot(asis, WI, SOP, mappings=_to_lines(*targets, state=state), target_lines=LINE_TEXTS, tobe_line_places=LINE_PLACES))


def test_rows_group_line_targets_by_tobe_paragraph() -> None:
    # 2.1의 줄 둘(문서 차례와 거꾸로 보냈다)은 한 행 · 6.1.2의 줄은 따로 — 번호 없는 줄은 표지를 내지 않는다
    rows = _line_rows(("line", STEP2), ("line", CLAUSE_LINE), ("line", STEP1))

    assert [row[4:7] for row in texts(rows)] == [
        ["WI-QA-0201", "Balance Operation", "1), 2) (Chapter 2, 2.1)"],
        ["SOP-QA-0301", "Weighing", "6.1.2"],
    ]
    assert [row.meta.mapping_id for row in rows] == [1, 2]  # 행의 첫 매핑 — 그 묶음에서 처음 본 행
    assert [row[6] for row in texts(_line_rows(("line", NOTE)))] == ["Chapter 2, 2.1"]


def test_paragraph_and_line_target_rows() -> None:
    # 검토 초점 1 — 같은 As-is 문단이 2.1과 2.1 안의 줄을 함께 받으면 두 행
    rows = _line_rows(("paragraph", 106), ("line", STEP1))

    assert [row[6] for row in texts(rows)] == ["Chapter 2, 2.1", "1) (Chapter 2, 2.1)"]


def test_change_summary_compares_picked_lines_only() -> None:
    # 줄 2)만 받았다 — As-is 글과 같은 줄 1)은 견주지 않으니 2)와의 차이가 나온다. 문단 대상은 문단 전부라 같은 줄 1)과 맺어 "Revised"
    picked = _line_rows(("line", STEP2), state="changed")
    whole = _line_rows(("paragraph", 106), state="changed")

    assert _segments(picked[0]) == [("del", "Record the result in "), ("add", "2) Sign "), ("same", "the logbook.")]
    assert whole[0].cells[7].text == "Revised" and whole[0].cells[7].segments is None


def test_a_line_row_covers_every_mapping_of_its_lines() -> None:
    # 줄 묶음 행의 Justification은 그 줄들을 준 행 전부의 사람 글
    mappings = tuple(replace(item, justification_extra=text) for item, text in zip(_to_lines(("line", STEP1), ("line", STEP2)), ("First.", "Second."), strict=True))
    asis = replace(ASIS, paragraphs=(MANY,))
    shot = snapshot(asis, WI, mappings=mappings, target_lines=LINE_TEXTS, tobe_line_places=LINE_PLACES)

    assert [row[8] for row in texts(build_restructuring_rows(shot))] == ["First.\nSecond."]


# --- 표 · 그림 오브젝트 행(설계 2026-12-10 §5.6) ---


def test_object_rows_read_name_and_holder_with_the_caption() -> None:
    # 원래 문단 6.1.1 바로 뒤 행, As-is Step No. "Table 1 (6.1.1)", Simple Description은 출력 언어 캡션(숨은 다른 언어 캡션이 아니라),
    # 원래 문단에만 보낸 매핑은 오브젝트에 물려주지 않는다(미배정 — To-be 칸 빔). To-be 대상이 그림 오브젝트면 "Figure 3 (Chapter 2, 2.1)"
    host = para("6.1.1", line("6.1.1 Prepare the synthetic balance.", hidden_len=5))
    table_obj = para(
        "", line("표 1. 합성 칸", kind="caption", lang="ko", hidden=True), line("Table 1. Synthetic fields", kind="caption"),
        line("", kind="table", lang="neutral", hidden=True), line("Item", kind="cell"), line("Value", kind="cell"),
        kind="table", level=4, name="Table 1",
    )
    figure_obj = para("", line("", kind="figure", lang="neutral"), kind="figure", level=4, name="Figure 2")  # 캡션 없는 그림
    hidden_obj = para("", line("", kind="figure", lang="neutral", hidden=True), kind="figure", level=4, name="Figure 9")
    after = para("6.1.2", line("6.1.2 Weigh the synthetic sample.", hidden_len=5))
    asis = replace(ASIS, paragraphs=(host, table_obj, figure_obj, hidden_obj, after))
    wi = replace(WI, paragraphs=(*WI_PARAGRAPHS[:7], to_be(401, "", "figure", 3, name="Figure 3"), *WI_PARAGRAPHS[7:]))
    mappings = (
        SnapMapping(1, "paragraph", host.id, "paragraph", 102, 0),
        SnapMapping(2, "paragraph", figure_obj.id, "paragraph", 401, 0),
    )

    rows = texts(build_restructuring_rows(snapshot(asis, wi, mappings=mappings, target_lines={})))

    assert [row[2:7] for row in rows] == [
        ["6.1.1", "Prepare the synthetic balance.", "WI-QA-0201", "Balance Operation", "Chapter 1, 1.1"],
        ["Table 1 (6.1.1)", "Table 1. Synthetic fields", "", "", ""],
        ["Figure 2 (6.1.1)", "Figure 2", "WI-QA-0201", "Balance Operation", "Figure 3 (Chapter 2, 2.1)"],
        ["6.1.2", "Weigh the synthetic sample.", "", "", ""],
    ]
