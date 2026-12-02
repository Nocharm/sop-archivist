"""입구 2 — 새 문서를 올리면 생기는 새 문장(절 경로·표·그림), 같은 글자 후보, 한 번에 확정, 수동 짝 맞추기와 편집 뒤 다시 만들기."""

from collections.abc import Awaitable, Callable, Iterator
from contextlib import contextmanager
from types import SimpleNamespace
from typing import NamedTuple

import httpx2
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, event, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import engine
from app.sop.detach import DetachReport
from app.sop.identity_text import normalize_stop_phrase
from app.sop.match import MAX_BULK_MATCH, _plan_targets, sync_new_doc_targets
from app.sop.models import (
    Bundle,
    BundleEvent,
    Document,
    IdentityStopPhrase,
    TargetDoc,
    TargetSentence,
    TargetSource,
    Unit,
)
from app.sop.segment import RULE_HEADING_TARGET, RULE_PARAGRAPH
from tests.access_helpers import run_in_session, update_row
from tests.docx_factory import TINY_PNG, build_docx, make_band_table, make_drawing_run, p, tbl
from tests.sop_helpers import (
    AUTHOR,
    OUTSIDER,
    REVIEWER,
    assign_as_is,
    create_bundle,
    find_unit,
    get_view,
    put_tobe,
    save_group,
    set_members,
    upload,
)
from tests.split_golden.builder import CASES, build_new_bytes

pytestmark = pytest.mark.usefixtures("clean_sop", "legacy_split_rule")

OLD_NAME = "SYNTHETIC_OLD-1_Match.docx"
NEW_NAME = "SYNTHETIC_SOP-M_Match.docx"
TOBE_DOCS = [{"code": "SOP-NEW", "title": "Synthetic SOP", "doc_type": "sop", "parent_code": None}]
TARGET_FIELDS = (
    "id", "kind", "lang", "confirmed_text", "section_path", "order_index", "status", "origin", "change_type",
    "new_unit_id", "parent_target_id", "cell_row", "cell_col", "grid", "revision",
)


class Fixture(NamedTuple):
    bundle_id: int
    sop_id: int
    old_view: dict
    new_doc: dict
    new_view: dict


def _upload_ready(client: TestClient, bundle_id: int, data: bytes, name: str, **kwargs: str) -> dict:
    response = upload(client, bundle_id, data, name, **kwargs)
    assert response.status_code == 201, response.text
    assert response.json()["status"] == "ready", response.json()
    return response.json()


def _upload_new(client: TestClient, bundle_id: int, body: str, **docx: object) -> dict:
    return _upload_ready(client, bundle_id, build_docx(body, **docx), NEW_NAME, side="new", doc_type="sop")


def _setup(client: TestClient, old_body: str, new_body: str) -> Fixture:
    """To-Be(입구 1 SOP 하나)와 옛 문서 하나, 입구 2 새 문서 하나를 올린 묶음."""
    bundle = create_bundle(client, is_synthetic=True)
    response = put_tobe(client, bundle["id"], TOBE_DOCS)
    assert response.status_code == 200, response.text
    sop_id = response.json()["docs"][0]["id"]
    old_doc = _upload_ready(client, bundle["id"], build_docx(old_body), OLD_NAME)
    # 머리말은 새 문장을 만들지 않으니 같은 본문이어도 파일 내용만 다르게 한다(같은 파일은 duplicate_file)
    new_doc = _upload_new(client, bundle["id"], new_body, headers=[p("합성 새 문서")])
    return Fixture(
        bundle["id"], sop_id, get_view(client, bundle["id"], old_doc["id"]), new_doc,
        get_view(client, bundle["id"], new_doc["id"]),
    )


def _load_targets(target_doc_id: int) -> list[dict]:
    """새 문서의 새 문장 — order_index·id 순."""

    async def _load(session: AsyncSession) -> list[dict]:
        rows = await session.scalars(
            select(TargetSentence)
            .where(TargetSentence.target_doc_id == target_doc_id)
            .order_by(TargetSentence.order_index, TargetSentence.id)
        )
        return [{field: getattr(row, field) for field in TARGET_FIELDS} for row in rows]

    return run_in_session(_load)


def _find_target(targets: list[dict], text: str) -> dict:
    (found,) = [target for target in targets if target["confirmed_text"] == text]
    return found


