"""고친 파일로 바꾸기(사용자 결정 2026-12-29) — 글이 같은 문단은 매핑 · 글 · 손질을 지니고, 바뀐 문단은 할 일로 돌아와 이전에 보낸 곳이 함께 보이며,
되돌리면 바꾸기 앞과 똑같다. 확인 창의 수(replace-preview)는 실제 결과와 같다."""

import copy

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import document_replace, documents, ingest
from app.sop.ingest import parse_extract_result
from app.sop.models import BundleEvent, DocumentPrevious, Extraction, MappingRecheck
from app.sop.paragraphs import ParsedDocument
from app.sop.recommend import _read_side_hash
from tests.access_helpers import run_in_session
from tests.docx_factory import build_docx, p
from tests.sop_helpers import OUTSIDER, OWNER, create_bundle, get_bundle
from tests.test_mappings_api import DOCX_TYPE, _read_side, _set, _upload, inline_extract, permissions  # noqa: F401 -- 고정물을 쓴다

ASIS = [
    ["7.1 Leveling", "Turn the feet until the bubble is centered.", "Mark the balance as out of use when it is not."],
    ["7.2 Warm-up", "Switch the balance on for thirty minutes."],
    ["7.3 Daily check", "Place the reference weight on the pan.", "Record the reading in the log."],
    ["7.4 Cleaning", "Wipe the pan with a dry cloth."],
]
TOBE = [
    ["1.1 Level the balance", "Center the bubble before use."],
    ["1.2 Warm up the balance", "Leave the power on for half an hour."],
    ["1.3 Check with a weight", "Weigh the reference weight every morning."],
    ["1.4 Clean the pan", "Use a dry cloth on the pan."],
]
ASIS_NAME, TOBE_NAME = "SOP-QA-0201 Balance v1.0.docx", "WI-QA-2101 Balance v1.0.docx"


def _docx(sections: list[list[str]]) -> bytes:
    return build_docx("".join(p(text) for section in sections for text in section))


