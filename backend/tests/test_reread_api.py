"""다시 읽기가 매핑을 남기는지(사용자 결정 2026-12-23) — 똑같이 나온 문단의 매핑 · 사유 · 되돌리기는 이어지고, 달라진 문단의 것만 지워져
Target removed가 붙는다. 확인 창의 수(reread-impact)는 실제 결과와 같다."""

from collections.abc import Callable

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import documents
from app.sop.models import MappingExample
from app.sop.paragraphs import ParsedDocument
from app.sop.recommend import _read_side_hash
from tests.access_helpers import run_in_session
from tests.sop_helpers import OUTSIDER, OWNER
from tests.test_mappings_api import (  # noqa: F401 -- 같은 책상 · 고정물을 쓴다
    Desk, _edit_tobe, _line, _read_side, _removed, _set, _tobe_lines, desk, inline_extract, permissions,
)


def _reread(desk: Desk, document_id: int) -> dict:  # noqa: F811
    """확인 창의 수를 먼저 받고 다시 읽는다 — 둘은 늘 같아야 한다."""
    impact = desk.client.get(f"/api/documents/{document_id}/reread-impact", headers=OWNER)
    assert impact.status_code == 200, impact.text
    out = desk.client.post(f"/api/documents/{document_id}/reread", json={"revision": desk.revision}, headers=OWNER)
    assert out.status_code == 200, out.text
    body = out.json()
    assert impact.json() == {
        "mappings_kept": body["mappings_kept"], "mappings_removed": body["mappings_removed"], "edits": body["edits_removed"],
    }
    return body


def _change_rules(monkeypatch: pytest.MonkeyPatch, change: Callable[[ParsedDocument], None]) -> None:
    """읽기 규칙이 바뀐 것처럼 — 다시 읽기의 파싱 결과를 고친다."""
    real = documents.parse_extract_result

    def parse(*args: object, **kwargs: object) -> ParsedDocument:
        parsed = real(*args, **kwargs)
        change(parsed)
        return parsed

    monkeypatch.setattr(documents, "parse_extract_result", parse)


def test_tobe_reread_keeps_mappings_and_drops_only_the_hand_split_paragraph(desk: Desk) -> None:  # noqa: F811
    paragraph, lines = _tobe_lines(desk)
    split = _edit_tobe(desk, "new_paragraph", [lines[1]["id"]])
    assert split.status_code == 200 and split.json()["applied"], split.text
    made = next(line for line in _read_side(desk.client, desk.bundle_id, "tobe")[0]["lines"] if line["id"] == lines[1]["id"])["paragraph_id"]
    assert made != paragraph["id"]
    desk.save(
        _set([desk.source("7.4")], [desk.target("Chapter 3")]) | {"justification_extra": "Moved as it was."},
        _set([desk.source("7.4.1")], [_line(lines[0]["id"])]),
        _set([desk.source("7.5")], [{"kind": "paragraph", "id": made}]),
    )
    before = {row["id"]: row for row in desk.read()["rows"]}

    body = _reread(desk, desk.tobe_doc)

    assert (body["mappings_kept"], body["mappings_removed"], body["edits_removed"]) == (2, 1, 1)
    after = {row["id"]: row for row in desk.read()["rows"]}
    assert after == {key: row for key, row in before.items() if row["source_id"] != desk.paragraphs["7.5"]}
    removed = _removed(desk)
    assert removed["7.5"] is not None and removed["7.4"] is None and removed["7.4.1"] is None


def test_undo_still_works_after_a_reread(desk: Desk) -> None:  # noqa: F811
    desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")]))
    desk.save(_set([desk.source("7.4")], [desk.target("Chapter 2")]))
    for document_id in (desk.tobe_doc, desk.asis_doc):
        assert _reread(desk, document_id)["mappings_kept"] == 1

    assert desk.undo().status_code == 200

    assert [row["target_paragraph_id"] for row in desk.read()["rows"]] == [desk.tobe["Chapter 3"]]


