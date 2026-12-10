"""표 · 그림 오브젝트(설계 2026-12-10 §5.2 ~ §5.5) — 범위 고르기 · 이름 미리 채움(순수), 만들기 · 풀기 · 이름 · 이웃 거절 · 되돌리기(API)."""

from dataclasses import dataclass
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.paragraph_edit import ObjectRange, find_object_range, suggest_object_name
from tests.access_helpers import add_grant
from tests.docx_factory import build_docx, p
from tests.golden.asis_cases import MEDIA, STEP_NUMBERING, STYLES, figure, h, table
from tests.paragraph_edit_helpers import Desk


@dataclass
class _Line:
    id: int
    paragraph_id: int
    kind: str
    text: str = ""
    table_index: int | None = None
    row_index: int | None = None
    col_index: int | None = None
    hidden: bool = False
    lang: str = "en"
    noise_kind: str | None = None
    number_hidden_len: int = 0


@dataclass
class _Table:
    table_index: int
    parent_index: int | None = None
    is_frame: bool = False


@dataclass
class _Paragraph:
    id: int
    label_kind: str


# 문단 1(6.1.1): 제목 · 글 · 캡션 en · 숨은 캡션 ko · 표 0(안쪽 표 1) · 표 뒤 글 · 그림 · 숨은 글 · 캡션 · 끝 글. 문단 2: 행 줄 하나뿐인 표 2
LINES = [
    _Line(1, 1, "heading", "6.1.1 Setup"),
    _Line(2, 1, "sentence", "Intro."),
    _Line(3, 1, "caption", "Table 1. Login fields"),
    _Line(4, 1, "caption", "표 1. 로그인 칸", hidden=True, lang="ko"),
    _Line(5, 1, "table", table_index=0),
    _Line(6, 1, "cell", "Item", table_index=0, row_index=0, col_index=0),
    _Line(7, 1, "cell", "Value", table_index=0, row_index=0, col_index=1),
    _Line(8, 1, "table", table_index=1),
    _Line(9, 1, "cell", "Inner", table_index=1, row_index=0, col_index=0),
    _Line(10, 1, "figure", table_index=0, row_index=1, col_index=0),
    _Line(11, 1, "sentence", "After table."),
    _Line(12, 1, "figure"),
    _Line(13, 1, "sentence", "Hidden note.", hidden=True),
    _Line(14, 1, "caption", "Figure 2 Rotor"),
    _Line(15, 1, "sentence", "Tail."),
    _Line(16, 2, "heading", "6.1.2 Next"),
    _Line(17, 2, "table", table_index=2),
    _Line(18, 2, "cell", "A | B", table_index=2, row_index=0),
    _Line(19, 2, "sentence", "End."),
]
TABLES = {0: _Table(0), 1: _Table(1, parent_index=0), 2: _Table(2)}
PARAGRAPHS = [_Paragraph(1, "clause"), _Paragraph(2, "clause")]
TABLE_RANGE = ObjectRange(kind="table", line_ids=(3, 4, 5, 6, 7, 8, 9, 10), host_id=1, caption_ids=(3, 4))
FIGURE_RANGE = ObjectRange(kind="figure", line_ids=(12, 13, 14), host_id=1, caption_ids=(14,))


@pytest.mark.parametrize(
    ("line_id", "expected"),
    [
        (5, TABLE_RANGE),  # 표 자리 줄 — 표 가족 전부 + 앞 캡션 두 언어(숨은 줄도 범위에)
        (8, TABLE_RANGE),  # 안쪽 표 자리 줄 — 바깥 표로 올라간다
        (6, "not_object_start"),  # 표 칸 줄
        (18, "not_object_start"),  # 행 줄
        (10, "not_object_start"),  # 표 안 그림
        (2, "not_object_start"),  # 글 줄
        (12, FIGURE_RANGE),  # 표 밖 그림 — 뒤 캡션, 사이 숨은 줄은 범위에, 캡션 아닌 보이는 줄에서 멈춤
        (14, FIGURE_RANGE),  # 캡션 줄 — 가리키는 그림에서
        (14, FIGURE_RANGE),  # 캡션 줄, 표시 없음 — 바로 앞 그림으로 짐작
        (3, TABLE_RANGE),  # 캡션 줄, 표시 없음 — 앞은 글이라 바로 뒤 표로
        (3, TABLE_RANGE),
        (17, ObjectRange(kind="table", line_ids=(17, 18), host_id=2, caption_ids=())),
    ],
)
def test_object_range_picks_the_table_or_figure_with_its_captions(
    line_id: int, expected: ObjectRange | str
) -> None:
    assert find_object_range(LINES, TABLES, PARAGRAPHS, line_id) == expected