class Desk:
    def __init__(self, client: TestClient) -> None:
        self.client = client
        self.bundle_id = create_bundle(client, output_lang="en")["id"]
        self.docs = {
            "asis": _upload(client, self.bundle_id, _docx(ASIS), ASIS_NAME, "asis")["id"],
            "tobe": _upload(client, self.bundle_id, _docx(TOBE), TOBE_NAME, "tobe")["id"],
        }

    @property
    def revision(self) -> int:
        return get_bundle(self.client, self.bundle_id)["revision"]

    def side(self, side: str) -> dict:
        return next(item for item in _read_side(self.client, self.bundle_id, side) if item["id"] == self.docs[side])

    def ids(self, side: str) -> dict[str, int]:
        return {paragraph["label"] or paragraph["name"] or "-": paragraph["id"] for paragraph in self.side(side)["paragraphs"]}

    def at(self, side: str, label: str) -> dict:
        return {"kind": "paragraph", "id": self.ids(side)[label]}

    def lines(self, side: str, label: str) -> list[int]:
        paragraph_id = self.ids(side)[label]
        return [line["id"] for line in self.side(side)["lines"] if line["paragraph_id"] == paragraph_id]

    def save(self, *ops: dict) -> dict:
        response = self.client.post(
            f"/api/bundles/{self.bundle_id}/mappings/save", json={"revision": self.revision, "ops": list(ops)}, headers=OWNER,
        )
        assert response.status_code == 200, response.text
        return response.json()

    def undo(self) -> dict:
        response = self.client.post(f"/api/bundles/{self.bundle_id}/mappings/undo", json={"revision": self.revision}, headers=OWNER)
        assert response.status_code == 200, response.text
        return response.json()

    def edit(self, side: str, op: str, lines: list[int], **extra: object) -> None:
        response = self.client.post(
            f"/api/bundles/{self.bundle_id}/paragraph-edits", headers=OWNER,
            json={
                "base_revision": self.revision, "document_id": self.docs[side], "op": op, "line_ids": lines, "confirm": True, "payload": extra,
            },
        )
        assert response.status_code == 200, response.text
        assert response.json()["applied"], response.text

    def rows(self) -> list[dict]:
        return self.read()["rows"]

    def read(self) -> dict:
        response = self.client.get(f"/api/bundles/{self.bundle_id}/mappings", headers=OWNER)
        assert response.status_code == 200, response.text
        return response.json()

    def states(self) -> dict[str, str]:
        by_id = {paragraph["id"]: paragraph["state"] for paragraph in self.read()["paragraphs"]}
        return {label: by_id[paragraph_id] for label, paragraph_id in self.ids("asis").items()}

    def rechecks(self) -> dict[str, dict]:
        by_id = {paragraph["id"]: paragraph["recheck"] for paragraph in self.read()["paragraphs"] if paragraph["recheck"] is not None}
        return {label: by_id[paragraph_id] for label, paragraph_id in self.ids("asis").items() if paragraph_id in by_id}

    def post_file(self, path: str, sections: list[list[str]] | bytes, name: str, **form: object):  # noqa: ANN201 -- httpx 응답
        data = sections if isinstance(sections, bytes) else _docx(sections)
        return self.client.post(path, data=form, files={"file": (name, data, DOCX_TYPE)}, headers=OWNER)

    def replace(self, side: str, sections: list[list[str]], name: str | None = None) -> tuple[dict, dict]:
        """확인 창의 수를 먼저 받고 바꾼다 — 둘은 늘 같아야 한다."""
        name = name or (ASIS_NAME if side == "asis" else TOBE_NAME).replace("v1.0", "v1.1")
        revision = self.revision
        preview = self.post_file(f"/api/documents/{self.docs[side]}/replace-preview", sections, name)
        assert preview.status_code == 200, preview.text
        assert self.revision == revision  # 셈만 한다
        out = self.post_file(f"/api/documents/{self.docs[side]}/replace", sections, name, revision=revision)
        assert out.status_code == 200, out.text
        for field in ("mappings_kept", "mappings_removed", "recheck"):
            assert preview.json()[field] == out.json()[field], field
        assert out.json()["bundle_revision"] == revision + 1
        return preview.json(), out.json()

    def count_lost_edits(self, side: str) -> int:
        response = self.client.get(f"/api/documents/{self.docs[side]}/reread-impact", headers=OWNER)
        assert response.status_code == 200, response.text
        return response.json()["edits"]

    def reread(self, side: str) -> dict:
        response = self.client.post(f"/api/documents/{self.docs[side]}/reread", json={"revision": self.revision}, headers=OWNER)
        assert response.status_code == 200, response.text
        return response.json()

    def revert(self, side: str):  # noqa: ANN201 -- httpx 응답
        return self.client.post(f"/api/documents/{self.docs[side]}/revert", json={"revision": self.revision}, headers=OWNER)


@pytest.fixture
def desk(client: TestClient) -> Desk:
    made = Desk(client)
    assert [paragraph["label"] for paragraph in made.side("asis")["paragraphs"]] == ["7.1", "7.2", "7.3", "7.4"]
    made.save(*(
        _set([made.at("asis", f"7.{n}")], [made.at("tobe", f"1.{n}")]) | {"justification_extra": f"Moved to the common WI {n}."} for n in range(1, 5)
    ))
    return made


def _changed(sections: list[list[str]], at: int, line: int, text: str) -> list[list[str]]:
    out = copy.deepcopy(sections)
    out[at][line] = text
    return out


def _strip(rows: list[dict]) -> list[dict]:
    return [{key: value for key, value in row.items() if key not in ("id", "updated_at", "updated_by", "created_at", "unchanged")} for row in rows]


def test_a_changed_asis_paragraph_comes_back_with_where_it_went(desk: Desk) -> None:
    before, ids = {row["source_id"]: row for row in desk.rows()}, desk.ids("asis")

    preview, _ = desk.replace("asis", _changed(ASIS, 0, 2, "Mark the balance as out of use and write it in the log."))

    assert (preview["mappings_kept"], preview["recheck"], preview["mappings_removed"], preview["removed"], preview["added"]) == (3, 1, 0, 0, 0)
    assert [item["label"] for item in preview["recheck_paragraphs"]] == ["7.1"]
    assert not preview["is_mostly_different"] and preview["doc_no_differs"] is None and preview["version"] == "1.1"
    after = {row["source_id"]: row for row in desk.rows()}
    assert after == {source_id: row for source_id, row in before.items() if source_id != ids["7.1"]}
    assert desk.states() == {"7.1": "unassigned", "7.2": "assigned", "7.3": "assigned", "7.4": "assigned"}
    recheck = desk.rechecks()
    assert list(recheck) == ["7.1"]
    assert recheck["7.1"]["side"] == "asis" and [
        (target["kind"], target["paragraph_id"], target["justification"]) for target in recheck["7.1"]["targets"]
    ] == [("paragraph", desk.ids("tobe")["1.1"], "Moved to the common WI 1.")]
    kinds = {piece["kind"]: piece["text"] for piece in recheck["7.1"]["segments"]}
    assert "not" in kinds["del"] and "log" in kinds["add"]


