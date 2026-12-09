"""To-be 줄 앞 번호가 여는 묶음(G3) — 받는 꼴 · 안 받는 꼴(read_line_front_number), 섹션 바로 아래 줄에서만(WI 글자 묶음 안 · 단계가 든
Chapter 줄 · 문서 정보는 아님), 표는 행의 첫 열과 글이 있는 행만, 번호뿐인 문단은 열지 않음, 다시 매긴 목록은 열지 않음(언어마다), 두 언어가
같은 경로로 합침, B1 조항과 겹치지 않음, 글 없는 번호 칸의 번호, Excel Step No., `/lines`의 front_key, 다시 읽기가 묶음 경로 · 매핑을
지키고 사람이 연 묶음의 매핑을 같은 자리 읽은 묶음으로 옮김. 합성 문서로(검토 탐침 g3probe 1~3을 시험으로 옮겼다)."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.export_rows import format_step_no
from app.sop.models import TobeLine, TobeNode
from app.sop.tobe_tree import NodeDraft, TreeDraft, read_line_front_number
from tests.access_helpers import run_in_session
from tests.docx_factory import make_abstract, make_levels, make_row, numbered, p, tbl
from tests.sop_helpers import OWNER
from tests.test_synthetic_tobe import _read
from tests.test_tobe_edit_api import Desk
from tests.test_tobe_edit_api import (  # noqa: F401 -- pytest가 이 모듈의 이름으로 픽스처를 찾는다(권한 · 인라인 추출 · 색인 캐시)
    fresh_cache,
    inline_extract,
    permissions,
)
from tests.test_tobe_tree import EN, SOP_LISTS, SOP_STYLES, _chapter, _lines, _paths, _sop, _step, _tree
from scripts.synthetic_tobe import build_tobe_sop, build_tobe_wi

# --- 읽기 함수 하나 ---


@pytest.mark.parametrize(
    ("text", "key"),
    [
        ("1. Check the level.", "1"), ("1.1. Check the level.", "1.1"), ("1.1 Check the level.", "1.1"), ("12.3.4 Deep item", "12.3.4"),
        ("① 수평을 확인한다.", "①"), ("⑳확인", "⑳"), ("  2.\tIndented", "2"), ("3.", "3"),
    ],
)
def test_front_numbers_that_open_a_group(text: str, key: str) -> None:
    assert read_line_front_number(text) == key


@pytest.mark.parametrize(
    "text",
    [
        "1) Check", "(1) Check", "a. Check", "가. 확인", "• Check", "- Check", "Refer to SOP-00114 1.2 for it.", "3 times a day",
        "0.5 M 용액을 넣는다.", "1.1A Check", "A Check", "", "Check 1. first",
    ],
)
def test_other_marks_do_not_open_a_group(text: str) -> None:
    assert read_line_front_number(text) is None


@pytest.mark.parametrize(
    ("text", "key"),
    [("2.5 Scope", "2.5"), ("2.5 mL를 넣는다.", "2.5"), ("123.4 Item", "123.4")],  # 양(`2.5 mL`)도 번호다 — 사람이 닫는다(사용자 결정 2026-12-10)
)
def test_quantities_are_not_told_apart_from_numbers(text: str, key: str) -> None:
    assert read_line_front_number(text) == key


@pytest.mark.parametrize("text", ["2024.01.15 revised by QA.", "2024. Annual review", "1.2.3.4 Deep item", "1.0.0.1 build"])
def test_dates_years_and_four_part_numbers_are_not_keys(text: str) -> None:
    assert read_line_front_number(text) is None


def test_an_auto_label_counts_only_when_the_text_has_no_number() -> None:
    assert read_line_front_number("Do this.", "2.") == "2"
    assert read_line_front_number("3. Do this.", "2.") == "3"
    assert read_line_front_number("Do this.", "a)") is None


# --- 나무 짓기 ---

APP_LIST = make_abstract(5, make_levels([("decimal", "%1.", None, 1)]), [5])  # 국문 세트의 번호 목록(영문은 SOP_LISTS의 목록 4)


def test_numbered_lines_open_groups_until_the_next_number_and_both_languages_merge() -> None:
    body = (
        p("Purpose", "T1E") + numbered("Check the level.", 4) + p("Note under the first item.") + numbered("Check the label.", 4)
        + p("Purpose", "T1K") + numbered("수평을 확인한다.", 5) + p("첫 항목 아래 글.") + numbered("라벨을 확인한다.", 5)
    )

    tree = _tree(body, layout="ko_en_separate", numbering=SOP_LISTS + APP_LIST, styles=SOP_STYLES)

    assert _paths(tree) == ["1", "1/1", "1/2"]
    assert _lines(tree, "1/1") == [
        ("en", "sentence", "1. Check the level."), ("en", "sentence", "Note under the first item."),
        ("ko", "sentence", "1. 수평을 확인한다."), ("ko", "sentence", "첫 항목 아래 글."),
    ]
    assert [lang for lang, _, _ in _lines(tree, "1/2")] == ["en", "ko"]
    assert tree.warnings == ()


def test_deep_auto_numbers_stay_clauses_and_only_the_lines_left_open_groups() -> None:
    # B1 — Word 자동 번호 두 마디 이상은 조항이다. 묶음은 조항이 되지 않은 줄에만 걸린다
    body = p("Purpose", "T1E") + p("Scope", "T2E") + numbered("First check.", 4) + p("Plain text.") + p("Rules", "T2E")

    tree = _sop(body, "en_only")

    assert _paths(tree) == ["1", "1.1", "1.1/1", "1.2"]
    assert [node.level for node in tree.nodes] == ["clause", "clause", "line", "clause"]
    assert _lines(tree, "1.1/1") == [("en", "sentence", "1. First check."), ("en", "sentence", "Plain text.")]


def test_a_number_inside_a_wi_letter_group_does_not_open_a_group() -> None:
    # 묶음은 한 단계뿐이다 — 글자 묶음 A 안의 `1.`은 A의 줄이다. 단계 바로 아래 줄의 `1.`은 단계 안의 묶음이다
    body = _chapter("준비", [_step("저울"), make_row(["1. 단계 바로 아래 번호 줄이다."], spans=[2]), make_row(["A", "1. 글자 묶음 안 번호 줄이다."])])

    tree = _tree(body, layout="ko_only")

    assert _paths(tree) == ["ch1", "ch1/1.1", "ch1/1.1/1", "ch1/1.1/A"]
    assert [text for _, _, text in _lines(tree, "ch1/1.1/A")] == ["1. 글자 묶음 안 번호 줄이다."]


def test_lines_of_a_chapter_that_has_steps_never_become_groups() -> None:
    # 단계가 든 Chapter는 섹션이 아니다 — 단계 앞의 Chapter 줄(Key point 등)은 번호가 있어도 Chapter의 줄로 남는다
    body = _chapter("준비", [make_row(["Key point", "1. 보호구를 착용한다."]), _step("저울"), make_row(["A", "수평을 맞춘다."])])

    tree = _tree(body, layout="ko_only")

    assert _paths(tree) == ["ch1", "ch1/1.1", "ch1/1.1/A"]
    assert _lines(tree, "ch1") == [("ko", "key_point", "1. 보호구를 착용한다.")]


def test_an_auto_number_alone_in_its_cell_opens_the_group_of_the_next_cell() -> None:
    # 번호 칸(글 없이 자동 번호뿐)은 줄이 아니다 — 그 번호는 같은 마디의 다음 줄이 받는다
    row = f"<w:tr><w:tc>{numbered('', 5)}</w:tc><w:tc>{p('Weigh the sample.')}</w:tc></w:tr>"
    table = tbl([["No.", "Action"]]).replace("</w:tbl>", row + "</w:tbl>")
    body = p("Purpose", "T1E") + table

    tree = _tree(body, layout="en_only", numbering=SOP_LISTS + APP_LIST, styles=SOP_STYLES)

    assert _paths(tree) == ["1", "1/1"]
    assert _lines(tree, "1/1") == [("en", "cell", "Weigh the sample.")]


def test_tables_open_groups_only_from_the_first_column_of_a_row_with_text() -> None:
    # 판 표(`1.0 | 2023.01.01 | New` — 다음 칸이 날짜) · 규격 표(`pH | 6.5 | 7.5` — 수는 첫 열이 아니다)는 열지 않는다. 첫 열의 번호 칸은 그
    # 칸이나 바로 다음 칸에 글이 있을 때만 연다(probe 1)
    body = (
        p("Purpose", "T1E")
        + tbl([["Version", "Date", "Description"], ["1.0", "2023.01.01", "New"], ["2.0", "2024.05.01", "Revised"]])
        + tbl([["Parameter", "Min", "Max"], ["pH", "6.5", "7.5"], ["Temp", "2.0", "8.0"]])
        + tbl([["No.", "Action"], ["1.", "Weigh the sample."], ["2. Record it.", ""], ["Note", "3. Not in the first column."]])
    )

    tree = _sop(body, "en_only")

    assert _paths(tree) == ["1", "1/1", "1/2"]
    assert [text for _, _, text in _lines(tree, "1/1")] == ["1.", "Weigh the sample."]
    assert [text for _, _, text in _lines(tree, "1/2")] == ["2. Record it.", "Note", "3. Not in the first column."]


def test_a_number_only_list_item_opens_nothing() -> None:
    # 글 없는 목록 항목(빈 `3.`)은 아무것도 열지 않는다 — 뒤 글은 앞 묶음에 그대로(probe 3)
    body = (
        p("Purpose", "T1E") + numbered("Check A.", 5) + numbered("Check B.", 5) + numbered("", 5)
        + p("Note: these checks are daily.") + tbl([["Item", "Limit"], ["Weight", "10.0 g"]])
    )

    tree = _tree(body, layout="en_only", numbering=SOP_LISTS + APP_LIST, styles=SOP_STYLES)

    assert _paths(tree) == ["1", "1/1", "1/2"]
    assert [text for _, _, text in _lines(tree, "1/2")] == ["2. Check B.", "Note: these checks are daily.", "Item", "Limit", "Weight", "10.0 g"]


def test_a_restarted_list_opens_no_groups_in_that_section_and_language() -> None:
    # 같은 섹션 · 같은 언어에 같은 열쇠가 또 나오면 그 섹션은 저절로 열지 않는다 — `#2` · duplicate_path 없음(probe 1 B)
    body = p("Purpose", "T1E") + p("Scope", "T2E") + p("1. Check A.") + p("2. Check B.") + p("Then:") + p("1. Do X.") + p("2. Do Y.")

    tree = _sop(body, "en_only")

    assert _paths(tree) == ["1", "1.1"] and tree.warnings == ()
    assert len(_lines(tree, "1.1")) == 5


def test_a_restart_in_one_language_keeps_the_groups_of_the_other() -> None:
    body = (
        p("Purpose", "T1E") + p("1. Check the level.") + p("2. Check the label.")
        + p("Purpose", "T1K") + p("1. 수평을 확인한다.") + p("1. 라벨을 확인한다.")
    )

    tree = _sop(body, "ko_en_separate")

    assert _paths(tree) == ["1", "1/1", "1/2"] and tree.warnings == ()
    assert {lang for lang, _, _ in _lines(tree, "1/1") + _lines(tree, "1/2")} == {"en"}
    assert [text for lang, _, text in _lines(tree, "1") if lang == "ko"] == ["1. 수평을 확인한다.", "1. 라벨을 확인한다."]


def test_alternating_languages_in_one_set_merge_by_path() -> None:
    # 한 세트 안에 한/영 줄이 번갈아 든 꼴 — 같은 열쇠가 다른 글 언어로 또 나오면 같은 묶음이다(probe 1 C)
    body = p("Purpose", "T1E") + p("Scope", "T2E") + p("1. 수평을 확인한다.") + p("1. Check the level.") + p("2. 라벨을 확인한다.") + p("2. Check the label.")

    tree = _sop(body, "ko_en_mixed")

    assert _paths(tree) == ["1", "1.1", "1.1/1", "1.1/2"] and tree.warnings == ()
    assert [text for _, _, text in _lines(tree, "1.1/1")] == ["1. 수평을 확인한다.", "1. Check the level."]


def test_document_information_opens_no_groups_and_groups_follow_their_parent_language() -> None:
    # 문서 정보 · 관계 문서 표의 판 · 날짜 · 번호 칸은 묶음이 아니다(probe 2). 묶음 줄의 언어는 윗마디 줄의 언어와 같다
    info = tbl([["Governing SOP", "SOP-QA-0101"], ["Applicability", "Plant A"], ["1. Read the SOP.", "Daily"], ["Version", "2.0"]])
    body = info + _chapter("준비", [make_row(["A", "수평을 맞춘다."])]) + _chapter("Preparation", [make_row(["A", "Level the balance."])], num=EN)

    tree = _tree(body)

    assert _paths(tree) == ["part:docinfo", "ch1", "ch1/A"]
    for wi_tree in (tree, _read(build_tobe_wi())[1], _read(build_tobe_sop())[1]):
        by_path = {node.path: node for node in wi_tree.nodes}
        for node in wi_tree.nodes:
            if node.level == "line" and node.parent_path is not None and by_path[node.parent_path].level != "line":
                own = {line.lang for line in wi_tree.lines if line.path == node.path}
                parent = {line.lang for line in wi_tree.lines if line.path == node.parent_path}
                assert not parent or own <= parent, node.path


# --- Excel Step No. ---


def _step_no(tree: TreeDraft, path: str) -> str:
    by_path = {node.path: node for node in tree.nodes}

    def get_parent(node: NodeDraft) -> NodeDraft | None:
        return by_path.get(node.parent_path) if node.parent_path is not None else None

    return format_step_no(by_path[path], get_parent)


def test_step_no_of_a_wi_letter_and_of_a_number_group() -> None:
    _, wi = _read(build_tobe_wi())
    tree = _tree(p("Purpose", "T1E") + numbered("Check.", 5), layout="en_only", numbering=SOP_LISTS + APP_LIST, styles=SOP_STYLES)

    assert _step_no(wi, "ch1/1.1/A") == "A (Chapter 1, 1.1)"  # 글자 칸 A — 단계 1.1 아래 묶음 A(사용자 확인 2026-12-10)
    assert _step_no(wi, "ch3/1") == "1 (Chapter 3)"
    assert _step_no(tree, "1/1") == "1 (1)"


# --- API: /lines front_key · 다시 읽기 ---


@pytest.fixture
def desk(client: TestClient) -> Desk:
    return Desk(client)


def test_lines_carry_the_front_key_the_tree_reads(desk: Desk) -> None:
    nodes = desk.nodes(desk.sop)

    lines = desk.lines(nodes["part:app1"]["id"])

    keyed = {line["text"]: line["front_key"] for line in lines if line["lang"] == "en"}
    assert keyed == {"1. Check the level bubble.": "1", "2. Check the calibration label.": "2"}
    assert {line["node_id"] for line in lines if line["front_key"] == "1"} == {nodes["part:app1/1"]["id"]}
    assert all(line["front_key"] is None for line in desk.lines(nodes["1"]["id"]))


def _flatten_groups(document_id: int, section_path: str) -> None:
    """G3 전에 읽은 나무를 흉내 낸다 — 섹션 안 번호 묶음을 지우고 그 줄을 섹션으로."""

    async def _go(session: AsyncSession) -> None:
        section = (await session.execute(
            TobeNode.__table__.select().where(TobeNode.document_id == document_id, TobeNode.path == section_path)
        )).one()
        groups = list(await session.scalars(
            TobeNode.__table__.select().with_only_columns(TobeNode.id).where(TobeNode.parent_id == section.id)
        ))
        await session.execute(update(TobeLine).where(TobeLine.node_id.in_(groups)).values(node_id=section.id))
        await session.execute(delete(TobeNode).where(TobeNode.id.in_(groups)))
        await session.commit()

    run_in_session(_go)


def _reread(desk: Desk, document_id: int) -> dict:
    response = desk.client.post(f"/api/documents/{document_id}/tobe-reread", json={"revision": desk.revision, "apply": True}, headers=OWNER)
    assert response.status_code == 200, response.text
    return response.json()


def test_rereading_keeps_an_auto_group_with_its_id_and_mapping(desk: Desk) -> None:
    group = desk.nodes(desk.sop)["part:app1/2"]["id"]
    assert desk.save("7.4.1", group).status_code == 200

    out = _reread(desk, desk.sop)

    assert out["changed"] is False
    assert desk.nodes(desk.sop)["part:app1/2"]["id"] == group and desk.targets("7.4.1") == [group]


def test_rereading_an_older_tree_opens_the_groups_and_leaves_the_section_mapping_alone(desk: Desk) -> None:
    section = desk.nodes(desk.sop)["part:app1"]["id"]
    _flatten_groups(desk.sop, "part:app1")
    assert "part:app1/1" not in desk.nodes(desk.sop)
    assert desk.save("7.4.1", section).status_code == 200

    out = _reread(desk, desk.sop)

    nodes = desk.nodes(desk.sop)
    assert out["changed"] is True and {"part:app1/1", "part:app1/2"} <= set(nodes)
    assert desk.targets("7.4.1") == [section]  # 사람이 섹션으로 보낸 것은 섹션에 그대로 — 묶음으로 좁히는 것은 사람이 한다


def test_rereading_hands_a_hand_groups_mapping_to_the_read_group_that_now_starts_at_its_line(desk: Desk) -> None:
    # 번호 묶음 전에 읽은 나무에서 사람이 `2.` 줄에 묶음을 열었다 — 다시 읽으면 그 줄이 읽은 묶음 2의 첫 줄이라 사람 묶음은 놓이지 않고,
    # 그 매핑은 섹션이 아니라 같은 자리의 묶음 2로 간다
    _flatten_groups(desk.sop, "part:app1")
    section = desk.nodes(desk.sop)["part:app1"]["id"]
    second = next(line for line in desk.lines(section) if line["lang"] == "ko" and line["text"].startswith("2."))
    out = desk.edit(desk.sop, op="start_group", line_ids=[second["id"]], key="K")
    hand = next(node for node in out["document"]["nodes"] if node["hand_start"])
    assert desk.save("7.4.1", hand["id"]).status_code == 200

    _reread(desk, desk.sop)

    nodes = desk.nodes(desk.sop)
    assert hand["path"] not in nodes
    assert desk.targets("7.4.1") == [nodes["part:app1/2"]["id"]]
