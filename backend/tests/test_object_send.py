"""표 · 그림 게이트(설계 2026-12-10 table-figure-gate) — 보낼 때 고른 줄의 게이트 판정(순수), 게이트 읽기 · 오브젝트 보내기 · 되돌리기(API)."""

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.sop.paragraph_edit import ObjectPick, build_object_context, read_object_pick
from tests.docx_factory import build_docx
from tests.golden.asis_cases import MEDIA, STEP_NUMBERING, STYLES
from tests.paragraph_edit_helpers import Desk
from tests.sop_helpers import EDITOR, OWNER, add_member
from tests.test_paragraph_objects import (  # noqa: F401 -- api는 usefixtures가 이름으로 부르는 fixture
    FIGURE_RANGE, LINES, OBJECTS, PARAGRAPHS, START, TABLE_RANGE, TABLES, _code, _Line, _Paragraph, _step_table, _Table, api,
)

# --- 게이트 판정 (순수) ---

CONTEXT = build_object_context(LINES, TABLES, PARAGRAPHS)
TABLE_HEAD_PICK = [5, 6, 7, 8, 9]  # 표 머리 고르기 — 문단 1 안의 바깥 표 0 가족 가운데 고를 수 있는 줄(표 안 그림 10은 고르지 않는다)


@pytest.mark.parametrize(
    ("picked", "expected"),
    [
        (TABLE_HEAD_PICK, ObjectPick("table", 5, TABLE_RANGE)),
        ([3, *TABLE_HEAD_PICK], ObjectPick("table", 5, TABLE_RANGE)),  # 표 + 붙은 캡션
        ([6, 7], None),  # 행 · 칸 일부 — 지금처럼 줄로(G-scope)
        ([5, 6, 7, 9], None),  # 안쪽 표 자리 줄을 빼면 표 전체가 아니다
        ([2, *TABLE_HEAD_PICK], None),  # 캡션이 아닌 줄이 섞였다
        ([12], ObjectPick("figure", 12, FIGURE_RANGE)),
        ([12, 14], ObjectPick("figure", 12, FIGURE_RANGE)),
        ([14], None),  # 캡션만
        ([12, 15], None),
        ([12, *TABLE_HEAD_PICK], None),  # 표와 그림을 함께
        ([5, 6, 7, 8, 9, 16], None),  # 두 문단
        ([12, 3], None),  # 다른 오브젝트(표)의 캡션 — 그림 범위 밖
    ],
)
def test_object_pick(picked: list[int], expected: ObjectPick | None) -> None:
    assert read_object_pick(CONTEXT, picked) == expected


def test_object_pick_refusals_are_gates_with_a_reason() -> None:
    lines, tables, paragraphs = _step_table()
    pick = read_object_pick(build_object_context(lines, tables, paragraphs), [2, 3])  # 머리 고르기는 이 문단 조각만 — 행이 단계 문단을 연다
    assert pick == ObjectPick("table", 2, "spans_paragraphs")
    lines, tables, paragraphs = _step_table(frame=True)
    assert read_object_pick(build_object_context(lines, tables, paragraphs), [2, 3]) == ObjectPick("table", 2, "frame_table")
    inside = [_Line(1, 1, "heading", "6 Title"), _Line(2, 2, "caption", "Table 1"), _Line(3, 2, "table", table_index=0),
              _Line(4, 2, "cell", "x", table_index=0, row_index=0, col_index=0)]
    context = build_object_context(inside, {0: _Table(0)}, [_Paragraph(1, "clause"), _Paragraph(2, "table")])
    assert read_object_pick(context, [3, 4]) is None  # 이미 오브젝트 — 알림 없이 줄로


# --- 게이트 읽기 · 보내기 · 되돌리기 (API) ---


def _two_sides(client: TestClient) -> tuple[Desk, int, int]:
    desk = Desk(client)
    asis = desk.upload(build_docx(OBJECTS, styles=STYLES, numbering=STEP_NUMBERING, media=MEDIA), "asis")
    tobe = desk.upload(build_docx(OBJECTS, styles=STYLES, numbering=STEP_NUMBERING, media=MEDIA), "tobe")
    return desk, asis, tobe


def _table_pick(desk: Desk, doc: int) -> list[int]:
    """표 머리 고르기와 같은 줄 — 표 줄 가운데 고를 수 있는 줄(is_content 또는 object.can_pick)."""
    return [
        line["id"] for line in desk.read(doc)["lines"]
        if line["table_index"] is not None and not line["hidden"] and (line["is_content"] or (line["object"] or {}).get("can_pick"))
    ]