def test_restore_brings_the_mapping_and_its_texts_back_in_one_undo(desk: Desk) -> None:
    before = next(row for row in desk.rows() if row["source_id"] == desk.ids("asis")["7.1"])
    desk.replace("asis", _changed(ASIS, 0, 1, "Turn both feet until the bubble is centered."))
    ids = desk.rechecks()["7.1"]["ids"]

    out = desk.save({"op": "restore", "recheck_ids": ids})

    made = next(row for row in desk.rows() if row["source_id"] == desk.ids("asis")["7.1"])
    assert (made["justification_extra"], made["target_paragraph_id"]) == (before["justification_extra"], before["target_paragraph_id"])
    assert [paragraph["recheck"] for paragraph in out["paragraphs"]] == [None] and desk.rechecks() == {}
    again = desk.client.post(
        f"/api/bundles/{desk.bundle_id}/mappings/save", json={"revision": desk.revision, "ops": [{"op": "restore", "recheck_ids": ids}]}, headers=OWNER,
    )
    assert (again.status_code, again.json()["detail"]["code"]) == (409, "recheck_gone")

    desk.undo()
    assert list(desk.rechecks()) == ["7.1"] and desk.states()["7.1"] == "unassigned"


def test_sending_elsewhere_ends_the_recheck_even_after_a_clear(desk: Desk) -> None:
    desk.replace("asis", _changed(ASIS, 0, 1, "Turn both feet until the bubble is centered."))
    desk.save(_set([desk.at("asis", "7.1")], [desk.at("tobe", "1.3")]))
    assert desk.rechecks() == {}
    desk.save({"op": "clear", "sources": [desk.at("asis", "7.1")]})
    assert desk.rechecks() == {}


def test_renumbered_paragraphs_keep_everything(desk: Desk) -> None:
    before = desk.rows()
    sections = [ASIS[0], ["7.2 Static control", "Touch the ground strap first."]] + [
        [f"7.{number} {section[0].split(' ', 1)[1]}", *section[1:]] for number, section in enumerate(ASIS[1:], start=3)
    ]

    preview, _ = desk.replace("asis", sections)

    assert (preview["mappings_kept"], preview["recheck"], preview["added"], preview["paragraphs_renumbered"]) == (4, 0, 1, 3)
    assert [item["title"] for item in preview["added_paragraphs"]] == ["Static control"]
    assert desk.rows() == before
    assert desk.states() == {"7.1": "assigned", "7.2": "unassigned", "7.3": "assigned", "7.4": "assigned", "7.5": "assigned"}


def test_a_deleted_paragraph_takes_its_mapping_and_the_next_one_does_not_inherit_it(desk: Desk) -> None:
    kept = {row["source_id"]: row["target_paragraph_id"] for row in desk.rows() if row["source_id"] != desk.ids("asis")["7.2"]}
    sections = [ASIS[0], ["7.2 Daily check", *ASIS[2][1:]], ["7.3 Cleaning", *ASIS[3][1:]]]

    preview, _ = desk.replace("asis", sections)

    assert (preview["mappings_kept"], preview["mappings_removed"], preview["recheck"], preview["removed"]) == (3, 1, 0, 1)
    assert [item["title"] for item in preview["removed_paragraphs"]] == ["Warm-up"]
    assert {row["source_id"]: row["target_paragraph_id"] for row in desk.rows()} == kept