def test_asis_reread_keeps_what_still_comes_out_the_same(desk: Desk, monkeypatch: pytest.MonkeyPatch) -> None:  # noqa: F811
    # 새 규칙이 7.4.2를 7.4.1에 붙인다 — 두 문단의 매핑은 지워지고, 그 줄로 보낸 것과 다른 문단은 남는다
    line_id = desk.lines["7.4.2"][-1]
    desk.save(
        _set([desk.source("7.4")], [desk.target("Chapter 3")]),
        _set([desk.source("7.4.2")], [desk.target("Chapter 2")]),
        _set([{"kind": "line", "id": line_id}], [desk.target("Chapter 1")]),
    )

    def merge(parsed: ParsedDocument) -> None:
        at = next(index for index, paragraph in enumerate(parsed.paragraphs) if paragraph.label == "7.4.2")
        for line in parsed.lines:
            line.paragraph_index -= line.paragraph_index >= at
        del parsed.paragraphs[at]
        for index, paragraph in enumerate(parsed.paragraphs):
            paragraph.order_index = index

    _change_rules(monkeypatch, merge)
    body = _reread(desk, desk.asis_doc)

    assert (body["mappings_kept"], body["mappings_removed"]) == (2, 1)
    assert {(row["source_kind"], row["source_id"]) for row in desk.read()["rows"]} == {("paragraph", desk.paragraphs["7.4"]), ("line", line_id)}

    async def _example_paragraphs(session: AsyncSession) -> set[int]:
        return set(await session.scalars(select(MappingExample.paragraph_id).where(MappingExample.bundle_id == desk.bundle_id)))

    alive = {paragraph["id"] for paragraph in _read_side(desk.client, desk.bundle_id, "asis")[0]["paragraphs"]}
    assert run_in_session(_example_paragraphs) <= alive


def test_a_reread_that_only_changes_labels_rebuilds_the_suggestion_index(desk: Desk, monkeypatch: pytest.MonkeyPatch) -> None:  # noqa: F811
    # 줄 id가 모두 그대로여도 문단은 달라질 수 있다 — 추천 색인의 해시가 바뀌지 않으면 옛 문단으로 추천한다
    def read(session: AsyncSession):  # noqa: ANN202 -- run_in_session에 넘기는 짧은 함수
        return _read_side_hash(session, desk.bundle_id, "tobe")

    before = run_in_session(read)
    _change_rules(monkeypatch, lambda parsed: setattr(parsed.paragraphs[0], "level", 2))
    _reread(desk, desk.tobe_doc)

    assert run_in_session(read) != before


def test_reread_impact_is_for_members(desk: Desk) -> None:  # noqa: F811
    assert desk.client.get(f"/api/documents/{desk.tobe_doc}/reread-impact", headers=OUTSIDER).status_code == 404


def test_a_changed_exception_comes_back_to_do_instead_of_taking_the_whole_document_mapping(  # 검토 지적 2026-12-23
    desk: Desk, monkeypatch: pytest.MonkeyPatch,  # noqa: F811
) -> None:
    desk.save(
        _set([{"kind": "document", "id": desk.asis_doc}], [{"kind": "deleted"}]),
        _set([desk.source("7.4.2")], [desk.target("Chapter 3")]),
        _set([desk.source("7.4")], [desk.target("Chapter 2")]),
    )

    def change(parsed: ParsedDocument) -> None:
        at = next(index for index, paragraph in enumerate(parsed.paragraphs) if paragraph.label == "7.4.2")
        next(line for line in parsed.lines if line.paragraph_index == at and not line.hidden).text += " changed"

    _change_rules(monkeypatch, change)
    body = _reread(desk, desk.asis_doc)

    assert (body["mappings_kept"], body["mappings_removed"]) == (1, 2)
    states = {paragraph["id"]: paragraph["state"] for paragraph in desk.read()["paragraphs"]}
    assert states[desk.paragraphs["7.4"]] == "assigned"
    labels = {paragraph["label"]: paragraph["id"] for paragraph in _read_side(desk.client, desk.bundle_id, "asis")[0]["paragraphs"]}
    assert states[labels["7.4.2"]] == "unassigned"


