"""표 · 그림 이름(F10, table_labels) — 캡션 번호 · 번호 없는 차례(결과물 언어) · 짝 표 · 겹침 · 옛 꼴 · 칸 자리 · 그림."""

from dataclasses import dataclass

import pytest
from fastapi.testclient import TestClient

from app.sop.output_labels import LABELS
from app.sop.table_labels import (
    TableInfo,
    TableLabel,
    build_figure_labels,
    build_table_labels,
    collect_table_infos,
    format_cell_place,
    format_label_text,
)
from tests.docx_factory import TINY_PNG, build_docx, make_drawing_run, p
from tests.sop_helpers import AUTHOR, create_bundle, get_view, upload
from tests.test_sop_table_follow import EN_STEPS, EN_TRAINING, KO_STEPS, KO_TRAINING, OLD_NAME, _grid


def _label(
    text: str, number: str | None = None, duplicate_index: int = 0, kind: str = "table", unnumbered_index: int | None = None
) -> TableLabel:
    return TableLabel(
        kind=kind, number=number, text=text, duplicate_index=duplicate_index, unnumbered_index=unnumbered_index  # type: ignore[arg-type]
    )


def test_caption_number_wins_over_document_order() -> None:
    # Arrange — 세 번째 표의 캡션이 "Table 5."
    tables = [TableInfo(1, captions=("Table 1. Scope",)), TableInfo(2, captions=("Table 2.",)), TableInfo(3, captions=("Table 5. Limits",))]

    # Act
    labels = build_table_labels(tables, {})

    # Assert
    assert labels[3] == _label("Table 5", "5")


def test_korean_caption_and_figure_caption() -> None:
    labels = build_table_labels([TableInfo(1, captions=("표 5. 운전 조건",))], {})
    figures = build_table_labels([TableInfo(7, kind="figure", captions=("Figure 3. Flow",))], {})

    assert labels[1] == _label("표 5", "5")
    assert figures[7] == _label("Figure 3", "3", kind="figure")


def test_in_text_number_and_compound_head_are_read_as_written() -> None:
    labels = build_table_labels([TableInfo(1, captions=("<표 3> 운전 조건",)), TableInfo(2, captions=("Table 3-1. Detail",))], {})

    assert labels[1].text == "표 3"
    assert labels[2] == _label("Table 3-1", "3-1")


def test_tables_without_caption_count_among_themselves() -> None:
    # Arrange — 캡션 없는 표 둘 사이에 캡션 있는 표
    tables = [TableInfo(1), TableInfo(2, captions=("Table 1.",)), TableInfo(3), TableInfo(4, kind="figure")]

    # Act
    labels = build_table_labels(tables, {})

    # Assert — n은 캡션 없는 것 가운데 차례(종류마다). 글은 앱 라벨이라 문서 언어와 상관없이 한 벌(결과물 · 화면이 제 언어로 다시 쓴다)
    assert labels[1] == _label("번호 없는 표 1", unnumbered_index=1)
    assert labels[3] == _label("번호 없는 표 2", unnumbered_index=2)
    assert labels[4] == _label("번호 없는 그림 1", kind="figure", unnumbered_index=1)


@pytest.mark.parametrize(
    ("label", "lang", "expected"),
    [
        (_label("번호 없는 표 2", unnumbered_index=2), "en", "Unnumbered table 2"),
        (_label("번호 없는 표 2", unnumbered_index=2), "ko", "번호 없는 표 2"),
        (_label("번호 없는 그림 1", kind="figure", unnumbered_index=1), "en", "Unnumbered figure 1"),
        (_label("번호 없는 그림 1", kind="figure", unnumbered_index=1), "ko", "번호 없는 그림 1"),
        # 캡션이 있는 이름은 문서 글 그대로 — 결과물 언어로 바꾸지 않는다
        (_label("표 5", "5"), "en", "표 5"),
        (_label("Table 5 / 표 5", "5"), "ko", "Table 5 / 표 5"),
    ],
)
def test_unnumbered_name_follows_the_output_language(label: TableLabel, lang: str, expected: str) -> None:
    assert format_label_text(label, LABELS[lang]) == expected


