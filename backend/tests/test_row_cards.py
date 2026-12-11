"""보낸 곳 카드(Excel 행마다 하나)와 그 쓰기 — 함께 묶인 줄의 글은 한 번 넣으면 덮는 매핑 행 전부에, 저장 한 번 · 되돌리기 한 번. 비교에서 넣기 ·
고침 · 지우기 · ⚠(원문 바뀜) · 문서째 매핑은 못 고침(설계 2026-12-10 두 칸 §3 · §6)."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.models import BundleEvent, DocLine, Mapping
from tests.access_helpers import run_in_session
from tests.sop_helpers import OWNER
from tests.test_mappings_api import Desk, inline_extract, permissions  # noqa: F401 -- autouse 준비를 함께 쓴다

TARGET = "Chapter 1/1.1"


@pytest.fixture
def desk(client: TestClient) -> Desk:
    return Desk(client)


def _send(desk: Desk, sources: list[dict], path: str = TARGET) -> dict:
    return desk.save({"op": "set", "sources": sources, "targets": [desk.target(path)], "origin": "human"})


def _send_lines(desk: Desk, key: str = "7.4.1", path: str = TARGET) -> dict:
    return _send(desk, [{"kind": "line", "id": line_id} for line_id in desk.lines[key]], path)


def _cards(desk: Desk, key: str = "7.4.1", body: dict | None = None) -> list[dict]:
    paragraphs = (body or desk.read())["paragraphs"]
    return next(item for item in paragraphs if item["id"] == desk.paragraphs[key])["cards"]


def _edit(card: dict, **fields: object) -> dict:
    return {"op": "edit_row", "mapping_id": card["id"], **fields}


def test_lines_sent_to_the_same_paragraph_are_one_card(desk: Desk) -> None:
    _send_lines(desk)

    (card,) = _cards(desk)

    assert card["line_ids"] == desk.lines["7.4.1"]
    assert len(card["mapping_ids"]) == 2 and card["id"] == min(card["mapping_ids"])
    assert (card["state"], card["editable"], card["no_justification"], card["no_change_summary"]) == ("changed", True, True, True)
    assert card["change_summary"] is None


def test_lines_sent_apart_are_two_cards(desk: Desk) -> None:
    first, second = desk.lines["7.4.1"]
    _send(desk, [{"kind": "line", "id": first}])
    _send(desk, [{"kind": "line", "id": second}], "Chapter 2/2.1")

    assert [card["line_ids"] for card in _cards(desk)] == [[first], [second]]


def test_one_entry_writes_every_row_and_one_undo_takes_it_back(desk: Desk) -> None:
    _send_lines(desk)
    (card,) = _cards(desk)

    out = desk.save(_edit(
        card, justification_extra="Moved to the WI.", change_summary={"source": "manual", "text": "Nozzle check is moved."},
    ))

    (saved,) = _cards(desk, body=out)
    assert saved["justification"] == "Moved to the WI."
    assert (saved["change_summary"]["text"], saved["change_summary"]["source"], saved["change_summary"]["stale"]) == ("Nozzle check is moved.", "manual", False)
    assert (saved["no_justification"], saved["no_change_summary"]) == (False, False)

    async def read(session: AsyncSession) -> list[tuple[str, str]]:
        return [(row.change_summary, row.justification_extra) for row in await session.scalars(select(Mapping))]

    assert run_in_session(read) == [("Nozzle check is moved.", "Moved to the WI.")] * 2
    assert desk.undo().status_code == 200
    (back,) = _cards(desk)
    assert back["change_summary"] is None and back["justification"] == ""


def test_entering_from_compare_fills_the_text_and_its_formatting(desk: Desk) -> None:
    _send_lines(desk)
    (card,) = _cards(desk)

    (saved,) = _cards(desk, body=desk.save(_edit(card, change_summary={"source": "compare"})))

    summary = saved["change_summary"]
    assert summary["source"] == "compare" and summary["by"] == "qa.member"
    assert {segment["kind"] for segment in summary["segments"]} >= {"del"}
    assert "".join(segment["text"] for segment in summary["segments"]) == summary["text"]


def test_editing_an_entered_text_keeps_where_it_came_from_but_drops_the_formatting(desk: Desk) -> None:
    _send_lines(desk)
    (card,) = _cards(desk)
    desk.save(_edit(card, change_summary={"source": "compare"}))

    (saved,) = _cards(desk, body=desk.save(_edit(card, change_summary={"source": "manual", "text": "Fixed by hand."})))

    assert (saved["change_summary"]["source"], saved["change_summary"]["segments"]) == ("edited", None)


def test_an_empty_text_clears_the_entry(desk: Desk) -> None:
    _send_lines(desk)
    (card,) = _cards(desk)
    desk.save(_edit(card, change_summary={"source": "ai", "text": "x", "style": "brief", "lang": "en"}))

    (saved,) = _cards(desk, body=desk.save(_edit(card, change_summary={"source": "manual", "text": ""})))

    assert saved["change_summary"] is None and saved["no_change_summary"] is True


def test_an_unchanged_row_takes_no_change_summary(desk: Desk) -> None:
    _send_lines(desk)
    (card,) = _cards(desk)
    desk.save(_edit(card, unchanged_override="unchanged"))

    response = desk.post([_edit(card, change_summary={"source": "manual", "text": "x"})])

    assert response.status_code == 422 and response.json()["detail"]["code"] == "change_summary_same"


def test_a_source_change_marks_the_entry_stale_until_kept(desk: Desk) -> None:
    _send_lines(desk)
    (card,) = _cards(desk)
    desk.save(_edit(card, change_summary={"source": "manual", "text": "Nozzle check is moved."}))

    async def rewrite(session: AsyncSession) -> None:
        await session.execute(update(DocLine).where(DocLine.id == desk.lines["7.4.1"][1]).values(text="점검 결과를 전자 기록에 적는다."))
        await session.commit()

    run_in_session(rewrite)
    (stale,) = _cards(desk)
    (kept,) = _cards(desk, body=desk.save(_edit(stale, keep_change_summary=True)))

    assert stale["change_summary"]["stale"] is True
    assert kept["change_summary"]["stale"] is False and kept["change_summary"]["text"] == "Nozzle check is moved."


def test_a_whole_document_mapping_is_shown_but_not_edited(desk: Desk) -> None:
    _send(desk, [{"kind": "document", "id": desk.asis_doc}])

    (card,) = _cards(desk)
    response = desk.post([_edit(card, justification_extra="x")])

    assert card["editable"] is False
    assert response.status_code == 422 and response.json()["detail"]["code"] == "row_not_editable"


def test_differing_justifications_show_joined_and_become_one_when_edited(desk: Desk) -> None:
    _send_lines(desk)
    (card,) = _cards(desk)
    desk.save(
        {"op": "edit", "mapping_id": card["mapping_ids"][0], "justification_extra": "A"},
        {"op": "edit", "mapping_id": card["mapping_ids"][1], "justification_extra": "B"},
    )

    (joined,) = _cards(desk)
    (single,) = _cards(desk, body=desk.save(_edit(card, justification_extra="C")))

    assert (joined["justification"], single["justification"]) == ("A\nB", "C")


def test_remove_takes_only_the_given_rows(desk: Desk) -> None:
    _send_lines(desk)
    (card,) = _cards(desk)

    (left,) = _cards(desk, body=desk.save({"op": "remove", "mapping_ids": [card["mapping_ids"][0]]}))

    assert left["mapping_ids"] == [card["mapping_ids"][1]] and left["line_ids"] == [desk.lines["7.4.1"][1]]


def test_a_save_from_before_the_summary_columns_can_still_be_undone(desk: Desk) -> None:
    _send_lines(desk)
    (card,) = _cards(desk)
    desk.save(_edit(card, justification_extra="Before."))

    async def strip(session: AsyncSession) -> None:  # 0020 앞의 기록 — 스냅숏에 Change summary 칸이 없다
        event = (await session.scalars(select(BundleEvent).where(BundleEvent.kind == "mappings.save").order_by(BundleEvent.id.desc()))).first()
        event.payload = {
            key: [{name: value for name, value in row.items() if not name.startswith("change_summary")} for row in found]
            if key in ("before", "after") else found
            for key, found in event.payload.items()
        }
        await session.commit()

    run_in_session(strip)
    response = desk.undo()

    assert response.status_code == 200, response.text
    assert _cards(desk)[0]["justification"] == ""


def test_a_document_text_gives_way_to_the_text_of_the_line(desk: Desk) -> None:
    """문서째 행과 줄 행이 한 카드를 덮으면 줄에 쓴 글만 — 카드는 문서 행에 쓰지 않으니 이으면 고쳐도 남고 저장할 때마다 겹친다."""
    document = {"kind": "document", "id": desk.asis_doc}
    desk.save({"op": "set", "sources": [document], "targets": [desk.target(TARGET)], "origin": "human", "justification_extra": "Document"})
    desk.save({
        "op": "set", "sources": [{"kind": "line", "id": desk.lines["7.4.1"][0]}], "targets": [desk.target(TARGET)], "origin": "human",
        "justification_extra": "Line",
    })
    (card,) = _cards(desk)
    assert card["justification"] == "Line"

    desk.save(_edit(card, justification_extra="Fixed"))
    assert _cards(desk)[0]["justification"] == "Fixed"
    desk.save(_edit(card, justification_extra=""))
    assert _cards(desk)[0]["justification"] == "Document"  # 비우면 문서의 글을 물려받는다


def test_splitting_a_line_is_not_a_change_of_the_text(desk: Desk) -> None:
    _send(desk, [desk.source("7.4.1")])
    desk.save(_edit(_cards(desk)[0], change_summary={"source": "manual", "text": "Nozzle check is moved."}))
    side = desk.client.get(f"/api/bundles/{desk.bundle_id}/paragraphs", params={"side": "asis"}, headers=OWNER).json()
    line = next(item for document in side["documents"] for item in document["lines"] if item["id"] == desk.lines["7.4.1"][1])

    desk.client.post(f"/api/bundles/{desk.bundle_id}/paragraph-edits", headers=OWNER, json={
        "document_id": desk.asis_doc, "base_revision": desk.revision, "op": "split_line", "line_ids": [line["id"]],
        "payload": {"at": line["text"].index(" ", 4)},
    }).raise_for_status()

    (card,) = _cards(desk)
    assert len(card["line_ids"]) == len(desk.lines["7.4.1"]) + 1
    assert card["change_summary"]["stale"] is False