def test_caption_word_keeps_a_figure_caption_off_the_table() -> None:
    # 그림 · 그림 캡션 · 표 캡션 · 표 — 캡션 낱말이 몸을 가른다(표 오브젝트가 위 그림의 캡션을 집지 않는다)
    lines = [
        _Line(1, 1, "heading", "6.1 Setup"), _Line(2, 1, "figure"), _Line(3, 1, "caption", "Figure 1 Rotor"),
        _Line(4, 1, "caption", "Table 1 Limits"), _Line(5, 1, "table", table_index=0),
        _Line(6, 1, "cell", "x", table_index=0, row_index=0, col_index=0), _Line(7, 1, "sentence", "After."),
    ]
    table_range = ObjectRange(kind="table", line_ids=(4, 5, 6), host_id=1, caption_ids=(4,))
    figure_range = ObjectRange(kind="figure", line_ids=(2, 3), host_id=1, caption_ids=(3,))
    assert find_object_range(lines, {0: _Table(0)}, PARAGRAPHS, 5) == table_range
    assert find_object_range(lines, {0: _Table(0)}, PARAGRAPHS, 4) == table_range
    assert find_object_range(lines, {0: _Table(0)}, PARAGRAPHS, 3) == figure_range
    assert find_object_range(lines, {0: _Table(0)}, PARAGRAPHS, 2) == figure_range


def _step_table(*, frame: bool = False, object_kind: str | None = None) -> tuple[list[_Line], dict[int, _Table], list[_Paragraph]]:
    lines = [
        _Line(1, 1, "heading", "7.2 Cleaning"),
        _Line(2, 1, "table", table_index=0),
        _Line(3, 1, "cell", "Clean the nozzle.", table_index=0, row_index=0, col_index=1),
        _Line(4, 2, "cell", "7.2.1 Open the valve.", table_index=0, row_index=1, col_index=1),
    ]
    paragraphs = [_Paragraph(1, object_kind or "clause"), _Paragraph(2, "step")]
    return lines, {0: _Table(0, is_frame=frame)}, paragraphs


def test_object_range_refusals() -> None:
    lines, tables, paragraphs = _step_table()
    assert find_object_range(lines, tables, paragraphs, 2) == "spans_paragraphs"  # 행이 단계 문단을 연다
    lines, tables, paragraphs = _step_table(frame=True)
    assert find_object_range(lines, tables, paragraphs, 2) == "frame_table"
    only = [_Line(1, 1, "heading", "6 Title"), _Line(2, 2, "table", table_index=0), _Line(3, 2, "cell", "x", table_index=0, row_index=0, col_index=0)]
    paragraphs = [_Paragraph(1, "clause"), _Paragraph(2, "none")]
    assert find_object_range(only, {0: _Table(0)}, paragraphs, 2) == "whole_paragraph"  # 문단이 표뿐
    opening = [*only, _Line(4, 2, "sentence", "After.")]
    assert find_object_range(opening, {0: _Table(0)}, paragraphs, 2) == "includes_opening"  # 표 첫 칸이 문단을 연다
    inside = [_Line(1, 1, "heading", "6 Title"), _Line(2, 2, "caption", "Table 1"), _Line(3, 2, "table", table_index=0),
              _Line(4, 2, "cell", "x", table_index=0, row_index=0, col_index=0)]
    assert find_object_range(inside, {0: _Table(0)}, [_Paragraph(1, "clause"), _Paragraph(2, "table")], 3) == "already_object"