def test_paired_tables_share_one_name() -> None:
    # Arrange — 영어 표 2의 짝이 한글 표 1(table_counterparts)
    tables = [TableInfo(1, captions=("표 5. 조건",)), TableInfo(2, captions=("Table 5. Conditions",))]

    # Act
    labels = build_table_labels(tables, {2: 1})

    # Assert
    assert labels[1] == labels[2] == _label("Table 5 / 표 5", "5")


def test_paired_tables_without_captions_count_once() -> None:
    tables = [TableInfo(1), TableInfo(2), TableInfo(3)]

    labels = build_table_labels(tables, {2: 1})

    assert labels[1] == labels[2] == _label("번호 없는 표 1", unnumbered_index=1)
    assert labels[3] == _label("번호 없는 표 2", unnumbered_index=2)


def test_counterpart_outside_the_document_is_ignored() -> None:
    labels = build_table_labels([TableInfo(2, captions=("Table 5.",))], {2: 99})

    assert labels[2] == _label("Table 5", "5")


def test_same_name_twice_marks_duplicates_in_order() -> None:
    # Arrange
    tables = [TableInfo(1, captions=("Table 5.",)), TableInfo(2, captions=("Table 6.",)), TableInfo(3, captions=("Table 5. Again",))]

    # Act
    labels = build_table_labels(tables, {})

    # Assert — Excel 글(text)은 문서 번호 그대로, 화면만 duplicate_index로 "(2)"를 붙인다
    assert labels[1] == _label("Table 5", "5", 1)
    assert labels[3] == _label("Table 5", "5", 2)
    assert labels[2].duplicate_index == 0


def test_repeated_ids_are_refused() -> None:
    with pytest.raises(ValueError):
        build_table_labels([TableInfo(1), TableInfo(1)], {})


def test_format_cell_place_uses_first_cell_or_row_number() -> None:
    label = _label("Table 2", "2")

    assert format_cell_place(label, " C-3 ", 2) == "Table 2 · C-3"
    assert format_cell_place(label, "C-3", 2) == "Table 2 · C-3"
    assert format_cell_place(label, "", 2) == "Table 2 · 행 3"


def test_format_cell_place_follows_the_output_language() -> None:
    """번호 없는 표 이름과 '행 n'은 앱 라벨이라 결과물 언어로, 캡션 번호 이름 · 첫 칸 글은 문서 글 그대로(F5-R2)."""
    unnumbered = _label("번호 없는 표 1", unnumbered_index=1)

    assert format_cell_place(unnumbered, " 　", 0, LABELS["en"]) == "Unnumbered table 1 · Row 1"
    assert format_cell_place(unnumbered, "", 0, LABELS["ko"]) == "번호 없는 표 1 · 행 1"
    assert format_cell_place(_label("표 2", "2"), "C-3", 4, LABELS["en"]) == "표 2 · C-3"


@dataclass(frozen=True)
class _Unit:
    id: int
    kind: str
    text: str = ""
    lang: str = "ko"
    group_unit_id: int | None = None
    table_id: int | None = None


def test_collect_reads_bound_captions_and_tolerates_old_paragraph_captions() -> None:
    # Arrange — 표 10은 캡션 단위가 묶였고, 표 11은 옛 추출이라 캡션이 묶음 없는 문단으로만 남았다
    units = [
        _Unit(1, "caption", "Table 4. Bound", group_unit_id=2),
        _Unit(2, "table", table_id=10),
        _Unit(3, "cell_sentence", "a", "en", group_unit_id=2, table_id=10),
        _Unit(4, "sentence", "Table 9. Loose paragraph"),
        _Unit(5, "table", table_id=11),
    ]

    # Act
    labels = build_table_labels(collect_table_infos([10, 11], units), {})

    # Assert
    assert labels[10] == _label("Table 4", "4")
    assert labels[11] == _label("번호 없는 표 1", unnumbered_index=1)


@dataclass(frozen=True)
class _FigureUnit:
    id: int
    kind: str
    text: str = ""
    group_unit_id: int | None = None
    caption_figure_id: int | None = None


