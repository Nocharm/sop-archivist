"""To-be 줄 숨기기 · 보이기(C2 — As-is와 같은 Hide line · Show line, 원칙 4) — op lang과 되돌리기, 그 글의 마지막 출력 언어 줄은
숨기지 않음(tobe_line_hide_last — /lines의 can_hide와 같은 함수), 모양 · 남의 줄 거절, 보인 줄이 비교(Excel · 바뀌지 않음의 To-be
쪽)에 들고 숨긴 줄은 빠짐. 합성 To-be(scripts.synthetic_tobe, 묶음 출력 언어 ko)로."""

from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.sop.line_hide import can_hide_lines
from app.sop.tobe_structure import count_node_lines
from tests.sop_helpers import OWNER
from tests.test_tobe_edit_api import Desk, _edit_payloads, _events, _line_orders, _snapshot
from tests.test_tobe_edit_api import (  # noqa: F401 -- pytest가 이 모듈의 이름으로 픽스처를 찾는다(권한 · 인라인 추출 · 색인 캐시)
    fresh_cache,
    inline_extract,
    permissions,
)


@pytest.fixture
def desk(client: TestClient) -> Desk:
    return Desk(client)


def _ko(lines: list[dict]) -> list[dict]:
    return [line for line in lines if line["lang"] == "ko"]


# --- 판정: 순수 함수 ---


def test_can_hide_lines_keeps_one_output_line_in_each_node_that_holds_them() -> None:
    # 범위는 줄이 바로 든 마디(매핑 대상) — 섹션 1의 제 줄과 그 안 묶음 2의 줄은 따로 센다(As-is가 번호 묶음마다 세는 것과 같다)
    line = SimpleNamespace
    lines = [
        line(id=10, node_id=1, lang="ko"), line(id=11, node_id=1, lang="ko"), line(id=12, node_id=2, lang="ko"),
        line(id=13, node_id=1, lang="en"),
    ]
    counts = count_node_lines(lines, "ko")

    def hide(*picked: SimpleNamespace) -> bool:
        return can_hide_lines(counts, [(item.node_id, item.lang) for item in picked], "ko")

    assert counts == {1: 2, 2: 1}
    assert hide(lines[0])
    assert not hide(*lines[:2])  # 섹션의 제 줄을 모두 숨기면 섹션에 ko 줄이 없다
    assert not hide(lines[2])  # 묶음의 하나뿐인 ko 줄 — 섹션에 ko 줄이 남아도
    assert not hide(lines[3])  # 이미 다른 언어(숨은 줄 · 대신 보인 줄)


# --- 읽기: 판정은 서버가 보낸다 ---


def test_the_lines_carry_can_hide_from_the_hide_check(desk: Desk) -> None:
    definitions = desk.lines(desk.node_id(desk.sop, "3"))
    single = desk.lines(desk.node_id(desk.sop, "1"))
    docinfo = desk.lines(desk.node_id(desk.wi, "part:docinfo"))

    assert all(line["can_hide"] for line in _ko(definitions))
    assert not any(line["can_hide"] for line in definitions if line["lang"] == "en")  # 숨은 줄은 보이기만
    assert [line["can_hide"] for line in _ko(single)] == [False]  # 섹션의 하나뿐인 출력 언어 줄
    # 출력 언어 줄이 없어 다른 언어 줄이 대신 보이는 글(1차 D6) — 숨겨도 뜻이 없다
    assert docinfo and not any(line["hidden"] or line["can_hide"] for line in docinfo)


# --- 숨기기 · 보이기 · 되돌리기 ---


