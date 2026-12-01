"""한/영 짝 API — 사람이 만든 짝(확정)·제안 짝 확정·풀기와 짝 규칙, 은퇴한 단위가 짝에서 빠지는 것."""

from typing import NamedTuple

import httpx2
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.models import Bundle, BundleEvent, Document, UnitPair
from app.sop.pairs import dissolve_pair
from tests.access_helpers import run_in_session, update_row
from tests.docx_factory import build_docx, p, tbl
from tests.sop_helpers import AUTHOR, REVIEWER, create_bundle, find_unit, get_group_by_unit, get_view, save_group, set_members, upload
from tests.test_sop_decisions import Fixture as DecisionFixture
from tests.test_sop_decisions import _body, _reason, _target, _unit_in, _upload_match_doc
from tests.test_sop_decisions import _setup as _setup_decisions

pytestmark = pytest.mark.usefixtures("clean_sop", "legacy_split_rule")

OLD_NAME = "SYNTHETIC_OLD-1_Pairs.docx"
KO_ON, EN_ON = "합성 장비를 켠다.", "Turn on the synthetic unit."
# 문장 수가 다른 덩어리는 숫자가 똑같을 때만 코드가 짝짓는다 — 그래서 양쪽에 같은 숫자를 둔다
KO_LOAD, KO_KEEP = "합성 시료 2개를 넣는다.", "합성 기록을 남긴다."
EN_BOTH = "Load 2 samples and keep the records."


class Fixture(NamedTuple):
    bundle_id: int
    doc: dict
    view: dict


def _setup(client: TestClient, body: str, name: str = OLD_NAME, bundle_id: int | None = None) -> Fixture:
    if bundle_id is None:
        bundle_id = create_bundle(client, is_synthetic=True)["id"]
    response = upload(client, bundle_id, build_docx(body), name)
    assert response.status_code == 201, response.text
    doc = response.json()
    assert doc["status"] == "ready", doc
    return Fixture(bundle_id, doc, get_view(client, bundle_id, doc["id"]))


def _base(fx: Fixture) -> str:
    return f"/api/bundles/{fx.bundle_id}/documents/{fx.doc['id']}/pairs"


def _revision(client: TestClient, fx: Fixture) -> int:
    return get_view(client, fx.bundle_id, fx.doc["id"])["document"]["revision"]


def _create(
    client: TestClient, fx: Fixture, units: list[dict], *, revision: int | None = None, headers: dict[str, str] = AUTHOR
) -> httpx2.Response:
    body = {"revision": revision or _revision(client, fx), "unit_ids": [unit["id"] for unit in units]}
    return client.post(_base(fx), json=body, headers=headers)


def _confirm(client: TestClient, fx: Fixture, pair_id: int, headers: dict[str, str] = AUTHOR) -> httpx2.Response:
    return client.post(f"{_base(fx)}/{pair_id}/confirm", json={"revision": _revision(client, fx)}, headers=headers)


def _delete(client: TestClient, fx: Fixture, pair_id: int, headers: dict[str, str] = AUTHOR) -> httpx2.Response:
    return client.delete(f"{_base(fx)}/{pair_id}", params={"revision": _revision(client, fx)}, headers=headers)


def _code(response: httpx2.Response) -> tuple[int, str]:
    return response.status_code, response.json()["detail"]["code"]


def _ids(*units: dict) -> list[int]:
    return [unit["id"] for unit in units]


def _load_pair_events(bundle_id: int) -> list[tuple[str, str, list]]:
    async def _run(session: AsyncSession) -> list[tuple[str, str, list]]:
        rows = await session.execute(
            select(BundleEvent.action, BundleEvent.target_type, BundleEvent.target_ids)
            .where(BundleEvent.bundle_id == bundle_id, BundleEvent.action.like("pair.%"))
            .order_by(BundleEvent.id)
        )
        return [tuple(row) for row in rows]

    return run_in_session(_run)


