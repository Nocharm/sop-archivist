"""표 · 그림 오브젝트(설계 2026-12-10 §5.2 ~ §5.5) — 범위 고르기 · 이름 미리 채움(순수), 만들기 · 풀기 · 이름 · 이웃 거절 · 되돌리기(API)."""

from dataclasses import dataclass
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.paragraph_edit import ObjectRange, build_object_context, find_object_range, read_prefix_lang, suggest_object_name
from app.sop.paragraphs import pick_row_head_line
from tests.access_helpers import add_grant
from tests.docx_factory import build_docx, p
from tests.golden.asis_cases import MEDIA, STEP_NUMBERING, STYLES, figure, h, table
from tests.paragraph_edit_helpers import Desk
from tests.sop_helpers import OWNER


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


# 문단 1(6.1.1): 제목 · 글 · 캡션 en · 숨은 캡션 ko · 표 0(안쪽 표 1) · 표 뒤 글 · 그림 · 글 없는 숨은 줄 · 캡션 · 끝 글. 문단 2: 행 줄 하나뿐인 표 2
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
    _Line(13, 1, "sentence", hidden=True),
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
        (8, "not_object_start"),  # 안쪽 표 자리 줄 — 시작점은 상자(가장 바깥 내용 표) 머리뿐
        (6, "not_object_start"),  # 표 칸 줄
        (18, "not_object_start"),  # 행 줄
        (10, "not_object_start"),  # 상자 안 그림 — 빼려면 상자째
        (2, "not_object_start"),  # 글 줄
        (12, FIGURE_RANGE),  # 표 밖 그림 — 뒤 캡션, 사이 글 없는 숨은 줄은 범위에, 캡션 아닌 보이는 줄에서 멈춤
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
    for frame in (False, True):  # 행이 단계 문단을 여는 표 · WI 틀 표 — 상자가 없으니 시작점도 아니다(거절 문구 없이 보통 나누기)
        lines, tables, paragraphs = _step_table(frame=frame)
        assert build_object_context(lines, tables, paragraphs).boxes == {0: None}
        assert find_object_range(lines, tables, paragraphs, 2) == "not_object_start"
    only = [_Line(1, 1, "heading", "6 Title"), _Line(2, 2, "table", table_index=0), _Line(3, 2, "cell", "x", table_index=0, row_index=0, col_index=0)]
    paragraphs = [_Paragraph(1, "clause"), _Paragraph(2, "none")]
    opening = [*only, _Line(4, 2, "sentence", "After.")]
    for lines in (only, opening):  # 문단이 표뿐 · 표 첫 칸이 문단을 연다 — 문단 행이 곧 그 표라 상자가 없다
        assert build_object_context(lines, {0: _Table(0)}, paragraphs).boxes == {0: None}
        assert find_object_range(lines, {0: _Table(0)}, paragraphs, 2) == "not_object_start"
    alone = [_Line(1, 1, "heading", "6 Title"), _Line(2, 2, "figure"), _Line(3, 2, "caption", "Figure 1")]
    assert find_object_range(alone, {}, paragraphs, 2) == "whole_paragraph"  # 문단이 그림 + 캡션뿐
    assert find_object_range([*alone, _Line(4, 2, "sentence", "After.")], {}, paragraphs, 3) == "includes_opening"  # 그림이 문단을 연다
    inside = [_Line(1, 1, "heading", "6 Title"), _Line(2, 2, "caption", "Table 1"), _Line(3, 2, "table", table_index=0),
              _Line(4, 2, "cell", "x", table_index=0, row_index=0, col_index=0)]
    assert find_object_range(inside, {0: _Table(0)}, [_Paragraph(1, "clause"), _Paragraph(2, "table")], 3) == "already_object"