@pytest.mark.parametrize(
    ("captions", "output_lang", "expected"),
    [
        ([("Table 1. Login fields", "en")], "en", "Table 1"),
        ([("Fig. 3 Rotor", "en")], "en", "Figure 3"),
        ([("FIGURE 12: Flow", "en")], "en", "Figure 12"),
        ([("Table 2. Reagents", "en"), ("표 2 시약", "ko")], "ko", "표 2"),
        ([("그림 4 구성", "ko")], "ko", "그림 4"),
        ([("Table 5 Limits", "en")], "ko", "Table 5"),  # 출력 언어 캡션이 없으면 다른 언어 캡션의 규칙
        ([("Login fields", "en")], "en", ""),  # 번호 없음 — 사람이 적는다
        ([], "en", ""),
    ],
)
def test_object_name_from_the_caption(captions: list[tuple[str, str]], output_lang: str, expected: str) -> None:
    lines = [_Line(index + 1, 1, "caption", text, lang=lang) for index, (text, lang) in enumerate(captions)]
    assert suggest_object_name(lines, output_lang) == expected


# --- 만들기 · 되돌리기 (API, 두 쪽 같은 길) ---

# 6.1: 제목 · 글 · 표 캡션 · 표(2×2) · 표 뒤 글 · 그림 · 그림 캡션 · 끝 글. 6.2: 제목 · 글
OBJECTS = (
    h("6. Procedure") + h("6.1 Setup", 2) + p("Intro line.") + p("Table 1. Login fields", "Caption")
    + table(["Item", "Value"], ["A", "1"]) + p("After the table.") + figure() + p("Figure 2 Rotor", "Caption")
    + p("Tail line.") + h("6.2 Next", 2) + p("Next line.")
)
START = [
    ("6", ["6. Procedure"]),
    ("6.1", ["6.1 Setup", "Intro line.", "Table 1. Login fields", "", "Item", "Value", "A", "1", "After the table.", "",
             "Figure 2 Rotor", "Tail line."]),
    ("6.2", ["6.2 Next", "Next line."]),
]
HOST_LEFT = ["6.1 Setup", "Intro line.", "After the table.", "", "Figure 2 Rotor", "Tail line."]
TABLE_LINES = ["Table 1. Login fields", "", "Item", "Value", "A", "1"]