def test_create_confirm_delete_pair(client: TestClient) -> None:
    """제안 짝을 확정하고, 제안 짝에 든 단위로 사람이 짝을 만들면 그 제안 짝은 지워지며, 짝을 풀 수 있다 — 모두 문서 revision +1."""
    fx = _setup(client, p(KO_ON) + p(EN_ON) + p(f"{KO_LOAD} {KO_KEEP}") + p(EN_BOTH))
    ko_on, en_on, ko_load, ko_keep, en_both = (
        find_unit(fx.view, text) for text in (KO_ON, EN_ON, KO_LOAD, KO_KEEP, EN_BOTH)
    )
    first, second = fx.view["pairs"]
    assert [first["unit_ids"], second["unit_ids"]] == [_ids(ko_on, en_on), _ids(ko_load, ko_keep, en_both)]

    confirmed = _confirm(client, fx, first["id"])

    assert confirmed.status_code == 200, confirmed.text
    assert confirmed.json() == {
        "document_revision": 2,
        "pair": {"id": first["id"], "status": "confirmed", "source": "code", "unit_ids": _ids(ko_on, en_on)},
    }
    created = _create(client, fx, [en_both, ko_load])
    assert created.status_code == 201, created.text
    pair = created.json()["pair"]
    assert created.json()["document_revision"] == 3
    assert (pair["status"], pair["source"], pair["unit_ids"]) == ("confirmed", "human", _ids(ko_load, en_both))
    view = get_view(client, fx.bundle_id, fx.doc["id"])
    assert [(item["id"], item["unit_ids"]) for item in view["pairs"]] == [
        (first["id"], _ids(ko_on, en_on)), (pair["id"], _ids(ko_load, en_both)),
    ]
    assert find_unit(view, KO_KEEP)["pair_id"] is None

    deleted = _delete(client, fx, pair["id"])

    assert deleted.status_code == 200, deleted.text
    assert deleted.json() == {"document_revision": 4, "pair": None, "released_unit_ids": []}
    assert [item["id"] for item in get_view(client, fx.bundle_id, fx.doc["id"])["pairs"]] == [first["id"]]
    assert _load_pair_events(fx.bundle_id) == [
        ("pair.confirm", "pair", [first["id"]]), ("pair.create", "pair", [pair["id"]]),
        ("pair.delete", "pair", [pair["id"]]),
    ]
    # 이미 확정된 짝을 다시 확정해도 바뀌는 게 없다
    again = _confirm(client, fx, first["id"])
    assert again.json()["document_revision"] == 4
    assert _code(_create(client, fx, [ko_keep, en_both], revision=1)) == (409, "revision_conflict")
    assert _code(_delete(client, fx, 999_999)) == (404, "pair_not_found")


