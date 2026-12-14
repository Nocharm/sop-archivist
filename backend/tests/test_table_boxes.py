"""표 상자(제품 명세 §2.3 "보이는 상자 = 빠지는 단위", docs/architecture/backend.md 5.6) — 뼈대 표를 벗긴 상자 · 뼈대 안 그림 오브젝트 · 칸 안 캡션(순수), 읽기 응답 · 조작 · Excel(API)."""

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.sop.paragraph_edit import ObjectRange, build_object_context, find_object_range, read_object_pick
from app.sop.paragraphs import is_object_caption
from scripts.synthetic_asis import build_step_table_sop
from scripts.synthetic_tobe import TOBE_WI_FILE_NAME, build_tobe_wi
from tests.paragraph_edit_helpers import Desk
from tests.sop_helpers import OWNER
from tests.test_paragraph_objects import _code, _Line, _Paragraph, _Table, api  # noqa: F401 -- api는 usefixtures가 부르는 fixture

# --- 뼈대 · 상자 (순수) ---


def _cell(line_id: int, paragraph_id: int, text: str, at: tuple[int, int, int], kind: str = "cell", **more: Any) -> _Line:  # noqa: ANN401
    table, row, col = at
    return _Line(line_id, paragraph_id, kind, text, table_index=table, row_index=row, col_index=col, **more)


def _boxes(lines: list[_Line], tables: dict[int, _Table], kinds: dict[int, str]) -> dict[int, int | None]:
    return build_object_context(lines, tables, [_Paragraph(key, kind) for key, kind in kinds.items()]).boxes


def test_content_inside_content_belongs_to_the_outer_box() -> None:
    lines = [_Line(1, 1, "heading", "6 Title"), _cell(2, 1, "a", (0, 0, 0)), _cell(3, 1, "b", (1, 0, 0))]
    assert _boxes(lines, {0: _Table(0), 1: _Table(1, parent_index=0)}, {1: "clause"}) == {0: 0, 1: 0}


def test_a_frame_is_unwrapped_but_tables_inside_it_are_boxes() -> None:
    lines = [_Line(1, 1, "heading", "6 Title"), _cell(2, 1, "a", (0, 0, 0)), _cell(3, 1, "b", (1, 0, 0))]
    assert _boxes(lines, {0: _Table(0, is_frame=True), 1: _Table(1, parent_index=0)}, {1: "clause"}) == {0: None, 1: 1}


def test_hidden_opening_line_still_makes_a_skeleton() -> None:
    lines = [_Line(1, 1, "table", table_index=0), _cell(2, 1, "1", (0, 0, 0), hidden=True), _Line(3, 1, "sentence", "After.")]
    assert _boxes(lines, {0: _Table(0)}, {1: "front_number"}) == {0: None}


def test_a_table_object_keeps_its_box_and_a_table_with_a_figure_taken_out_is_a_skeleton() -> None:
    whole = [_Line(1, 1, "heading", "6 Title"), _Line(2, 2, "table", table_index=0), _cell(3, 2, "a", (0, 0, 0))]
    assert _boxes(whole, {0: _Table(0)}, {1: "clause", 2: "table"}) == {0: 0}  # 오브젝트 문단은 여는 줄을 보지 않는다
    # 뼈대에서 그림만 뺀 뒤 나머지 행이 한 문단에 모여도 상자가 남의 문단(오브젝트)까지 품지 않는다
    taken = [_Line(1, 1, "heading", "6 Title"), _cell(2, 1, "a", (0, 0, 0)), _cell(3, 2, "", (0, 1, 0), "figure")]
    assert _boxes(taken, {0: _Table(0)}, {1: "clause", 2: "figure"}) == {0: None}


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Figure. CIP spool", True), ("Figure 1", True), ("FIGURE: Flow", True), ("Fig. 3 Rotor", True), ("그림1 구성", True), ("그림. 노즐", True),
        ("Figures below show", False), ("Figurehead", False), ("그림은 아래와 같다", False), ("See Figure 1", False), ("Table 6. Volumes", False),
    ],
)
def test_cell_caption_words(text: str, expected: bool) -> None:
    line = _cell(1, 1, text, (0, 0, 0))
    assert is_object_caption("figure", line) is expected
    assert is_object_caption("table", line) is False  # 표 안의 글은 표의 몸이다