@pytest.mark.parametrize(
    ("captions", "kind", "prefix_lang", "expected"),
    [
        ([("Table 1. Login fields", "en")], "table", "en", "Table 1"),
        ([("Fig. 3 Rotor", "en")], "figure", "en", "Figure 3"),
        ([("FIGURE 12: Flow", "en")], "figure", "en", "Figure 12"),
        ([("Table 2. Reagents", "en"), ("표 7 시약", "ko")], "table", "ko", "표 7"),  # 접두어 언어 캡션의 번호부터
        ([("그림 4 구성", "ko")], "figure", "ko", "그림 4"),
        ([("Table 5 Limits", "en")], "table", "ko", "표 5"),  # 접두어는 그 쪽 문서 언어, 번호는 다른 언어 캡션에서라도(게이트 G-prefix · G-number)
        ([("Login fields", "en")], "table", "en", "Table"),  # 번호 없음 — 접두어만
        ([], "figure", "ko", "그림"),
    ],
)
def test_object_name_from_the_caption(captions: list[tuple[str, str]], kind: str, prefix_lang: str, expected: str) -> None:
    lines = [_Line(index + 1, 1, "caption", text, lang=lang) for index, (text, lang) in enumerate(captions)]
    assert suggest_object_name(lines, kind, prefix_lang) == expected


@pytest.mark.parametrize(
    ("layout", "output_lang", "expected"),
    [("ko_only", "en", "ko"), ("en_only", "ko", "en"), ("ko_en_interleaved", "ko", "ko"), ("ko_en_separate", "en", "en"), (None, "ko", "ko")],
)
def test_object_name_prefix_follows_the_document_language(layout: str | None, output_lang: str, expected: str) -> None:
    assert read_prefix_lang(layout, output_lang) == expected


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


# --- 풀기 · 이름 · 이웃 거절 · 메뉴 판정 · 미리보기 ---


def _object(desk: Desk) -> dict:
    return next(item for item in desk.read()["paragraphs"] if item["label_kind"] in ("table", "figure"))


@pytest.mark.usefixtures("api")
def test_release_object_returns_lines_to_original_place(client: TestClient) -> None:
    desk = _objects(client)
    before = desk.stored_lines()
    desk.edit("make_object", [_kind_line(desk, "table")], name="Table 1")
    desk.edit("hide", [desk.line("Tail")])  # 되돌리기가 아니라 풀기로 돌아오는지 — 사이에 다른 조작

    result = desk.edit("release_object", [desk.line("Item")])

    assert (result["applied"], result["mappings_removed"]) == (True, 0)
    assert desk.outline() == START
    assert [line[:5] + line[6:] for line in desk.stored_lines()] == [line[:5] + line[6:] for line in before]  # 숨김만 다르다
    assert desk.broken() == []


@pytest.mark.usefixtures("api")
def test_release_after_host_merged(client: TestClient) -> None:
    # Review Focus 4 — 원래 문단(6.1)이 위(6)에 합쳐진 뒤 풀면 합쳐진 문단의 원문 자리로
    desk = _objects(client)
    desk.edit("make_object", [_kind_line(desk, "table")], name="Table 1")
    desk.edit("attach_up", desk.lines_of(desk.paragraph("6.1")["id"]))

    desk.edit("release_object", [_kind_line(desk, "table")])

    assert desk.outline() == [("6", START[0][1] + START[1][1]), START[2]]
    assert desk.broken() == []


@pytest.mark.usefixtures("api")
def test_release_removes_object_mappings_with_confirm(client: TestClient) -> None:
    desk = _objects(client)
    tobe = desk.upload(build_docx(OBJECTS, styles=STYLES, numbering=STEP_NUMBERING, media=MEDIA), "tobe")
    desk.edit("make_object", [_kind_line(desk, "table")], name="Table 1")
    target = desk.paragraph("6.2", tobe)["id"]
    desk.save_mapping("paragraph", _object(desk)["id"], {"kind": "paragraph", "id": target})

    preview = desk.edit("release_object", [_kind_line(desk, "table")])
    assert (preview["applied"], preview["mappings_removed"]) == (False, 1)
    assert len(desk.mappings()) == 1
    done = desk.edit("release_object", [_kind_line(desk, "table")], confirm=True)
    assert (done["applied"], done["mappings_removed"]) == (True, 1)
    assert desk.mappings() == []
    assert desk.undo().status_code == 200  # 풀기도 되돌린다 — 매핑까지 제 id로
    assert len(desk.mappings()) == 1 and _object(desk)["name"] == "Table 1"