def test_hide_and_show_lines_then_undo_both(desk: Desk) -> None:
    node_id = desk.node_id(desk.sop, "3")
    before_lines = desk.lines(node_id)
    before_count = desk.nodes(desk.sop)["3"]["n_lines"]
    snapshot, orders = _snapshot(desk.sop), _line_orders(desk.sop)
    ko_line = _ko(before_lines)[-1]
    en_line = next(line for line in before_lines if line["lang"] == "en" and line["text"] == "Tare")

    hidden = desk.edit(desk.sop, op="lang", line_ids=[ko_line["id"]], value="en")
    shown = desk.edit(desk.sop, op="lang", line_ids=[en_line["id"]], value="ko")

    assert hidden["changed"] and shown["changed"] and shown["moved_mappings"] == []
    after = {line["id"]: line for line in desk.lines(node_id)}
    assert after[ko_line["id"]]["hidden"] and after[ko_line["id"]]["lang"] == "en"
    assert not after[en_line["id"]]["hidden"] and after[en_line["id"]]["lang"] == "ko"
    node = desk.nodes(desk.sop)["3"]
    assert node["n_lines"] == before_count
    assert node["edited"]["op"] == "lang"
    assert _line_orders(desk.sop) == orders  # 줄 차례 불변식
    payload = _edit_payloads(desk.sop)[0]
    assert payload["lines"] == [{"id": ko_line["id"], "lang": "ko"}] and payload["value"] == "en"
    assert ko_line["text"] not in str(payload)  # 기록에는 id와 값만

    desk.undo(desk.sop)
    desk.undo(desk.sop)

    assert {line["id"]: (line["lang"], line["hidden"]) for line in desk.lines(node_id)} == {
        line["id"]: (line["lang"], line["hidden"]) for line in before_lines
    }
    assert _snapshot(desk.sop) == snapshot
    assert desk.tree(desk.sop)["last_edit"] is None
    assert [(kind, payload["op"]) for kind, payload in _events(desk.bundle_id)] == [
        ("tobe.edit", "lang"), ("tobe.edit", "lang"), ("tobe.undo", "lang"), ("tobe.undo", "lang"),
    ]


def test_a_line_already_in_that_language_changes_nothing(desk: Desk) -> None:
    ko_line = _ko(desk.lines(desk.node_id(desk.sop, "3")))[0]
    revision = desk.revision

    out = desk.edit(desk.sop, op="lang", line_ids=[ko_line["id"]], value="ko")

    assert (out["applied"], out["changed"], out["revision"]) == (True, False, revision)
    assert desk.tree(desk.sop)["last_edit"] is None


def test_hiding_the_last_output_language_line_of_a_section_is_refused(desk: Desk) -> None:
    single = _ko(desk.lines(desk.node_id(desk.sop, "1")))
    five = _ko(desk.lines(desk.node_id(desk.sop, "3")))

    last = desk.post_edit(desk.sop, op="lang", line_ids=[single[0]["id"]], value="en")
    every = desk.post_edit(desk.sop, op="lang", line_ids=[line["id"] for line in five], value="en")
    all_but_one = desk.post_edit(desk.sop, op="lang", line_ids=[line["id"] for line in five[1:]], value="en")

    assert last.status_code == 422 and last.json()["detail"]["code"] == "tobe_line_hide_last"
    assert every.status_code == 422 and every.json()["detail"]["code"] == "tobe_line_hide_last"
    assert all_but_one.status_code == 200, all_but_one.text
    left = desk.lines(desk.node_id(desk.sop, "3"))
    assert [line["id"] for line in left if not line["hidden"]] == [five[0]["id"]]
    assert not next(line for line in left if line["id"] == five[0]["id"])["can_hide"]


@pytest.mark.parametrize("body", [
    {"line_ids": [1]},  # value 없음
    {"line_ids": [], "value": "en"},
    {"line_ids": [1], "value": "fr"},
])
def test_lang_needs_line_ids_and_an_output_language(desk: Desk, body: dict) -> None:
    assert desk.post_edit(desk.sop, op="lang", **body).status_code == 422


def test_a_line_of_another_document_is_not_found(desk: Desk) -> None:
    wi_line = desk.lines(desk.node_id(desk.wi, "ch1/1.1"))[0]

    response = desk.post_edit(desk.sop, op="lang", line_ids=[wi_line["id"]], value="ko")

    assert response.status_code == 404 and response.json()["detail"]["code"] == "tobe_line_not_found"