# 단계 표 0의 두 행: 문단 1 = 제목 + 1행, 문단 2 = 2행
def _steps(*cell_lines: _Line) -> tuple[list[_Line], dict[int, _Table], list[_Paragraph]]:
    lines = [_Line(1, 1, "heading", "7.2 Install"), _cell(2, 1, "7.2 row", (0, 0, 0)), _cell(3, 2, "7.2.1 Remove", (0, 1, 0)), *cell_lines]
    return lines, {0: _Table(0)}, [_Paragraph(1, "clause"), _Paragraph(2, "clause")]


def test_figure_in_a_step_table_takes_its_cell_caption() -> None:
    args = _steps(
        _cell(4, 2, "Remove the spool.", (0, 1, 1)), _cell(5, 2, "Figure. Spool", (0, 1, 1)),
        _cell(6, 2, "그림. 스풀", (0, 1, 1), hidden=True, lang="ko"), _cell(7, 2, "", (0, 1, 1), "figure"),
    )
    expected = ObjectRange(kind="figure", line_ids=(5, 6, 7), host_id=2, caption_ids=(5, 6))
    assert [find_object_range(*args, line_id) for line_id in (7, 5)] == [expected, expected]  # 그림 줄 · 캡션 줄 어디서든
    assert find_object_range(*args, 4) == "not_object_start"  # 뼈대 표의 글 줄은 보통 나누기
    pick = read_object_pick(build_object_context(*args), [7])
    assert pick is not None and pick.found == expected


def test_hidden_step_text_between_a_caption_and_its_figure_stays_out() -> None:
    # 칸 안 그림은 칸 끝에 선다 — 숨은 캡션과 그림 사이의 숨은 단계 글이 그림에 딸려 나가면 안 된다(사용자 보고 2026-12-11)
    args = _steps(
        _cell(4, 2, "Remove the spool.", (0, 1, 1)), _cell(5, 2, "그림. 스풀", (0, 1, 1), hidden=True, lang="ko"),
        _cell(6, 2, "스풀을 뺀다.", (0, 1, 1), hidden=True, lang="ko"), _cell(7, 2, "밸브를 닫는다.", (0, 1, 1), hidden=True, lang="ko"),
        _cell(8, 2, "", (0, 1, 1), "figure"),
    )
    assert find_object_range(*args, 8) == ObjectRange(kind="figure", line_ids=(8,), host_id=2, caption_ids=())
    assert find_object_range(*args, 5) == "not_object_start"  # 캡션 쪽에서 찾아도 같은 답


def test_a_hidden_blank_line_is_still_passed_on_the_way_to_a_caption() -> None:
    args = _steps(
        _cell(4, 2, "Remove the spool.", (0, 1, 1)), _cell(5, 2, "Figure. Spool", (0, 1, 1)),
        _cell(6, 2, " \u200b", (0, 1, 1), hidden=True), _cell(7, 2, "", (0, 1, 1), "figure"),
    )
    expected = ObjectRange(kind="figure", line_ids=(5, 6, 7), host_id=2, caption_ids=(5,))
    assert [find_object_range(*args, line_id) for line_id in (7, 5)] == [expected, expected]