def test_pair_rules(client: TestClient) -> None:
    """같은 문서의 활성 글자 단위, 한글·영어 모두, 한쪽 MAX_PAIR_SIDE 이하. 확정 짝에 든 단위는 409."""
    korean = ["합성 하나를 한다.", "합성 둘을 한다.", "합성 셋을 한다.", "합성 넷을 한다."]
    fx = _setup(client, p(" ".join(korean)) + p("Do one to four.") + p("Do it again.") + tbl([["합성 칸"]]))
    ko = [find_unit(fx.view, text) for text in korean]
    en, again = find_unit(fx.view, "Do one to four."), find_unit(fx.view, "Do it again.")
    (table,) = [unit for unit in fx.view["units"] if unit["kind"] == "table"]
    assert fx.view["pairs"] == []  # 한글 덩어리가 MAX_PAIR_SIDE를 넘어 코드 짝이 없다
    other = _setup(client, p("합성 다른 문서."), "SYNTHETIC_OLD-2_Pairs.docx", fx.bundle_id)

    assert _code(_create(client, fx, ko[:2])) == (422, "missing_language")
    assert _code(_create(client, fx, [*ko, en])) == (422, "pair_side_too_large")
    assert _code(_create(client, fx, [ko[0], table, en])) == (422, "invalid_unit_kind")
    assert _code(_create(client, fx, [ko[0], ko[0], en])) == (422, "duplicate_units")
    assert _code(_create(client, fx, [find_unit(other.view, "합성 다른 문서."), en])) == (404, "unit_not_found")
    assert _create(client, fx, [*ko[:3], en]).status_code == 201

    taken = _create(client, fx, [ko[3], en, again])

    assert taken.status_code == 409
    assert taken.json()["detail"]["code"] == "unit_already_paired"
    assert taken.json()["detail"]["unit_ids"] == [en["id"]]
    assert get_view(client, fx.bundle_id, fx.doc["id"])["document"]["revision"] == 2
    (pair,) = get_view(client, fx.bundle_id, fx.doc["id"])["pairs"]
    assert set_members(client, fx.bundle_id, [("qa.member", "author"), ("qa.lead", "reviewer")]).status_code == 200
    assert {
        _code(_create(client, fx, [ko[3], again], headers=REVIEWER)),
        _code(_confirm(client, fx, pair["id"], headers=REVIEWER)),
        _code(_delete(client, fx, pair["id"], headers=REVIEWER)),
    } == {(403, "role_required")}
    update_row(Bundle, fx.bundle_id, status="in_review")
    assert {
        _code(_create(client, fx, [ko[3], again])),
        _code(_confirm(client, fx, pair["id"])),
        _code(_delete(client, fx, pair["id"])),
    } == {(409, "bundle_not_editable")}


def test_retired_unit_leaves_pair(client: TestClient) -> None:
    """사람이 만든 짝의 단위를 나누면 그 단위는 짝에서 빠지고, 한쪽 언어가 비면 짝이 지워진다."""
    fx = _setup(client, p(f"{KO_LOAD}{KO_KEEP} {KO_ON}") + p(EN_BOTH))
    two, ko_on, en_both = (find_unit(fx.view, text) for text in (f"{KO_LOAD}{KO_KEEP}", KO_ON, EN_BOTH))
    created = _create(client, fx, [two, ko_on, en_both])
    assert created.status_code == 201, created.text
    pair_id = created.json()["pair"]["id"]

    def _split(unit: dict, at: int) -> None:
        body = {"revision": _revision(client, fx), "op": {"type": "split", "unit_id": unit["id"], "at": at}}
        response = client.post(f"/api/bundles/{fx.bundle_id}/documents/{fx.doc['id']}/edits", json=body, headers=AUTHOR)
        assert response.status_code == 200, response.text

    _split(two, len(KO_LOAD))

    (kept,) = get_view(client, fx.bundle_id, fx.doc["id"])["pairs"]
    assert (kept["id"], kept["status"], kept["unit_ids"]) == (pair_id, "confirmed", _ids(ko_on, en_both))

    _split(en_both, len("Load the sample "))

    assert get_view(client, fx.bundle_id, fx.doc["id"])["pairs"] == []


# ── 짝 맺기 · 풀기의 이음 맞추기(F2) ─────────────────────────────────────────

KO_HEAD, EN_HEAD = "1. 목적", "1. Purpose"
FOLLOW_REASON = "Synthetic: not needed"


def _setup_unpaired(client: TestClient) -> tuple[DecisionFixture, dict, dict]:
    """To-Be(SOP · WI)가 있는 묶음에서 한/영 제목의 제안 짝을 풀어 둔다 — 두 제목은 짝 없이 따로 줄이다."""
    fx = _setup_decisions(client)
    ko, en = find_unit(fx.view, KO_HEAD), find_unit(fx.view, EN_HEAD)
    (pair,) = [pair for pair in fx.view["pairs"] if ko["id"] in pair["unit_ids"]]
    assert _delete(client, _as_pair_fixture(fx), pair["id"]).status_code == 200
    return fx, ko, en


def _as_pair_fixture(fx: DecisionFixture) -> Fixture:
    return Fixture(fx.bundle_id, fx.doc, fx.view)