@pytest.mark.usefixtures("api")
def test_rename(client: TestClient) -> None:
    desk = _objects(client)
    desk.edit("make_object", [_kind_line(desk, "table")], name="Table 1")
    revision = desk.revision

    assert desk.edit("rename", [_kind_line(desk, "table")], name=" Table 7 (Limits) ")["revision"] == revision + 1
    assert _object(desk)["name"] == "Table 7 (Limits)"
    same = desk.edit("rename", [desk.line("Item")], name="Table 7 (Limits)")
    assert (same["edit_id"], same["revision"]) == (None, revision + 1)  # 같은 이름 — 바뀐 것 없음
    # 번호 문단에는 이름이 없다(줄 단위 매핑 설계 L-name — 이름은 오브젝트와 번호 없는 문단만). 오브젝트 이름은 비울 수 없다
    assert _code(desk.post("rename", [desk.line("Intro")], name="X")) == (422, "paragraph_name_refused", "numbered")
    assert _code(desk.post("rename", [desk.line("Item")], name=" ")) == (422, "paragraph_name_refused", "object_empty")
    assert desk.undo().status_code == 200
    assert _object(desk)["name"] == "Table 1"


@pytest.mark.usefixtures("api")
def test_caption_figure_table_lines_pickable(client: TestClient) -> None:
    # 줄 단위 매핑 설계 L-objline — 캡션 · 표 밖 그림 · 보이는 표 자리 줄도 고를 수 있다(can_pick), 숨은 줄은 아니다. 그림 줄로 보내기가 된다
    desk = _objects(client, "tobe")
    tobe = desk.docs[0]
    by_kind = {line["kind"]: line for line in reversed(desk.read()["lines"])}  # 종류마다 첫 줄
    # 고를 수 있는 줄 = 내용 줄 또는 줄 object의 can_pick(응답 예산 때문에 오브젝트 시작 줄에만 싣는다)
    pick = {line["text"] or line["kind"]: line["is_content"] or (line["object"] or {}).get("can_pick", False) for line in desk.read()["lines"]}
    assert (pick["Table 1. Login fields"], pick["figure"], pick["Item"], pick["Intro line."]) == (True, True, True, True)
    assert by_kind["caption"]["is_content"] is False  # 고를 수 있어도 내용 줄(진행 수 · 상태)은 아니다
    assert pick["table"] == (not by_kind["table"]["hidden"])
    desk.edit("hide", [desk.line("Tail line.")])
    assert next(line["is_content"] for line in desk.read()["lines"] if line["text"] == "Tail line.") is False

    desk.upload(build_docx(OBJECTS, styles=STYLES, numbering=STEP_NUMBERING, media=MEDIA), "asis")
    asis = next(doc for doc in desk.docs if doc != tobe)
    source = next(item for item in desk.read(asis)["paragraphs"] if item["label"] == "6.2")["id"]
    desk.save_mapping("paragraph", source, {"kind": "line", "id": by_kind["figure"]["id"]})
    assert [(row[1], row[2], row[3]) for row in desk.mappings()] == [("paragraph", source, "line")]  # 그림 줄로 저장됐다(저장이 200이면 대상 검사를 지났다)


@pytest.mark.usefixtures("api")
def test_object_refuses_inside_and_neighbour_ops(client: TestClient) -> None:
    desk = _objects(client)
    desk.edit("make_object", [_kind_line(desk, "table")], name="Table 1")
    item, value = desk.line("Item"), desk.line("Value")
    for op, ids in (("new_paragraph", [value]), ("attach_up", [item]), ("send_down", [item])):
        assert _code(desk.post(op, ids)) == (422, "object_paragraph", None), op
    assert _code(desk.post("split_line", [item], at=2)) == (422, "object_paragraph", None)
    assert _code(desk.post("join_next", [item])) == (422, "object_paragraph", None)
    after = desk.lines_of(desk.paragraph("6.2")["id"])
    assert _code(desk.post("attach_up", after[:1])) == (422, "object_paragraph", None)  # 오브젝트 바로 뒤 문단을 위로
    assert _code(desk.post("send_down", [desk.line("Tail")])) == (422, "object_paragraph", None)  # H 끝 줄을 아래로
    assert desk.edit("hide", [item])["applied"] is True