@pytest.mark.parametrize(
    "lines",
    [
        (_cell(4, 2, "Figure. Spool", (0, 1, 0)), _cell(5, 2, "", (0, 1, 1), "figure")),  # 다른 칸
        (_cell(4, 2, "Figure. Spool", (0, 1, 1)), _cell(5, 2, "Then open it.", (0, 1, 1)), _cell(6, 2, "", (0, 1, 1), "figure")),  # 사이에 글
        (_cell(4, 2, "Figures are below.", (0, 1, 1)), _cell(5, 2, "", (0, 1, 1), "figure")),  # 낱말이 이어진다
    ],
)
def test_lines_that_are_not_the_figures_caption(lines: tuple[_Line, ...]) -> None:
    args = _steps(*lines)
    figure = lines[-1].id
    assert find_object_range(*args, figure) == ObjectRange(kind="figure", line_ids=(figure,), host_id=2, caption_ids=())
    assert find_object_range(*args, 4) == "not_object_start"  # 짝이 없는 캡션 꼴 줄은 보통 나누기가 된다


def test_a_caption_that_opens_its_paragraph_keeps_the_table_in_it() -> None:
    # 표는 상자지만(여는 줄은 캡션) 캡션째 빼면 문단이 여는 줄을 잃는다 — 문구(includes_opening)가 캡션도 말하는 까닭
    lines = [
        _Line(1, 1, "heading", "6 Title"), _Line(2, 2, "caption", "Table 1 Limits"), _Line(3, 2, "table", table_index=0),
        _cell(4, 2, "x", (0, 0, 0)), _Line(5, 2, "sentence", "After."),
    ]
    paragraphs = [_Paragraph(1, "clause"), _Paragraph(2, "none")]
    assert build_object_context(lines, {0: _Table(0)}, paragraphs).boxes == {0: 0}
    assert find_object_range(lines, {0: _Table(0)}, paragraphs, 3) == "includes_opening"
    assert find_object_range(lines[:-1], {0: _Table(0)}, paragraphs, 3) == "whole_paragraph"


# --- 읽기 응답 · 조작 · Excel (API) — 표형 옛 SOP 꼴(예 1) ---


@pytest.fixture
def steps(client: TestClient, api: None) -> Desk:  # noqa: F811
    desk = Desk(client)
    desk.upload(build_step_table_sop())
    return desk


def _table_boxes(desk: Desk, doc: int | None = None) -> dict[int, int | None]:
    return {table["index"]: table["box_index"] for table in desk.read(doc)["tables"]}


def _figures(desk: Desk) -> list[dict]:
    return [line for line in desk.read()["lines"] if line["kind"] == "figure"]


def test_step_tables_have_no_box_and_the_tables_inside_do(steps: Desk) -> None:
    document = steps.read()
    # 띠 표 0 · 단계 표 2는 뼈대, Process | Flow 1 · 제목 카드 3 · 값 표 4는 제 상자(안쪽 표도 격자로 그린다)
    assert [(table["index"], table["box_index"], table["grid"]) for table in document["tables"]] == [
        (0, None, False), (1, 1, True), (2, None, False), (3, 3, True), (4, 4, True),
    ]
    slots = {line["table_index"]: line["object"] for line in document["lines"] if line["kind"] == "table"}
    made = {"kind": "table", "can_make": True, "refusal": None, "can_pick": False}  # 상자 머리의 New paragraph here는 늘 켜진다
    assert slots == {1: made, 2: None, 3: made, 4: made}
    flow, *in_steps = _figures(steps)
    assert flow["object"] is None  # 상자 안 그림 — 상자째 뺀다
    assert [line["object"] for line in in_steps] == [{"kind": "figure", "can_make": True, "refusal": None, "can_pick": True}] * 2


