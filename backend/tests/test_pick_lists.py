"""Pick list — 저장하며 쓴 글은 후보로만 모이고 관리자가 올려야 모두의 목록에 든다. 칸마다 따로, AI 글 · 비교 글은 모으지 않는다."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.models import Mapping
from app.sop.pick_lists import detect_written_lang
from tests.access_helpers import run_in_session
from tests.sop_helpers import ADMIN, OWNER
from tests.test_mappings_api import Desk, inline_extract, permissions  # noqa: F401 -- autouse 준비를 함께 쓴다


@pytest.fixture
def desk(client: TestClient) -> Desk:
    desk = Desk(client)
    desk.save({"op": "set", "sources": [desk.source("7.4.1")], "targets": [desk.target("Chapter 1/1.1")], "origin": "human"})
    return desk


def _edit(desk: Desk, **fields: object) -> None:
    card = next(item for item in desk.read()["paragraphs"] if item["id"] == desk.paragraphs["7.4.1"])["cards"][0]
    desk.save({"op": "edit_row", "mapping_id": card["id"], **fields})


def _lists(client: TestClient) -> dict[str, list[str]]:
    body = client.get("/api/pick-lists", headers=OWNER).json()
    return {field: [pick["text"] for pick in picks] for field, picks in body.items()}


def _admin(client: TestClient) -> list[dict]:
    return client.get("/api/admin/pick-lists", headers=ADMIN).json()["items"]


def test_written_texts_wait_as_candidates_until_an_admin_lists_them(desk: Desk, client: TestClient) -> None:
    _edit(desk, justification_extra="Moved to the WI.", change_summary={"source": "manual", "text": "Nozzle check is moved."})

    assert _lists(client) == {"justification": [], "change_summary": []}
    found = {item["field"]: item for item in _admin(client)}
    assert {field: (item["text"], item["listed"]) for field, item in found.items()} == {
        "justification": ("Moved to the WI.", False), "change_summary": ("Nozzle check is moved.", False),
    }
    client.patch(f"/api/admin/pick-lists/{found['change_summary']['id']}", json={"listed": True}, headers=ADMIN).raise_for_status()
    assert _lists(client) == {"justification": [], "change_summary": ["Nozzle check is moved."]}


def test_ai_and_compare_texts_are_not_gathered(desk: Desk, client: TestClient) -> None:
    _edit(desk, justification_extra="From AI.", justification_from="ai", change_summary={"source": "ai", "text": "AI text", "style": "brief", "lang": "en"})
    _edit(desk, change_summary={"source": "compare"})

    assert _admin(client) == []


def test_a_compare_text_fixed_by_hand_is_not_gathered_either(desk: Desk, client: TestClient) -> None:
    """화면은 고친 글을 manual로 보내지만 앞 글이 비교에서 왔으면 원문이 남아 있을 수 있다 — 다른 묶음에도 보이는 후보로 올리지 않는다."""
    _edit(desk, change_summary={"source": "compare"})
    _edit(desk, change_summary={"source": "manual", "text": "Compare text, one word fixed."})
    _edit(desk, change_summary={"source": "manual", "text": "Fixed once more."})

    assert _admin(client) == []


def test_an_admin_adds_a_text_and_a_waiting_one_is_listed_instead_of_refused(desk: Desk, client: TestClient) -> None:
    _edit(desk, justification_extra="Moved to the WI.")
    body = {"field": "justification", "text": "Moved to the WI.", "lang": "en"}

    added = client.post("/api/admin/pick-lists", json=body, headers=ADMIN)
    again = client.post("/api/admin/pick-lists", json=body, headers=ADMIN)

    assert added.status_code == 201 and added.json()["listed"] is True and len(_admin(client)) == 1
    assert again.status_code == 409 and again.json()["detail"]["code"] == "phrase_exists"


def test_only_reference_managers_reach_the_admin_list(desk: Desk, client: TestClient) -> None:
    assert client.get("/api/admin/pick-lists", headers=OWNER).status_code == 403
    assert client.post("/api/admin/pick-lists", json={"field": "justification", "text": "x", "lang": "en"}, headers=OWNER).status_code == 403


@pytest.mark.parametrize(("text", "expected"), [
    ("Term changed to '저울 점검' (합성 용어).", "en"),
    ("'Balance check' 용어로 바꿈.", "ko"),
    ("\"저울\"", "fallback"),
])
def test_language_reads_the_sentence_not_the_quoted_terms(text: str, expected: str) -> None:
    assert detect_written_lang(text, "fallback") == expected


def test_a_text_reused_in_the_bundle_makes_no_new_candidate(desk: Desk, client: TestClient) -> None:
    """"이 묶음에서 쓴 글"로 다시 고른 글 — 처음이 AI 글이면 고른 사람의 글처럼 후보가 되지 않고, 사람이 쓴 글이면 있던 후보의 쓰인 수만 는다."""
    desk.save({"op": "set", "sources": [desk.source("7.4.2")], "targets": [desk.target("Chapter 1/1.1")], "origin": "human"})
    other = next(item for item in desk.read()["paragraphs"] if item["id"] == desk.paragraphs["7.4.2"])["cards"][0]
    _edit(desk, justification_extra="From AI.", justification_from="ai", change_summary={"source": "ai", "text": "AI text", "style": "brief", "lang": "en"})

    desk.save({"op": "edit_row", "mapping_id": other["id"], "justification_extra": "From AI.", "change_summary": {"source": "picklist", "text": "AI text"}})
    assert _admin(client) == []

    _edit(desk, justification_extra="")  # 비우면 AI 글이 아니다 — 새로 쓴 글은 사람의 것
    _edit(desk, justification_extra="By hand.")
    desk.save({"op": "edit_row", "mapping_id": other["id"], "justification_extra": ""})
    desk.save({"op": "edit_row", "mapping_id": other["id"], "justification_extra": "By hand."})
    assert [(item["text"], item["use_count"]) for item in _admin(client)] == [("By hand.", 2)]


def test_an_edited_ai_justification_is_never_gathered(desk: Desk, client: TestClient) -> None:
    """출처는 행에 남는다 — 카드에서 고치든, 일괄 바꾸기로 고치든, 다른 문단에 고쳐 보내든 AI 글의 원문이 후보로 새지 않는다."""
    _edit(desk, justification_extra="From AI.", justification_from="ai")
    _edit(desk, justification_extra="From AI, fixed.")
    assert _admin(client) == []

    client.post(
        f"/api/bundles/{desk.bundle_id}/justifications/replace", headers=OWNER,
        json={"revision": desk.revision, "from": "From AI, fixed.", "to": "From AI, replaced."},
    ).raise_for_status()
    assert _admin(client) == []

    desk.read()
    desk.save({
        "op": "set", "sources": [desk.source("7.4.2")], "targets": [desk.target("Chapter 1/1.1")], "origin": "human",
        "justification_extra": "From AI, sent on.", "justification_base": "From AI, replaced.",
    })
    assert _admin(client) == []


def test_a_text_edited_from_an_ai_or_compare_summary_is_never_gathered(desk: Desk, client: TestClient) -> None:
    desk.save({"op": "set", "sources": [desk.source("7.4.2")], "targets": [desk.target("Chapter 1/1.1")], "origin": "human"})
    other = next(item for item in desk.read()["paragraphs"] if item["id"] == desk.paragraphs["7.4.2"])["cards"][0]
    _edit(desk, change_summary={"source": "edited", "text": "AI text, fixed.", "style": "brief", "lang": "en"})  # 창에서 골라 바로 고침

    desk.save({"op": "edit_row", "mapping_id": other["id"], "change_summary": {"source": "manual", "text": "AI text, again.", "base": "AI text, fixed."}})

    assert _admin(client) == []


def test_a_base_written_by_a_person_still_lets_the_new_text_wait(desk: Desk, client: TestClient) -> None:
    _edit(desk, justification_extra="By hand.")
    _edit(desk, justification_extra="By hand, fixed.", justification_base="By hand.")

    assert sorted(item["text"] for item in _admin(client)) == ["By hand, fixed.", "By hand."]


def test_every_row_under_the_card_is_checked_for_where_the_text_came_from(desk: Desk, client: TestClient) -> None:
    """따로 보내 글이 다른 두 줄이 한 카드로 묶이면, 첫 행이 사람 글이어도 둘째 행의 비교 글이 남아 있을 수 있다."""
    first, second = ({"kind": "line", "id": line_id} for line_id in desk.lines["7.4.1"])
    target = [desk.target("Chapter 1/1.1")]
    desk.save({"op": "clear", "sources": [desk.source("7.4.1")]})
    desk.save({"op": "set", "sources": [first, second], "targets": target, "origin": "human"})

    async def write(session: AsyncSession) -> None:
        rows = list(await session.scalars(select(Mapping).where(Mapping.source_kind == "line").order_by(Mapping.id)))
        for row, source in zip(rows, ("manual", "compare"), strict=True):
            row.change_summary, row.change_summary_source = f"{source} text", source
        await session.commit()

    run_in_session(write)
    _edit(desk, change_summary={"source": "manual", "text": "Both, fixed."})

    assert _admin(client) == []


def test_a_picked_text_whose_row_is_gone_is_treated_as_unknown(desk: Desk, client: TestClient) -> None:
    """고른 사이에 AI 글이 든 카드가 지워지면 출처를 찾을 수 없다 — 모르면 후보로 모으지 않는다. 고르기만 한 글도, 고친 글도."""
    _edit(desk, justification_extra="From AI.", justification_from="ai", change_summary={"source": "ai", "text": "AI text", "style": "brief", "lang": "en"})
    desk.save({"op": "clear", "sources": [desk.source("7.4.1")]})
    sent = {"op": "set", "targets": [desk.target("Chapter 1/1.1")], "origin": "human"}

    desk.save({**sent, "sources": [desk.source("7.4.1")], "justification_extra": "From AI.", "justification_base": "From AI."})
    desk.save({**sent, "sources": [desk.source("7.4.2")], "justification_extra": "From AI, fixed.", "justification_base": "Gone."})
    _edit(desk, change_summary={"source": "manual", "text": "AI text, fixed.", "base": "AI text"})

    assert _admin(client) == []