@pytest.mark.usefixtures("api")
def test_read_table_inside_object_keeps_lines_in_the_object(client: TestClient) -> None:
    # Review Focus 5 — 오브젝트 안 표를 Rows로 다시 읽으면 새 줄도 오브젝트 안
    desk = _objects(client)
    desk.edit("make_object", [_kind_line(desk, "table")], name="Table 1")

    desk.edit("read_table", [], table_index=0, read_as="rows")

    assert desk.outline()[2] == ("", ["Table 1. Login fields", "", "Item | Value", "A | 1"])
    assert _object(desk)["label_kind"] == "table" and desk.broken() == []
    assert desk.undo().status_code == 200
    assert desk.outline()[2] == ("", TABLE_LINES)


@pytest.mark.usefixtures("api")
def test_menu_verdicts_match_refusals(client: TestClient) -> None:
    desk = _objects(client)
    lines = {line["id"]: line for line in desk.read()["lines"]}
    for line_id, line in lines.items():
        response = desk.post("make_object", [line_id], name="X")
        refusal = None if response.status_code == 200 else response.json()["detail"].get("reason")
        if response.status_code == 200:
            assert desk.undo().status_code == 200
        expected = None if refusal == "not_object_start" else {
            "kind": line["object"]["kind"], "can_make": refusal is None, "refusal": refusal, "can_pick": not line["hidden"],  # 시작 줄은 숨지 않았으면 고른다(L-objline)
        }
        assert line["object"] == expected, line
    kinds = {line["text"] or line["kind"]: (line["object"] or {}).get("kind") for line in lines.values()}
    assert (kinds["table"], kinds["figure"], kinds["Table 1. Login fields"], kinds["Figure 2 Rotor"], kinds["Item"]) == (
        "table", "figure", "table", "figure", None,
    )
    desk.edit("make_object", [_kind_line(desk, "table")], name="Table 1")
    document = desk.read()
    obj = next(item for item in document["paragraphs"] if item["label_kind"] == "table")
    host = next(item for item in document["paragraphs"] if item["label"] == "6.1")
    assert (obj["can_release"], obj["can_rename"], obj["can_start"], obj["can_attach_up"], obj["can_send_down"]) == (
        True, True, False, False, False,
    )
    assert (host["can_release"], host["can_send_down"], obj["title"]) == (False, False, "Table 1. Login fields")
    inside = [line for line in document["lines"] if line["paragraph_id"] == obj["id"]]
    assert not any(line["can_split"] or line["can_join"] or line["can_start"] for line in inside)


@pytest.mark.usefixtures("api")
def test_object_preview(client: TestClient) -> None:
    desk = _objects(client)
    tobe = desk.upload(build_docx(OBJECTS, styles=STYLES, numbering=STEP_NUMBERING, media=MEDIA), "tobe")
    url = f"/api/bundles/{desk.bundle_id}/paragraphs/object-preview"
    table_line = _kind_line(desk, "table")

    def preview(line_id: int) -> Any:  # noqa: ANN401 -- httpx 응답
        return client.get(url, params={"line_id": line_id}, headers=OWNER)

    assert preview(table_line).json() == {
        "kind": "table", "name": "Table 1", "recent": [], "n_lines": 6, "n_captions": 1, "host_label": "6.1", "n_uninherited": 0,
    }
    desk.save_mapping("paragraph", desk.paragraph("6.1")["id"], {"kind": "paragraph", "id": desk.paragraph("6.2", tobe)["id"]})
    assert preview(table_line).json()["n_uninherited"] == 4  # 칸 넷(캡션 · 표 자리 줄은 아직 내용 줄이 아니다 — 스텝 2)
    desk.clear_mapping("paragraph", desk.paragraph("6.1")["id"])
    desk.save_mapping("document", desk.docs[0], {"kind": "deleted"})
    assert preview(table_line).json()["n_uninherited"] == 0  # 문서째 보낸 곳은 잃지 않는다
    assert _code(preview(desk.line("Intro"))) == (422, "object_not_allowed", "not_object_start")
    assert preview(10_000_000).status_code == 404
    other = Desk(client)
    assert client.get(f"/api/bundles/{other.bundle_id}/paragraphs/object-preview", params={"line_id": table_line}, headers=OWNER).status_code == 404



# --- 검토 고침(스텝 1) ---