def test_figure_in_a_step_row_becomes_an_object_with_its_caption(client: TestClient, steps: Desk) -> None:
    figure = _figures(steps)[1]["id"]
    preview = client.get(
        f"/api/bundles/{steps.bundle_id}/paragraphs/object-preview", params={"line_id": figure}, headers=OWNER,
    ).json()
    assert (preview["kind"], preview["name"], preview["n_lines"], preview["n_captions"], preview["host_label"]) == ("figure", "Figure", 2, 1, "7.2.1")
    before = steps.outline()

    steps.edit("make_object", [figure], name="Figure")

    outline = steps.outline()
    at = next(index for index, (label, _) in enumerate(outline) if label == "7.2.1")
    assert outline[at:at + 2] == [
        ("7.2.1", ["7.2.1 Remove the synthetic spool", "Loosen the clamp and remove the spool."]), ("", ["Figure. Synthetic spool", ""]),
    ]
    made = next(item for item in steps.read()["paragraphs"] if item["label_kind"] == "figure")
    assert made["title"] == "Figure. Synthetic spool"  # 문단 행 글 = 칸 안 캡션
    rows = next(
        sheet for sheet in client.get(f"/api/bundles/{steps.bundle_id}/export/preview", headers=OWNER).json()["sheets"]
        if sheet["name"] == "Restructuring"
    )["rows"]
    assert [row["cells"][3] for row in rows if row["cells"][2] == "Figure (7.2.1)"] == ["Figure. Synthetic spool"]
    # 나갈 길 — 잘못 잡은 캡션은 오브젝트 안에서도 숨긴다
    assert steps.edit("hide", [steps.line("Figure. Synthetic")])["applied"] is True
    assert steps.undo().status_code == 200 and steps.undo().status_code == 200
    assert steps.outline() == before and steps.broken() == []


def test_inner_value_table_leaves_by_its_own_box(steps: Desk) -> None:
    slot = next(line["id"] for line in steps.read()["lines"] if line["kind"] == "table" and line["table_index"] == 4)
    steps.edit("make_object", [slot], name="Table 6")
    assert ("", ["", "Tank A | 300 L", "Tank B | 1500 L"]) in steps.outline()
    assert _table_boxes(steps) == {0: None, 1: 1, 2: None, 3: 3, 4: 4}  # 오브젝트 안 표는 상자 그대로


def test_boxes_follow_paragraph_edits(steps: Desk) -> None:
    # 내용 표의 행에서 문단을 나누면 그 표가 뼈대가 되고 그 안 그림이 그림째 빠진다 — 상자 안 그림만 빼는 길. Ctrl+Z면 상자로
    flow_figure = _figures(steps)[0]["id"]
    assert _code(steps.post("make_object", [flow_figure], name="X")) == (422, "object_not_allowed", "not_object_start")
    steps.edit("read_table", [], table_index=1, read_as="paragraphs")
    flow_figure = _figures(steps)[0]["id"]
    steps.edit("new_paragraph", [steps.line("Flow")])
    assert _table_boxes(steps)[1] is None
    assert next(line["object"] for line in _figures(steps) if line["id"] == flow_figure)["kind"] == "figure"
    assert steps.undo().status_code == 200
    assert _table_boxes(steps)[1] == 1 and _figures(steps)[0]["object"] is None
    # 뼈대 표를 한 문단에 모으면 상자가 생긴다
    for label in ("7.2.1", "7.2.2"):
        steps.edit("attach_up", steps.lines_of(steps.paragraph(label)["id"]))
    assert _table_boxes(steps) == {0: None, 1: 1, 2: 2, 3: 2, 4: 2}
    assert not any(table["grid"] for table in steps.read()["tables"][2:])  # 안쪽 표가 든 상자는 줄 목록


def test_wi_frame_tables_have_no_box(client: TestClient, api: None) -> None:  # noqa: F811
    desk = Desk(client, output_lang="ko")
    desk.upload(build_tobe_wi(), "tobe", TOBE_WI_FILE_NAME)
    tables = desk.read()["tables"]
    frames = [table for table in tables if table["is_frame"]]
    assert frames and all(table["box_index"] is None and table["grid"] is False for table in frames)
    by_index = {table["index"]: table for table in tables}
    assert all(table["box_index"] is None or by_index[table["box_index"]]["is_frame"] is False for table in tables)
