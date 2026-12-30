"""Bundle 초기화(사용자 결정 2026-12-29) — 고른 단계까지만 비우고(매핑 → 문단 손질 → 숨김), 되돌리면 전부 돌아온다."""

import asyncio
import json

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.ai.runner import run_jobs_until_idle
from app.sop.models import AiJob, BundleEvent, BundleResetState, ChangeSummarySuggestion
from tests.access_helpers import run_in_session
from tests.fake_ai import install_fake_ai
from tests.sop_helpers import ADMIN, EDITOR, OUTSIDER, OWNER, add_member, get_bundle
from tests.test_document_replace import ASIS, Desk, _changed
from tests.test_change_summary_ai import REPLY
from tests.test_mappings_api import _set, inline_extract, permissions  # noqa: F401 -- 고정물을 쓴다


@pytest.fixture
def desk(client: TestClient) -> Desk:
    """7.1~7.4 → 1.1~1.4, 문단마다 사유 하나."""
    made = Desk(client)
    made.save(*(
        _set([made.at("asis", f"7.{n}")], [made.at("tobe", f"1.{n}")]) | {"justification_extra": f"Moved to the common WI {n}."} for n in range(1, 5)
    ))
    return made


def _path(desk: Desk) -> str:
    return f"/api/bundles/{desk.bundle_id}/reset"