def test_a_changed_tobe_paragraph_brings_its_senders_back(desk: Desk) -> None:
    desk.save({"op": "add", "sources": [desk.at("asis", "7.4")], "targets": [desk.at("tobe", "1.2")]})

    preview, _ = desk.replace("tobe", _changed(TOBE, 1, 1, "Leave the power on for a full hour."))

    # 7.4는 두 곳으로 갔다 — 바뀐 한 곳만 빼면 나머지 한 곳만 Excel에 나가므로 함께 돌아온다
    assert (preview["mappings_kept"], preview["recheck"]) == (2, 2)
    assert {item["label"] for item in preview["recheck_paragraphs"]} == {"7.2", "7.4"}
    rechecks, tobe = desk.rechecks(), desk.ids("tobe")
    assert rechecks["7.2"]["side"] == "tobe" and [piece["text"] for piece in rechecks["7.2"]["segments"] if piece["kind"] == "add"]
    assert [target["paragraph_id"] for target in rechecks["7.4"]["targets"]] == [tobe["1.4"], tobe["1.2"]]
    desk.save({"op": "restore", "recheck_ids": rechecks["7.4"]["ids"]})
    assert [row["target_paragraph_id"] for row in desk.rows() if row["source_id"] == desk.ids("asis")["7.4"]] == [tobe["1.4"], tobe["1.2"]]


def test_a_place_in_another_document_comes_back_together(desk: Desk) -> None:
    other = _upload(desk.client, desk.bundle_id, _docx([["2.1 Records", "Keep the log for five years."]]), "WI-QA-2102 Records.docx", "tobe")["id"]
    place = next(item for item in _read_side(desk.client, desk.bundle_id, "tobe") if item["id"] == other)["paragraphs"][0]["id"]
    desk.save({"op": "add", "sources": [desk.at("asis", "7.3")], "targets": [{"kind": "paragraph", "id": place}]})

    desk.replace("tobe", _changed(TOBE, 2, 1, "Weigh the reference weight twice every morning."))

    assert desk.states()["7.3"] == "unassigned"
    recheck = desk.rechecks()["7.3"]
    assert [target["paragraph_id"] for target in recheck["targets"]] == [desk.ids("tobe")["1.3"], place]


def test_a_tobe_paragraph_that_is_gone_reads_as_target_removed(desk: Desk) -> None:
    preview, _ = desk.replace("tobe", TOBE[:3])

    assert (preview["mappings_kept"], preview["mappings_removed"], preview["recheck"]) == (3, 1, 0)
    removed = {paragraph["id"]: paragraph["target_removed"] for paragraph in desk.read()["paragraphs"]}
    assert removed[desk.ids("asis")["7.4"]] is not None and desk.rechecks() == {}


def test_a_line_of_its_own_stays_when_only_its_neighbour_changed(desk: Desk) -> None:
    head, first, second = desk.lines("asis", "7.3")
    desk.save(_set([{"kind": "line", "id": second}], [desk.at("tobe", "1.4")]), _set([{"kind": "line", "id": first}], [desk.at("tobe", "1.1")]))

    desk.replace("asis", _changed(ASIS, 2, 1, "Place the reference weight in the middle of the pan."))

    lines = desk.lines("asis", "7.3")
    assert (lines[0], lines[2]) == (head, second) and lines[1] != first
    assert {(row["source_kind"], row["source_id"]) for row in desk.rows() if row["source_kind"] == "line"} == {("line", second)}
    recheck = desk.rechecks()["7.3"]
    assert {target["paragraph_id"] for target in recheck["targets"]} == {desk.ids("tobe")["1.3"], desk.ids("tobe")["1.1"]}
    desk.save({"op": "restore", "recheck_ids": recheck["ids"]})
    assert ("line", lines[1]) in {(row["source_kind"], row["source_id"]) for row in desk.rows()}