def _link(client: TestClient, fx: DecisionFixture, unit: dict, target: dict) -> None:
    response = save_group(client, fx.bundle_id, _body([_unit_in(unit, revision=_decision(client, fx, unit)["revision"])], [target]))
    assert response.status_code == 200, response.text


def _decision(client: TestClient, fx: DecisionFixture, unit: dict) -> dict:
    group = get_group_by_unit(client, fx.bundle_id, unit["id"])
    return next(item["decision"] for item in group["units"] if item["unit_id"] == unit["id"])


def _linked(client: TestClient, fx: DecisionFixture, unit: dict) -> list[tuple[int, list[int]]]:
    """단위를 출처로 둔 새 문장 — (새 문서, 출처 단위들)."""
    group = get_group_by_unit(client, fx.bundle_id, unit["id"])
    return sorted(
        (target["target_doc_id"], sorted(target["source_unit_ids"]))
        for target in group["targets"] if unit["id"] in target["source_unit_ids"]
    )


def _create_with(client: TestClient, fx: DecisionFixture, units: list[dict], **fields: object) -> httpx2.Response:
    pair_fx = _as_pair_fixture(fx)
    body = {"revision": _revision(client, pair_fx), "unit_ids": _ids(*units), **fields}
    return client.post(_base(pair_fx), json=body, headers=AUTHOR)


def _link_apart(client: TestClient, fx: DecisionFixture, ko: dict, en: dict) -> None:
    """한글은 SOP, 영어는 WI로 — 새 문서가 달라 운명이 갈린다."""
    _link(client, fx, ko, _target("ko", fx.sop_id, [ko], slot_key="purpose"))
    _link(client, fx, en, _target("en", fx.wi_id, [en], wi_step=1, wi_part="instruction"))


def test_pairing_apart_lines_asks_which_side_to_follow(client: TestClient) -> None:
    """F2-R2 — 이음이 다른 두 문장은 follow 없이 409 pair_fates_differ와 고를 수 있는 따르기 셋을 알린다."""
    fx, ko, en = _setup_unpaired(client)
    _link_apart(client, fx, ko, en)

    response = _create_with(client, fx, [ko, en])

    assert _code(response) == (409, "pair_fates_differ")
    assert response.json()["detail"]["follow_options"] == ["ko", "en", "both"]


def test_follow_ko_moves_the_english_link_onto_the_korean_new_in_one_undo_step(client: TestClient) -> None:
    """KO 따르기 — 영어의 WI 이음을 떼고 한글의 SOP 새 문장에 번역 이음으로 싣고 짝을 맺는다. 되돌리기 한 번에 모두 돌아간다."""
    fx, ko, en = _setup_unpaired(client)
    _link_apart(client, fx, ko, en)

    response = _create_with(client, fx, [ko, en], follow="ko", undo={"session": "follow"})

    assert response.status_code == 201, response.text
    assert response.json()["pair"]["status"] == "confirmed"
    assert _linked(client, fx, ko) == _linked(client, fx, en) == [(fx.sop_id, sorted(_ids(ko, en)))]
    (target,) = [item for item in get_group_by_unit(client, fx.bundle_id, ko["id"])["targets"] if item["kind"] == "sentence"]
    assert target["change_type"] != "merged"
    assert (_decision(client, fx, en)["status"], _decision(client, fx, en)["disposition"]) == ("confirmed", "assigned")
    undone = client.post(f"/api/bundles/{fx.bundle_id}/decisions/undo", json={"session": "follow"}, headers=AUTHOR)
    assert undone.status_code == 200, undone.text
    assert _linked(client, fx, ko) == [(fx.sop_id, [ko["id"]])]
    assert _linked(client, fx, en) == [(fx.wi_id, [en["id"]])]
    assert [pair for pair in get_view(client, fx.bundle_id, fx.doc["id"])["pairs"] if ko["id"] in pair["unit_ids"]] == []