def test_a_group_keeps_its_own_last_output_language_line(desk: Desk) -> None:
    # 섹션 안 묶음(G1 — 매핑 대상)의 출력 언어 줄을 모두 숨기면 섹션에 줄이 남아도 그 묶음의 글이 다른 언어로 대신 보인다(1차 D6)
    section_id = desk.node_id(desk.sop, "3")
    ko = _ko(desk.lines(section_id))
    group = next(
        node for node in desk.edit(desk.sop, op="start_group", line_ids=[ko[2]["id"]], key="X")["document"]["nodes"]
        if node["hand_start"]
    )
    lines = desk.lines(section_id)
    in_group = [line for line in _ko(lines) if line["node_id"] == group["id"]]
    own = [line for line in _ko(lines) if line["node_id"] == section_id]

    every = desk.post_edit(desk.sop, op="lang", line_ids=[line["id"] for line in in_group], value="en")
    own_all = desk.post_edit(desk.sop, op="lang", line_ids=[line["id"] for line in own], value="en")

    assert len(in_group) == 3 and len(own) == 2
    assert every.status_code == 422 and every.json()["detail"]["code"] == "tobe_line_hide_last"
    assert own_all.status_code == 422 and own_all.json()["detail"]["code"] == "tobe_line_hide_last"
    assert all(line["can_hide"] for line in in_group + own)  # 하나씩은 숨길 수 있다
    desk.edit(desk.sop, op="lang", line_ids=[line["id"] for line in in_group[1:]], value="en")
    left = next(line for line in desk.lines(section_id) if line["id"] == in_group[0]["id"])
    assert not left["hidden"] and not left["can_hide"]


def test_a_picked_title_line_counts_as_a_hidden_line(desk: Desk) -> None:
    # 제목 줄은 펼친 글에 없어 화면이 보내지 않지만, 보내면 숨길 줄로 센다 — 검사를 비켜 가지 않는다
    ko = _ko(desk.lines(desk.node_id(desk.sop, "3")))
    out = desk.edit(desk.sop, op="promote", line_ids=[ko[3]["id"]], label="3.9")
    new = next(node for node in out["document"]["nodes"] if node["path"].split("/")[-1].startswith("edit:"))
    shown = _ko(desk.lines(new["id"]))
    assert ko[3]["id"] not in [line["id"] for line in shown]  # 제목 줄(원칙 1)
    assert len(shown) == 1

    response = desk.post_edit(desk.sop, op="lang", line_ids=[ko[3]["id"]], value="en")

    assert response.status_code == 422 and response.json()["detail"]["code"] == "tobe_line_hide_last"


# --- 읽을 때 따라오는 것 ---


def test_a_shown_line_enters_the_compared_tobe_text_and_a_hidden_one_leaves(desk: Desk) -> None:
    # 결과 Excel의 행(바뀌지 않음 · Change summary)은 비교 보기와 같은 재료(unchanged.CompareInputs)로 To-be 쪽을 읽는다
    node_id = desk.node_id(desk.sop, "3")
    assert desk.save("7.4", node_id).status_code == 200
    lines = desk.lines(node_id)
    ko_line = _ko(lines)[-1]
    en_line = next(line for line in lines if line["lang"] == "en" and line["text"].startswith("Setting the display"))

    def compared() -> list[str]:
        rows = desk.client.get(f"/api/bundles/{desk.bundle_id}/mappings", headers=OWNER).json()["rows"]
        out = desk.client.get(f"/api/bundles/{desk.bundle_id}/mappings/{rows[0]['id']}/compare", headers=OWNER)
        assert out.status_code == 200, out.text
        return [line["text"] for line in out.json()["tobe"]]

    assert ko_line["text"] in compared() and en_line["text"] not in compared()

    desk.edit(desk.sop, op="lang", line_ids=[ko_line["id"]], value="en")
    desk.edit(desk.sop, op="lang", line_ids=[en_line["id"]], value="ko")

    texts = compared()
    assert ko_line["text"] not in texts and en_line["text"] in texts
    assert desk.step_no("7.4") == ["3"]  # Excel 행은 그대로 — 매핑은 건드리지 않는다
