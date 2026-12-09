"""To-be 섹션 안 묶음 시작 · 닫기(G2) — start_group · drop_group과 되돌리기, 열쇠 겹침 · 못 여는 줄 거절, 닫을 때 매핑 옮기기(confirm),
다른 언어 줄은 섹션에 남음, Excel Step No., 다시 읽기 뒤 다시 놓임(줄을 못 찾으면 그 묶음만 빠지고 매핑은 섹션으로). 합성 To-be로."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import tobe as tobe_module
from app.sop.models import TobeLine, TobeNode
from app.sop.tobe_reread_rules import MappingRef, OldLine, OldNode, plan_reread
from app.sop.tobe_structure import is_hand_group
from app.sop.tobe_tree import LineDraft, NodeDraft, TreeDraft
from tests.access_helpers import run_in_session
from tests.sop_helpers import OWNER
from tests.test_tobe_edit_api import Desk, _line_orders, _snapshot
from tests.test_tobe_edit_api import (  # noqa: F401 -- pytest가 이 모듈의 이름으로 픽스처를 찾는다(권한 · 인라인 추출 · 색인 캐시)
    fresh_cache,
    inline_extract,
    permissions,
)


@pytest.fixture
def desk(client: TestClient) -> Desk:
    return Desk(client)


def _ko(desk: Desk, node_id: int) -> list[dict]:
    return [line for line in desk.lines(node_id) if line["lang"] == "ko"]


def _start(desk: Desk, document_id: int, line_id: int, key: str) -> dict:
    out = desk.edit(document_id, op="start_group", line_ids=[line_id], key=key)
    assert out["applied"] and out["changed"]
    return next(node for node in out["document"]["nodes"] if node["hand_start"] and node["label"] == key.strip())


def _assert_lines_on_live_nodes(document_id: int) -> None:
    """불변식 — 고침 · 되돌리기 뒤 어느 줄도 숨긴 마디에 있지 않고, 보이는 마디의 윗마디도 숨기지 않았다(`/tobe`의 줄 수 셈이 기댄다)."""

    async def _load(session: AsyncSession) -> tuple[list[int], list[int]]:
        on_retired = await session.scalars(
            select(TobeLine.id).join(TobeNode, TobeNode.id == TobeLine.node_id)
            .where(TobeNode.document_id == document_id, TobeNode.retired_edit_id.is_not(None))
        )
        retired = set(await session.scalars(
            select(TobeNode.id).where(TobeNode.document_id == document_id, TobeNode.retired_edit_id.is_not(None))
        ))
        live_parents = await session.scalars(
            select(TobeNode.id).where(TobeNode.document_id == document_id, TobeNode.retired_edit_id.is_(None))
            .where(TobeNode.parent_id.in_(retired))
        )
        return list(on_retired), list(live_parents)

    assert run_in_session(_load) == ([], [])


def _reread(desk: Desk, document_id: int, *, apply: bool) -> dict:
    response = desk.client.post(
        f"/api/documents/{document_id}/tobe-reread", json={"revision": desk.revision, "apply": apply}, headers=OWNER
    )
    assert response.status_code == 200, response.text
    return response.json()


# --- 읽기: 판정은 서버가 보낸다 ---


def test_the_lines_carry_can_start_group_and_the_group_first_lines(desk: Desk) -> None:
    sop, wi = desk.nodes(desk.sop), desk.nodes(desk.wi)
    lines = desk.lines(sop["2"]["id"])
    # 묶음 출력 언어(ko) 섹션 줄은 첫 줄부터 열 수 있고, 다른 언어 줄은 lang(Excel이 한 언어)
    assert {(line["can_start_group"], line["start_group_reason"]) for line in lines if line["lang"] == "ko"} == {(True, None)}
    assert {(line["can_start_group"], line["start_group_reason"]) for line in lines if line["lang"] == "en"} == {(False, "lang")}
    assert not any(line["starts_group"] for line in lines)
    # WI: 아랫마디가 있는 묶음(A — 아래 A-1)의 줄은 nested, 묶음 B의 첫 줄은 이미 시작(first_line · starts_group), Key Point는 section
    group_a, group_b = wi["ch1/1.1/A"]["id"], wi["ch1/1.1/B"]["id"]
    in_a = [line for line in desk.lines(group_a) if line["node_id"] == group_a and line["lang"] == "ko"]
    assert in_a and {line["start_group_reason"] for line in in_a} == {"nested"}
    in_b = [line for line in desk.lines(group_b) if line["node_id"] == group_b and line["lang"] == "ko"]
    assert (in_b[0]["start_group_reason"], in_b[0]["starts_group"]) == ("first_line", True)
    assert {line["start_group_reason"] for line in desk.lines(wi["ch1"]["id"])} == {"section"}
    assert not any(node["hand_start"] for node in desk.tree(desk.wi)["nodes"])


def test_is_hand_group_reads_a_line_node_with_an_edit_path() -> None:
    def node(path: str, level: str) -> OldNode:
        return OldNode(1, path, None, level, "4", ("4",), "", "", 0, False, False)

    assert is_hand_group(node("2/edit:7", "line"))
    assert not is_hand_group(node("ch1/1.1/B", "line")) and not is_hand_group(node("edit:7", "clause"))


# --- 묶음 시작 ---


def test_start_group_moves_the_line_and_the_rest_of_the_section_and_undo_removes_it(desk: Desk) -> None:
    orders = _line_orders(desk.sop)
    before = _snapshot(desk.sop)
    section = desk.nodes(desk.sop)["2"]
    ko = _ko(desk, section["id"])
    assert desk.save("7.4.1", section["id"]).status_code == 200

    group = _start(desk, desk.sop, ko[3]["id"], "  4 ")

    assert (group["level"], group["parent_id"], group["label"], group["is_section"]) == ("line", section["id"], "4", False)
    assert group["path"] == f"2/edit:{desk.last_edit_id(desk.sop)}"
    after = desk.lines(section["id"])
    # 그 줄부터 섹션 끝까지의 국문 줄만 묶음으로 — 앞 줄 · 영문 줄은 섹션에 남는다
    assert [line["id"] for line in after if line["node_id"] == group["id"]] == [line["id"] for line in ko[3:]]
    assert {line["lang"] for line in after if line["node_id"] == section["id"]} == {"ko", "en"}
    assert [line["starts_group"] for line in after if line["node_id"] == group["id"]][:2] == [True, False]
    assert desk.targets("7.4.1") == [section["id"]] and _line_orders(desk.sop) == orders  # 매핑 · 줄 차례 그대로
    assert desk.save("7.4.2", group["id"]).status_code == 200
    assert desk.step_no("7.4.2") == ["4 (2)"]  # 열쇠가 Excel Step No. 앞 글자

    asked = desk.undo(desk.sop)
    assert (asked["applied"], len(asked["moved_mappings"])) == (False, 1)  # 그 묶음에 보낸 매핑은 줄이 온 섹션으로 — 확인을 받는다
    desk.undo(desk.sop, confirm=True)

    assert _snapshot(desk.sop) == before and desk.targets("7.4.2") == [section["id"]]
    _assert_lines_on_live_nodes(desk.sop)


def test_a_start_inside_a_group_splits_it_and_keys_do_not_repeat_in_a_section(desk: Desk) -> None:
    section = desk.nodes(desk.sop)["2"]["id"]
    ko = _ko(desk, section)
    first = _start(desk, desk.sop, ko[1]["id"], "1")
    second = _start(desk, desk.sop, ko[4]["id"], "2")

    by_node = {line["id"]: line["node_id"] for line in desk.lines(section)}
    assert [by_node[line["id"]] for line in ko] == [section, *[first["id"]] * 3, *[second["id"]] * (len(ko) - 4)]
    taken = desk.post_edit(desk.sop, op="start_group", line_ids=[ko[6]["id"]], key="1")
    empty = desk.post_edit(desk.sop, op="start_group", line_ids=[ko[6]["id"]], key="   ")
    other_lang = next(line for line in desk.lines(section) if line["lang"] == "en")
    lang = desk.post_edit(desk.sop, op="start_group", line_ids=[other_lang["id"]], key="3")
    restart = desk.post_edit(desk.sop, op="start_group", line_ids=[ko[4]["id"]], key="3")

    assert [(r.status_code, r.json()["detail"]["code"]) for r in (taken, empty)] == [
        (422, "group_key_taken"), (422, "group_key_empty"),
    ]
    assert taken.json()["detail"]["key"] == "1"
    assert [(r.json()["detail"]["code"], r.json()["detail"]["reason"]) for r in (lang, restart)] == [
        ("tobe_group_not_allowed", "lang"), ("tobe_group_not_allowed", "first_line"),
    ]


# --- 묶음 닫기 ---


def test_drop_group_hands_lines_and_mappings_to_the_group_before_with_confirm_and_undo_brings_them_back(desk: Desk) -> None:
    section = desk.nodes(desk.sop)["2"]["id"]
    ko = _ko(desk, section)
    first = _start(desk, desk.sop, ko[1]["id"], "1")
    second = _start(desk, desk.sop, ko[4]["id"], "2")
    assert desk.save("7.4.1", second["id"]).status_code == 200
    before = _snapshot(desk.sop)

    asked = desk.edit(desk.sop, op="drop_group", node_id=second["id"])
    assert asked["applied"] is False and [item["to_node_id"] for item in asked["moved_mappings"]] == [first["id"]]
    out = desk.edit(desk.sop, op="drop_group", node_id=second["id"], confirm=True)

    assert second["id"] not in {node["id"] for node in out["document"]["nodes"]}
    assert {line["node_id"] for line in desk.lines(section) if line["id"] in {item["id"] for item in ko[1:]}} == {first["id"]}
    assert desk.targets("7.4.1") == [first["id"]]
    _assert_lines_on_live_nodes(desk.sop)

    desk.undo(desk.sop)

    assert _snapshot(desk.sop) == before and desk.targets("7.4.1") == [second["id"]]
    _assert_lines_on_live_nodes(desk.sop)


def test_dropping_the_first_group_hands_its_lines_to_the_section(desk: Desk) -> None:
    section = desk.nodes(desk.sop)["2"]["id"]
    ko = _ko(desk, section)
    group = _start(desk, desk.sop, ko[2]["id"], "A")

    desk.edit(desk.sop, op="drop_group", node_id=group["id"])

    assert {line["node_id"] for line in desk.lines(section)} == {section}
    refused = desk.post_edit(desk.sop, op="drop_group", node_id=section)
    assert (refused.status_code, refused.json()["detail"]["code"], refused.json()["detail"]["reason"]) == (
        422, "tobe_group_not_allowed", "not_group",
    )


def test_dropping_a_read_wi_group_hands_it_to_the_group_before_at_its_level_not_to_a_nested_one(desk: Desk) -> None:
    nodes = desk.nodes(desk.wi)
    step, group_a, group_b = nodes["ch1/1.1"]["id"], nodes["ch1/1.1/A"]["id"], nodes["ch1/1.1/B"]["id"]
    nested = nodes["ch1/1.1/A/A-1"]["id"]
    before = _snapshot(desk.wi)
    moved = [line["id"] for line in desk.lines(group_b) if line["node_id"] == group_b]
    # B 바로 앞 줄은 A 아래 A-1의 줄이다 — 앞 묶음은 같은 단계의 A(A-1은 받지 않는다)
    assert [line["node_id"] for line in desk.lines(step) if line["lang"] == "ko"].index(group_b) > 0
    assert desk.save("7.4.1", group_b).status_code == 200

    out = desk.edit(desk.wi, op="drop_group", node_id=group_b, confirm=True)

    assert group_b not in {node["id"] for node in out["document"]["nodes"]}
    assert {line["node_id"] for line in desk.lines(step) if line["id"] in moved} == {group_a}
    assert desk.targets("7.4.1") == [group_a] and nested not in {item["to_node_id"] for item in out["moved_mappings"]}
    _assert_lines_on_live_nodes(desk.wi)
    desk.undo(desk.wi, confirm=True)
    assert _snapshot(desk.wi) == before and desk.targets("7.4.1") == [group_b]
    _assert_lines_on_live_nodes(desk.wi)


def test_a_closed_group_never_comes_back_as_a_merged_title_line(desk: Desk) -> None:
    nodes = desk.nodes(desk.wi)
    step, group_b = nodes["ch1/1.1"]["id"], nodes["ch1/1.1/B"]["id"]

    async def _title_group(session: AsyncSession) -> None:  # 옛 업로드는 WI 줄 마디에 행 글을 제목으로 두었다(1차 T2 전)
        await session.execute(update(TobeNode).where(TobeNode.id == group_b).values(title_ko="SYNTHETIC 행 글", title_en="SYNTHETIC row"))
        await session.commit()

    run_in_session(_title_group)
    desk.edit(desk.wi, op="drop_group", node_id=group_b)

    lines = desk.lines(step)
    assert [line for line in lines if line["kind"] == "merged_title"] == []
    assert not any(line["text"] in {"SYNTHETIC 행 글", "SYNTHETIC row"} for line in lines)


def test_start_drop_and_two_undos_keep_every_line_on_a_live_node_and_the_tree_readable(desk: Desk) -> None:
    # 스모크 assign "a To-be line starts a group inside its section …"와 같은 차례 — 쓰기마다 나무 · 줄을 다시 읽는다
    section = desk.nodes(desk.sop)["2"]["id"]
    before = _snapshot(desk.sop)
    pivot = _ko(desk, section)[1]
    group = _start(desk, desk.sop, pivot["id"], "4")
    _assert_lines_on_live_nodes(desk.sop)
    first = next(line for line in desk.lines(section) if line["id"] == pivot["id"])
    assert (first["node_id"], first["starts_group"]) == (group["id"], True)

    desk.edit(desk.sop, op="drop_group", node_id=first["node_id"])
    _assert_lines_on_live_nodes(desk.sop)
    for _ in range(2):
        desk.undo(desk.sop)
        _assert_lines_on_live_nodes(desk.sop)
        desk.tree(desk.sop)
        desk.lines(section)

    assert _snapshot(desk.sop) == before


def test_the_tree_and_lines_read_through_a_fix_committed_between_their_two_queries(
    desk: Desk, monkeypatch: pytest.MonkeyPatch,
) -> None:
    # 마디 질의와 줄 질의는 한 스냅숏이 아니다(sqlite 자동 커밋 · postgres READ COMMITTED) — 스모크가 되돌리기 동안 /tobe를 거듭 읽다 그
    # 사이에 커밋된 묶음 시작 · 되돌리기를 반쯤 보았다(KeyError 500). 마디 질의가 새 묶음을 못 본 읽기를 그대로 흉내 낸다
    section = desk.nodes(desk.sop)["2"]["id"]
    group = _start(desk, desk.sop, _ko(desk, section)[1]["id"], "4")
    original = tobe_module.select_live_nodes
    monkeypatch.setattr(tobe_module, "select_live_nodes", lambda *entities: original(*entities).where(TobeNode.id != group["id"]))

    nodes = {node["id"]: node for node in desk.tree(desk.sop)["nodes"]}
    lines = desk.lines(section)

    assert group["id"] not in nodes and nodes[section]["n_lines"] >= 1
    assert all(line["node_id"] != group["id"] or line["can_start_group"] is False for line in lines)


# --- 다시 읽기 ---


def test_rereading_places_a_hand_group_again_with_its_id_and_mapping(desk: Desk) -> None:
    section = desk.nodes(desk.sop)["2"]["id"]
    ko = _ko(desk, section)
    group = _start(desk, desk.sop, ko[3]["id"], "4")
    assert desk.save("7.4.1", group["id"]).status_code == 200
    held = [line["text"] for line in desk.lines(section) if line["node_id"] == group["id"]]

    out = _reread(desk, desk.sop, apply=True)

    assert out["counts"]["edits_removed"] == 1 and out["counts"]["mappings_moved"] == 0 and out["rows"] == []
    after = desk.nodes(desk.sop)[group["path"]]
    assert (after["id"], after["label"], after["hand_start"]) == (group["id"], "4", True)
    assert [line["text"] for line in desk.lines(section) if line["node_id"] == group["id"]] == held
    assert desk.targets("7.4.1") == [group["id"]] and desk.tree(desk.sop)["last_edit"] is None
    assert _reread(desk, desk.sop, apply=False)["changed"] is False  # 다시 놓은 나무가 곧 읽은 나무다


def test_rereading_reopens_a_dropped_read_group_and_hands_its_mapping_back(desk: Desk) -> None:
    group = desk.nodes(desk.wi)["ch1/1.1/B"]["id"]
    assert desk.save("7.4.1", group).status_code == 200
    desk.edit(desk.wi, op="drop_group", node_id=group, confirm=True)
    assert desk.targets("7.4.1") != [group]

    _reread(desk, desk.wi, apply=True)

    assert desk.nodes(desk.wi)["ch1/1.1/B"]["id"] == group and desk.targets("7.4.1") == [group]  # 합치기와 같다


def test_rereading_puts_a_hand_group_back_in_the_section_its_line_lives_in_after_a_merge_is_undone_by_the_reread(desk: Desk) -> None:
    nodes = desk.nodes(desk.sop)
    section = nodes["2"]["id"]
    group = _start(desk, desk.sop, _ko(desk, section)[3]["id"], "K")
    assert desk.save("7.4.1", group["id"]).status_code == 200
    desk.edit(desk.sop, op="demote", node_id=section, confirm=True)  # 섹션 2를 1에 합치면 묶음 K는 1 아래로 간다
    assert desk.nodes(desk.sop)[group["path"]]["parent_id"] == nodes["1"]["id"]

    _reread(desk, desk.sop, apply=True)  # 다시 읽기는 합치기를 지워 섹션 2를 되살린다

    after = desk.nodes(desk.sop)
    assert (after["2"]["id"], after[group["path"]]["id"], after[group["path"]]["parent_id"]) == (section, group["id"], section)
    assert desk.targets("7.4.1") == [group["id"]]
    _assert_lines_on_live_nodes(desk.sop)


def _old(id_: int, path: str, order: int, *, parent: int | None = None, level: str = "clause", label: str = "") -> OldNode:
    return OldNode(id_, path, parent, level, label or path, (label,) if label else (), "", path, order, level != "line", False)


def _new(path: str, order: int, *, parent: str | None = None) -> NodeDraft:
    return NodeDraft(path, parent, "clause", path, (), "", path, order, True)


def _line(path: str, order: int, block: int, lang: str = "en") -> LineDraft:
    return LineDraft(path, lang, "sentence", f"t{block}", order, block, ())


def test_the_planner_places_a_hand_group_at_its_line_and_splits_a_later_one() -> None:
    old = [_old(1, "1", 0), _old(2, "1/edit:5", 1, parent=1, level="line", label="A"),
           _old(3, "1/edit:6", 2, parent=1, level="line", label="B"), _old(4, "2", 3)]
    old_lines = [OldLine(1, "en", "sentence", "t1", 0, 1, ()), OldLine(2, "en", "sentence", "t2", 1, 2, ()),
                 OldLine(3, "en", "sentence", "t3", 2, 3, ()), OldLine(4, "en", "sentence", "t4", 3, 4, ())]
    draft = TreeDraft("clause", (_new("1", 0), _new("2", 1)),
                      (_line("1", 0, 1), _line("1", 1, 2), _line("1", 2, 3), _line("2", 3, 4)), ())

    plan = plan_reread(old, old_lines, [MappingRef(9, "group", 7, 3, 0)], draft, output_lang="en", old_warnings=(), edits=2)

    assert [(node.path, node.order_index) for node in plan.draft.nodes] == [("1", 0), ("1/edit:5", 1), ("1/edit:6", 2), ("2", 3)]
    assert [line.path for line in plan.draft.lines] == ["1", "1/edit:5", "1/edit:6", "2"]
    assert plan.kept == {"1": 1, "1/edit:5": 2, "1/edit:6": 3, "2": 4} and plan.moves == () and plan.removed_mappings == ()


def test_a_hand_group_follows_its_first_line_into_the_section_the_new_reading_gives_it() -> None:
    old = [_old(1, "1", 0), _old(2, "1/edit:5", 1, parent=1, level="line", label="A"), _old(3, "2", 2)]
    old_lines = [OldLine(1, "en", "sentence", "t1", 0, 1, ()), OldLine(2, "en", "sentence", "t2", 1, 2, ()),
                 OldLine(3, "en", "sentence", "t3", 2, 3, ())]
    # 블록 2의 줄은 새 읽기에서 다음 섹션 2의 첫 줄이다 — 묶음은 그 줄을 따라 섹션 2에서 다시 열린다(id · 매핑 그대로)
    draft = TreeDraft("clause", (_new("1", 0), _new("2", 1)), (_line("1", 0, 1), _line("2", 1, 2), _line("2", 2, 3)), ())

    plan = plan_reread(old, old_lines, [MappingRef(9, "group", 7, 2, 0)], draft, output_lang="en", old_warnings=(), edits=1)

    assert [(node.path, node.parent_path) for node in plan.draft.nodes] == [("1", None), ("2", None), ("1/edit:5", "2")]
    assert plan.kept["1/edit:5"] == 2 and plan.moves == () and plan.removed_node_ids == ()


def test_a_hand_group_that_cannot_reopen_hands_its_mapping_to_the_section_of_its_line_in_the_new_reading() -> None:
    # 옛 나무: 섹션 2를 1에 합쳐 묶음 K(경로 2/edit:5)가 1 아래에 있다. 새 읽기는 2를 되살리고 2에 이미 K 묶음이 있어 다시 열 수 없다 —
    # 매핑은 지금 윗마디(1)가 아니라 그 줄이 든 섹션 2로
    old = [_old(1, "1", 0), OldNode(3, "2", None, "clause", "2", (), "", "2", 1, True, True),
           _old(2, "2/edit:5", 2, parent=1, level="line", label="K")]
    old_lines = [OldLine(1, "en", "sentence", "t1", 0, 1, ()), OldLine(2, "en", "sentence", "t2", 1, 2, ()),
                 OldLine(2, "en", "sentence", "t3", 2, 3, ())]
    draft = TreeDraft("clause", (_new("1", 0), _new("2", 1), NodeDraft("2/K", "2", "line", "K", ("K",), "", "", 2, False)),
                      (_line("1", 0, 1), _line("2", 1, 2), _line("2/K", 2, 3)), ())

    plan = plan_reread(old, old_lines, [MappingRef(9, "group", 7, 2, 0)], draft, output_lang="en", old_warnings=(), edits=2)

    assert "2/edit:5" not in {node.path for node in plan.draft.nodes} and 2 in plan.removed_node_ids
    assert [(move.to_path, move.mode) for move in plan.moves] == [("2", "moved")]


def test_a_hand_group_does_not_reopen_on_a_key_the_new_reading_already_has() -> None:
    old = [_old(1, "1", 0), _old(2, "1/edit:5", 1, parent=1, level="line", label="A"), _old(3, "1/A", 2, parent=1, level="line", label="B")]
    old_lines = [OldLine(1, "en", "sentence", "t1", 0, 1, ()), OldLine(2, "en", "sentence", "t2", 1, 2, ()),
                 OldLine(3, "en", "sentence", "t3", 2, 3, ())]
    draft = TreeDraft("clause", (_new("1", 0), NodeDraft("1/A", "1", "line", "A", ("A",), "", "", 1, False)),
                      (_line("1", 0, 1), _line("1", 1, 2), _line("1/A", 2, 3)), ())

    plan = plan_reread(old, old_lines, [], draft, output_lang="en", old_warnings=(), edits=1)

    assert [node.path for node in plan.draft.nodes] == ["1", "1/A"] and 2 in plan.removed_node_ids