@pytest.fixture
def api(clean_bundles: None, clean_directory: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    add_grant("user", "qa.member", permission="bundle.create")

    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


def _objects(client: TestClient, side: str = "asis") -> Desk:
    desk = Desk(client)
    desk.upload(build_docx(OBJECTS, styles=STYLES, numbering=STEP_NUMBERING, media=MEDIA), side)
    return desk


def _kind_line(desk: Desk, kind: str) -> int:
    return next(line["id"] for line in desk.read()["lines"] if line["kind"] == kind)


def _shape(desk: Desk) -> list[tuple[str, str, str, int]]:
    """(label, label_kind, name, level) — 문서 차례."""
    return [(item["label"], item["label_kind"], item["name"], item["level"]) for item in desk.read()["paragraphs"]]


def _code(response: Any) -> tuple[int, str, str | None]:  # noqa: ANN401 -- httpx 응답
    detail = response.json()["detail"]
    return response.status_code, detail["code"], detail.get("reason")


@pytest.mark.usefixtures("api")
@pytest.mark.parametrize("side", ["asis", "tobe"])
def test_make_object_moves_lines_after_host(client: TestClient, side: str) -> None:
    desk = _objects(client, side)
    assert desk.outline() == START
    revision = desk.revision

    result = desk.edit("make_object", [_kind_line(desk, "table")], name="  Table 1 ")

    assert (result["applied"], result["mappings_removed"], result["revision"]) == (True, 0, revision + 1)
    assert desk.outline() == [START[0], ("6.1", HOST_LEFT), ("", TABLE_LINES), START[2]]
    assert _shape(desk) == [("6", "clause", "", 1), ("6.1", "clause", "", 2), ("", "table", "Table 1", 3), ("6.2", "clause", "", 2)]
    assert desk.broken() == []


@pytest.mark.usefixtures("api")
def test_two_objects_in_one_paragraph_keep_original_order_and_undo_twice(client: TestClient) -> None:
    # Review Focus 1 · 2 — 원문 뒤의 그림을 먼저, 앞의 표를 나중에 만들어도 차례는 표 · 그림. Ctrl+Z 둘이면 처음 그대로
    desk = _objects(client)
    before = desk.stored_lines()

    desk.edit("make_object", [desk.line("Figure 2")], name="Figure 2")  # 캡션 줄에서 — 바로 앞 그림이 몸
    desk.edit("make_object", [_kind_line(desk, "table")], name="Table 1")

    host = ["6.1 Setup", "Intro line.", "After the table.", "Tail line."]
    assert desk.outline() == [START[0], ("6.1", host), ("", TABLE_LINES), ("", ["", "Figure 2 Rotor"]), START[2]]
    assert [item["name"] for item in desk.read()["paragraphs"]] == ["", "", "Table 1", "Figure 2", ""]
    assert desk.broken() == []
    assert desk.undo().status_code == 200
    assert desk.outline() == [START[0], ("6.1", START[1][1][:9] + ["Tail line."]), ("", ["", "Figure 2 Rotor"]), START[2]]
    assert desk.undo().status_code == 200
    assert desk.stored_lines() == before
    assert desk.outline() == START


@pytest.mark.usefixtures("api")
def test_make_object_keeps_line_mappings_and_does_not_take_the_title(client: TestClient) -> None:
    body = h("6.1 Setup", 2) + figure() + p("Figure 1 Rotor", "Caption") + p("Body text.") + h("6.2 Next", 2) + p("Next line.")
    desk = Desk(client)
    desk.upload(build_docx(body, styles=STYLES, numbering=STEP_NUMBERING, media=MEDIA))
    tobe = desk.upload(build_docx(OBJECTS, styles=STYLES, numbering=STEP_NUMBERING, media=MEDIA), "tobe")
    target = next(item["id"] for item in desk.read(tobe)["paragraphs"] if item["label"] == "6.2")
    desk.save_mapping("line", desk.line("Figure 1"), {"kind": "paragraph", "id": target})
    mapped = desk.mappings()

    result = desk.edit("make_object", [_kind_line(desk, "figure")], name="Figure 1")

    assert result["mappings_removed"] == 0 and desk.mappings() == mapped
    lines = {line["text"]: line["hidden"] for line in desk.read()["lines"]}
    assert lines["6.1 Setup"] is False  # 제목 대체(_is_below_title)가 걸리지 않는다
    assert desk.outline()[:2] == [("6.1", ["6.1 Setup", "Body text."]), ("", ["", "Figure 1 Rotor"])]


@pytest.mark.usefixtures("api")
def test_make_object_refusals(client: TestClient) -> None:
    desk = _objects(client)
    assert _code(desk.post("make_object", [desk.line("Intro")], name="X")) == (422, "object_not_allowed", "not_object_start")
    assert _code(desk.post("make_object", [desk.line("Item")], name="X")) == (422, "object_not_allowed", "not_object_start")
    assert desk.post("make_object", [_kind_line(desk, "table")], name="   ").status_code == 422  # 빈 이름
    assert desk.post("make_object", [_kind_line(desk, "table")]).status_code == 422  # 이름 없음
    assert desk.post("hide", [desk.line("Intro")], name="X").status_code == 422  # 이름은 make_object · rename만
    desk.edit("make_object", [_kind_line(desk, "table")], name="Table 1")
    assert _code(desk.post("make_object", [_kind_line(desk, "table")], name="X")) == (422, "object_not_allowed", "already_object")