def test_follow_en_moves_the_korean_link_onto_the_english_new(client: TestClient) -> None:
    fx, ko, en = _setup_unpaired(client)
    _link_apart(client, fx, ko, en)

    response = _create_with(client, fx, [ko, en], follow="en")

    assert response.status_code == 201, response.text
    assert _linked(client, fx, ko) == _linked(client, fx, en) == [(fx.wi_id, sorted(_ids(ko, en)))]


def test_follow_both_gives_both_links_to_both_lines(client: TestClient) -> None:
    """둘 다 — 아무것도 떼지 않고 서로의 New에 더한다. 새 문서 둘에 가는 중복 배정이라 사유가 있어야 하고, 두 줄의 운명이 같아져 짝이 남는다."""
    fx, ko, en = _setup_unpaired(client)
    _link_apart(client, fx, ko, en)
    assert _reason(_create_with(client, fx, [ko, en], follow="both")) == "duplicate_without_reason"

    response = _create_with(client, fx, [ko, en], follow="both", reason=FOLLOW_REASON)

    assert response.status_code == 201, response.text
    both = [(fx.sop_id, sorted(_ids(ko, en))), (fx.wi_id, sorted(_ids(ko, en)))]
    assert _linked(client, fx, ko) == _linked(client, fx, en) == sorted(both)
    assert [set(pair["unit_ids"]) for pair in get_view(client, fx.bundle_id, fx.doc["id"])["pairs"] if ko["id"] in pair["unit_ids"]] == [
        {ko["id"], en["id"]}
    ]
    assert (_decision(client, fx, ko)["reason"], _decision(client, fx, en)["reason"]) == (FOLLOW_REASON, FOLLOW_REASON)


def test_follow_a_deleted_side_deletes_the_other_and_both_is_not_offered(client: TestClient) -> None:
    """한쪽이 삭제면 '둘 다'는 고를 수 없다(409 pair_follow_unavailable). EN(삭제) 따르기는 한글도 같은 사유로 삭제한다."""
    fx, ko, en = _setup_unpaired(client)
    _link(client, fx, ko, _target("ko", fx.sop_id, [ko], slot_key="purpose"))
    deleted = client.post(
        f"/api/bundles/{fx.bundle_id}/decisions/bulk",
        json={"action": "delete", "reason": FOLLOW_REASON, "units": [{"unit_id": en["id"], "revision": _decision(client, fx, en)["revision"]}]},
        headers=AUTHOR,
    )
    assert deleted.status_code == 200, deleted.text
    assert _create_with(client, fx, [ko, en]).json()["detail"]["follow_options"] == ["ko", "en"]
    refused = _create_with(client, fx, [ko, en], follow="both")
    assert _code(refused) == (409, "pair_follow_unavailable")

    response = _create_with(client, fx, [ko, en], follow="en")

    assert response.status_code == 201, response.text
    decision = _decision(client, fx, ko)
    assert (decision["disposition"], decision["reason"], decision["status"]) == ("delete", FOLLOW_REASON, "confirmed")
    assert _linked(client, fx, ko) == []


def test_unpairing_a_pair_on_one_new_sentence_leaves_only_that_language(client: TestClient) -> None:
    """F2-R3 — 짝 전체가 한글 New 문장 하나에 붙어 있으면(번역 이음) 풀 때 영어는 미배정으로, 한글 이음은 그대로 확정으로 남는다."""
    fx = _setup_decisions(client)
    ko, en = find_unit(fx.view, KO_HEAD), find_unit(fx.view, EN_HEAD)
    (pair,) = [pair for pair in fx.view["pairs"] if ko["id"] in pair["unit_ids"]]
    written = _upload_match_doc(client, fx, "목적")
    target = {"key": "t", "id": written["target_id"], "revision": written["revision"], "source_unit_ids": _ids(ko, en)}
    assert save_group(client, fx.bundle_id, _body([_unit_in(ko), _unit_in(en)], [target])).status_code == 200

    response = _delete(client, _as_pair_fixture(fx), pair["id"])

    assert response.status_code == 200, response.text
    assert response.json()["released_unit_ids"] == [en["id"]]
    assert _decision(client, fx, en)["disposition"] == "unassigned"
    assert (_decision(client, fx, ko)["status"], _decision(client, fx, ko)["disposition"]) == ("confirmed", "assigned")
    (kept,) = [item for item in get_group_by_unit(client, fx.bundle_id, ko["id"])["targets"] if item["id"] == written["target_id"]]
    assert (kept["source_unit_ids"], kept["status"]) == ([ko["id"]], "confirmed")