def _figure(desk: Desk, doc: int) -> int:
    return next(line["id"] for line in desk.read(doc)["lines"] if line["kind"] == "figure" and line["table_index"] is None)


def _gate(desk: Desk, asis: list[int], tobe: list[int]) -> Any:  # noqa: ANN401 -- httpx 응답
    body = {"asis_line_ids": asis, "tobe_line_ids": tobe}
    return desk.client.post(f"/api/bundles/{desk.bundle_id}/object-gate", json=body, headers=OWNER)


def _send(desk: Desk, objects: list[dict[str, Any]], ops: list[dict[str, Any]], revision: int | None = None) -> Any:  # noqa: ANN401
    body = {"revision": desk.revision if revision is None else revision, "objects": objects, "ops": ops}
    return desk.client.post(f"/api/bundles/{desk.bundle_id}/object-sends", json=body, headers=OWNER)


def _undo(desk: Desk) -> Any:  # noqa: ANN401 -- httpx 응답
    return desk.client.post(f"/api/bundles/{desk.bundle_id}/object-sends/undo", json={"revision": desk.revision}, headers=OWNER)


def _object_id(desk: Desk, doc: int) -> int:
    return next(item["id"] for item in desk.read(doc)["paragraphs"] if item["label_kind"] in ("table", "figure"))


@pytest.mark.usefixtures("api")
def test_gate_reads_both_sides(client: TestClient) -> None:
    desk, asis, tobe = _two_sides(client)

    response = _gate(desk, _table_pick(desk, asis), [_figure(desk, tobe), desk.line("Figure 2", tobe)])

    assert response.status_code == 200, response.text
    gates = response.json()
    assert {key: gates["asis"][key] for key in ("state", "kind", "name", "recent", "n_lines", "n_captions", "host_label")} == {
        "state": "object", "kind": "table", "name": "Table 1", "recent": [], "n_lines": 6, "n_captions": 1, "host_label": "6.1",
    }
    assert (gates["tobe"]["state"], gates["tobe"]["kind"], gates["tobe"]["name"]) == ("object", "figure", "Figure 2")
    assert _gate(desk, _table_pick(desk, asis)[1:3], []).json() == {"asis": None, "tobe": None}  # 행 일부
    assert _gate(desk, [desk.line("Intro", asis)], []).json()["asis"] is None
    assert _gate(desk, [], [_figure(desk, asis)]).status_code == 404  # As-is 줄을 To-be 쪽으로
    assert _gate(desk, [10_000_000], []).status_code == 404


@pytest.mark.usefixtures("api")
def test_gate_refused_table_carries_the_reason(client: TestClient) -> None:
    from tests.golden.asis_cases import h, table

    body = table(["Item", "Value"], ["A", "1"]) + h("6. Procedure") + h("6.1 Setup", 2)  # 첫 문단이 표뿐 — 올릴 수 없다
    desk = Desk(client)
    asis = desk.upload(build_docx(body, styles=STYLES, numbering=STEP_NUMBERING, media=MEDIA))
    gate = _gate(desk, _table_pick(desk, asis), []).json()["asis"]
    assert gate is not None and gate["state"] == "refused" and gate["refusal"] is not None
    assert gate["name"] == "" and gate["refusal"] == next(
        line["object"]["refusal"] for line in desk.read(asis)["lines"] if line["kind"] == "table"
    )  # 메뉴(line.object)와 같은 판정


@pytest.mark.usefixtures("api")
def test_send_makes_the_object_and_maps_it_in_one_undo(client: TestClient) -> None:
    desk, asis, tobe = _two_sides(client)
    before = (desk.stored_lines(asis), desk.stored_lines(tobe))
    picked = _table_pick(desk, asis)
    target = desk.paragraph("6.2", tobe)["id"]

    response = _send(
        desk, [{"side": "asis", "line_ids": picked, "name": " Table 1 "}],
        [{"op": "set", "sources": [{"kind": "line", "id": line_id} for line_id in picked], "targets": [{"kind": "paragraph", "id": target}]}],
    )

    assert response.status_code == 200, response.text
    made = response.json()["objects"]
    obj = _object_id(desk, asis)
    assert made == [{"side": "asis", "document_id": asis, "paragraph_id": obj}]
    assert response.json()["revision"] == desk.revision
    assert desk.targets() == [("paragraph", obj, "paragraph", target, None)]  # 줄 출발 → 오브젝트 문단 하나
    assert [(item["label_kind"], item["name"]) for item in desk.read(asis)["paragraphs"]][2] == ("table", "Table 1")

    assert _undo(desk).status_code == 200
    assert desk.targets() == [] and (desk.stored_lines(asis), desk.stored_lines(tobe)) == before
    assert desk.outline(asis) == START
    assert _undo(desk).status_code == 409  # 되돌릴 것이 없다