def _get_candidates(client: TestClient, bundle_id: int, headers: dict[str, str] = AUTHOR) -> list[dict]:
    response = client.get(f"/api/bundles/{bundle_id}/match/identical-candidates", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def _bulk_confirm(
    client: TestClient, bundle_id: int, body: dict, headers: dict[str, str] = AUTHOR
) -> httpx2.Response:
    return client.post(f"/api/bundles/{bundle_id}/match/bulk-confirm", json=body, headers=headers)


def _identical_in(candidate: dict, unit_revision: int = 1, target_revision: int = 1) -> dict:
    return {
        "unit_id": candidate["unit_id"], "unit_revision": unit_revision,
        "target_id": candidate["target_id"], "target_revision": target_revision,
    }


def _get_group_by_target(client: TestClient, bundle_id: int, target_id: int) -> dict:
    response = client.get(f"/api/bundles/{bundle_id}/groups/by-target/{target_id}", headers=AUTHOR)
    assert response.status_code == 200, response.text
    return response.json()


def _link(key: str, target: dict, sources: list[dict], **fields: object) -> dict:
    """기존 입구 2 새 문장에 옛 단위를 출처로 붙이는 저장 항목."""
    return {
        "key": key, "id": target["id"], "revision": target["revision"],
        "source_unit_ids": [unit["id"] for unit in sources], **fields,
    }


def _assigned(unit: dict, revision: int = 1) -> dict:
    return {"unit_id": unit["id"], "revision": revision, "disposition": "assigned"}


# ── 새 문서를 올리면 생기는 새 문장 ──────────────────────────────────────────


def test_new_doc_upload_creates_targets_with_section_paths(client: TestClient) -> None:
    bundle = create_bundle(client, is_synthetic=True)
    body = p("1. 준비", "Heading1") + p("합성 장비를 켠다. 합성 시료를 넣는다.")
    new_doc = _upload_new(client, bundle["id"], body, headers=[p("합성 머리말")])
    view = get_view(client, bundle["id"], new_doc["id"])

    targets = _load_targets(new_doc["target_doc_id"])

    assert [(t["confirmed_text"], t["section_path"], t["kind"], t["lang"], t["origin"]) for t in targets] == [
        ("합성 장비를 켠다.", "1. 준비", "sentence", "ko", "new_doc"),
        ("합성 시료를 넣는다.", "1. 준비", "sentence", "ko", "new_doc"),
    ]
    assert [t["new_unit_id"] for t in targets] == [
        find_unit(view, "합성 장비를 켠다.")["id"], find_unit(view, "합성 시료를 넣는다.")["id"],
    ]
    assert {(t["status"], t["change_type"], t["revision"]) for t in targets} == {("unassigned", None, 1)}
    assert targets[0]["order_index"] < targets[1]["order_index"]
    # 제목·머리말 단위는 있지만 새 문장을 만들지 않는다
    assert find_unit(view, "1. 준비")["kind"] == "heading"
    header = find_unit(view, "합성 머리말")
    assert header["id"] not in {t["new_unit_id"] for t in targets}


def test_new_doc_tables_figures_and_nested_paths(client: TestClient) -> None:
    """하위 제목은 " › "로 쌓이고 같은 단계 제목이 나오면 갈린다. 데이터 표는 표 새 문장 + 칸 새 문장, 그림은 그림 새 문장."""
    bundle = create_bundle(client, is_synthetic=True)
    body = (
        p("1. 준비", "Heading1")
        + p("1.1 장비", "Heading2")
        + p("합성 장비를 켠다.")
        + p("2. 기록", "Heading1")
        + tbl([["항목", "Item"], ["합성 값", "Synthetic value"]])
        + f"<w:p>{make_drawing_run('image1.png')}</w:p>"
        + p("그림 1 합성 장비", "Caption")
    )
    new_doc = _upload_new(client, bundle["id"], body, media={"image1.png": TINY_PNG})
    view = get_view(client, bundle["id"], new_doc["id"])
    table_unit = next(unit for unit in view["units"] if unit["kind"] == "table")
    figure_unit = next(unit for unit in view["units"] if unit["kind"] == "figure")

    targets = _load_targets(new_doc["target_doc_id"])

    sentence, table, *cells, figure, caption = targets
    assert (sentence["confirmed_text"], sentence["section_path"]) == ("합성 장비를 켠다.", "1. 준비 › 1.1 장비")
    assert (table["kind"], table["lang"], table["confirmed_text"], table["grid"], table["section_path"]) == (
        "table", "neutral", "", {"rows": 2, "cols": 2}, "2. 기록",
    )
    assert (table["new_unit_id"], table["parent_target_id"]) == (table_unit["id"], None)
    assert [(c["confirmed_text"], c["lang"], c["cell_row"], c["cell_col"], c["parent_target_id"]) for c in cells] == [
        ("항목", "ko", 0, 0, table["id"]),
        ("Item", "en", 0, 1, table["id"]),
        ("합성 값", "ko", 1, 0, table["id"]),
        ("Synthetic value", "en", 1, 1, table["id"]),
    ]
    assert [c["new_unit_id"] for c in cells] == [find_unit(view, c["confirmed_text"])["id"] for c in cells]
    assert {(c["kind"], c["section_path"]) for c in cells} == {("sentence", "2. 기록")}
    assert (figure["kind"], figure["lang"], figure["confirmed_text"], figure["new_unit_id"]) == (
        "figure", "neutral", "", figure_unit["id"],
    )
    # 캡션은 제 단위의 새 문장이고 그림 새 문장 아래 칸 좌표 없이 붙는다
    caption_unit = find_unit(view, "그림 1 합성 장비")
    assert (caption["kind"], caption["confirmed_text"], caption["new_unit_id"], caption["parent_target_id"]) == (
        "sentence", "그림 1 합성 장비", caption_unit["id"], figure["id"],
    )
    assert (caption["cell_row"], caption["cell_col"]) == (None, None)
    assert [t["order_index"] for t in targets] == sorted(t["order_index"] for t in targets)


def test_written_new_doc_caption_is_a_child_of_its_figure(client: TestClient) -> None:
    """입구 2 캡션 새 문장은 표·그림 새 문장의 자식(칸 좌표 없음)이다 — 최상위 캡션 새 문장은 만들지 않는다."""
    bundle = create_bundle(client, is_synthetic=True)
    body = (
        p("표 1 합성 기록", "Caption")
        + tbl([["항목", "Item"], ["합성 값", "Synthetic value"]])
        + f"<w:p>{make_drawing_run('image1.png')}</w:p>"
        + p("그림 1 합성 장비", "Caption")
    )
    new_doc = _upload_new(client, bundle["id"], body, media={"image1.png": TINY_PNG})
    view = get_view(client, bundle["id"], new_doc["id"])
    captions = {unit["id"]: unit for unit in view["units"] if unit["kind"] == "caption"}

    targets = _load_targets(new_doc["target_doc_id"])

    by_unit = {target["new_unit_id"]: target for target in targets}
    bundle_targets = {target["kind"]: target for target in targets if target["kind"] in ("table", "figure")}
    assert len(captions) == 2
    for unit_id, unit in captions.items():
        target = by_unit[unit_id]
        expected_parent = bundle_targets["table" if unit["text"].startswith("표") else "figure"]
        assert (target["kind"], target["lang"], target["confirmed_text"]) == ("sentence", unit["lang"], unit["text"])
        assert (target["parent_target_id"], target["cell_row"], target["cell_col"]) == (expected_parent["id"], None, None)
    # 부모 없는 캡션 새 문장은 없다
    assert {t["new_unit_id"] for t in targets if t["parent_target_id"] is None} & captions.keys() == set()


def test_caption_of_a_bundle_without_a_target_gets_none() -> None:
    """묶음 단위가 새 문장을 갖지 않으면(머리말의 그림) 그 캡션도 새 문장이 없다 — 최상위 캡션 새 문장으로 떨어지지 않는다."""
    base = {
        "text": "", "lang": "neutral", "group_unit_id": None, "unit_row_index": None, "heading_level": None,
        "block_row_index": None, "block_col_index": None, "n_rows": None, "n_cols": None, "split_rule": 1,
    }
    figure = SimpleNamespace(**{**base, "id": 1, "kind": "figure", "part": "header"})
    caption = SimpleNamespace(**{
        **base, "id": 2, "kind": "caption", "part": "body", "text": "그림 1 합성 장비", "lang": "ko", "group_unit_id": 1,
    })
    sentence = SimpleNamespace(**{**base, "id": 3, "kind": "sentence", "part": "body", "text": "합성 장비를 켠다.", "lang": "ko"})

    wants = _plan_targets([caption, sentence, figure])

    assert [want.unit_id for want in wants] == [sentence.id]


def test_clause_number_headings_set_level_one_without_styles(client: TestClient) -> None:
    """제목 스타일이 없는 문서는 조항 번호만 있는 줄을 1단계 제목으로 본다 — 다음 번호가 앞 절을 닫는다."""
    bundle = create_bundle(client, is_synthetic=True)
    body = p("1.") + p("합성 장비를 켠다.") + p("2.") + p("합성 시료를 넣는다.")
    new_doc = _upload_new(client, bundle["id"], body)

    targets = _load_targets(new_doc["target_doc_id"])

    assert [(t["confirmed_text"], t["section_path"]) for t in targets] == [
        ("합성 장비를 켠다.", "1."), ("합성 시료를 넣는다.", "2."),
    ]


def _upload_golden(client: TestClient, bundle_id: int, key: str) -> dict:
    return _upload_ready(client, bundle_id, build_new_bytes(CASES[key]), NEW_NAME, side="new", doc_type="sop")


@pytest.fixture
def paragraph_split_rule(legacy_split_rule: None, monkeypatch: pytest.MonkeyPatch) -> None:
    """이 파일의 다른 시험과 달리 지금 올리는 문서의 규칙(2)으로 쪼갠다."""
    monkeypatch.setattr("app.sop.ingest.NEW_SPLIT_RULE", RULE_PARAGRAPH)


@pytest.mark.usefixtures("paragraph_split_rule")
def test_band_headings_of_a_new_document_nest_in_the_section_path(client: TestClient) -> None:
    """New의 띠 표도 제목 줄이 되고(R4), 띠 표 번호의 단계가 절 경로에 쌓인다."""
    bundle = create_bundle(client, is_synthetic=True)

    new_doc = _upload_golden(client, bundle["id"], "G13")

    targets = _load_targets(new_doc["target_doc_id"])
    assert [(t["kind"], t["confirmed_text"], t["section_path"]) for t in targets] == [
        ("sentence", "탱크를 비운다.", "5 절차"), ("sentence", "밸브를 닫는다.", "5 절차 › 5.1 준비"),
    ]


@pytest.mark.usefixtures("paragraph_split_rule")
def test_band_and_styled_headings_share_the_section_path(client: TestClient) -> None:
    """띠 표와 제목 스타일을 섞어 쓴 문서 — 스타일 단계와 띠 표 단계가 한 줄로 쌓인다."""
    bundle = create_bundle(client, is_synthetic=True)
    body = p("5. 절차", "Heading1") + make_band_table("5.1", "준비") + p("탱크를 비운다.") + p("6. 기록", "Heading1") + p("결과를 적는다.")

    new_doc = _upload_new(client, bundle["id"], body)

    assert [t["section_path"] for t in _load_targets(new_doc["target_doc_id"])] == ["5. 절차 › 5.1 준비", "6. 기록"]


@pytest.mark.usefixtures("paragraph_split_rule")
def test_band_levels_keep_numberless_clause_lines_out_of_the_section_path(client: TestClient) -> None:
    """띠 표가 절을 정하는 문서(제목 스타일 없음)의 조항 번호만 든 줄은 1단계 제목으로 서지 않는다 — 스타일 제목이 있는 문서와 같다."""
    bundle = create_bundle(client, is_synthetic=True)
    body = make_band_table("5", "절차") + make_band_table("5.1", "준비") + p("5.1.1") + p("탱크를 비운다.")

    new_doc = _upload_new(client, bundle["id"], body)

    view = get_view(client, bundle["id"], new_doc["id"])
    assert find_unit(view, "5.1.1")["kind"] == "heading"
    assert [t["section_path"] for t in _load_targets(new_doc["target_doc_id"])] == ["5 절차 › 5.1 준비"]


@pytest.mark.usefixtures("paragraph_split_rule")
def test_a_new_heading_clause_makes_linkable_sentences(client: TestClient) -> None:
    """제목 스타일로 쓴 긴 조항은 New에서도 문장이 되어(R4) 새 문장이 생기고 Old 줄을 이어 확정한다."""
    bundle_id = create_bundle(client, is_synthetic=True)["id"]
    old = _upload_ready(client, bundle_id, CASES["G11"].build(), OLD_NAME)
    new_doc = _upload_golden(client, bundle_id, "G11")
    targets = _load_targets(new_doc["target_doc_id"])
    assert [(t["lang"], t["confirmed_text"], t["section_path"]) for t in targets] == [
        ("ko", "5.1 배출 밸브를 모두 닫는다. 닫힌 것을 확인한다.", "5. 절차"),
        ("en", "Close all drain valves. Confirm that they are closed.", "5. 절차"),
    ]

    units = [find_unit(get_view(client, bundle_id, old["id"]), t["confirmed_text"]) for t in targets]
    body = {
        "action": "confirm", "units": [_assigned(unit) for unit in units],
        "targets": [_link(t["lang"], t, [unit]) for t, unit in zip(targets, units, strict=True)],
    }
    response = save_group(client, bundle_id, body)

    assert response.status_code == 200, response.text
    assert {t["status"] for t in _load_targets(new_doc["target_doc_id"])} == {"confirmed"}


def test_rule_1_new_documents_keep_their_headings(client: TestClient) -> None:
    """이미 올린 New(규칙 1)는 제목 조항은 제목, 띠 표는 표 그대로다 — 사람이 띠 표를 벗겨도 절 경로는 전처럼 쌓이지 않는다."""
    bundle_id = create_bundle(client, is_synthetic=True)["id"]
    clause = _upload_golden(client, bundle_id, "G11")
    assert [unit["kind"] for unit in get_view(client, bundle_id, clause["id"])["units"]] == ["heading", "heading"]
    assert _load_targets(clause["target_doc_id"]) == []

    band = _upload_ready(
        client, bundle_id, build_new_bytes(CASES["G13"]), "SYNTHETIC_SOP-B_Band.docx", side="new", doc_type="sop"
    )
    view = get_view(client, bundle_id, band["id"])
    assert [table["is_layout"] for table in view["tables"]] == [False, False]
    assert [t["kind"] for t in _load_targets(band["target_doc_id"]) if t["parent_target_id"] is None] == [
        "table", "sentence", "table", "sentence",
    ]

    for table in view["tables"]:
        revision = get_view(client, bundle_id, band["id"])["document"]["revision"]
        response = client.post(
            f"/api/bundles/{bundle_id}/documents/{band['id']}/edits",
            json={"revision": revision, "op": {"type": "set_layout_table", "table_id": table["id"], "is_layout": True}},
            headers=AUTHOR,
        )
        assert response.status_code == 200, response.text
    assert [(t["confirmed_text"], t["section_path"]) for t in _load_targets(band["target_doc_id"])] == [
        ("탱크를 비운다.", "5 절차"), ("밸브를 닫는다.", "5.1 준비"),
    ]


# ── 새로 올린 New 문서의 제목 새 문장(v1.6.50 F8) ─────────────────────────────

HEADED_BODY = (
    p("1. 준비", "Heading1") + p("1.1 장비", "Heading2") + p("합성 장비를 켠다.")
    + p("2. 기록", "Heading1") + p("합성 기록을 남긴다.")
)


@pytest.fixture
def heading_split_rule(legacy_split_rule: None, monkeypatch: pytest.MonkeyPatch) -> None:
    """지금 올리는 문서의 규칙(3) — New 제목도 새 문장을 갖는다."""
    monkeypatch.setattr("app.sop.ingest.NEW_SPLIT_RULE", RULE_HEADING_TARGET)


@pytest.mark.usefixtures("heading_split_rule")
def test_headings_of_a_newly_uploaded_document_are_targets(client: TestClient) -> None:
    """규칙 3으로 올린 New 문서는 제목도 새 문장이다(F8-R1) — 문서 순서 그대로, 절 경로는 그 제목까지. 머리말의 제목은 만들지 않는다."""
    bundle = create_bundle(client, is_synthetic=True)

    new_doc = _upload_new(client, bundle["id"], HEADED_BODY, headers=[p("합성 머리말", "Heading1")])

    view = get_view(client, bundle["id"], new_doc["id"])
    assert view["extraction"]["split_rule"] == RULE_HEADING_TARGET == 3
    targets = _load_targets(new_doc["target_doc_id"])
    assert [(t["kind"], t["confirmed_text"], t["section_path"]) for t in targets] == [
        ("heading", "1. 준비", "1. 준비"),
        ("heading", "1.1 장비", "1. 준비 › 1.1 장비"),
        ("sentence", "합성 장비를 켠다.", "1. 준비 › 1.1 장비"),
        ("heading", "2. 기록", "2. 기록"),
        ("sentence", "합성 기록을 남긴다.", "2. 기록"),
    ]
    assert [t["order_index"] for t in targets] == [0, 1, 2, 3, 4]
    assert [t["new_unit_id"] for t in targets] == [find_unit(view, t["confirmed_text"])["id"] for t in targets]
    assert {(t["lang"], t["status"], t["origin"], t["parent_target_id"]) for t in targets} == {("ko", "unassigned", "new_doc", None)}


# 같은 글 후보는 정규화 뒤 5자부터다(D6) — 번호를 뗀 제목이 그보다 길어야 후보에 나온다
LINK_HEADING = "1. 합성 장비 준비 절차"
LINK_OLD_BODY = p(LINK_HEADING, "Heading1") + p("합성 장비를 켠다.")
LINK_NEW_BODY = p(LINK_HEADING, "Heading1") + p("합성 장비를 켜고 기록한다.")


@pytest.mark.usefixtures("heading_split_rule")
def test_a_new_heading_links_like_a_sentence(client: TestClient) -> None:
    """제목 새 문장은 문장과 같은 길로 잇는다(F8-R2) — 같은 글 후보 · 비슷한 후보에 나오고, 저장하면 그대로, 글을 다르게 보내면 잠김."""
    fx = _setup(client, LINK_OLD_BODY, LINK_NEW_BODY)
    targets = _load_targets(fx.new_doc["target_doc_id"])
    heading, old_heading = _find_target(targets, LINK_HEADING), find_unit(fx.old_view, LINK_HEADING)

    candidates = _get_candidates(client, fx.bundle_id)
    nearby = client.get(f"/api/bundles/{fx.bundle_id}/units/{old_heading['id']}/new-candidates", headers=AUTHOR)

    assert (old_heading["id"], heading["id"]) in {(c["unit_id"], c["target_id"]) for c in candidates}
    assert nearby.status_code == 200, nearby.text
    assert heading["id"] in {candidate["target_id"] for candidate in nearby.json()}
    locked = save_group(client, fx.bundle_id, {
        "action": "confirm", "units": [_assigned(old_heading)],
        "targets": [_link("h", heading, [old_heading], kind="heading", text="1. 합성 장비 준비물")],
    })
    assert (locked.status_code, locked.json()["detail"]["reason"]) == (422, "match_target_locked")
    response = save_group(client, fx.bundle_id, {
        "action": "confirm", "units": [_assigned(old_heading)], "targets": [_link("h", heading, [old_heading], kind="heading")],
    })
    assert response.status_code == 200, response.text
    saved = _find_target(_load_targets(fx.new_doc["target_doc_id"]), LINK_HEADING)
    assert (saved["kind"], saved["status"], saved["change_type"], saved["lang"]) == ("heading", "confirmed", "as_is", "ko")


@pytest.mark.usefixtures("heading_split_rule")
def test_a_heading_saves_without_its_kind_like_a_sentence(client: TestClient) -> None:
    """종류를 싣지 않은 요청(화면의 신규 표시 · 여러 줄 잇기가 문장에 보내던 꼴)도 제목 새 문장에 그대로 된다 — 종류를 틀리게 실으면 잠김."""
    fx = _setup(client, LINK_OLD_BODY, LINK_NEW_BODY + p("2. 합성 새 절", "Heading1"))
    targets = _load_targets(fx.new_doc["target_doc_id"])
    linked, fresh, old_heading = _find_target(targets, LINK_HEADING), _find_target(targets, "2. 합성 새 절"), find_unit(fx.old_view, LINK_HEADING)

    wrong = save_group(client, fx.bundle_id, {"action": "confirm", "units": [], "targets": [_link("n", fresh, [], kind="sentence")]})
    marked = save_group(client, fx.bundle_id, {"action": "confirm", "units": [], "targets": [_link("n", fresh, [])]})
    joined = save_group(client, fx.bundle_id, {
        "action": "confirm", "units": [_assigned(old_heading)], "targets": [_link("h", linked, [old_heading])],
    })

    assert (wrong.status_code, wrong.json()["detail"]["reason"]) == (422, "match_target_locked")
    assert (marked.status_code, joined.status_code) == (200, 200), (marked.text, joined.text)
    after = _load_targets(fx.new_doc["target_doc_id"])
    assert [(t["kind"], t["status"], t["change_type"]) for t in (_find_target(after, "2. 합성 새 절"), _find_target(after, LINK_HEADING))] == [
        ("heading", "confirmed", "new"), ("heading", "confirmed", "as_is"),
    ]


@pytest.mark.usefixtures("heading_split_rule")
def test_a_heading_target_cannot_be_made_by_a_save(client: TestClient) -> None:
    """제목 새 문장은 새로 올린 New 문서의 제목에서만 생긴다 — 입구 1 문서에 heading 종류로 새로 만들 수 없다."""
    fx = _setup(client, LINK_OLD_BODY, LINK_NEW_BODY)
    old_heading = find_unit(fx.old_view, LINK_HEADING)

    response = save_group(client, fx.bundle_id, {
        "action": "confirm", "units": [_assigned(old_heading)],
        "targets": [{
            "key": "h", "target_doc_id": fx.sop_id, "slot_key": "purpose", "kind": "heading", "lang": "ko",
            "source_unit_ids": [old_heading["id"]],
        }],
    })

    assert (response.status_code, response.json()["detail"]["reason"]) == (422, "kind_locked")


@pytest.mark.usefixtures("heading_split_rule")
def test_bulk_confirm_takes_an_identical_heading_pair(client: TestClient) -> None:
    """같은 글 모아 확정도 제목 짝을 받는다(4-B의 길에 제목 포함)."""
    fx = _setup(client, LINK_OLD_BODY, LINK_NEW_BODY)
    heading = _find_target(_load_targets(fx.new_doc["target_doc_id"]), LINK_HEADING)
    (candidate,) = [c for c in _get_candidates(client, fx.bundle_id) if c["target_id"] == heading["id"]]

    response = _bulk_confirm(client, fx.bundle_id, {"identical": [_identical_in(candidate)]})

    assert response.status_code == 200, response.text
    saved = _find_target(_load_targets(fx.new_doc["target_doc_id"]), LINK_HEADING)
    assert (saved["kind"], saved["status"], saved["change_type"]) == ("heading", "confirmed", "as_is")


@pytest.mark.usefixtures("paragraph_split_rule")
def test_editing_an_old_rule_document_never_makes_heading_targets(client: TestClient) -> None:
    """이미 올린 New 문서(규칙 2)는 편집해 새 문장을 다시 맞춰도 제목 새 문장이 생기지 않고 차례가 밀리지 않는다(F8-R1 · Review Focus 4)."""
    bundle = create_bundle(client, is_synthetic=True)
    new_doc = _upload_new(client, bundle["id"], HEADED_BODY)
    view = get_view(client, bundle["id"], new_doc["id"])
    assert view["extraction"]["split_rule"] == RULE_PARAGRAPH
    before = _load_targets(new_doc["target_doc_id"])
    assert [(t["kind"], t["confirmed_text"], t["order_index"]) for t in before] == [
        ("sentence", "합성 장비를 켠다.", 0), ("sentence", "합성 기록을 남긴다.", 1),
    ]

    # 편집 길(제목 → 문장 → 제목, 편집마다 sync_new_doc_targets)과, 아무것도 바꾸지 않고 다시 맞추기
    def _set_heading(text: str, heading: bool) -> None:
        now = get_view(client, bundle["id"], new_doc["id"])
        response = client.post(
            f"/api/bundles/{bundle['id']}/documents/{new_doc['id']}/edits",
            json={
                "revision": now["document"]["revision"],
                "op": {"type": "set_heading", "unit_ids": [find_unit(now, text)["id"]], "heading": heading},
            },
            headers=AUTHOR,
        )
        assert response.status_code == 200, response.text

    _set_heading("1.1 장비", False)
    shifted = _load_targets(new_doc["target_doc_id"])
    assert [(t["kind"], t["confirmed_text"], t["order_index"]) for t in shifted] == [
        ("sentence", "1.1 장비", 0), ("sentence", "합성 장비를 켠다.", 1), ("sentence", "합성 기록을 남긴다.", 2),
    ]
    _set_heading("1.1 장비", True)

    async def _nothing(session: AsyncSession) -> Edit:
        return Edit([], [])

    _sync_after(new_doc["id"], _nothing)

    after = _load_targets(new_doc["target_doc_id"])
    assert [(t["id"], t["kind"], t["order_index"], t["section_path"]) for t in after] == [
        (t["id"], "sentence", t["order_index"], t["section_path"]) for t in before
    ]


@pytest.mark.usefixtures("heading_split_rule")
def test_turning_a_heading_into_sentences_swaps_its_target(client: TestClient) -> None:
    """규칙 3 문서의 제목을 문장으로 바꾸면 제목 새 문장이 문장 새 문장으로 바뀌고 차례는 단위 순서 그대로다."""
    bundle = create_bundle(client, is_synthetic=True)
    new_doc = _upload_new(client, bundle["id"], HEADED_BODY)
    view = get_view(client, bundle["id"], new_doc["id"])

    response = client.post(
        f"/api/bundles/{bundle['id']}/documents/{new_doc['id']}/edits",
        json={
            "revision": view["document"]["revision"],
            "op": {"type": "set_heading", "unit_ids": [find_unit(view, "1.1 장비")["id"]], "heading": False},
        },
        headers=AUTHOR,
    )

    assert response.status_code == 200, response.text
    targets = _load_targets(new_doc["target_doc_id"])
    assert [(t["kind"], t["confirmed_text"], t["section_path"], t["order_index"]) for t in targets] == [
        ("heading", "1. 준비", "1. 준비", 0),
        ("sentence", "1.1 장비", "1. 준비", 1),
        ("sentence", "합성 장비를 켠다.", "1. 준비", 2),
        ("heading", "2. 기록", "2. 기록", 3),
        ("sentence", "합성 기록을 남긴다.", "2. 기록", 4),
    ]


def test_deleting_new_doc_removes_its_unassigned_targets(client: TestClient) -> None:
    bundle = create_bundle(client, is_synthetic=True)
    new_doc = _upload_new(client, bundle["id"], p("합성 장비를 켠다."))
    assert len(_load_targets(new_doc["target_doc_id"])) == 1

    deleted = client.delete(
        f"/api/bundles/{bundle['id']}/documents/{new_doc['id']}", params={"revision": 1}, headers=AUTHOR
    )

    assert deleted.status_code == 204, deleted.text
    assert _load_targets(new_doc["target_doc_id"]) == []


# ── 같은 글자 후보 ────────────────────────────────────────────────────────────


def _candidate(fx: Fixture, targets: list[dict], old_text: str, new_text: str, shape: str, lang: str = "ko") -> dict:
    """같은 글 후보 한 줄의 기대 모습 — Old 글과 New 글은 모양(번호 · 글머리)이 달라도 된다. 같은 글이 여러 번이면 _pairs_of를 쓴다."""
    target = _find_target(targets, new_text)
    return {
        "unit_id": find_unit(fx.old_view, old_text)["id"], "target_id": target["id"], "lang": lang, "text": new_text,
        "unit_revision": 1, "target_revision": target["revision"], "parent_target_id": None, "place": None, "shape": shape,
        "loose": False,
    }


def _pairs_of(fx: Fixture, targets: list[dict], text: str) -> set[tuple[int, int]]:
    """그 글의 Old 단위 × New 문장 전부 — 1:다 · 다:1 후보는 짝마다 한 줄이다."""
    unit_ids = [unit["id"] for unit in fx.old_view["units"] if unit["text"] == text]
    return {(unit_id, target["id"]) for unit_id in unit_ids for target in targets if target["confirmed_text"] == text}


def test_identical_candidates_pair_one_to_many_and_many_to_one(client: TestClient) -> None:
    """같은 글이 한쪽에만 여러 번이면 후보다(F6-R2) — 1:1(장비 · 기록), 다:1(시료), 1:다(뚜껑). 양쪽 모두 여러 번(라벨)은 사람 몫이라 빠진다.

    줄은 Old 단위 × New 문장 짝마다 하나이고 shape가 묶음의 모양을 알린다. 이미 정한 줄은 수에서도 빠진다(Review Focus 2).
    """
    old_body = (
        p("합성 장비를 켠다.") + p("합성 시료를 넣는다.") + p("합성 시료를 넣는다.")
        + p("합성 뚜껑을 닫는다.") + p("합성 기록을 남긴다.") + p("합성 라벨을 붙인다.") + p("합성 라벨을 붙인다.")
    )
    new_body = (
        p("합성 장비를 켠다.") + p("합성 시료를 넣는다.") + p("합성 뚜껑을 닫는다.") + p("합성 뚜껑을 닫는다.")
        + p("합성 기록을 남긴다.") + p("합성 라벨을 붙인다.") + p("합성 라벨을 붙인다.") + p("합성 봉인을 확인한다.")
    )
    fx = _setup(client, old_body, new_body)
    targets = _load_targets(fx.new_doc["target_doc_id"])

    candidates = _get_candidates(client, fx.bundle_id)

    by_shape: dict[str, set[tuple[int, int]]] = {}
    for candidate in candidates:
        by_shape.setdefault(candidate["shape"], set()).add((candidate["unit_id"], candidate["target_id"]))
    assert by_shape == {
        "one_to_one": _pairs_of(fx, targets, "합성 장비를 켠다.") | _pairs_of(fx, targets, "합성 기록을 남긴다."),
        "many_to_one": _pairs_of(fx, targets, "합성 시료를 넣는다."),
        "one_to_many": _pairs_of(fx, targets, "합성 뚜껑을 닫는다."),
    }
    assert [len(pairs) for pairs in by_shape.values()] == [2, 2, 2]
    assert not any(candidate["loose"] for candidate in candidates)  # 글자가 같은 되풀이는 앞머리만 다른 묶음이 아니다
    # 옛 단위 순 — 화면이 문서 차례로 읽는다
    order = [unit["id"] for unit in fx.old_view["units"]]
    assert [order.index(candidate["unit_id"]) for candidate in candidates] == sorted(
        order.index(candidate["unit_id"]) for candidate in candidates
    )
    # 두 revision이 실려 있어 화면이 확정 전에 후보마다 묶음을 다시 부르지 않는다
    assert candidates[0] == _candidate(fx, targets, "합성 장비를 켠다.", "합성 장비를 켠다.", "one_to_one")

    # 시료 하나를 정하면 남은 시료 하나와 New 하나는 1:1이 된다. 뚜껑 New 하나에 출처가 생기면 뚜껑도 1:1이다
    first_sample = next(unit for unit in fx.old_view["units"] if unit["text"] == "합성 시료를 넣는다.")
    assign_as_is(client, fx.bundle_id, first_sample, fx.sop_id, slot_key="scope")
    assign_as_is(client, fx.bundle_id, find_unit(fx.old_view, "합성 기록을 남긴다."), fx.sop_id, slot_key="scope")
    after = _get_candidates(client, fx.bundle_id)
    assert {candidate["text"]: candidate["shape"] for candidate in after} == {
        "합성 장비를 켠다.": "one_to_one", "합성 시료를 넣는다.": "one_to_one", "합성 뚜껑을 닫는다.": "one_to_many",
    }


def test_identical_candidates_ignore_numbers_bullets_and_shapes(client: TestClient) -> None:
    """번호 · 글머리 · 겹친 공백 · 따옴표와 대시 모양 · 끝 마침표만 다른 문장은 같은 글이다(F6-R1). 낱말이 다르면 아니다."""
    old_body = (
        p("1.1 합성 장비를 켠다.") + p("\u2022 합성 시료를 넣는다") + p("합성 \u201c뚜껑\u201d을  닫는다.")
        + p("C-1 합성 온도를 2\u20138도로 맞춘다.") + p("합성 기록을 남긴다.")
    )
    new_body = (
        p("7.2 합성 장비를 켠다") + p("합성 시료를 넣는다.") + p('합성 "뚜껑"을 닫는다')
        + p("\u2460 합성 온도를 2-8도로 맞춘다") + p("합성 기록을 남겼다.")
    )
    fx = _setup(client, old_body, new_body)
    targets = _load_targets(fx.new_doc["target_doc_id"])

    candidates = _get_candidates(client, fx.bundle_id)

    assert candidates == [
        _candidate(fx, targets, "1.1 합성 장비를 켠다.", "7.2 합성 장비를 켠다", "one_to_one"),
        _candidate(fx, targets, "\u2022 합성 시료를 넣는다", "합성 시료를 넣는다.", "one_to_one"),
        _candidate(fx, targets, "합성 \u201c뚜껑\u201d을  닫는다.", '합성 "뚜껑"을 닫는다', "one_to_one"),
        _candidate(fx, targets, "C-1 합성 온도를 2\u20138도로 맞춘다.", "\u2460 합성 온도를 2-8도로 맞춘다", "one_to_one"),
    ]


def test_exactly_equal_sentences_pair_first(client: TestClient) -> None:
    """글자가 똑같은 것이 양쪽에 하나씩이면 그 둘이 먼저 1:1이다 — 앞머리(절 번호 · 농도 · 설비 번호)만 다른 문장끼리 섞이지 않는다.

    안 바뀐 문서를 양쪽에 올려도 줄마다 제 짝이 나온다(정규화하면 같은 글이 양쪽에 여럿이라 다:다로 빠지던 것).
    """
    lines = (
        "6.1.3 합성 기록서에 기록한다.", "6.2.3 합성 기록서에 기록한다.", "0.1 N 합성 염산을 가한다.",
        "0.5 N 합성 염산을 가한다.", "T-101 합성 탱크를 비운다.", "T-102 합성 탱크를 비운다.",
    )
    body = "".join(p(line) for line in lines)
    fx = _setup(client, body, body)
    targets = _load_targets(fx.new_doc["target_doc_id"])

    candidates = _get_candidates(client, fx.bundle_id)

    assert candidates == [_candidate(fx, targets, line, line, "one_to_one") for line in lines]


def test_an_exact_pair_keeps_its_look_alike_out(client: TestClient) -> None:
    """Old "T-101 …" 하나와 New "T-101 …" · "T-102 …" — 글자가 같은 T-101끼리만 후보다. T-102는 다른 탱크라 1:다로 묶지 않는다."""
    fx = _setup(
        client, p("T-101 합성 탱크의 밸브를 연다."), p("T-101 합성 탱크의 밸브를 연다.") + p("T-102 합성 탱크의 밸브를 연다."),
    )
    targets = _load_targets(fx.new_doc["target_doc_id"])

    candidates = _get_candidates(client, fx.bundle_id)

    assert candidates == [
        _candidate(fx, targets, "T-101 합성 탱크의 밸브를 연다.", "T-101 합성 탱크의 밸브를 연다.", "one_to_one"),
    ]


def test_a_group_that_differs_only_in_its_heads_is_loose(client: TestClient) -> None:
    """앞머리(번호 · 라벨)를 떼야만 같은 1:다 · 다:1 묶음은 loose다 — 제안은 하되 판이 기본으로 담지 않는다. 1:1은 loose가 아니다."""
    old_body = p("T-100 합성 탱크의 밸브를 연다.") + p("5.1 합성 시료를 넣는다.") + p("5.2 합성 시료를 넣는다.") + p("3.1 합성 장비를 켠다.")
    new_body = (
        p("T-101 합성 탱크의 밸브를 연다.") + p("T-102 합성 탱크의 밸브를 연다.") + p("\u2022 합성 시료를 넣는다") + p("4.1 합성 장비를 켠다.")
    )
    fx = _setup(client, old_body, new_body)

    candidates = _get_candidates(client, fx.bundle_id)

    assert {(candidate["text"], candidate["shape"], candidate["loose"]) for candidate in candidates} == {
        ("T-101 합성 탱크의 밸브를 연다.", "one_to_many", True),
        ("T-102 합성 탱크의 밸브를 연다.", "one_to_many", True),
        ("\u2022 합성 시료를 넣는다", "many_to_one", True),
        ("4.1 합성 장비를 켠다.", "one_to_one", False),
    }
    assert len(candidates) == 5


def test_a_pair_left_over_by_its_exact_siblings_is_loose(client: TestClient) -> None:
    """글자가 같은 형제(T-101 · T-102)가 먼저 짝을 맺고 남은 "T-103 …" ↔ "T-104 …"는 1:1이어도 loose다 — 다른 탱크이기 쉽다.

    형제 없이 홀로 선 1:1(번호만 다시 매긴 문장)은 loose가 아니다.
    """
    old_body = "".join(p(f"T-10{n} 합성 탱크의 밸브를 연다.") for n in (1, 2, 3)) + p("3.1 합성 장비를 켠다.")
    new_body = "".join(p(f"T-10{n} 합성 탱크의 밸브를 연다.") for n in (1, 2, 4)) + p("4.1 합성 장비를 켠다.")
    fx = _setup(client, old_body, new_body)
    units = {unit["id"]: unit["text"] for unit in fx.old_view["units"]}

    candidates = _get_candidates(client, fx.bundle_id)

    assert [(units[candidate["unit_id"]], candidate["text"], candidate["shape"], candidate["loose"]) for candidate in candidates] == [
        ("T-101 합성 탱크의 밸브를 연다.", "T-101 합성 탱크의 밸브를 연다.", "one_to_one", False),
        ("T-102 합성 탱크의 밸브를 연다.", "T-102 합성 탱크의 밸브를 연다.", "one_to_one", False),
        ("T-103 합성 탱크의 밸브를 연다.", "T-104 합성 탱크의 밸브를 연다.", "one_to_one", True),
        ("3.1 합성 장비를 켠다.", "4.1 합성 장비를 켠다.", "one_to_one", False),
    ]


def test_a_decimal_led_pair_is_not_recorded_as_is(client: TestClient) -> None:
    """소수로 시작하는 문장은 번호 칸이 소수를 번호로 읽어 같은 글 1:1 후보가 된다 — 저장하면 서버가 글을 견주어 '그대로'가 아니라 고쳐 씀으로 적는다."""
    fx = _setup(client, p("12.5 mL를 합성 용기에 가한다."), p("15.0 mL를 합성 용기에 가한다."))
    (target,) = _load_targets(fx.new_doc["target_doc_id"])
    (unit,) = fx.old_view["units"]

    candidates = _get_candidates(client, fx.bundle_id)
    saved = save_group(client, fx.bundle_id, {
        "action": "confirm", "units": [_assigned(unit)], "targets": [_link("t", target, [unit])],
    })

    assert [(candidate["unit_id"], candidate["target_id"], candidate["shape"]) for candidate in candidates] == [
        (unit["id"], target["id"], "one_to_one"),
    ]
    assert saved.status_code == 200, saved.text
    assert [(row["confirmed_text"], row["change_type"]) for row in saved.json()["targets"]] == [
        ("15.0 mL를 합성 용기에 가한다.", "rewritten"),
    ]


def test_identical_candidates_drop_the_number_column(client: TestClient) -> None:
    """번호 칸으로 간 번호는 꼴이 타자 번호가 아니어도 뗀다(numbering.get_hidden_len) — 사람이 '번호 없음'으로 돌리면 글이라 떼지 않는다."""
    fx = _setup(client, p("가-3 합성 밸브를 잠근다."), p("합성 밸브를 잠근다."))
    unit = find_unit(fx.old_view, "가-3 합성 밸브를 잠근다.")

    plain = _get_candidates(client, fx.bundle_id)
    update_row(Unit, unit["id"], number_read="가-3", number_source="typed", number_len=3)
    numbered = _get_candidates(client, fx.bundle_id)
    update_row(Unit, unit["id"], number_set="")
    unnumbered = _get_candidates(client, fx.bundle_id)

    assert plain == [] and unnumbered == []
    assert [(candidate["unit_id"], candidate["text"]) for candidate in numbered] == [(unit["id"], "합성 밸브를 잠근다.")]


def test_weak_texts_are_not_identical_candidates(client: TestClient) -> None:
    """정규화 뒤 4자 이하 · 숫자와 기호뿐 · 제외 문구는 같은 글 제안에서 빠진다(D6) — 관리자가 문구를 더하면 다음 읽기부터 따른다."""
    body = (
        p("없음") + p("기록한다.") + p("12.5 %") + p("해당 없음") + p("Not applicable.")
        + p("합성 첨부를 참조한다.") + p("합성 장비를 켠다.")
    )
    fx = _setup(client, body, body)

    async def _add(session: AsyncSession) -> None:
        session.add(IdentityStopPhrase(phrase=normalize_stop_phrase("합성 첨부를 참조한다"), created_by="test"))
        await session.commit()

    async def _remove(session: AsyncSession) -> None:
        await session.execute(delete(IdentityStopPhrase).where(IdentityStopPhrase.created_by == "test"))
        await session.commit()

    before = {candidate["text"] for candidate in _get_candidates(client, fx.bundle_id)}
    run_in_session(_add)
    try:
        listed = {candidate["text"] for candidate in _get_candidates(client, fx.bundle_id)}
    finally:
        run_in_session(_remove)

    assert before == {"합성 첨부를 참조한다.", "합성 장비를 켠다."}
    assert listed == {"합성 장비를 켠다."}


def test_same_text_groups_save_in_one_request(client: TestClient) -> None:
    """모아 확정 판이 보내는 것 — 같은 글 묶음 셋(번호만 다른 1:1 · 1:다 · 다:1)을 관계 묶음 저장 한 요청으로 잇는다(F6-R4).

    변경 종류는 서버가 글을 견주어 정한다(번호만 다르면 그대로, 1:다는 나눔, 다:1은 합침). 한 요청이라 되돌리기도 한 번이다.
    """
    old_body = p("1.1 합성 장비를 켠다.") + p("합성 뚜껑을 닫는다.") + p("합성 시료를 넣는다.") + p("합성 시료를 넣는다.")
    new_body = p("합성 장비를 켠다.") + p("합성 뚜껑을 닫는다.") + p("합성 뚜껑을 닫는다.") + p("합성 시료를 넣는다.")
    fx = _setup(client, old_body, new_body)
    targets = {target["id"]: target for target in _load_targets(fx.new_doc["target_doc_id"])}
    units = {unit["id"]: unit for unit in fx.old_view["units"]}
    candidates = _get_candidates(client, fx.bundle_id)
    sources: dict[int, list[dict]] = {}
    for candidate in candidates:
        sources.setdefault(candidate["target_id"], []).append(units[candidate["unit_id"]])

    saved = save_group(client, fx.bundle_id, {
        "action": "confirm",
        "units": [_assigned(units[unit_id]) for unit_id in sorted({candidate["unit_id"] for candidate in candidates})],
        "targets": [_link(f"t{target_id}", targets[target_id], linked) for target_id, linked in sources.items()],
        "undo": {"session": "same-text-panel", "op": "link"},
    })

    assert {candidate["shape"] for candidate in candidates} == {"one_to_one", "one_to_many", "many_to_one"}
    assert saved.status_code == 200, saved.text
    by_text: dict[str, set[str]] = {}
    for target in saved.json()["targets"]:
        by_text.setdefault(target["confirmed_text"], set()).add(target["change_type"])
        assert target["status"] == "confirmed"
    assert by_text == {"합성 장비를 켠다.": {"as_is"}, "합성 뚜껑을 닫는다.": {"split"}, "합성 시료를 넣는다.": {"merged"}}
    assert _get_candidates(client, fx.bundle_id) == []
    undone = client.post(f"/api/bundles/{fx.bundle_id}/decisions/undo", json={"session": "same-text-panel"}, headers=AUTHOR)
    assert undone.status_code == 200, undone.text
    assert len(_get_candidates(client, fx.bundle_id)) == len(candidates)


def test_new_table_cells_are_identical_candidates_but_old_cells_are_not(client: TestClient) -> None:
    """New 칸 새 문장은 '동일' 후보(자리 이름 재료 포함, F5) — 묶인 Old 칸 문장은 여전히 아니다(표 ↔ 표는 F4).

    한 번에 확정은 칸 짝만 담으면 표를 반만 정해 not_identical이고, 표와 나머지 칸을 신규로 함께 담으면 닫혀 확정된다.
    """
    fx = _setup(
        client,
        p("합성 장비를 켠다.") + tbl([["합성 값", "Synthetic value"]]),
        p("합성 값") + p("Table 2. 합성 점검표") + tbl([["C-3", "합성 장비를 켠다."], ["", "Synthetic item"]]),
    )
    old_cell = find_unit(fx.old_view, "합성 값")
    targets = _load_targets(fx.new_doc["target_doc_id"])
    new_cell = _find_target(targets, "합성 장비를 켠다.")
    paragraph = find_unit(fx.old_view, "합성 장비를 켠다.")
    table = next(target for target in targets if target["kind"] == "table")
    siblings = [target for target in targets if target["parent_target_id"] == table["id"] and target["id"] != new_cell["id"]]
    pair = {"unit_id": paragraph["id"], "target_id": new_cell["id"]}

    candidates = _get_candidates(client, fx.bundle_id)
    half = _bulk_confirm(client, fx.bundle_id, {"identical": [_identical_in(pair)]})
    whole = _bulk_confirm(client, fx.bundle_id, {
        "identical": [_identical_in(pair, target_revision=new_cell["revision"])],
        "new": [{"target_id": row["id"], "revision": row["revision"]} for row in (table, *siblings)],
    })

    assert old_cell["group_unit_id"] is not None and new_cell["parent_target_id"] == table["id"]
    assert candidates == [{
        "unit_id": paragraph["id"], "target_id": new_cell["id"], "lang": "ko", "text": "합성 장비를 켠다.",
        "unit_revision": 1, "target_revision": new_cell["revision"], "parent_target_id": table["id"],
        "place": {
            "label": {"kind": "table", "number": "2", "text": "Table 2", "duplicate_index": 0, "unnumbered_index": None},
            "row_head": "C-3", "row": 0,
        },
        "shape": "one_to_one", "loose": False,
    }]
    assert half.status_code == 422, half.text
    assert half.json()["detail"] == {"code": "not_identical", "unit_id": paragraph["id"], "target_id": new_cell["id"]}
    assert whole.status_code == 200, whole.text
    after = {row["id"]: row for row in _load_targets(fx.new_doc["target_doc_id"])}
    assert (after[new_cell["id"]]["change_type"], after[new_cell["id"]]["status"]) == ("as_is", "confirmed")
    assert {(after[row["id"]]["change_type"], after[row["id"]]["status"]) for row in (table, *siblings)} == {("new", "confirmed")}
    group = _get_group_by_target(client, fx.bundle_id, new_cell["id"])
    assert {target["id"]: target["source_unit_ids"] for target in group["targets"]}[new_cell["id"]] == [paragraph["id"]]


# ── 한 번에 확정 ──────────────────────────────────────────────────────────────


def test_bulk_confirm_identical_and_new(client: TestClient) -> None:
    fx = _setup(
        client,
        p("합성 장비를 켠다.") + p("합성 시료를 넣는다."),
        p("합성 장비를 켠다.") + p("합성 시료를 넣는다.") + p("합성 라벨을 붙인다."),
    )
    candidates = _get_candidates(client, fx.bundle_id)
    fresh = _find_target(_load_targets(fx.new_doc["target_doc_id"]), "합성 라벨을 붙인다.")
    body = {
        "identical": [_identical_in(candidate) for candidate in candidates],
        "new": [{"target_id": fresh["id"], "revision": fresh["revision"]}],
    }

    response = _bulk_confirm(client, fx.bundle_id, body)

    assert response.status_code == 200, response.text
    assert len(candidates) == 2
    for candidate in candidates:
        group = _get_group_by_target(client, fx.bundle_id, candidate["target_id"])
        (unit,) = group["units"]
        (target,) = group["targets"]
        assert (target["change_type"], target["status"], target["source_unit_ids"], target["revision"]) == (
            "as_is", "confirmed", [candidate["unit_id"]], 2,
        )
        assert (target["confirmed_text"], target["warnings"], target["group_id"]) == (candidate["text"], [], None)
        decision = unit["decision"]
        assert (decision["disposition"], decision["status"], decision["confirmed_by"], decision["revision"]) == (
            "assigned", "confirmed", "qa.member", 2,
        )
    (new_target,) = _get_group_by_target(client, fx.bundle_id, fresh["id"])["targets"]
    assert (new_target["change_type"], new_target["status"], new_target["source_unit_ids"], new_target["revision"]) == (
        "new", "confirmed", [], 2,
    )
    returned = response.json()
    assert sorted(t["id"] for t in returned["targets"]) == sorted([c["target_id"] for c in candidates] + [fresh["id"]])
    assert _get_candidates(client, fx.bundle_id) == []

    async def _load_events(session: AsyncSession) -> list[tuple[str, str, list]]:
        rows = await session.execute(
            select(BundleEvent.action, BundleEvent.target_type, BundleEvent.target_ids).where(
                BundleEvent.bundle_id == fx.bundle_id, BundleEvent.action == "match.bulk_confirm"
            )
        )
        return [tuple(row) for row in rows]

    ((action, target_type, target_ids),) = run_in_session(_load_events)
    assert (action, target_type) == ("match.bulk_confirm", "target")
    assert sorted(target_ids) == sorted([c["target_id"] for c in candidates] + [fresh["id"]])


def _count_sources(bundle_id: int) -> int:
    async def _count(session: AsyncSession) -> int:
        return await session.scalar(
            select(func.count())
            .select_from(TargetSource)
            .join(TargetSentence, TargetSentence.id == TargetSource.target_id)
            .where(TargetSentence.bundle_id == bundle_id)
        )

    return run_in_session(_count)


def test_bulk_confirm_rejects_non_identical(client: TestClient) -> None:
    """한 글자만 달라도 전체 422 not_identical — 앞의 맞는 짝과 신규 표시도 쓰지 않는다. 낡은 revision은 409, 역시 아무것도 안 쓴다."""
    fx = _setup(
        client,
        p("합성 장비를 켠다.") + p("합성 시료 A를 넣는다."),
        p("합성 장비를 켠다.") + p("합성 시료 B를 넣는다.") + p("합성 라벨을 붙인다."),
    )
    (candidate,) = _get_candidates(client, fx.bundle_id)
    targets = _load_targets(fx.new_doc["target_doc_id"])
    near = _find_target(targets, "합성 시료 B를 넣는다.")
    fresh = _find_target(targets, "합성 라벨을 붙인다.")
    old_near = find_unit(fx.old_view, "합성 시료 A를 넣는다.")
    near_pair = {"unit_id": old_near["id"], "target_id": near["id"]}

    rejected = _bulk_confirm(client, fx.bundle_id, {
        "identical": [_identical_in(candidate), _identical_in(near_pair)],
        "new": [{"target_id": fresh["id"], "revision": 1}],
    })
    stale = _bulk_confirm(client, fx.bundle_id, {
        "identical": [_identical_in(candidate, target_revision=2)],
        "new": [{"target_id": fresh["id"], "revision": 1}],
    })

    assert rejected.status_code == 422, rejected.text
    assert rejected.json()["detail"] == {"code": "not_identical", "unit_id": old_near["id"], "target_id": near["id"]}
    assert stale.status_code == 409, stale.text
    assert stale.json()["detail"] == {
        "code": "revision_conflict", "conflicts": [{"entity": "target", "id": candidate["target_id"], "current_revision": 1}],
    }
    assert _load_targets(fx.new_doc["target_doc_id"]) == targets
    assert _count_sources(fx.bundle_id) == 0
    group = _get_group_by_target(client, fx.bundle_id, candidate["target_id"])
    assert group["units"] == []


def test_bulk_confirm_rejects_assigned_unit_and_duplicates(client: TestClient) -> None:
    """이미 배정한 옛 단위는 같은 글자여도 not_identical, 한 요청에 같은 단위·새 문장을 두 번 담으면 duplicate_items."""
    fx = _setup(client, p("합성 장비를 켠다."), p("합성 장비를 켠다.") + p("합성 라벨을 붙인다."))
    (candidate,) = _get_candidates(client, fx.bundle_id)
    fresh = _find_target(_load_targets(fx.new_doc["target_doc_id"]), "합성 라벨을 붙인다.")
    twice = _bulk_confirm(client, fx.bundle_id, {
        "identical": [_identical_in(candidate)],
        "new": [{"target_id": candidate["target_id"], "revision": 1}, {"target_id": fresh["id"], "revision": 1}],
    })
    unit = find_unit(fx.old_view, "합성 장비를 켠다.")
    assign_as_is(client, fx.bundle_id, unit, fx.sop_id, slot_key="scope")

    taken = _bulk_confirm(client, fx.bundle_id, {"identical": [_identical_in(candidate, unit_revision=2)]})

    assert twice.status_code == 422, twice.text
    assert twice.json()["detail"] == {"code": "duplicate_items", "unit_ids": [], "target_ids": [candidate["target_id"]]}
    assert taken.status_code == 422, taken.text
    assert taken.json()["detail"] == {
        "code": "not_identical", "unit_id": candidate["unit_id"], "target_id": candidate["target_id"],
    }


def test_held_unit_without_destination_is_not_identical(client: TestClient) -> None:
    """보낼 곳 없이 보류한 옛 단위는 사람이 결정을 남긴 단위라 글자가 같아도 후보도, 한 번에 확정할 대상도 아니다."""
    fx = _setup(client, p("합성 장비를 켠다."), p("합성 장비를 켠다.") + p("합성 라벨을 붙인다."))
    (candidate,) = _get_candidates(client, fx.bundle_id)
    unit = find_unit(fx.old_view, "합성 장비를 켠다.")
    held = save_group(client, fx.bundle_id, {
        "action": "hold", "hold_reason": "Synthetic: undecided", "targets": [],
        "units": [{"unit_id": unit["id"], "revision": 1, "disposition": "unassigned"}],
    })
    assert held.status_code == 200, held.text

    taken = _bulk_confirm(client, fx.bundle_id, {"identical": [_identical_in(candidate, unit_revision=2)]})

    assert _get_candidates(client, fx.bundle_id) == []
    assert taken.status_code == 422, taken.text
    assert taken.json()["detail"] == {
        "code": "not_identical", "unit_id": candidate["unit_id"], "target_id": candidate["target_id"],
    }


@pytest.mark.parametrize(("is_linked", "expected"), [
    (True, {("as_is", "confirmed")}),
    # 옛 칸 문장이 칸 새 문장에 이어지지 않으면 표는 원문 모양이 아니다 — 고침, 출처 없는 칸 새 문장은 신규
    (False, {("rewritten", "confirmed"), ("new", "confirmed")}),
])
def test_linking_an_old_table_is_as_is_only_with_every_cell_linked(
    client: TestClient, is_linked: bool, expected: set[tuple[str, str]]
) -> None:
    """입구 2에서 옛 표를 새 문서 표에 이으면 옛 칸 문장마다 칸 새 문장 하나가 있어야 그대로다(입구 1과 같은 R27).

    입구 2 칸 새 문장은 parent_key 없이 지금 부모(표 새 문장)로 묶인다.
    """
    body = tbl([["항목", "Item"], ["합성 값", "Synthetic value"]])
    fx = _setup(client, body, body)
    table_unit = next(unit for unit in fx.old_view["units"] if unit["kind"] == "table")
    cells = [unit for unit in fx.old_view["units"] if unit["group_unit_id"] == table_unit["id"]]
    table, *cell_targets = _load_targets(fx.new_doc["target_doc_id"])
    cell_sources = [[cell] for cell in cells] if is_linked else [[] for _ in cells]
    targets = [
        {
            "key": f"t{row['id']}", "id": row["id"], "revision": row["revision"], "kind": row["kind"],
            "source_unit_ids": [unit["id"] for unit in sources],
        }
        for row, sources in zip([table, *cell_targets], [[table_unit], *cell_sources], strict=True)
    ]
    units = [{"unit_id": table_unit["id"], "revision": 1, "disposition": "assigned"}]

    response = save_group(client, fx.bundle_id, {"action": "confirm", "units": units, "targets": targets})

    assert response.status_code == 200, response.text
    assert {(t["change_type"], t["status"]) for t in _load_targets(fx.new_doc["target_doc_id"])} == expected


def test_linking_an_old_table_with_cells_moved_is_rewritten(client: TestClient) -> None:
    """입구 2 칸 새 문장은 parent_key 없이 묶여도 칸 자리를 견준다 — 칸이 뒤바뀐 표를 "그대로"로 적지 않고 고침으로(스펙 §6.7).

    사유는 선택이다(설계 2026-11-20-change-type-two D2). 칸 새 문장은 제 글이 출처와 같아 그대로다.
    """
    old_body = tbl([["합성 가 칸", "합성 나 칸"], ["합성 다 칸", "합성 라 칸"]])
    new_body = tbl([["합성 라 칸", "합성 나 칸"], ["합성 다 칸", "합성 가 칸"]])
    fx = _setup(client, old_body, new_body)
    table_unit = next(unit for unit in fx.old_view["units"] if unit["kind"] == "table")
    cells = {unit["text"]: unit for unit in fx.old_view["units"] if unit["group_unit_id"] == table_unit["id"]}
    table, *cell_targets = _load_targets(fx.new_doc["target_doc_id"])
    targets = [
        _link("table", table, [table_unit], kind="table"),
        *(_link(target["confirmed_text"], target, [cells[target["confirmed_text"]]]) for target in cell_targets),
    ]

    swapped = save_group(client, fx.bundle_id, {"action": "confirm", "units": [_assigned(table_unit)], "targets": targets})

    assert swapped.status_code == 200, swapped.text
    saved_table, *saved_cells = _load_targets(fx.new_doc["target_doc_id"])
    assert (saved_table["change_type"], saved_table["status"]) == ("rewritten", "confirmed")
    assert {(t["change_type"], t["status"]) for t in saved_cells} == {("as_is", "confirmed")}


def test_bulk_new_table_needs_its_cells(client: TestClient) -> None:
    """출처 없는 표 새 문장을 신규로 확정하려면 칸 새 문장을 모두 함께 담아야 한다 — 표를 반만 확정하지 않게."""
    bundle = create_bundle(client, is_synthetic=True)
    new_doc = _upload_new(client, bundle["id"], tbl([["항목", "Item"]]))
    table, *cells = _load_targets(new_doc["target_doc_id"])

    def _new_items(rows: list[dict]) -> dict:
        return {"new": [{"target_id": row["id"], "revision": row["revision"]} for row in rows]}

    half = _bulk_confirm(client, bundle["id"], _new_items([table]))
    cell_only = _bulk_confirm(client, bundle["id"], _new_items(cells[:1]))
    whole = _bulk_confirm(client, bundle["id"], _new_items([table, *cells]))

    assert half.status_code == 422, half.text
    assert half.json()["detail"] == {"code": "not_new", "target_id": table["id"]}
    assert cell_only.status_code == 422, cell_only.text
    assert cell_only.json()["detail"] == {"code": "not_new", "target_id": cells[0]["id"]}
    assert whole.status_code == 200, whole.text
    assert {(t["change_type"], t["status"]) for t in _load_targets(new_doc["target_doc_id"])} == {("new", "confirmed")}


def test_bulk_new_figure_needs_its_caption(client: TestClient) -> None:
    """그림 새 문장도 캡션 새 문장과 한 관계 묶음이다 — 그림만 신규로 확정하면 캡션이 미배정으로 남는다."""
    bundle = create_bundle(client, is_synthetic=True)
    body = f"<w:p>{make_drawing_run('image1.png')}</w:p>" + p("그림 1 합성 장비", "Caption")
    new_doc = _upload_new(client, bundle["id"], body, media={"image1.png": TINY_PNG})
    figure, caption = _load_targets(new_doc["target_doc_id"])
    items = [{"target_id": row["id"], "revision": row["revision"]} for row in (figure, caption)]

    half = _bulk_confirm(client, bundle["id"], {"new": items[:1]})
    whole = _bulk_confirm(client, bundle["id"], {"new": items})

    assert (half.status_code, half.json()["detail"]) == (422, {"code": "not_new", "target_id": figure["id"]})
    assert whole.status_code == 200, whole.text


def test_bulk_confirm_request_limits_and_roles(client: TestClient) -> None:
    fx = _setup(client, p("합성 장비를 켠다."), p("합성 장비를 켠다."))
    assert set_members(client, fx.bundle_id, [("qa.member", "author"), ("qa.lead", "reviewer")]).status_code == 200
    (candidate,) = _get_candidates(client, fx.bundle_id, headers=REVIEWER)
    body = {"identical": [_identical_in(candidate)]}
    too_many = {"new": [{"target_id": n, "revision": 1} for n in range(1, MAX_BULK_MATCH + 2)]}

    assert _bulk_confirm(client, fx.bundle_id, {"identical": [], "new": []}).status_code == 422
    assert _bulk_confirm(client, fx.bundle_id, too_many).status_code == 422
    as_reviewer = _bulk_confirm(client, fx.bundle_id, body, headers=REVIEWER)
    assert (as_reviewer.status_code, as_reviewer.json()["detail"]["code"]) == (403, "role_required")
    outsider = client.get(f"/api/bundles/{fx.bundle_id}/match/identical-candidates", headers=OUTSIDER)
    assert (outsider.status_code, outsider.json()["detail"]["code"]) == (404, "bundle_not_found")
    update_row(Bundle, fx.bundle_id, status="in_review")
    locked = _bulk_confirm(client, fx.bundle_id, body)
    assert (locked.status_code, locked.json()["detail"]["code"]) == (409, "bundle_not_editable")


@contextmanager
def _count_queries() -> Iterator[list[str]]:
    statements: list[str] = []

    def _record(_conn: object, _cursor: object, statement: str, *_args: object) -> None:
        statements.append(statement)

    event.listen(engine.sync_engine, "before_cursor_execute", _record)
    try:
        yield statements
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", _record)


def test_candidates_and_bulk_confirm_use_bounded_queries(client: TestClient) -> None:
    """후보 목록과 한 번에 확정은 짝 수에 비례하는 질의를 내지 않는다 — 2쌍과 40쌍의 질의 수가 같다."""

    def _measure(count: int) -> tuple[int, int, int]:
        body = "".join(p(f"합성 문장 {n}번을 확인한다.") for n in range(count))
        fx = _setup(client, body, body)
        with _count_queries() as listing:
            candidates = _get_candidates(client, fx.bundle_id)
        with _count_queries() as confirming:
            response = _bulk_confirm(client, fx.bundle_id, {"identical": [_identical_in(c) for c in candidates]})
        assert response.status_code == 200, response.text
        return len(candidates), len(listing), len(confirming)

    small_pairs, small_listing, small_confirming = _measure(2)
    large_pairs, large_listing, large_confirming = _measure(40)

    assert (small_pairs, large_pairs) == (2, 40)
    assert small_listing > 0 and small_confirming > 0  # 수집기가 실제로 문장을 셌다
    assert (large_listing, large_confirming) == (small_listing, small_confirming)


# ── 수동 짝 맞추기(관계 묶음 저장) ────────────────────────────────────────────


def test_manual_match_split_and_merge(client: TestClient) -> None:
    """옛 단위 하나 → 새 문장 둘은 나눔, 옛 단위 둘 → 새 문장 하나는 합침 — 새 문서 글자는 그대로 확정 글자다."""
    fx = _setup(
        client,
        p("합성 장비를 5분간 예열하고 기록은 보관한다.") + p("합성 시료는 4 ℃에서 보관한다.") + p("합성 시료는 밀봉한다."),
        p("1. 보관", "Heading1") + p("합성 장비를 5분간 예열한다. 합성 기록은 보관한다.")
        + p("합성 시료는 밀봉하여 4 ℃에서 보관한다."),
    )
    warm = find_unit(fx.old_view, "합성 장비를 5분간 예열하고 기록은 보관한다.")
    store = find_unit(fx.old_view, "합성 시료는 4 ℃에서 보관한다.")
    seal = find_unit(fx.old_view, "합성 시료는 밀봉한다.")
    targets = _load_targets(fx.new_doc["target_doc_id"])
    first, second, merged = targets

    split = save_group(client, fx.bundle_id, {
        "action": "confirm", "units": [_assigned(warm)],
        "targets": [_link("a", first, [warm]), _link("b", second, [warm])],
    })
    merge = save_group(client, fx.bundle_id, {
        "action": "confirm", "units": [_assigned(store), _assigned(seal)],
        "targets": [_link("m", merged, [store, seal])],
    })

    assert split.status_code == 200, split.text
    assert [(t["id"], t["change_type"], t["status"], t["confirmed_text"]) for t in split.json()["targets"]] == [
        (first["id"], "split", "confirmed", "합성 장비를 5분간 예열한다."),
        (second["id"], "split", "confirmed", "합성 기록은 보관한다."),
    ]
    assert {t["group_id"] for t in split.json()["targets"]} == {f"G-{warm['display_id']}"}
    assert merge.status_code == 200, merge.text
    ((target_id, change_type, sources, path),) = [
        (t["id"], t["change_type"], t["source_unit_ids"], t["section_path"]) for t in merge.json()["targets"]
    ]
    assert (target_id, change_type, sources, path) == (merged["id"], "merged", [store["id"], seal["id"]], "1. 보관")
    assert _get_candidates(client, fx.bundle_id) == []


def test_unmatched_new_target_saved_alone_is_new(client: TestClient) -> None:
    fx = _setup(client, p("합성 장비를 켠다."), p("합성 라벨을 붙인다."))
    (target,) = _load_targets(fx.new_doc["target_doc_id"])

    response = save_group(client, fx.bundle_id, {"action": "confirm", "units": [], "targets": [_link("n", target, [])]})

    assert response.status_code == 200, response.text
    (saved,) = response.json()["targets"]
    assert (saved["id"], saved["change_type"], saved["status"], saved["source_unit_ids"]) == (
        target["id"], "new", "confirmed", [],
    )


def test_old_plain_sentence_can_source_a_new_doc_caption(client: TestClient) -> None:
    """옛 쪽에서 캡션으로 읽히지 않은 보통 문장도 입구 2 캡션 새 문장의 출처가 된다(표·그림 명세 §3.3) — 옛 캡션 단위는 아니어도 된다."""
    caption_text = "그림 1 합성 장비 배치도"
    fx = _setup(
        client, p(caption_text), f"<w:p>{make_drawing_run('image1.png')}</w:p>" + p(caption_text, "Caption"),
    )
    plain = find_unit(fx.old_view, caption_text)
    targets = _load_targets(fx.new_doc["target_doc_id"])
    caption = _find_target(targets, caption_text)
    (figure,) = [target for target in targets if target["kind"] == "figure"]
    assert (plain["kind"], caption["parent_target_id"]) == ("sentence", figure["id"])

    response = save_group(client, fx.bundle_id, {
        "action": "confirm", "units": [_assigned(plain)],
        "targets": [_link("f", figure, [], kind="figure"), _link("c", caption, [plain])],
    })

    assert response.status_code == 200, response.text
    saved = {target["id"]: target for target in response.json()["targets"]}
    assert (saved[caption["id"]]["change_type"], saved[caption["id"]]["source_unit_ids"]) == ("as_is", [plain["id"]])


def test_match_doc_text_is_locked(client: TestClient) -> None:
    fx = _setup(client, p("합성 장비를 켠다."), p("합성 장비를 켠다."))
    (target,) = _load_targets(fx.new_doc["target_doc_id"])
    unit = find_unit(fx.old_view, "합성 장비를 켠다.")

    response = save_group(client, fx.bundle_id, {
        "action": "confirm", "units": [_assigned(unit)],
        "targets": [_link("n", target, [unit], text="합성 장비를 끈다.", change_type="rewritten")],
    })

    assert response.status_code == 422, response.text
    assert response.json()["detail"] == {"code": "invalid_group", "reason": "match_target_locked", "keys": ["n"]}
    assert _load_targets(fx.new_doc["target_doc_id"]) == [target]


# ── 편집 뒤 다시 만들기(Task 13이 쓴다) ──────────────────────────────────────


class Edit(NamedTuple):
    created: list[int]
    retired: list[int]


async def _add_unit(session: AsyncSession, like: Unit, **fields: object) -> int:
    """like와 같은 추출에 다음 local_no로 단위를 만든다 — 주지 않은 칸은 like를 따른다(쪼개기 편집 흉내)."""
    last_no = await session.scalar(select(func.max(Unit.local_no)).where(Unit.extraction_id == like.extraction_id))
    columns = ("extraction_id", "kind", "spans", "text", "lang", "table_id", "row_index", "group_unit_id", "pos_seq", "pos_start")
    unit = Unit(**{**{column: getattr(like, column) for column in columns}, "local_no": last_no + 1, **fields})
    session.add(unit)
    await session.flush()
    return unit.id


def _sync_after(
    document_id: int, edit: Callable[[AsyncSession], Awaitable[Edit]], *, counted: list[str] | None = None
) -> tuple[Edit, DetachReport]:
    """edit이 단위를 은퇴·생성하거나 제자리에서 바꾼 뒤 sync_new_doc_targets를 부르고 커밋한다(Task 13·14 편집 흉내).

    counted를 주면 sync가 낸 SQL 문장만 거기에 모은다.
    """

    async def _run(session: AsyncSession) -> tuple[Edit, DetachReport]:
        document = await session.get_one(Document, document_id)
        changes = await edit(session)
        await session.flush()
        with _count_queries() as statements:
            report = await sync_new_doc_targets(
                session, document, created_unit_ids=changes.created, retired_unit_ids=changes.retired, actor="qa.member"
            )
        if counted is not None:
            counted.extend(statements)
        await session.commit()
        return changes, report

    return run_in_session(_run)


async def _retire(session: AsyncSession, *unit_ids: int) -> list[Unit]:
    units = [await session.get_one(Unit, unit_id) for unit_id in unit_ids]
    for unit in units:
        unit.status = "retired"
    return units


def test_sync_rebuilds_targets_for_edited_units(client: TestClient) -> None:
    """두 문장 단위를 은퇴시키고 합친 단위를 만들면 — 옛 새 문장은 지우고 새 단위의 새 문장을 같은 절 경로로 만든다."""
    bundle = create_bundle(client, is_synthetic=True)
    body = p("1. 준비", "Heading1") + p("합성 장비를 켠다. 합성 시료를 넣는다.") + p("합성 기록을 남긴다.")
    new_doc = _upload_new(client, bundle["id"], body)
    view = get_view(client, bundle["id"], new_doc["id"])
    first, second = find_unit(view, "합성 장비를 켠다."), find_unit(view, "합성 시료를 넣는다.")
    before = _load_targets(new_doc["target_doc_id"])

    async def _merge(session: AsyncSession) -> Edit:
        olds = await _retire(session, first["id"], second["id"])
        merged = await _add_unit(
            session, olds[0], spans=[*olds[0].spans, *olds[1].spans], text=f"{olds[0].text} {olds[1].text}"
        )
        return Edit([merged], [old.id for old in olds])

    edit, report = _sync_after(new_doc["id"], _merge)

    after = _load_targets(new_doc["target_doc_id"])
    assert sorted(report.deleted_target_ids) == sorted(
        _find_target(before, text)["id"] for text in ("합성 장비를 켠다.", "합성 시료를 넣는다.")
    )
    assert [(t["confirmed_text"], t["section_path"], t["new_unit_id"], t["status"], t["order_index"]) for t in after] == [
        ("합성 장비를 켠다. 합성 시료를 넣는다.", "1. 준비", edit.created[0], "unassigned", 0),
        ("합성 기록을 남긴다.", "1. 준비", find_unit(view, "합성 기록을 남긴다.")["id"], "unassigned", 1),
    ]


def test_sync_refreshes_section_paths_after_heading_edits(client: TestClient) -> None:
    """제목을 앞 문장과 합치면 뒤 형제들의 절 경로에서 그 제목이 빠지고, 제목을 나누면 새 제목으로 바뀐다(revision +1)."""
    bundle = create_bundle(client, is_synthetic=True)
    body = (
        p("1. 준비", "Heading1") + p("합성 장비를 켠다.") + p("2. 기록", "Heading1")
        + p("합성 기록을 남긴다.") + p("합성 서명을 한다.")
    )
    new_doc = _upload_new(client, bundle["id"], body)
    view = get_view(client, bundle["id"], new_doc["id"])
    before = _load_targets(new_doc["target_doc_id"])
    assert [t["section_path"] for t in before] == ["1. 준비", "2. 기록", "2. 기록"]

    async def _merge_heading(session: AsyncSession) -> Edit:
        sentence, heading = await _retire(session, find_unit(view, "합성 장비를 켠다.")["id"], find_unit(view, "2. 기록")["id"])
        merged = await _add_unit(
            session, sentence, spans=[*sentence.spans, *heading.spans], text=f"{sentence.text}\n{heading.text}"
        )
        return Edit([merged], [sentence.id, heading.id])

    _sync_after(new_doc["id"], _merge_heading)
    merged = _load_targets(new_doc["target_doc_id"])

    async def _split_heading(session: AsyncSession) -> Edit:
        (heading,) = await _retire(session, find_unit(view, "1. 준비")["id"])
        block_id = heading.spans[0][0]
        number = await _add_unit(session, heading, spans=[[block_id, 0, 2]], text="1.")
        title = await _add_unit(session, heading, spans=[[block_id, 3, 5]], text="준비", pos_start=3)
        return Edit([number, title], [heading.id])

    _sync_after(new_doc["id"], _split_heading)
    split = _load_targets(new_doc["target_doc_id"])

    kept = {_find_target(before, text)["id"] for text in ("합성 기록을 남긴다.", "합성 서명을 한다.")}
    assert [(t["confirmed_text"], t["section_path"]) for t in merged] == [
        ("합성 장비를 켠다.\n2. 기록", "1. 준비"), ("합성 기록을 남긴다.", "1. 준비"), ("합성 서명을 한다.", "1. 준비"),
    ]
    assert [(t["id"], t["revision"]) for t in merged[1:]] == [(target_id, 2) for target_id in sorted(kept)]
    # 같은 단계 제목 둘이면 뒤 제목이 앞 제목을 닫는다
    assert [(t["section_path"], t["revision"]) for t in split] == [("준비", 2), ("준비", 3), ("준비", 3)]


def test_sync_follows_language_change(client: TestClient) -> None:
    """언어 바꾸기는 단위를 제자리에서 고친다 — 새 문장 언어가 따라가고 그 새 문장만 revision이 오른다."""
    bundle = create_bundle(client, is_synthetic=True)
    new_doc = _upload_new(client, bundle["id"], p("합성 장비를 켠다.") + p("합성 OK 표시를 한다."))
    view = get_view(client, bundle["id"], new_doc["id"])
    changed = find_unit(view, "합성 OK 표시를 한다.")

    async def _set_english(session: AsyncSession) -> Edit:
        (await session.get_one(Unit, changed["id"])).lang = "en"
        return Edit([], [])

    _sync_after(new_doc["id"], _set_english)

    assert [(t["confirmed_text"], t["lang"], t["revision"]) for t in _load_targets(new_doc["target_doc_id"])] == [
        ("합성 장비를 켠다.", "ko", 1), ("합성 OK 표시를 한다.", "en", 2),
    ]


def test_sync_moves_cell_targets_between_layout_and_data_tables(client: TestClient) -> None:
    """데이터 표 → 레이아웃 표면 표 새 문장이 지워지고 칸은 부모 없는 보통 새 문장이 되며, 다시 데이터 표가 되면 같은 칸 새
    문장이 새 표 새 문장 아래 원래 칸 자리로 묶인다."""
    bundle = create_bundle(client, is_synthetic=True)
    body = tbl([["항목", "Item"], ["합성 값", "Synthetic value"]]) + p("합성 문장을 쓴다.")
    new_doc = _upload_new(client, bundle["id"], body)
    view = get_view(client, bundle["id"], new_doc["id"])
    table_unit = next(unit for unit in view["units"] if unit["kind"] == "table")
    cell_ids = [unit["id"] for unit in view["units"] if unit["group_unit_id"] == table_unit["id"]]
    table_target, *_ = _load_targets(new_doc["target_doc_id"])

    async def _to_layout(session: AsyncSession) -> Edit:
        await _retire(session, table_unit["id"])
        for cell_id in cell_ids:
            (await session.get_one(Unit, cell_id)).group_unit_id = None
        return Edit([], [table_unit["id"]])

    _, report = _sync_after(new_doc["id"], _to_layout)
    as_layout = _load_targets(new_doc["target_doc_id"])

    async def _to_data(session: AsyncSession) -> Edit:
        cells = [await session.get_one(Unit, cell_id) for cell_id in cell_ids]
        table = await _add_unit(session, cells[0], kind="table", spans=[], text="", lang="neutral", pos_start=-1)
        for cell in cells:
            cell.group_unit_id = table
        return Edit([table], [])

    edit, _ = _sync_after(new_doc["id"], _to_data)
    as_data = _load_targets(new_doc["target_doc_id"])

    assert table_target["id"] in report.deleted_target_ids
    assert [(t["kind"], t["parent_target_id"], t["cell_row"], t["cell_col"]) for t in as_layout] == [
        ("sentence", None, None, None)
    ] * 5
    assert [t["new_unit_id"] for t in as_layout[:4]] == cell_ids
    new_table, *cells, sentence = as_data
    assert (new_table["kind"], new_table["new_unit_id"], new_table["grid"]) == ("table", edit.created[0], {"rows": 2, "cols": 2})
    assert [(c["id"], c["parent_target_id"], c["cell_row"], c["cell_col"], c["revision"]) for c in cells] == [
        (target["id"], new_table["id"], row, col, 2)
        for target, (row, col) in zip(as_layout[:4], [(0, 0), (0, 1), (1, 0), (1, 1)], strict=True)
    ]
    assert (sentence["confirmed_text"], sentence["revision"]) == ("합성 문장을 쓴다.", 1)


@pytest.mark.parametrize("is_manual", [False, True])
def test_sync_orders_new_targets(client: TestClient, is_manual: bool) -> None:
    """나눈 단위의 새 문장 — 사람이 순서를 정한 문서면 지금 최댓값 + 1부터 붙고 남은 순서는 그대로, 아니면 단위 순서로 다시 매긴다."""
    bundle = create_bundle(client, is_synthetic=True)
    new_doc = _upload_new(client, bundle["id"], p("합성 장비를 켜고 시료를 넣는다.") + p("합성 기록을 남긴다."))
    view = get_view(client, bundle["id"], new_doc["id"])
    whole = find_unit(view, "합성 장비를 켜고 시료를 넣는다.")
    first, second = _load_targets(new_doc["target_doc_id"])
    if is_manual:
        update_row(TargetDoc, new_doc["target_doc_id"], manual_order=True)
        update_row(TargetSentence, first["id"], order_index=10)
        update_row(TargetSentence, second["id"], order_index=5)

    async def _split(session: AsyncSession) -> Edit:
        (unit,) = await _retire(session, whole["id"])
        block_id, start, end = unit.spans[0]
        cut = unit.text.index(" 시료")
        left = await _add_unit(session, unit, spans=[[block_id, start, start + cut]], text=unit.text[:cut])
        right = await _add_unit(
            session, unit, spans=[[block_id, start + cut + 1, end]], text=unit.text[cut + 1:], pos_start=start + cut + 1
        )
        return Edit([left, right], [unit.id])

    edit, _ = _sync_after(new_doc["id"], _split)

    targets = {t["new_unit_id"]: t for t in _load_targets(new_doc["target_doc_id"])}
    kept = targets[second["new_unit_id"]]
    orders = [targets[unit_id]["order_index"] for unit_id in edit.created]
    if is_manual:
        assert (orders, kept["order_index"]) == ([6, 7], 5)
    else:
        assert (orders, kept["order_index"]) == ([0, 1], 2)
    assert kept["revision"] == 1  # 순서만 바뀐 새 문장은 revision을 올리지 않는다


def test_footnote_targets_have_empty_section_path(client: TestClient) -> None:
    """각주는 본문 뒤에 오지만 마지막 본문 절을 물려받지 않는다."""
    bundle = create_bundle(client, is_synthetic=True)
    new_doc = _upload_new(
        client, bundle["id"], p("1. 준비", "Heading1") + p("합성 장비를 켠다."), footnotes=[p("합성 각주 글이다.")]
    )

    targets = _load_targets(new_doc["target_doc_id"])

    assert [(t["confirmed_text"], t["section_path"]) for t in targets] == [
        ("합성 장비를 켠다.", "1. 준비"), ("합성 각주 글이다.", ""),
    ]


def test_sync_uses_bounded_statements(client: TestClient) -> None:
    """제목 하나를 고쳐 뒤 새 문장 모두의 절 경로가 바뀌어도 sync의 SQL 문장 수는 새 문장 수와 무관하다."""

    def _measure(count: int) -> int:
        bundle = create_bundle(client, is_synthetic=True)
        body = p("1. 준비", "Heading1") + "".join(p(f"합성 문장 {n}번을 쓴다.") for n in range(count))
        new_doc = _upload_new(client, bundle["id"], body)
        heading = find_unit(get_view(client, bundle["id"], new_doc["id"]), "1. 준비")

        async def _carve_title(session: AsyncSession) -> Edit:
            (old,) = await _retire(session, heading["id"])
            title = await _add_unit(session, old, spans=[[old.spans[0][0], 3, 5]], text="준비", pos_start=3)
            return Edit([title], [old.id])

        statements: list[str] = []
        _sync_after(new_doc["id"], _carve_title, counted=statements)
        assert {t["section_path"] for t in _load_targets(new_doc["target_doc_id"])} == {"준비"}
        return len(statements)

    small, large = _measure(3), _measure(40)

    assert small > 0
    assert large == small