def test_unpairing_keeps_links_when_each_language_has_its_own_new(client: TestClient) -> None:
    """언어끼리 다른 New에 이어져 있으면 풀어도 이음은 그대로다."""
    fx = _setup_decisions(client)
    ko, en = find_unit(fx.view, KO_HEAD), find_unit(fx.view, EN_HEAD)
    (pair,) = [pair for pair in fx.view["pairs"] if ko["id"] in pair["unit_ids"]]
    targets = [_target("ko", fx.sop_id, [ko], slot_key="purpose"), _target("en", fx.sop_id, [en], slot_key="purpose")]
    assert save_group(client, fx.bundle_id, _body([_unit_in(ko), _unit_in(en)], targets)).status_code == 200

    response = _delete(client, _as_pair_fixture(fx), pair["id"])

    assert response.json()["released_unit_ids"] == []
    assert _linked(client, fx, ko) == [(fx.sop_id, [ko["id"]])]
    assert _linked(client, fx, en) == [(fx.sop_id, [en["id"]])]


def test_system_dissolve_does_not_release_a_translation_link(client: TestClient) -> None:
    """서버가 푸는 길(dissolve_pair)은 R3를 타지 않는다 — 번역 이음은 그대로다."""
    fx = _setup_decisions(client)
    ko, en = find_unit(fx.view, KO_HEAD), find_unit(fx.view, EN_HEAD)
    (pair,) = [pair for pair in fx.view["pairs"] if ko["id"] in pair["unit_ids"]]
    written = _upload_match_doc(client, fx, "목적")
    target = {"key": "t", "id": written["target_id"], "revision": written["revision"], "source_unit_ids": _ids(ko, en)}
    assert save_group(client, fx.bundle_id, _body([_unit_in(ko), _unit_in(en)], [target])).status_code == 200

    async def _dissolve(session: AsyncSession) -> None:
        document = await session.get(Document, fx.doc["id"])
        await dissolve_pair(session, document, await session.get(UnitPair, pair["id"]), "qa.system")
        await session.commit()

    run_in_session(_dissolve)

    assert _linked(client, fx, en) == [(_linked(client, fx, ko)[0][0], sorted(_ids(ko, en)))]


def test_create_pairs_in_one_request_and_one_undo_step(client: TestClient) -> None:
    """F2-R5 — 여러 짝을 한 요청으로 맺고, 하나라도 거절되면 아무것도 맺지 않으며, 되돌리기 한 번에 모두 돌아간다."""
    fx = _setup(client, p(KO_ON) + p(EN_ON) + p(f"{KO_LOAD} {KO_KEEP}") + p(EN_BOTH))
    ko_on, en_on, ko_load, en_both = (find_unit(fx.view, text) for text in (KO_ON, EN_ON, KO_LOAD, EN_BOTH))
    url = f"{_base(fx)}/batch"
    groups = [_ids(ko_on, en_on), _ids(ko_load, en_both)]
    overlap = client.post(url, json={"revision": _revision(client, fx), "groups": [*groups, _ids(ko_on, en_both)]}, headers=AUTHOR)
    assert _code(overlap) == (422, "duplicate_units")
    # 두 번째 짝이 한글뿐이라 거절 — 첫 짝도 맺지 않는다
    one_bad = client.post(url, json={"revision": _revision(client, fx), "groups": [groups[0], _ids(ko_load, find_unit(fx.view, KO_KEEP))]}, headers=AUTHOR)
    assert _code(one_bad) == (422, "missing_language")
    assert all(pair["status"] == "suggested" for pair in get_view(client, fx.bundle_id, fx.doc["id"])["pairs"])

    response = client.post(url, json={"revision": _revision(client, fx), "groups": groups, "undo": {"session": "batch"}}, headers=AUTHOR)

    assert response.status_code == 201, response.text
    assert [(pair["status"], pair["source"], pair["unit_ids"]) for pair in response.json()["pairs"]] == [
        ("confirmed", "human", _ids(ko_on, en_on)), ("confirmed", "human", _ids(ko_load, en_both)),
    ]
    undone = client.post(f"/api/bundles/{fx.bundle_id}/decisions/undo", json={"session": "batch"}, headers=AUTHOR)
    assert undone.status_code == 200, undone.text
    assert all(pair["source"] == "code" for pair in get_view(client, fx.bundle_id, fx.doc["id"])["pairs"])