@pytest.mark.usefixtures("api")
def test_send_tells_how_many_added_rows_it_removed(client: TestClient) -> None:
    desk, asis, tobe = _two_sides(client)
    picked, target = _table_pick(desk, asis), desk.paragraph("6.2", tobe)["id"]
    marked = desk.client.post(
        f"/api/bundles/{desk.bundle_id}/mappings/save", headers=OWNER,
        json={"revision": desk.revision, "ops": [{"op": "mark", "mark": "added", "paragraph_ids": [target]}]},
    )
    assert marked.status_code == 200, marked.text

    sent = _send(
        desk, [{"side": "asis", "line_ids": picked, "name": "Table 1"}],
        [{"op": "set", "sources": [{"kind": "line", "id": line_id} for line_id in picked], "targets": [{"kind": "paragraph", "id": target}]}],
    )

    assert sent.status_code == 200, sent.text
    assert sent.json()["marks_removed"] == 1
    assert _undo(desk).json()["marks_removed"] == 0


@pytest.mark.usefixtures("api")
def test_send_both_sides_and_targets_become_the_object(client: TestClient) -> None:
    desk, asis, tobe = _two_sides(client)
    picked = _table_pick(desk, asis)
    figure = [_figure(desk, tobe), desk.line("Figure 2", tobe)]

    response = _send(
        desk,
        [{"side": "asis", "line_ids": picked, "name": "Table 1"}, {"side": "tobe", "line_ids": figure, "name": "Figure 2"}],
        [{"op": "add", "sources": [{"kind": "line", "id": line_id} for line_id in picked], "targets": [{"kind": "line", "id": line_id} for line_id in figure]}],
    )

    assert response.status_code == 200, response.text
    assert desk.targets() == [("paragraph", _object_id(desk, asis), "paragraph", _object_id(desk, tobe), None)]
    assert _undo(desk).status_code == 200
    assert desk.targets() == [] and desk.outline(asis) == START and desk.outline(tobe) == START


@pytest.mark.usefixtures("api")
def test_send_set_drops_line_rows_inside_the_object(client: TestClient) -> None:
    desk, asis, tobe = _two_sides(client)
    picked = _table_pick(desk, asis)
    cell = next(line["id"] for line in desk.read(asis)["lines"] if line["id"] in picked and line["is_content"])
    first = desk.paragraph("6.1", tobe)["id"]
    second = desk.paragraph("6.2", tobe)["id"]
    desk.save_mapping("line", cell, {"kind": "paragraph", "id": first})  # 표 칸 줄 하나를 전에 따로 보냈다

    response = _send(
        desk, [{"side": "asis", "line_ids": picked, "name": "Table 1"}],
        [{"op": "set", "sources": [{"kind": "line", "id": line_id} for line_id in picked], "targets": [{"kind": "paragraph", "id": second}]}],
    )

    assert response.status_code == 200, response.text
    assert desk.targets() == [("paragraph", _object_id(desk, asis), "paragraph", second, None)]  # 그 줄 행도 같은 저장에서 지웠다
    assert _undo(desk).status_code == 200  # 되돌리기 한 번이 줄 행까지 되살린다
    assert desk.targets() == [("line", cell, "paragraph", first, None)] and desk.outline(asis) == START


@pytest.mark.usefixtures("api")
def test_send_to_deleted_and_recent_names(client: TestClient) -> None:
    desk, asis, tobe = _two_sides(client)
    picked = _table_pick(desk, asis)
    ops = [{"op": "set", "sources": [{"kind": "line", "id": line_id} for line_id in picked], "targets": [{"kind": "deleted"}]}]

    assert _send(desk, [{"side": "asis", "line_ids": picked, "name": "Table 9"}], ops).status_code == 200

    assert desk.targets() == [("paragraph", _object_id(desk, asis), "deleted", None, None)]
    gate = _gate(desk, [], _table_pick(desk, tobe)).json()["tobe"]
    assert (gate["name"], gate["recent"]) == ("Table 1", ["Table 9"])  # 같은 종류 최근 이름(두 쪽), 미리 채운 이름은 빼고
    assert _gate(desk, [], [_figure(desk, tobe)]).json()["tobe"]["recent"] == []  # 그림은 다른 종류