@pytest.mark.usefixtures("api")
def test_undo_restores_a_paragraph_recorded_before_names_existed(client: TestClient) -> None:
    # 0018 전에 쌓인 기록의 지운 문단 스냅숏에는 name이 없다 — 되돌리기가 빈 이름으로 되살린다(KeyError 500이 아니라)
    from sqlalchemy import select

    from app.sop.models import StructureEdit
    from tests.access_helpers import run_in_session

    desk = _objects(client)
    desk.edit("attach_up", desk.lines_of(desk.paragraph("6.2")["id"]))  # 6.2를 통째로 위로 — 문단이 지워진다

    async def strip_names(session: Any) -> None:  # noqa: ANN401 -- AsyncSession
        edit = await session.scalar(select(StructureEdit).order_by(StructureEdit.id.desc()).limit(1))
        payload = dict(edit.payload)
        removed = [{key: value for key, value in item.items() if key != "name"} for item in payload["paragraphs"]["removed"]]
        payload["paragraphs"] = {**payload["paragraphs"], "removed": removed}
        edit.payload = payload
        await session.commit()

    run_in_session(strip_names)

    assert desk.undo().status_code == 200
    assert desk.outline() == START and desk.paragraph("6.2")["name"] == ""


@pytest.mark.usefixtures("api")
def test_paragraph_after_an_object_keeps_its_label_when_reread(client: TestClient) -> None:
    # 오브젝트 바로 뒤 줄 앞 번호 문단 "1"(6.1 아래)을 다시 읽어도(여는 줄을 나눔) 윗 섹션은 오브젝트가 아니라 6.1이다
    body = (
        h("6 Procedure") + h("6.1 Setup", 2) + h("6.1.2 Check", 3) + p("Intro line.") + p("Table 1. Login fields", "Caption")
        + table(["Item", "Value"], ["A", "1"]) + p("1. Do the first synthetic thing carefully.") + p("2. Check the synthetic label.")
    )
    desk = Desk(client)
    desk.upload(build_docx(body, styles=STYLES, numbering=STEP_NUMBERING, media=MEDIA))
    front = next(item for item in desk.read()["paragraphs"] if item["label"] == "1")
    assert (front["label_kind"], front["level"]) == ("front_number", 4)
    desk.edit("make_object", [_kind_line(desk, "table")], name="Table 1")

    line_id = desk.line("1. Do the first")
    desk.edit("split_line", [line_id], at=len("1. Do the first synthetic "))

    after = next(item for item in desk.read()["paragraphs"] if item["id"] == front["id"])
    assert (after["label"], after["label_kind"], after["level"]) == ("1", "front_number", 4)


# --- 내용 줄 · 상태 (스텝 2) ---


def test_row_head_skips_a_textless_line() -> None:
    # Process Flow 틀 표: 제목 칸은 숨고 그림이 보이는 첫 줄 — 그림은 행에 그릴 글이 없어 대표 줄이 아니고 펼친 줄에 남는다
    flow = [_Line(1, 1, "cell", "Process Flow", table_index=5, row_index=0, hidden=True), _Line(2, 1, "figure", table_index=5, row_index=1)]
    assert pick_row_head_line("title", flow) is None
    assert pick_row_head_line("clause", LINES[:2]) == LINES[0]


@pytest.mark.usefixtures("api")
def test_object_row_head_is_its_caption_or_none(client: TestClient) -> None:
    # 오브젝트 행 글은 캡션(없으면 이름)이라 대표 줄도 그 캡션 — 캡션 없는 표의 첫 행 · 그림 줄은 펼친 줄에 남는다(사용자 보고 2026-12-10: 표를 오브젝트로 만들자 첫 행이 사라졌다)
    body = (
        h("6.1 Setup", 2) + p("Intro line.") + table(["Item", "Limit"], ["dP", "0.5 bar"]) + p("Between.") + figure()
        + p("Table 3. Limits") + table(["Key", "Value"]) + h("6.2 Next", 2) + p("Next line.")
    )
    desk = Desk(client)
    desk.upload(build_docx(body, styles=STYLES, numbering=STEP_NUMBERING, media=MEDIA))
    tables = [line["id"] for line in desk.read()["lines"] if line["kind"] == "table"]
    desk.edit("make_object", [tables[0]], name="Table 1")
    desk.edit("make_object", [_kind_line(desk, "figure")], name="Figure 2")
    desk.edit("make_object", [_kind_line(desk, "caption")], name="Table 3")

    document = desk.read()
    heads = {}
    for paragraph in document["paragraphs"]:
        if paragraph["label_kind"] in ("table", "figure"):
            head = next((line for line in document["lines"] if line["id"] == paragraph["head_line_id"]), None)
            heads[paragraph["name"]] = (paragraph["title"], head and (head["kind"], head["text"]))
    assert heads == {
        "Table 1": ("Table 1", None),
        "Figure 2": ("Figure 2", None),
        "Table 3": ("Table 3. Limits", ("caption", "Table 3. Limits")),
    }
    first_cell = next(line for line in document["lines"] if line["text"] == "Item")
    assert first_cell["is_head"] is False


