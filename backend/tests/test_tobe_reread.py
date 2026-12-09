"""To-be 다시 읽기(1차 B4) — 저장된 추출 되살리기가 원본 읽기와 같은 나무를 내는지, 미리 보기는 쓰지 않는지, 같은 경로 마디 id ·
매핑을 지키는지, 사라진 마디의 매핑을 첫 줄이 간 섹션으로 옮기고(합치기 · 지우기), 구조 고침을 지우고 숨긴 마디를 되살리는지, revision ·
기록 · Target removed · 추천 색인 해시 · 매핑 되돌리기, 거절(As-is · 옛 추출 · 판 어긋남). 합성 To-be(scripts.synthetic_tobe)로."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import insert, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import recommend
from app.sop.extract import worker
from app.sop.models import BundleEvent, Document, Extraction, TobeEdit, TobeLine, TobeNode
from app.sop.tobe_reread import load_extract_result
from app.sop.tobe_reread_rules import OldLine, OldNode, plan_reread
from app.sop.tobe_tree import LineDraft, NodeDraft, TreeDraft, build_tobe_tree
from app.sop.ingest import build_limits
from scripts.synthetic_tobe import build_tobe_sop, build_tobe_wi
from scripts.synthetic_worst_tobe import build_worst_tobe_documents
from tests.access_helpers import run_in_session
from tests.sop_helpers import OWNER
from tests.test_tobe_edit_api import Desk, _upload
from tests.test_tobe_edit_api import (  # noqa: F401 -- pytest가 이 모듈의 이름으로 픽스처를 찾는다(권한 · 인라인 추출 · 색인 캐시)
    fresh_cache,
    inline_extract,
    permissions,
)


@pytest.fixture
def desk(client: TestClient) -> Desk:
    return Desk(client)


def _reread(desk: Desk, document_id: int, *, apply: bool, revision: int | None = None):  # noqa: ANN202 -- httpx 응답
    body = {"revision": desk.revision if revision is None else revision, "apply": apply}
    return desk.client.post(f"/api/documents/{document_id}/tobe-reread", json=body, headers=OWNER)


def _ok(desk: Desk, document_id: int, *, apply: bool) -> dict:
    response = _reread(desk, document_id, apply=apply)
    assert response.status_code == 200, response.text
    return response.json()


def _reread_events(bundle_id: int) -> list[dict]:
    async def _load(session: AsyncSession) -> list[dict]:
        return list(await session.scalars(
            select(BundleEvent.payload).where(BundleEvent.bundle_id == bundle_id, BundleEvent.kind == "document.tobe_reread")
            .order_by(BundleEvent.id)
        ))

    return run_in_session(_load)


def _run(work):  # noqa: ANN001, ANN202 -- 시험 안에서 세션 하나로 고쳐 쓰는 작은 돕개
    async def _go(session: AsyncSession) -> object:
        out = await work(session)
        await session.commit()
        return out

    return run_in_session(_go)


def _add_fake_node(document_id: int, path: str, *, copy_line_from: int | None = None) -> int:
    """옛 규칙이 지은 마디를 흉내 낸다 — 새 나무에 없는 경로. copy_line_from이면 그 마디 첫 줄의 (block_seq, lang)을 가진 줄 하나를 단다."""

    async def _go(session: AsyncSession) -> int:
        order = await session.scalar(select(TobeNode.order_index).where(TobeNode.document_id == document_id)
                                     .order_by(TobeNode.order_index.desc()).limit(1))
        node_id = await session.scalar(insert(TobeNode).returning(TobeNode.id), {
            "document_id": document_id, "path": path, "level": "clause", "label": path, "number_parts": [9, 9],
            "title_ko": "옛 제목", "title_en": "Old title", "order_index": (order or 0) + 1, "is_section": True,
        })
        if copy_line_from is not None:
            line = (await session.execute(
                select(TobeLine.lang, TobeLine.block_seq).where(TobeLine.node_id == copy_line_from).order_by(TobeLine.order_index).limit(1)
            )).one()
            await session.execute(insert(TobeLine), {
                "node_id": node_id, "lang": line.lang, "kind": "sentence", "text": "copy", "order_index": 99_999,
                "block_seq": line.block_seq, "icon_tokens": [],
            })
        return node_id

    return _run(_go)


# --- 저장된 추출 ---


@pytest.mark.parametrize("case", ["sop", "wi", "worst"])
def test_the_stored_extraction_builds_the_same_tree_as_the_original(client: TestClient, desk: Desk, case: str) -> None:
    if case == "worst":
        files = [
            (_upload(client, desk.bundle_id, data, name, "tobe"), data) for name, data in build_worst_tobe_documents()
        ]
    else:
        files = [(desk.sop, build_tobe_sop())] if case == "sop" else [(desk.wi, build_tobe_wi())]
    for document_id, data in files:
        original = worker.run_extraction(data, "docx", build_limits()).result
        assert original is not None

        async def _load(session: AsyncSession, document_id: int = document_id) -> tuple:
            layout = await session.scalar(select(Document.lang_layout).where(Document.id == document_id))
            return (*await load_extract_result(session, document_id), layout)

        stored, version, layout = run_in_session(_load)

        assert version == "12"
        assert build_tobe_tree(stored, layout) == build_tobe_tree(original, layout)


# --- 미리 보기 · 바뀐 것 없음 ---


def test_a_fresh_upload_has_nothing_to_change_and_writes_nothing(desk: Desk) -> None:
    revision = desk.revision

    preview = _ok(desk, desk.sop, apply=False)
    applied = _ok(desk, desk.sop, apply=True)

    for out in (preview, applied):
        assert (out["changed"], out["applied"], out["rows"], out["more_rows"], out["document"]) == (False, False, [], 0, None)
    assert applied["counts"]["sections_before"] == applied["counts"]["sections_after"] > 0
    assert desk.revision == revision and _reread_events(desk.bundle_id) == []


def test_preview_shows_the_change_and_writes_nothing(desk: Desk) -> None:
    nodes = desk.nodes(desk.sop)
    fake = _add_fake_node(desk.sop, "9.9")
    assert desk.save("7.4.1", fake).status_code == 200
    revision = desk.revision

    out = _ok(desk, desk.sop, apply=False)

    assert out["changed"] is True and out["applied"] is False and out["document"] is None
    assert out["rows"] == [{
        "change": "removed",
        "before": {"path": "9.9", "label": "9.9", "title": "옛 제목", "mappings": 1, "moved_out": 0},  # 묶음 출력 언어 ko
        "after": None,
    }]
    assert out["counts"] == {
        "sections_before": sum(node["is_section"] for node in nodes.values()) + 1, "sections_after": out["counts"]["sections_after"],
        "mappings_kept": 0, "mappings_moved": 0, "mappings_merged": 0, "mappings_removed": 1, "edits_removed": 0,
    }
    assert desk.revision == revision and desk.targets("7.4.1") == [fake]


# --- 쓰기 ---


def test_rereading_keeps_node_ids_and_mappings_on_the_same_path(desk: Desk) -> None:
    nodes = desk.nodes(desk.sop)
    keep = nodes["6.1"]["id"]
    assert desk.save("7.4.2", keep).status_code == 200

    async def _stale_title(session: AsyncSession) -> None:  # 옛 규칙의 제목을 흉내 낸다
        await session.execute(update(TobeNode).where(TobeNode.id == keep).values(title_ko="낡은 제목"))

    _run(_stale_title)
    revision = desk.revision

    out = _ok(desk, desk.sop, apply=True)

    assert out["applied"] is True and out["bundle_revision"] == revision + 1 == desk.revision
    assert [(row["change"], row["before"]["title"], row["after"]["title"]) for row in out["rows"]] == [
        ("changed", "낡은 제목", nodes["6.1"]["title"])
    ]
    assert out["counts"]["mappings_kept"] == 1 and out["document"]["id"] == desk.sop
    after = desk.nodes(desk.sop)
    assert after["6.1"]["id"] == keep and after["6.1"]["title"] == nodes["6.1"]["title"]
    assert {path: node["id"] for path, node in after.items()} == {path: node["id"] for path, node in nodes.items()}
    assert desk.targets("7.4.2") == [keep]
    assert _ok(desk, desk.sop, apply=False)["changed"] is False  # 다시 읽은 뒤에는 바뀔 것이 없다


def test_a_gone_node_hands_its_mappings_to_the_section_of_its_first_line(desk: Desk) -> None:
    nodes = desk.nodes(desk.sop)
    home = nodes["6.1"]["id"]
    fake = _add_fake_node(desk.sop, "9.9", copy_line_from=home)
    assert desk.save("7.4.1", fake).status_code == 200  # 옮김
    assert desk.save("7.4.2", fake, home).status_code == 200  # home에 이미 있다 — 합침

    out = _ok(desk, desk.sop, apply=True)

    counts = out["counts"]
    assert (counts["mappings_moved"], counts["mappings_merged"], counts["mappings_removed"]) == (1, 1, 0)
    gone = next(row for row in out["rows"] if row["change"] == "removed")
    assert gone["before"] == {"path": "9.9", "label": "9.9", "title": "옛 제목", "mappings": 2, "moved_out": 2}
    assert desk.targets("7.4.1") == [home] and desk.targets("7.4.2") == [home]
    assert "9.9" not in desk.nodes(desk.sop)
    [event] = _reread_events(desk.bundle_id)
    assert sorted((item["source_id"], item["mode"], item["to_node_id"]) for item in event["moved"]) == sorted([
        (desk.groups["7.4.1"], "moved", home), (desk.groups["7.4.2"], "same", home),
    ])
    assert "removed_sources" not in event and event["removed"] == 0


def test_a_mapping_with_nowhere_to_go_is_removed_and_marks_target_removed(desk: Desk) -> None:
    fake = _add_fake_node(desk.sop, "9.9")  # 줄이 없다 — 옮길 곳이 없다
    assert desk.save("7.4.1", fake).status_code == 200

    out = _ok(desk, desk.sop, apply=True)

    assert out["counts"]["mappings_removed"] == 1 and desk.targets("7.4.1") == []
    [event] = _reread_events(desk.bundle_id)
    assert event["removed_sources"] == [["group", desk.groups["7.4.1"]]] and event["document_name"]
    groups = desk.client.get(f"/api/bundles/{desk.bundle_id}/mappings", headers=OWNER).json()["groups"]
    removed = next(group["target_removed"] for group in groups if group["id"] == desk.groups["7.4.1"])
    assert removed is not None and removed["document_name"] == event["document_name"]


def test_rereading_drops_structure_edits_and_brings_merged_nodes_back(desk: Desk) -> None:
    nodes = desk.nodes(desk.sop)
    first, second = nodes["6.1"]["id"], nodes["6.2"]["id"]
    pivots = [line for line in desk.lines(nodes["2"]["id"]) if line["text"].startswith("Out of Scope")]
    promoted = desk.edit(desk.sop, op="promote", line_ids=[line["id"] for line in pivots], label="2.9")
    new_id = next(node["id"] for node in promoted["document"]["nodes"] if node["path"].startswith("edit:"))
    assert desk.save("7.4.1", new_id).status_code == 200
    desk.edit(desk.sop, op="demote", node_id=second, confirm=True)

    preview = _ok(desk, desk.sop, apply=False)
    out = _ok(desk, desk.sop, apply=True)

    assert preview["counts"] == out["counts"] and preview["rows"] == out["rows"]
    assert out["counts"]["edits_removed"] == 2 and out["counts"]["mappings_moved"] == 1
    assert {row["change"] for row in out["rows"]} == {"added", "removed"}  # 6.2가 다시 보이고 새 섹션은 사라진다
    after = desk.nodes(desk.sop)
    assert after["6.2"]["id"] == second and after["6.1"]["id"] == first
    assert not any(path.startswith("edit:") for path in after)
    assert desk.targets("7.4.1") == [nodes["2"]["id"]]  # 머리 줄이 돌아간 원래 섹션으로
    assert desk.tree(desk.sop)["last_edit"] is None

    async def _edits(session: AsyncSession) -> int:
        return len(list(await session.scalars(select(TobeEdit.id).where(TobeEdit.document_id == desk.sop))))

    assert run_in_session(_edits) == 0


def test_rereading_hands_a_demoted_sections_mapping_back_to_it(desk: Desk) -> None:
    nodes = desk.nodes(desk.sop)
    first, second = nodes["6.1"]["id"], nodes["6.2"]["id"]
    assert desk.save("7.4.2", second).status_code == 200
    desk.edit(desk.sop, op="demote", node_id=second, confirm=True)
    assert desk.targets("7.4.2") == [first]  # 합치기가 앞 섹션으로 옮겼다

    out = _ok(desk, desk.sop, apply=True)

    assert desk.targets("7.4.2") == [second]  # 6.2가 되살아나니 매핑도 제자리로 — 되돌리기와 같은 뜻
    assert out["counts"]["mappings_moved"] == 1 and out["counts"]["mappings_removed"] == 0
    back = next(row for row in out["rows"] if row["after"] and row["after"]["path"] == "6.2")
    assert back["after"]["moved_in"] == 1 and back["after"]["mappings"] == 1


def test_rereading_hands_a_section_merged_into_its_parent_its_mapping_back(desk: Desk) -> None:
    nodes = desk.nodes(desk.sop)
    six, first = nodes["6"]["id"], nodes["6.1"]["id"]
    assert desk.save("7.4.2", first).status_code == 200
    desk.edit(desk.sop, op="demote", node_id=first, confirm=True)  # 첫 아랫조항 → 윗섹션 6
    assert desk.targets("7.4.2") == [six]

    _ok(desk, desk.sop, apply=True)

    assert desk.targets("7.4.2") == [first] and "6.1" in desk.nodes(desk.sop)


def test_the_recommend_hash_changes_after_a_reread(desk: Desk) -> None:
    async def _hash(session: AsyncSession) -> str:
        return (await recommend._read_tobe_hash(session, desk.bundle_id))[0]

    _add_fake_node(desk.sop, "9.9")
    before = run_in_session(_hash)

    _ok(desk, desk.sop, apply=True)

    assert run_in_session(_hash) != before


def test_undoing_a_mapping_save_after_its_node_went_away_conflicts(desk: Desk) -> None:
    fake = _add_fake_node(desk.sop, "9.9", copy_line_from=desk.nodes(desk.sop)["6.1"]["id"])
    assert desk.save("7.4.1", fake).status_code == 200
    _ok(desk, desk.sop, apply=True)

    undo = desk.client.post(f"/api/bundles/{desk.bundle_id}/mappings/undo", json={"revision": desk.revision}, headers=OWNER)

    assert (undo.status_code, undo.json()["detail"]["code"]) == (409, "undo_conflict")


# --- 거절 ---


def test_rereading_refuses_asis_old_extractions_and_stale_revisions(desk: Desk) -> None:
    asis_id = desk.client.get(f"/api/bundles/{desk.bundle_id}/asis", headers=OWNER).json()["documents"][0]["id"]
    refused = _reread(desk, asis_id, apply=False)
    assert (refused.status_code, refused.json()["detail"]["code"]) == (409, "document_not_tobe")

    stale = _reread(desk, desk.sop, apply=True, revision=desk.revision - 1)
    assert (stale.status_code, stale.json()["detail"]["code"]) == (409, "revision_conflict")

    async def _old(session: AsyncSession) -> None:
        await session.execute(update(Extraction).where(Extraction.document_id == desk.wi).values(extractor_version="10"))

    _run(_old)
    old = _reread(desk, desk.wi, apply=False)
    assert (old.status_code, old.json()["detail"]["code"]) == (409, "reread_old_extraction")


# --- 계획(순수) ---


def _node(id_: int, path: str, order: int, *, parent: int | None = None) -> OldNode:
    return OldNode(id_, path, parent, "clause", path, (), "", path, order, True, False)


def _draft(*paths: str, lines: tuple[LineDraft, ...] = ()) -> TreeDraft:
    nodes = tuple(NodeDraft(path, None, "clause", path, (), "", path, order, True) for order, path in enumerate(paths))
    return TreeDraft("clause", nodes, lines, ())


def test_gone_rows_sit_after_the_node_before_them() -> None:
    old = [_node(1, "1", 0), _node(2, "1.1", 1), _node(3, "2", 2)]
    draft = _draft("1", "1.5", "2")

    plan = plan_reread(old, [], [], draft, output_lang="en", old_warnings=(), edits=0)

    assert [(row.change, (row.before or row.after).path) for row in plan.rows] == [  # type: ignore[union-attr]
        ("removed", "1.1"), ("added", "1.5"),
    ]
    assert plan.kept == {"1": 1, "2": 3} and plan.removed_node_ids == (2,)


def test_a_line_from_the_same_block_finds_its_new_section_by_rank() -> None:
    old = [_node(1, "1", 0), _node(2, "old", 1)]
    lines = [OldLine(1, "en", "sentence", "a", 0, 7, ()), OldLine(2, "en", "sentence", "b", 1, 7, ())]
    draft = _draft("1", "2", lines=(
        LineDraft("1", "en", "sentence", "a", 0, 7, ()), LineDraft("2", "en", "sentence", "b", 1, 7, ()),
    ))
    from app.sop.tobe_reread_rules import MappingRef

    plan = plan_reread(old, lines, [MappingRef(5, "group", 9, 2, 0)], draft, output_lang="en", old_warnings=(), edits=0)

    assert [(move.to_path, move.mode) for move in plan.moves] == [("2", "moved")]


def test_a_line_read_in_another_language_still_finds_its_new_section() -> None:
    old = [_node(1, "1", 0), _node(2, "old", 1)]
    lines = [OldLine(1, "en", "sentence", "a", 0, 7, ()), OldLine(2, "ko", "sentence", "b", 1, 8, ())]
    draft = _draft("1", "2", lines=(
        LineDraft("1", "en", "sentence", "a", 0, 7, ()), LineDraft("2", "en", "sentence", "b", 1, 8, ()),
    ))
    from app.sop.tobe_reread_rules import MappingRef

    plan = plan_reread(old, lines, [MappingRef(5, "group", 9, 2, 0)], draft, output_lang="en", old_warnings=(), edits=0)

    assert [(move.to_path, move.mode) for move in plan.moves] == [("2", "moved")] and plan.removed_mappings == ()


def test_a_gone_node_without_its_own_lines_follows_its_first_child_line() -> None:
    old = [_node(1, "1", 0), _node(2, "A", 1), _node(3, "A/1", 2, parent=2)]
    lines = [OldLine(3, "en", "sentence", "b", 0, 8, ())]
    draft = _draft("1", "B", lines=(LineDraft("B", "en", "sentence", "b", 0, 8, ()),))
    from app.sop.tobe_reread_rules import MappingRef

    plan = plan_reread(old, lines, [MappingRef(5, "group", 9, 2, 0)], draft, output_lang="en", old_warnings=(), edits=0)

    assert [(move.to_path, move.mode) for move in plan.moves] == [("B", "moved")]