WARM_UP_EN, RECORDS_EN = "Warm up the synthetic unit for 5 minutes.", "Synthetic records are kept."


def _setup_one_to_two(client: TestClient) -> tuple[DecisionFixture, dict, dict, dict]:
    """1:2 짝이 될 세 줄 — 한글은 SOP, 영어 하나는 WI, 다른 영어는 미배정(운명이 갈림). 시드 짝은 먼저 푼다."""
    fx = _setup_decisions(client)
    ko, en1, en2 = find_unit(fx.view, "합성 장비를 5분간 예열한다."), find_unit(fx.view, WARM_UP_EN), find_unit(fx.view, RECORDS_EN)
    for pair in fx.view["pairs"]:
        if set(pair["unit_ids"]) & set(_ids(ko, en1, en2)):
            assert _delete(client, _as_pair_fixture(fx), pair["id"]).status_code == 200
    _link(client, fx, ko, _target("ko", fx.sop_id, [ko], slot_key="general_requirements.work"))
    _link(client, fx, en1, _target("en", fx.wi_id, [en1], wi_step=1, wi_part="instruction"))
    return fx, ko, en1, en2


def _pair_members(client: TestClient, fx: DecisionFixture, unit: dict) -> list[int]:
    return next((sorted(pair["unit_ids"]) for pair in get_view(client, fx.bundle_id, fx.doc["id"])["pairs"] if unit["id"] in pair["unit_ids"]), [])


def _linked_docs(client: TestClient, fx: DecisionFixture, unit: dict) -> set[int]:
    return {doc_id for doc_id, _ in _linked(client, fx, unit)}


@pytest.mark.parametrize("follow", ["ko", "en", "both"])
def test_follow_keeps_a_one_to_two_pair_with_an_unassigned_member(client: TestClient, follow: str) -> None:
    """1:2 짝(한글 SOP · 영어1 WI · 영어2 미배정) — 어느 따르기든 맺은 짝이 같은 요청 끝에서 풀리지 않는다. both는 미배정 영어2도 두 문서에."""
    fx, ko, en1, en2 = _setup_one_to_two(client)
    assert _create_with(client, fx, [ko, en1, en2]).json()["detail"]["follow_options"] == ["ko", "en", "both"]

    response = _create_with(client, fx, [ko, en1, en2], follow=follow, reason=FOLLOW_REASON)

    assert response.status_code == 201, response.text
    assert sorted(response.json()["pair"]["unit_ids"]) == sorted(_ids(ko, en1, en2))
    assert _pair_members(client, fx, ko) == sorted(_ids(ko, en1, en2))
    expected = {"ko": [{fx.sop_id}] * 3, "en": [{fx.wi_id}, {fx.wi_id}, set()], "both": [{fx.sop_id, fx.wi_id}] * 3}[follow]
    assert [_linked_docs(client, fx, unit) for unit in (ko, en1, en2)] == expected