def test_a_paragraph_that_lost_one_of_two_places_is_marked(desk: Desk) -> None:  # noqa: F811
    paragraph, lines = _tobe_lines(desk)
    assert _edit_tobe(desk, "new_paragraph", [lines[1]["id"]]).json()["applied"]
    made = next(line for line in _read_side(desk.client, desk.bundle_id, "tobe")[0]["lines"] if line["id"] == lines[1]["id"])["paragraph_id"]
    lost = {"kind": "paragraph", "id": made}
    desk.save(
        _set([desk.source("7.5")], [desk.target("Chapter 2"), lost]),
        _set([desk.source("7.4.2")], [desk.target("Chapter 2")]),
        _set([{"kind": "line", "id": desk.lines["7.4.2"][-1]}], [lost]),
        _set([desk.source("7.4")], [desk.target("Chapter 2")]),
    )

    body = _reread(desk, desk.tobe_doc)

    assert (body["mappings_kept"], body["mappings_removed"]) == (1, 4)
    removed = _removed(desk)
    assert removed["7.5"] is not None and removed["7.4.2"] is not None and removed["7.4"] is None


def test_kept_mappings_refresh_their_ai_examples(desk: Desk, monkeypatch: pytest.MonkeyPatch) -> None:  # noqa: F811
    # 예시에는 To-be 라벨이 든다 — 매핑이 남아도 라벨이 새로 읽혔으면 예시를 고친다
    desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")]))

    def rename(parsed: ParsedDocument) -> None:
        for paragraph in parsed.paragraphs:
            paragraph.label = paragraph.label.replace("Chapter 3", "Chapter 9")

    _change_rules(monkeypatch, rename)
    assert _reread(desk, desk.tobe_doc)["mappings_kept"] == 1

    async def _labels(session: AsyncSession) -> set[str]:
        return set(await session.scalars(select(MappingExample.tobe_label).where(MappingExample.bundle_id == desk.bundle_id)))

    labels = run_in_session(_labels)
    assert labels and all("9" in label for label in labels), labels


def test_undo_skips_the_saves_a_reread_broke(desk: Desk) -> None:  # noqa: F811
    # 되돌릴 수 없게 된 저장이 맨 앞에 남으면 그 앞의 멀쩡한 저장까지 늘 409였다
    _, lines = _tobe_lines(desk)
    assert _edit_tobe(desk, "new_paragraph", [lines[1]["id"]]).json()["applied"]
    made = next(line for line in _read_side(desk.client, desk.bundle_id, "tobe")[0]["lines"] if line["id"] == lines[1]["id"])["paragraph_id"]
    desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")]))
    desk.save(_set([desk.source("7.5")], [desk.target("Chapter 2")]))
    desk.save(_set([desk.source("7.5")], [{"kind": "paragraph", "id": made}]))
    _reread(desk, desk.tobe_doc)

    assert desk.undo().status_code == 200
    assert desk.read()["rows"] == []
    response = desk.undo()
    assert (response.status_code, response.json()["detail"]["code"]) == (422, "nothing_to_undo")


def test_undo_does_not_bring_a_mapping_back_to_a_paragraph_the_new_rules_hid(  # 검토 지적 2026-12-23
    desk: Desk, monkeypatch: pytest.MonkeyPatch,  # noqa: F811
) -> None:
    desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")]))
    desk.save({"op": "clear", "sources": [desk.source("7.4")]})
    order = next(item["order_index"] for item in _read_side(desk.client, desk.bundle_id, "tobe")[0]["paragraphs"] if item["id"] == desk.tobe["Chapter 3"])

    def hide(parsed: ParsedDocument) -> None:
        for line in parsed.lines:
            line.hidden = line.hidden or line.paragraph_index == order

    _change_rules(monkeypatch, hide)
    _reread(desk, desk.tobe_doc)

    assert desk.undo().status_code == 422 and desk.read()["rows"] == []