@pytest.mark.usefixtures("api")
def test_figure_object_without_caption_is_unassigned(client: TestClient) -> None:
    # 캡션 없는 그림 오브젝트는 그림 줄 하나가 내용 — 미배정으로 진행 수에 든다(보통 문단이면 그림뿐인 문단은 empty)
    body = h("6.1 Setup", 2) + p("Intro line.") + figure() + p("Body text.") + h("6.2 Next", 2) + p("Next line.")
    desk = Desk(client)
    desk.upload(build_docx(body, styles=STYLES, numbering=STEP_NUMBERING, media=MEDIA))
    before = client.get(f"/api/bundles/{desk.bundle_id}/mappings", headers=OWNER).json()["progress"]

    desk.edit("make_object", [_kind_line(desk, "figure")], name="Figure 1")

    mappings = client.get(f"/api/bundles/{desk.bundle_id}/mappings", headers=OWNER).json()
    state = {item["id"]: item["state"] for item in mappings["paragraphs"]}
    assert state[_object(desk)["id"]] == "unassigned"
    assert mappings["progress"]["paragraphs"] == before["paragraphs"] + 1
    lines = {line["kind"]: line["is_content"] for line in desk.read()["lines"] if line["paragraph_id"] == _object(desk)["id"]}
    assert lines == {"figure": True}



# --- 비교 · 추천 · Batch · 번호 튐(Task 2.3) ---

TOBE_OBJECTS = (
    h("7. Steps") + h("7.1 Prepare", 2) + p("Prepare the synthetic stand.") + p("Table 1. Login fields", "Caption")
    + table(["Item", "Value"], ["A", "1"]) + p("Mount the synthetic part.") + figure() + p("Figure 2 Rotor", "Caption")
    + p("Check the synthetic seal.") + figure() + p("Figure 3 Stator", "Caption") + p("End of the synthetic step.")
)


def _make_objects(desk: Desk, doc: int, names: list[str]) -> list[dict]:
    """문서의 표 · 그림을 차례로 오브젝트로(이름은 차례대로) — 만든 오브젝트 문단들."""
    for name in names:
        kind = "table" if name.startswith("Table") else "figure"
        line_id = next(
            line["id"] for line in desk.read(doc)["lines"]
            if line["kind"] == kind and not any(item["id"] == line["paragraph_id"] and item["name"] for item in desk.read(doc)["paragraphs"])
        )
        desk.edit("make_object", [line_id], doc=doc, name=name)
    return [item for item in desk.read(doc)["paragraphs"] if item["name"]]