def test_follow_keeps_the_hold_of_the_followed_side(client: TestClient) -> None:
    """따를 쪽이 보류면 따르기 저장도 보류 — 짝만 맺었는데 확정으로 바뀌거나 사유가 지워지지 않고, 같은 New에 합쳐진 다른 줄도 보류 그대로다."""
    fx, ko, en = _setup_unpaired(client)
    other = find_unit(fx.view, "합성 시료는 4 ℃에서 보관한다.")
    merged = _target("ko", fx.sop_id, [ko, other], slot_key="general_requirements.work", text="합성 목적과 시료 보관.")
    held = save_group(client, fx.bundle_id, _body([_unit_in(ko, revision=_decision(client, fx, ko)["revision"]), _unit_in(other)], [merged], action="hold", hold_reason="Synthetic: check"))
    assert held.status_code == 200, held.text
    _link(client, fx, en, _target("en", fx.wi_id, [en], wi_step=1, wi_part="instruction"))

    response = _create_with(client, fx, [ko, en], follow="ko")

    assert response.status_code == 201, response.text
    states = [(_decision(client, fx, unit)["status"], _decision(client, fx, unit)["hold_reason"]) for unit in (ko, other, en)]
    assert states == [("on_hold", "Synthetic: check")] * 3
    assert _linked_docs(client, fx, en) == {fx.sop_id}


def test_a_pair_the_follow_could_not_settle_is_refused_whole(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    """안전망 — 따르기 뒤에도 운명이 갈려 settle_pairs가 방금 맺은 짝을 풀면 201이 아니라 409이고 아무것도 바뀌지 않는다."""
    fx, ko, en = _setup_unpaired(client)
    _link_apart(client, fx, ko, en)

    async def _skip_follow(*_args: object, **_kwargs: object) -> None:
        return None

    monkeypatch.setattr("app.sop.pairs.follow_links", _skip_follow)
    response = _create_with(client, fx, [ko, en], follow="ko")

    assert _code(response) == (409, "pair_follow_unavailable")
    assert _pair_members(client, fx, ko) == []
    assert (_linked_docs(client, fx, ko), _linked_docs(client, fx, en)) == ({fx.sop_id}, {fx.wi_id})


def test_follow_both_links_a_member_once_per_new_document(client: TestClient) -> None:
    """'둘 다' — 한글 SOP 문장 S1, 영어1 SOP의 다른 문장 S2 · WI, 영어2 미배정이면 영어2는 SOP에 한 번(S1)만, WI에 한 번 이어진다(한 문서 안 중복 없음)."""
    fx = _setup_decisions(client)
    ko, en1, en2 = find_unit(fx.view, "합성 장비를 5분간 예열한다."), find_unit(fx.view, WARM_UP_EN), find_unit(fx.view, RECORDS_EN)
    for pair in fx.view["pairs"]:
        if set(pair["unit_ids"]) & set(_ids(ko, en1, en2)):
            assert _delete(client, _as_pair_fixture(fx), pair["id"]).status_code == 200
    _link(client, fx, ko, _target("ko", fx.sop_id, [ko], slot_key="general_requirements.work"))
    en1_targets = [_target("e1", fx.sop_id, [en1], slot_key="purpose"), _target("e2", fx.wi_id, [en1], wi_step=1, wi_part="instruction")]
    en1_in = _unit_in(en1, revision=_decision(client, fx, en1)["revision"], reason=FOLLOW_REASON)
    assert save_group(client, fx.bundle_id, _body([en1_in], en1_targets)).status_code == 200

    response = _create_with(client, fx, [ko, en1, en2], follow="both", reason=FOLLOW_REASON)

    assert response.status_code == 201, response.text
    assert sorted(doc_id for doc_id, _ in _linked(client, fx, en2)) == sorted([fx.sop_id, fx.wi_id])
    assert _pair_members(client, fx, ko) == sorted(_ids(ko, en1, en2))