def test_figure_labels_read_captions_and_share_the_head_caption() -> None:
    # Arrange — 그림 1은 "Figure 3." 캡션, 그림 3은 캡션 없음, 그림 4는 그림 1의 캡션을 같이 쓴다(caption_figure_id)
    units = [
        _FigureUnit(1, "figure"),
        _FigureUnit(2, "caption", "Figure 3. Synthetic flow", group_unit_id=1),
        _FigureUnit(3, "figure"),
        _FigureUnit(4, "figure", caption_figure_id=1),
        _FigureUnit(5, "sentence", "Figure 9. Loose paragraph"),
    ]

    # Act
    labels = build_figure_labels(units)

    # Assert
    assert labels[1] == labels[4] == _label("Figure 3", "3", kind="figure")
    assert labels[3] == _label("번호 없는 그림 1", kind="figure", unnumbered_index=1)
    assert set(labels) == {1, 3, 4}


def _view_labels(client: TestClient, bundle_id: int, doc_id: int) -> list[dict]:
    return [table["label"] for table in get_view(client, bundle_id, doc_id)["tables"]]


@pytest.mark.usefixtures("clean_sop")
def test_view_tables_carry_caption_names_and_pairs_share_one(client: TestClient) -> None:
    # Arrange — 한/영 따로 문서: 0 한글 작업 표(표 5) · 1 한글 교육 표(캡션 없음) · 2 영어 작업 표(Table 5) · 3 영어 교육 표(캡션 없음)
    body = (
        p("1. 시료 채취", "Heading1") + p("표 5. 합성 채취 단계", "Caption") + _grid(KO_STEPS) + _grid(KO_TRAINING)
        + p("1. Sampling", "Heading1") + p("Table 5. Synthetic sampling steps", "Caption") + _grid(EN_STEPS) + _grid(EN_TRAINING)
    )
    bundle_id = create_bundle(client, is_synthetic=True)["id"]
    response = upload(client, bundle_id, build_docx(body), OLD_NAME)
    assert response.status_code == 201 and response.json()["status"] == "ready", response.text
    doc_id = response.json()["id"]
    tables = [table["id"] for table in get_view(client, bundle_id, doc_id)["tables"]]
    before = _view_labels(client, bundle_id, doc_id)

    # Act — 사람이 영어 표마다 짝 한글 표를 고른다(table_counterparts)
    for english, korean in ((tables[2], tables[0]), (tables[3], tables[1])):
        chosen = client.put(
            f"/api/bundles/{bundle_id}/documents/{doc_id}/tables/{english}/counterpart",
            json={"source_table_id": korean}, headers=AUTHOR,
        )
        assert chosen.status_code == 200, chosen.text
    after = _view_labels(client, bundle_id, doc_id)

    # Assert
    assert [label["text"] for label in before] == ["표 5", "번호 없는 표 1", "Table 5", "번호 없는 표 2"]
    assert before[0] == {"kind": "table", "number": "5", "text": "표 5", "duplicate_index": 0, "unnumbered_index": None}
    assert before[3]["unnumbered_index"] == 2
    assert [label["text"] for label in after] == ["Table 5 / 표 5", "번호 없는 표 1", "Table 5 / 표 5", "번호 없는 표 1"]


@pytest.mark.usefixtures("clean_sop")
def test_view_figures_carry_caption_names(client: TestClient) -> None:
    # Arrange — "Figure 3." 캡션이 달린 그림과 캡션 없는 그림
    body = (
        p("1. Scope", "Heading1") + f"<w:p>{make_drawing_run('image1.png')}</w:p>" + p("Figure 3. Synthetic flow", "Caption")
        + p("Synthetic text between figures.") + f"<w:p>{make_drawing_run('image1.png')}</w:p>"
    )
    bundle_id = create_bundle(client, is_synthetic=True)["id"]
    response = upload(client, bundle_id, build_docx(body, media={"image1.png": TINY_PNG}), OLD_NAME)
    assert response.status_code == 201 and response.json()["status"] == "ready", response.text

    # Act
    units = get_view(client, bundle_id, response.json()["id"])["units"]

    # Assert — 그림 단위만 이름을 싣는다
    figures = [unit["figure_label"] for unit in units if unit["kind"] == "figure"]
    assert figures == [
        {"kind": "figure", "number": "3", "text": "Figure 3", "duplicate_index": 0, "unnumbered_index": None},
        {"kind": "figure", "number": None, "text": "번호 없는 그림 1", "duplicate_index": 0, "unnumbered_index": 1},
    ]
    assert all(unit["figure_label"] is None for unit in units if unit["kind"] != "figure")