def test_paragraph_edits_move_to_the_new_file(desk: Desk) -> None:
    cleaning, daily = desk.lines("asis", "7.4"), desk.lines("asis", "7.3")
    desk.edit("asis", "attach_up", cleaning)  # 7.4를 7.3에 붙인다
    desk.edit("asis", "hide", [daily[2]])
    desk.edit("asis", "split_line", [desk.lines("asis", "7.2")[1]], cuts=[6])
    before = desk.side("asis")

    desk.replace("asis", _changed(ASIS, 0, 1, "Turn both feet until the bubble is centered."))

    after = desk.side("asis")
    assert [item["label"] for item in after["paragraphs"]] == ["7.1", "7.2", "7.3"]
    changed = desk.lines("asis", "7.1")[1]
    old = {line["id"]: line for line in before["lines"]}
    assert all(line == old[line["id"]] for line in after["lines"] if line["id"] != changed and line["paragraph_id"] != desk.ids("asis")["7.1"])
    assert sum(line["edited"] for line in after["lines"]) == 2 and [line["id"] for line in after["lines"] if line["hidden"]] == [daily[2]]


def test_revert_brings_back_the_file_the_edits_and_the_mappings(desk: Desk) -> None:
    desk.edit("asis", "hide", [desk.lines("asis", "7.3")[2]])
    before, rows, hash_before = desk.side("asis"), desk.rows(), run_in_session(lambda session: _read_side_hash(session, desk.bundle_id, "asis"))
    original = desk.client.get(f"/api/documents/{desk.docs['asis']}/file", headers=OWNER).content
    _, out = desk.replace("asis", _changed(ASIS, 0, 1, "Turn both feet until the bubble is centered.")[:3])
    assert out["document"]["previous"]["file_name"] == ASIS_NAME and out["document"]["recheck"] == 1
    assert run_in_session(lambda session: _read_side_hash(session, desk.bundle_id, "asis")) != hash_before
    # 바꾼 뒤의 일 — 되돌리면 없어진다
    desk.save({"op": "restore", "recheck_ids": desk.rechecks()["7.1"]["ids"]}, _set([desk.at("asis", "7.2")], [desk.at("tobe", "1.4")]))
    desk.edit("asis", "hide", [desk.lines("asis", "7.2")[1]])
    impact = desk.client.get(f"/api/documents/{desk.docs['asis']}/revert-impact", headers=OWNER).json()
    assert (impact["file_name"], impact["edits"]) == (ASIS_NAME, 1)

    response = desk.revert("asis")

    assert response.status_code == 200, response.text
    assert response.json()["mappings_removed"] == impact["mappings_removed"] and response.json()["mappings_restored"] == impact["mappings_restored"]
    assert desk.side("asis") == before and _strip(desk.rows()) == _strip(rows) and [row["id"] for row in desk.rows()] == [row["id"] for row in rows]
    document = response.json()["document"]
    assert (document["file_name"], document["version"], document["previous"], document["recheck"]) == (ASIS_NAME, "1.0", None, 0)
    assert desk.client.get(f"/api/documents/{desk.docs['asis']}/file", headers=OWNER).content == original
    again = desk.revert("asis")
    assert (again.status_code, again.json()["detail"]["code"]) == (409, "no_previous_file")


def test_reread_counts_the_edits_a_replacement_or_a_revert_kept(desk: Desk) -> None:
    # 바꾸기 · 되돌리기는 숨긴 줄을 남기고 조작 기록만 지운다 — 창은 0이라 했는데 다시 읽으면 숨긴 줄이 돌아왔다
    desk.edit("asis", "hide", [desk.lines("asis", "7.3")[2]])
    desk.edit("asis", "attach_up", desk.lines("asis", "7.2"))
    desk.replace("asis", _changed(ASIS, 3, 1, "Wipe the pan with a wet cloth."))
    assert desk.count_lost_edits("asis") == 2  # 붙은 7.1과 숨긴 줄
    desk.edit("asis", "hide", desk.lines("asis", "7.4")[1:])
    assert desk.count_lost_edits("asis") == 3
    assert desk.revert("asis").status_code == 200
    assert desk.count_lost_edits("asis") == 2

    assert desk.reread("asis")["edits_removed"] == 2

    assert not any(line["hidden"] for line in desk.side("asis")["lines"])
    assert desk.count_lost_edits("asis") == 0