@pytest.mark.usefixtures("api")
def test_objects_compare_and_batch_by_caption_and_cells(client: TestClient) -> None:
    desk = Desk(client)
    asis = desk.upload(build_docx(OBJECTS, styles=STYLES, numbering=STEP_NUMBERING, media=MEDIA))
    tobe = desk.upload(build_docx(TOBE_OBJECTS, styles=STYLES, numbering=STEP_NUMBERING, media=MEDIA), "tobe", "SYNTHETIC_WI-QA-0201.docx")
    asis_table, asis_figure = _make_objects(desk, asis, ["Table 1", "Figure 2"])
    tobe_table, tobe_rotor, tobe_stator = _make_objects(desk, tobe, ["Table 1", "Figure 2", "Figure 3"])

    # Batch — 오브젝트 ↔ 오브젝트 쌍(캡션 · 칸 글이 같다). 다른 캡션 그림(Stator)은 후보가 아니다
    items = client.get(f"/api/bundles/{desk.bundle_id}/exact-matches", headers=OWNER).json()["items"]
    pairs = {(item["paragraph_id"], item["target_paragraph_id"]) for item in items}
    assert {(asis_table["id"], tobe_table["id"]), (asis_figure["id"], tobe_rotor["id"])} <= pairs
    assert all(target != tobe_stator["id"] for _, target in pairs)

    def save(source: dict, target: dict) -> dict:
        body = {"revision": desk.revision, "ops": [{
            "op": "set", "sources": [{"kind": "paragraph", "id": source["id"]}], "targets": [{"kind": "paragraph", "id": target["id"]}],
        }]}
        response = client.post(f"/api/bundles/{desk.bundle_id}/mappings/save", json=body, headers=OWNER)
        assert response.status_code == 200, response.text
        return response.json()["rows_changed"][0]["unchanged"]

    # 바뀌지 않음 — 같은 캡션 그림 · 같은 칸 표는 same, 캡션 한 낱말 다름은 changed
    assert save(asis_figure, tobe_rotor)["state"] == "same"
    assert save(asis_table, tobe_table)["state"] == "same"
    assert save(asis_figure, tobe_stator)["state"] == "changed"

    # Change summary — 사람이 넣은 글만이라 바뀐 행도 넣기 전에는 빈칸. 비교에서 넣으면 바뀐 캡션 낱말만 조각으로 실린다
    preview = client.get(f"/api/bundles/{desk.bundle_id}/export/preview", headers=OWNER).json()
    rows = next(sheet for sheet in preview["sheets"] if sheet["name"] == "Restructuring")["rows"]
    figure_row = next(row for row in rows if row["cells"][2] == "Figure 2 (6.1)")
    table_row = next(row for row in rows if row["cells"][2] == "Table 1 (6.1)")
    assert figure_row["cells"][7] == "" and table_row["cells"][7] == ""
    figure_id = figure_row["meta"]["mapping_id"]
    compare = client.get(f"/api/bundles/{desk.bundle_id}/mappings/{figure_id}/compare", headers=OWNER).json()["places"][0]
    assert compare["state"] == "changed" and compare["counts"]["changed"] >= 1  # 비교 보기는 바뀐 캡션 줄을 낱말 조각으로 보인다
    entered = client.post(f"/api/bundles/{desk.bundle_id}/mappings/save", headers=OWNER, json={
        "revision": desk.revision, "ops": [{"op": "edit_row", "mapping_id": figure_id, "change_summary": {"source": "compare"}}],
    })
    assert entered.status_code == 200, entered.text
    preview = client.get(f"/api/bundles/{desk.bundle_id}/export/preview", headers=OWNER).json()
    rows = next(sheet for sheet in preview["sheets"] if sheet["name"] == "Restructuring")["rows"]
    figure_row = next(row for row in rows if row["cells"][2] == "Figure 2 (6.1)")
    assert "Stator" in figure_row["cells"][7] and "Rotor" in figure_row["cells"][7]
    assert next(row for row in rows if row["cells"][2] == "Table 1 (6.1)")["cells"][7] == ""  # 같은 표 행은 그대로 빈칸


def test_score_text_of_an_object_reads_its_caption_and_cells() -> None:
    from app.sop.section_rank import build_paragraph_score_text

    lines = [
        _Line(1, 1, "caption", "Table 1. Login fields"), _Line(2, 1, "table", table_index=0),
        _Line(3, 1, "cell", "Item", table_index=0, row_index=0, col_index=0), _Line(4, 1, "cell", "Value", table_index=0, row_index=0, col_index=1),
    ]
    text = build_paragraph_score_text(lines, object_paragraph=True)
    assert text == "table 1. login fields table 1. login fields item value"  # 대표 줄(캡션) 두 번, 그다음 칸 글


def test_label_breaks_skip_objects() -> None:
    from app.sop.paragraphs import find_label_breaks

    @dataclass
    class _Labeled:
        label: str
        label_kind: str

    paragraphs = [_Labeled("6.1.1", "clause"), _Labeled("", "table"), _Labeled("", "figure"), _Labeled("6.1.2", "clause")]
    assert find_label_breaks(paragraphs) == {}