@pytest.mark.usefixtures("api")
def test_send_refusals_change_nothing(client: TestClient) -> None:
    desk, asis, tobe = _two_sides(client)
    revision = desk.revision
    intro = desk.line("Intro", asis)
    target = [{"kind": "paragraph", "id": desk.paragraph("6.2", tobe)["id"]}]
    ops = [{"op": "set", "sources": [{"kind": "line", "id": intro}], "targets": target}]

    assert _code(_send(desk, [{"side": "asis", "line_ids": [intro], "name": "X"}], ops)) == (422, "object_not_allowed", "not_object_pick")
    picked = _table_pick(desk, asis)
    table_ops = [{"op": "set", "sources": [{"kind": "line", "id": line_id} for line_id in picked], "targets": target}]
    assert _send(desk, [{"side": "asis", "line_ids": picked, "name": " "}], table_ops).status_code == 422  # 빈 이름
    assert _send(desk, [{"side": "asis", "line_ids": picked, "name": "T"}], table_ops, revision=revision - 1).status_code == 409
    bad_target = [{"op": "set", "sources": [{"kind": "line", "id": line_id} for line_id in picked], "targets": [{"kind": "paragraph", "id": 10_000_000}]}]
    assert _send(desk, [{"side": "asis", "line_ids": picked, "name": "T"}], bad_target).status_code == 422  # 저장 단계 거절 — 만든 오브젝트도 물린다
    assert desk.revision == revision and desk.outline(asis) == START and desk.targets() == []


@pytest.mark.usefixtures("api")
def test_undo_refuses_after_a_later_edit(client: TestClient) -> None:
    desk, asis, tobe = _two_sides(client)
    picked = _table_pick(desk, asis)
    ops = [{"op": "set", "sources": [{"kind": "line", "id": line_id} for line_id in picked], "targets": [{"kind": "deleted"}]}]
    assert _send(desk, [{"side": "asis", "line_ids": picked, "name": "Table 1"}], ops).status_code == 200
    desk.edit("hide", [desk.line("Tail", asis)], doc=asis)
    mapped = desk.targets()

    assert _code(_undo(desk)) == (409, "undo_conflict", "later_edits")

    assert desk.targets() == mapped
    assert desk.undo(doc=asis).status_code == 200  # 숨기기를 먼저 되돌리면
    assert _undo(desk).status_code == 200
    assert desk.outline(asis) == START and desk.targets() == []


@pytest.mark.usefixtures("api")
def test_mapping_undo_refuses_the_save_inside_a_gate_send(client: TestClient) -> None:
    # 검토 F5 — 다시 들어온 화면(차례 기억 없음)의 Ctrl+Z는 매핑 되돌리기다. 게이트 안 저장만 되돌리면 오브젝트만 남으니 거절하고, 화면이 게이트 되돌리기로 넘긴다
    desk, asis, _tobe = _two_sides(client)
    picked = _table_pick(desk, asis)
    ops = [{"op": "set", "sources": [{"kind": "line", "id": line_id} for line_id in picked], "targets": [{"kind": "deleted"}]}]
    assert _send(desk, [{"side": "asis", "line_ids": picked, "name": "Table 1"}], ops).status_code == 200
    mapped = desk.targets()

    refused = desk.client.post(f"/api/bundles/{desk.bundle_id}/mappings/undo", json={"revision": desk.revision}, headers=OWNER)

    assert _code(refused) == (409, "undo_conflict", "object_send")
    assert desk.targets() == mapped
    assert _undo(desk).status_code == 200  # 게이트 되돌리기는 그 저장까지 함께
    assert desk.outline(asis) == START and desk.targets() == []


@pytest.mark.usefixtures("api")
def test_undo_names_another_editor(client: TestClient) -> None:
    desk, asis, _tobe = _two_sides(client)
    add_member(client, desk.bundle_id, "qa.lead")
    picked = _table_pick(desk, asis)
    ops = [{"op": "set", "sources": [{"kind": "line", "id": line_id} for line_id in picked], "targets": [{"kind": "deleted"}]}]
    assert _send(desk, [{"side": "asis", "line_ids": picked, "name": "Table 1"}], ops).status_code == 200
    assert desk.post("hide", [desk.line("Tail", asis)], doc=asis, headers=EDITOR).status_code == 200

    assert _code(_undo(desk)) == (409, "undo_conflict", "other_editor")  # 내가 뒤에 고친 것이 아니다