def test_changed_reading_rules_are_not_edits_of_a_replaced_file(desk: Desk, monkeypatch: pytest.MonkeyPatch) -> None:
    def hide_last(result: object, *args: object) -> ParsedDocument:
        parsed = parse_extract_result(result, *args)
        parsed.lines[-1].hidden = True
        return parsed

    for module in (ingest, document_replace, documents):  # 문서를 올린 뒤 읽기 규칙이 바뀌었다 — 저장된 구조는 옛 규칙의 것
        monkeypatch.setattr(module, "parse_extract_result", hide_last)
    desk.replace("asis", _changed(ASIS, 0, 1, "Turn both feet until the bubble is centered."))
    assert not desk.side("asis")["lines"][-1]["hidden"]

    assert desk.count_lost_edits("asis") == 0


def test_reread_counts_the_edits_a_side_move_kept(desk: Desk) -> None:
    def answer(value: str) -> None:
        response = desk.client.post(f"/api/documents/{desk.docs['tobe']}/side-answer", json={"revision": desk.revision, "answer": value}, headers=OWNER)
        assert response.status_code == 200, response.text

    desk.edit("tobe", "hide", [desk.lines("tobe", "1.3")[1]])
    desk.replace("tobe", _changed(TOBE, 1, 1, "Leave the power on for a full hour."))
    answer("keep")  # 아무것도 지우지 않는다
    assert desk.count_lost_edits("tobe") == 1
    answer("move")
    assert desk.count_lost_edits("tobe") == 1


def test_reverting_a_tobe_file_restores_its_senders(desk: Desk) -> None:
    before, rows = desk.side("tobe"), desk.rows()
    desk.replace("tobe", _changed(TOBE, 1, 1, "Leave the power on for a full hour.")[:3])
    desk.save(_set([desk.at("asis", "7.4")], [{"kind": "deleted"}]))

    assert desk.revert("tobe").status_code == 200

    assert desk.side("tobe") == before and _strip(desk.rows()) == _strip(rows) and desk.rechecks() == {}


def test_reverting_skips_a_recheck_whose_document_is_gone(desk: Desk) -> None:
    # As-is를 바꿔 생긴 다시 확인을 To-be를 바꾸며 옮긴 뒤 As-is 문서를 지웠다 — 되돌리기가 없는 문서의 것을 되살리려 하지 않는다
    desk.replace("asis", _changed(ASIS, 0, 2, "Mark the balance as out of use today."))
    desk.replace("tobe", _changed(TOBE, 0, 1, "Center the bubble before every use."))
    gone = desk.client.delete(f"/api/documents/{desk.docs['asis']}", params={"revision": desk.revision}, headers=OWNER)
    assert gone.status_code == 200, gone.text

    response = desk.revert("tobe")

    assert response.status_code == 200, response.text
    assert desk.rows() == []


def test_replacing_twice_keeps_the_first_recheck_and_only_one_previous_file(desk: Desk) -> None:
    first = _changed(ASIS, 0, 1, "Turn both feet until the bubble is centered.")
    desk.replace("asis", first)
    second = _changed(_changed(first, 0, 1, "Turn both feet slowly until the bubble is centered."), 1, 1, "Switch the balance on for sixty minutes.")

    desk.replace("asis", second, "SOP-QA-0201 Balance v1.2.docx")

    rechecks = desk.rechecks()
    assert set(rechecks) == {"7.1", "7.2"} and [target["justification"] for target in rechecks["7.1"]["targets"]] == ["Moved to the common WI 1."]
    assert "slowly" in "".join(piece["text"] for piece in rechecks["7.1"]["segments"] if piece["kind"] == "add")

    async def _count(session: AsyncSession) -> tuple[int, int]:
        document_id = desk.docs["asis"]
        return (
            await session.scalar(select(func.count()).select_from(Extraction).where(Extraction.document_id == document_id)) or 0,
            await session.scalar(select(func.count()).select_from(DocumentPrevious).where(DocumentPrevious.document_id == document_id)) or 0,
        )

    assert run_in_session(_count) == (2, 1)
    assert desk.revert("asis").status_code == 200
    assert list(desk.rechecks()) == ["7.1"] and desk.states()["7.2"] == "assigned"


def test_undo_goes_past_the_saves_a_replacement_broke(desk: Desk) -> None:
    desk.save(_set([desk.at("asis", "7.4")], [desk.at("tobe", "1.1")]))
    desk.save(_set([desk.at("asis", "7.1")], [desk.at("tobe", "1.2")]))
    desk.replace("asis", _changed(ASIS, 0, 1, "Turn both feet until the bubble is centered."))

    desk.undo()

    rows = {row["source_id"]: row["target_paragraph_id"] for row in desk.rows()}
    assert rows[desk.ids("asis")["7.4"]] == desk.ids("tobe")["1.4"] and desk.ids("asis")["7.1"] not in rows