def _count(desk: Desk, headers: dict[str, str] = OWNER) -> dict:
    response = desk.client.get(_path(desk), headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def _reset(desk: Desk, headers: dict[str, str] = OWNER, revision: int | None = None, level: str = "mappings"):  # noqa: ANN202 -- httpx 응답
    return desk.client.post(_path(desk), json={"revision": revision or desk.revision, "level": level}, headers=headers)


def _go_back(desk: Desk, headers: dict[str, str] = OWNER):  # noqa: ANN202 -- httpx 응답
    return desk.client.post(f"{_path(desk)}/undo", json={"revision": desk.revision}, headers=headers)


def _read_structure(desk: Desk) -> list[tuple[list, list]]:
    return [(doc["paragraphs"], doc["lines"]) for doc in (desk.side("asis"), desk.side("tobe"))]


def _read_shape(desk: Desk, side: str) -> list[list[tuple[str, bool]]]:
    """문단마다 (글, 숨김) — id가 달라도 견줄 수 있게."""
    doc = desk.side(side)
    return [[(line["text"], line["hidden"]) for line in doc["lines"] if line["paragraph_id"] == item["id"]] for item in doc["paragraphs"]]


def _code(response) -> tuple[int, str]:  # noqa: ANN001 -- httpx 응답
    return response.status_code, response.json()["detail"]["code"]


def _read_all(desk: Desk) -> dict:
    """매핑 읽기 전부(행의 글 · 표시 · 문단 상태 · Recheck) — 쓸 때마다 달라지는 것만 뺀다."""
    out = desk.read()
    out.pop("revision")
    for row in out["rows"]:
        row.pop("updated_at", None), row.pop("updated_by", None)
    return out


def _fill(desk: Desk) -> None:
    """글 · 문서째 · 줄 매핑 · New · Recheck가 다 있는 묶음 — 7.2는 파일을 바꿔 다시 확인할 문단이다."""
    row = next(item for item in desk.rows() if item["source_id"] == desk.ids("asis")["7.1"])
    desk.save({"op": "edit_row", "mapping_id": row["id"], "change_summary": {"source": "manual", "text": "Reworded."}})
    desk.save({"op": "clear", "sources": [desk.at("asis", "7.4")]})
    desk.save({"op": "mark", "mark": "added", "paragraph_ids": [desk.ids("tobe")["1.4"]]})
    desk.save(_set([{"kind": "line", "id": desk.lines("asis", "7.3")[1]}], [{"kind": "deleted", "id": None}]))
    desk.replace("asis", _changed(ASIS, 1, 1, "Switch the balance on for sixty minutes."))
    assert set(desk.rechecks()) == {"7.2"}


def test_reset_empties_the_bundle_and_one_undo_brings_everything_back(desk: Desk) -> None:
    _fill(desk)
    before, counts = _read_all(desk), _count(desk)
    assert {key: counts[key] for key in ("mappings", "new_marks", "rechecks")} == {"mappings": 3, "new_marks": 1, "rechecks": 1}
    assert counts["justifications"] == 2 and counts["change_summaries"] == 2  # 7.1에 쓴 것과 New 행에 저절로 든 것
    revision = desk.revision
    out = _reset(desk)
    assert out.status_code == 200, out.text
    assert out.json() == {"revision": revision + 1}

    after = desk.read()
    assert after["rows"] == [] and after["coverage"]["marks"] == [] and desk.rechecks() == {}
    assert set(desk.states().values()) == {"unassigned"}
    left = _count(desk)
    assert {key: left[key] for key in ("mappings", "change_summaries", "justifications", "new_marks", "rechecks")} == dict.fromkeys(
        ("mappings", "change_summaries", "justifications", "new_marks", "rechecks"), 0,
    )
    assert left["previous"]["level"] == "mappings" and left["previous"]["mappings_removed"] == 0
    assert _code(_reset(desk)) == (422, "reset_nothing")

    desk.undo()
    assert _read_all(desk) == before
    assert _count(desk)["previous"] is None  # Ctrl+Z로 이미 돌아왔다
    assert _code(_go_back(desk)) == (409, "no_previous_reset")

    assert _reset(desk).status_code == 200
    assert _go_back(desk).status_code == 200  # 창의 되돌리기도 같은 자리로
    assert _read_all(desk) == before


def test_what_is_not_a_mapping_stays(desk: Desk) -> None:
    add_member(desk.client, desk.bundle_id, "qa.lead")
    desk.edit("asis", "hide", desk.lines("asis", "7.4"))
    kept = (desk.side("asis"), desk.side("tobe"), get_bundle(desk.client, desk.bundle_id)["members"])
    assert _reset(desk).status_code == 200
    left = (desk.side("asis"), desk.side("tobe"), get_bundle(desk.client, desk.bundle_id)["members"])
    assert [doc["lines"] for doc in left[:2]] == [doc["lines"] for doc in kept[:2]]
    assert [[p["name"] for p in doc["paragraphs"]] for doc in left[:2]] == [[p["name"] for p in doc["paragraphs"]] for doc in kept[:2]]
    assert left[2] == kept[2]


def test_another_bundle_is_untouched(client: TestClient, desk: Desk) -> None:
    other = Desk(client)
    other.save(_set([other.at("asis", "7.1")], [other.at("tobe", "1.2")]))
    before = other.read()
    assert _reset(desk).status_code == 200
    desk.undo()
    assert _reset(desk).status_code == 200
    assert other.read() == before


def test_a_recheck_a_document_wide_target_had_settled_does_not_come_back(desk: Desk) -> None:
    _fill(desk)
    desk.save(_set([{"kind": "document", "id": desk.docs["asis"]}], [desk.at("tobe", "1.2")]))
    assert desk.rechecks() == {}
    assert _reset(desk).status_code == 200
    assert desk.rechecks() == {}


def test_only_who_can_delete_the_bundle_resets_it(desk: Desk) -> None:
    add_member(desk.client, desk.bundle_id, "qa.lead")
    for headers, status in ((EDITOR, 403), (OUTSIDER, 404)):
        assert desk.client.get(_path(desk), headers=headers).status_code == status
        assert _reset(desk, headers).status_code == status
        assert _go_back(desk, headers).status_code == status
    assert len(desk.rows()) == 4
    # 구성원이 아닌 bundle.admin도 지우기처럼 한다 — 답은 수뿐이다
    assert all(isinstance(value, int) or value is None for value in _count(desk, ADMIN).values())
    assert _reset(desk, ADMIN).status_code == 200
    assert desk.rows() == []


def test_a_save_after_the_count_stops_the_reset(desk: Desk) -> None:
    add_member(desk.client, desk.bundle_id, "qa.lead")
    seen = _count(desk)["revision"]
    saved = desk.client.post(
        f"/api/bundles/{desk.bundle_id}/mappings/save", headers=EDITOR,
        json={"revision": desk.revision, "ops": [_set([desk.at("asis", "7.1")], [desk.at("tobe", "1.2")])]},
    )
    assert saved.status_code == 200, saved.text
    assert _code(_reset(desk, revision=seen)) == (409, "revision_conflict")
    assert len(desk.rows()) == 4
    # 초기화한 뒤 남이 같은 문단을 매핑하면 되돌리기는 거절된다 — 그 사람의 매핑을 지우지 않는다
    assert _reset(desk).status_code == 200
    mapped = desk.client.post(
        f"/api/bundles/{desk.bundle_id}/mappings/save", headers=EDITOR,
        json={"revision": desk.revision, "ops": [_set([desk.at("asis", "7.1")], [desk.at("tobe", "1.3")])]},
    )
    assert mapped.status_code == 200, mapped.text
    undo = desk.client.post(f"/api/bundles/{desk.bundle_id}/mappings/undo", json={"revision": desk.revision}, headers=OWNER)
    assert _code(undo) == (409, "undo_conflict")
    assert len(desk.rows()) == 1


def test_an_earlier_save_is_undone_after_the_reset_is(desk: Desk) -> None:
    desk.save(_set([desk.at("asis", "7.1")], [desk.at("tobe", "1.3")]))
    assert _reset(desk).status_code == 200
    desk.undo()
    desk.undo()
    row = next(item for item in desk.rows() if item["source_id"] == desk.ids("asis")["7.1"])
    assert row["target_paragraph_id"] == desk.ids("tobe")["1.1"]


def test_a_reset_while_the_ai_answers_leaves_no_suggestion(desk: Desk, monkeypatch: pytest.MonkeyPatch) -> None:
    codes: list[int] = []

    def reply_after_reset(_: object) -> str:
        codes.append(_reset(desk).status_code)
        return json.dumps(REPLY)

    ai = install_fake_ai(monkeypatch, chat=reply_after_reset)
    card = next(item for item in desk.read()["paragraphs"] if item["id"] == desk.ids("asis")["7.1"])["cards"][0]
    asked = desk.client.post(
        f"/api/bundles/{desk.bundle_id}/mappings/{card['id']}/change-summary/suggest", json={"force": False}, headers=OWNER,
    )
    assert asked.status_code == 200, asked.text
    asyncio.run(run_jobs_until_idle())

    async def count(session: AsyncSession) -> tuple[int, list[str]]:
        found = await session.scalar(select(func.count()).select_from(ChangeSummarySuggestion)) or 0
        return found, list(await session.scalars(select(AiJob.status)))

    n_suggestions, states = run_in_session(count)
    assert codes == [200] and len(ai.requests) == 1
    assert n_suggestions == 0 and not {"queued", "running", "failed"} & set(states)
    assert desk.rows() == []


def test_the_event_is_an_ordinary_save(desk: Desk) -> None:
    assert _reset(desk).status_code == 200

    async def read(session: AsyncSession) -> BundleEvent:
        return (await session.scalars(select(BundleEvent).where(BundleEvent.bundle_id == desk.bundle_id).order_by(BundleEvent.id.desc())))\
            .first()

    event = run_in_session(read)
    assert event.kind == "mappings.save" and event.payload["after"] == [] and len(event.payload["before"]) == 4
    assert "bubble" not in str(event.payload)  # 원문은 싣지 않는다


# --- 문단 손질 · 숨김까지 ---


def _rework(desk: Desk) -> None:
    """두 쪽에 손질과 숨김 — 7.1의 셋째 줄로 새 문단, 1.4를 1.3에 붙이기, 7.3의 끝 줄 숨김."""
    desk.edit("asis", "new_paragraph", desk.lines("asis", "7.1")[2:])
    desk.edit("tobe", "attach_up", desk.lines("tobe", "1.4"))
    desk.edit("asis", "hide", desk.lines("asis", "7.3")[2:])


def test_paragraph_edits_go_and_hidden_lines_stay(desk: Desk) -> None:
    first = [_read_shape(desk, side) for side in ("asis", "tobe")]
    _rework(desk)
    counts = _count(desk)
    assert (counts["hidden_lines"], counts["documents_kept"]) == (1, 0)
    assert counts["edits"] == 3  # 7.1에서 나뉜 둘, 붙은 1.3
    before = (_read_all(desk), _read_structure(desk))

    assert _reset(desk, level="edits").status_code == 200
    assert desk.rows() == []
    first[0][2][2] = (first[0][2][2][0], True)
    assert [_read_shape(desk, side) for side in ("asis", "tobe")] == first
    left = _count(desk)
    assert (left["edits"], left["hidden_lines"]) == (0, 1)  # 조작 기록이 지워져도 숨긴 줄은 센다
    assert _code(_reset(desk, level="edits")) == (422, "reset_nothing")

    assert _go_back(desk).status_code == 200
    assert (_read_all(desk), _read_structure(desk)) == before
    assert _count(desk)["previous"] is None and _count(desk)["edits"] == 3


def test_reread_counts_the_edits_a_reset_or_going_back_kept(desk: Desk) -> None:
    _rework(desk)
    assert _reset(desk, level="edits").status_code == 200
    assert (desk.count_lost_edits("asis"), desk.count_lost_edits("tobe")) == (1, 0)  # 숨긴 줄만 남았다
    assert _go_back(desk).status_code == 200
    assert (desk.count_lost_edits("asis"), desk.count_lost_edits("tobe")) == (2, 1)  # 초기화 앞의 조작 수
    assert _reset(desk, level="all").status_code == 200
    assert (desk.count_lost_edits("asis"), desk.count_lost_edits("tobe")) == (0, 0)


def test_everything_goes_back_to_the_first_reading(desk: Desk) -> None:
    first = [_read_shape(desk, side) for side in ("asis", "tobe")]
    _fill(desk)
    first[0][1][1] = ("Switch the balance on for sixty minutes.", False)  # 파일 바꾸기는 초기화가 되돌리지 않는다
    _rework(desk)
    before = (_read_all(desk), _read_structure(desk))
    assert _reset(desk, level="all").status_code == 200
    assert [_read_shape(desk, side) for side in ("asis", "tobe")] == first
    assert desk.rows() == [] and desk.rechecks() == {}
    counts = _count(desk)
    assert not any(counts[key] for key in ("mappings", "edits", "hidden_lines", "rechecks", "new_marks"))
    undo = desk.client.post(f"/api/bundles/{desk.bundle_id}/mappings/undo", json={"revision": desk.revision}, headers=OWNER)
    assert undo.status_code == 422  # 되돌릴 저장이 없다 — 문단까지 바꾼 초기화는 Ctrl+Z가 아니라 창에서 되돌린다

    assert _go_back(desk).status_code == 200
    assert (_read_all(desk), _read_structure(desk)) == before
    assert set(desk.rechecks()) == {"7.2"}


def test_a_replaced_title_is_a_paragraph_edit_not_a_hidden_line(desk: Desk) -> None:
    first = _read_shape(desk, "asis")
    desk.edit("asis", "new_paragraph", desk.lines("asis", "7.2")[1:])
    assert _read_shape(desk, "asis")[1][0] == (first[1][0][0], True)
    counts = _count(desk)
    assert (counts["edits"], counts["hidden_lines"]) == (1, 0)
    assert _reset(desk, level="edits").status_code == 200
    assert _read_shape(desk, "asis") == first


def test_going_back_tells_what_it_drops(desk: Desk) -> None:
    _rework(desk)
    before = (_read_all(desk), _read_structure(desk))
    assert _reset(desk, level="all").status_code == 200
    desk.save(_set([desk.at("asis", "7.4")], [desk.at("tobe", "1.3")]))
    desk.edit("asis", "hide", desk.lines("asis", "7.2")[1:])
    previous = _count(desk)["previous"]
    assert (previous["level"], previous["mappings_removed"], previous["edits_removed"], previous["mappings_missing"]) == ("all", 1, 1, 0)
    assert _go_back(desk).status_code == 200
    assert (_read_all(desk), _read_structure(desk)) == before


def test_going_back_leaves_out_what_no_longer_exists(desk: Desk) -> None:
    _rework(desk)
    n_rows = len(desk.rows())
    assert _reset(desk, level="all").status_code == 200
    desk.replace("asis", _changed(ASIS, 1, 1, "Switch the balance on for sixty minutes."))
    now = _read_shape(desk, "asis")
    previous = _count(desk)["previous"]
    assert _go_back(desk).status_code == 200
    assert _read_shape(desk, "asis") == now  # 파일을 바꾼 문서의 문단은 지금 것
    assert len(desk.rows()) == n_rows - previous["mappings_missing"] and previous["mappings_missing"] > 0
    assert len(_read_shape(desk, "tobe")) == 3  # 그대로인 문서는 손질이 돌아온다

    assert _reset(desk).status_code == 200
    gone = desk.client.delete(f"/api/documents/{desk.docs['tobe']}?revision={desk.revision}", headers=OWNER)
    assert gone.status_code in (200, 204), gone.text
    assert _go_back(desk).status_code == 200
    assert desk.rows() == []


def test_the_state_goes_with_its_bundle(desk: Desk) -> None:
    assert _reset(desk).status_code == 200
    gone = desk.client.delete(f"/api/bundles/{desk.bundle_id}?revision={desk.revision}", headers=OWNER)
    assert gone.status_code in (200, 204), gone.text

    async def count(session: AsyncSession) -> int:
        return await session.scalar(select(func.count()).select_from(BundleResetState).where(BundleResetState.bundle_id == desk.bundle_id)) or 0

    assert run_in_session(count) == 0