def test_refusals_leave_the_document_alone(desk: Desk) -> None:
    url, before = f"/api/documents/{desk.docs['asis']}/replace", desk.side("asis")

    def code(response) -> tuple[int, str]:  # noqa: ANN001 -- httpx 응답
        return response.status_code, response.json()["detail"]["code"]

    assert code(desk.post_file(url, ASIS, "again.docx", revision=desk.revision)) == (409, "replace_same_file")
    assert code(desk.post_file(url, b"not a docx", "broken.docx", revision=desk.revision)) == (422, "replace_unreadable")
    assert code(desk.post_file(url, ASIS[:2], "old.pdf", revision=desk.revision)) == (422, "replace_unreadable")
    assert code(desk.post_file(url, ASIS[:2], ASIS_NAME, revision=desk.revision - 1)) == (409, "revision_conflict")
    twin = _upload(desk.client, desk.bundle_id, _docx(ASIS[:3]), "twin.docx", "asis")["id"]
    refused = desk.post_file(url, ASIS[:3], ASIS_NAME, revision=desk.revision)
    assert code(refused) == (409, "duplicate_document") and refused.json()["detail"]["document_id"] == twin
    outsider = desk.client.post(f"{url}-preview", files={"file": (ASIS_NAME, _docx(ASIS[:2]), DOCX_TYPE)}, headers=OUTSIDER)
    assert outsider.status_code == 404
    assert desk.side("asis") == before and code(desk.revert("asis")) == (409, "no_previous_file")


def test_another_document_is_warned_about(desk: Desk) -> None:
    sections = [["1.1 Sampling", "Take ten units from the lot."], ["1.2 Labels", "Write the lot number on the label."]]

    preview = desk.post_file(f"/api/documents/{desk.docs['asis']}/replace-preview", sections, "SOP-QA-0999 Sampling.docx").json()

    assert preview["is_mostly_different"] and preview["doc_no_differs"] == "SOP-QA-0999"
    assert (preview["mappings_kept"], preview["mappings_removed"], preview["recheck"], preview["added"]) == (0, 4, 0, 2)


def test_same_number_finds_only_one_clear_document(desk: Desk) -> None:
    def ask(side: str, *names: str) -> list[int | None]:
        response = desk.client.post(
            f"/api/bundles/{desk.bundle_id}/documents/same-number", json={"side": side, "file_names": list(names)}, headers=OWNER,
        )
        assert response.status_code == 200, response.text
        return [item["document_id"] for item in response.json()]

    assert ask("asis", "SOP-QA-0201 Balance rev 2.docx", "SOP-QA-0202.docx", "notes.docx") == [desk.docs["asis"], None, None]
    assert ask("tobe", "SOP-QA-0201.docx") == [None]
    _upload(desk.client, desk.bundle_id, _docx(ASIS[:2]), "SOP-QA-0201 copy.docx", "asis")
    assert ask("asis", "SOP-QA-0201.docx") == [None]


def test_the_event_and_the_side_move_keep_no_source_text_or_old_state(desk: Desk) -> None:
    desk.replace("tobe", _changed(TOBE, 1, 1, "Leave the power on for a full hour."))

    async def _payload(session: AsyncSession) -> dict:
        return await session.scalar(select(BundleEvent.payload).where(BundleEvent.bundle_id == desk.bundle_id, BundleEvent.kind == "document.replace")) or {}

    payload = run_in_session(_payload)
    assert payload["recheck"] == 1 and "power" not in str(payload)
    moved = desk.client.post(
        f"/api/documents/{desk.docs['tobe']}/side-answer", json={"revision": desk.revision, "answer": "move"}, headers=OWNER,
    )
    assert moved.status_code == 200 and moved.json()["document"]["previous"] is None

    async def _left(session: AsyncSession) -> int:
        return await session.scalar(select(func.count()).select_from(MappingRecheck).where(MappingRecheck.bundle_id == desk.bundle_id)) or 0

    assert run_in_session(_left) == 0
