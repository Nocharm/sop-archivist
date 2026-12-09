"""As-is 손질 API(N16-T3 · T4 · T5) — 묶음 우회 도구와 ⚠(AC1~AC4), 사라지는 묶음의 매핑 이동과 되돌리기(AC5), 표 읽는 방식(AC7),
나누기 · 붙이기(AC8), 언어 · 잡음, 모든 op의 되돌리기, 409(revision · 문서의 마지막 손질 id · 되돌리기 충돌)."""

from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import ingest
from app.sop.constants import FRONT_KEY
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import AsisEdit, AsisLine, BundleEvent, MappingExample
from scripts.synthetic_tobe import TOBE_WI_FILE_NAME, build_tobe_wi
from tests.access_helpers import add_grant, run_in_session
from tests.asis_edit_cases import CASES
from tests.sop_helpers import ADMIN, EDITOR, OUTSIDER, OWNER, add_member, create_bundle, get_bundle

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


@pytest.fixture(autouse=True)
def permissions(
    clean_bundles: None, clean_directory: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    add_grant("user", "qa.member", permission="bundle.create")


@pytest.fixture(autouse=True)
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


class Desk:
    """합성 묶음 하나(영어)에 As-is 문서 하나 — 손질을 보내고, 묶음과 줄을 열쇠 · 글로 읽는다."""

    def __init__(self, client: TestClient, case: str, *, output_lang: str = "en", with_tobe: bool = False) -> None:
        self.client = client
        self.bundle_id = create_bundle(client, output_lang=output_lang)["id"]
        self.doc = self._upload(CASES[case](), f"SYNTHETIC_SOP-QA-0101 {case}.docx", "asis")["id"]
        self.nodes: dict[str, int] = {}
        if with_tobe:
            self._upload(build_tobe_wi(), TOBE_WI_FILE_NAME, "tobe")
            tobe = client.get(f"/api/bundles/{self.bundle_id}/tobe", headers=OWNER).json()["documents"][0]
            self.nodes = {node["path"]: node["id"] for node in tobe["nodes"]}

    def _upload(self, data: bytes, name: str, side: str) -> dict:
        response = self.client.post(
            f"/api/bundles/{self.bundle_id}/documents", data={"side": side}, files={"file": (name, data, DOCX_TYPE)},
            headers=OWNER,
        )
        assert response.status_code == 201, response.text
        return response.json()["document"]

    @property
    def revision(self) -> int:
        return get_bundle(self.client, self.bundle_id)["revision"]

    def read(self, *, hidden: bool = False) -> dict:
        response = self.client.get(
            f"/api/bundles/{self.bundle_id}/asis" + ("?with_hidden=1" if hidden else ""), headers=OWNER
        )
        assert response.status_code == 200, response.text
        return next(item for item in response.json()["documents"] if item["id"] == self.doc)

    def groups(self, *, hidden: bool = False) -> dict[str, list[str]]:
        return {group["key"]: [line["text"] for line in group["lines"]] for group in self.read(hidden=hidden)["groups"]}

    def group_id(self, key: str) -> int:
        return next(group["id"] for group in self.read()["groups"] if group["key"] == key)

    def line(self, text: str, *, hidden: bool = True) -> int:
        """글이 text로 시작하는 줄의 id(숨은 줄 · 묶음 밖 줄까지)."""
        document = self.read(hidden=hidden)
        lines = [line for group in document["groups"] for line in group["lines"]] + document.get("ungrouped_lines", [])
        return next(line["id"] for line in lines if line["text"].startswith(text))

    def breaks(self) -> list[tuple[str, str]]:
        return [
            (item["prev_text"], item["text"]) for group in self.read()["groups"] for item in group.get("breaks", [])
        ]

    def post(self, op: str, *, headers: dict[str, str] = OWNER, revision: int | None = None, **body: Any):  # noqa: ANN201 -- httpx 응답
        document = self.read()
        payload = {
            "revision": self.revision if revision is None else revision, "document_id": self.doc,
            "base_edit_id": document["last_edit_id"], "op": op, **body,
        }
        return self.client.post(f"/api/bundles/{self.bundle_id}/asis/edits", json=payload, headers=headers)

    def edit(self, op: str, **body: Any) -> dict:
        response = self.post(op, **body)
        assert response.status_code == 200, response.text
        return response.json()

    def undo(self, *, headers: dict[str, str] = OWNER, base_edit_id: int | None | str = "read"):  # noqa: ANN201 -- httpx 응답
        payload = {
            "revision": self.revision, "document_id": self.doc,
            "base_edit_id": self.read()["last_edit_id"] if base_edit_id == "read" else base_edit_id,
        }
        return self.client.post(f"/api/bundles/{self.bundle_id}/asis/undo", json=payload, headers=headers)

    def save_mapping(self, source: dict, path: str) -> dict:
        body = {
            "revision": self.revision,
            "ops": [{"op": "set", "sources": [source], "targets": [{"kind": "node", "node_id": self.nodes[path]}]}],
        }
        response = self.client.post(f"/api/bundles/{self.bundle_id}/mappings/save", json=body, headers=OWNER)
        assert response.status_code == 200, response.text
        return response.json()

    def mappings(self) -> list[tuple[str, int, int | None]]:
        response = self.client.get(f"/api/bundles/{self.bundle_id}/mappings", headers=OWNER)
        assert response.status_code == 200, response.text
        return sorted((row["source_kind"], row["source_id"], row["target_node_id"]) for row in response.json()["rows"])

    def stored_lines(self) -> list[tuple[int, str, list, str | None]]:
        async def _load(session: AsyncSession) -> list[tuple[int, str, list, str | None]]:
            rows = await session.execute(
                select(AsisLine.id, AsisLine.text, AsisLine.spans, AsisLine.number)
                .where(AsisLine.document_id == self.doc).order_by(AsisLine.order_index, AsisLine.id)
            )
            return [tuple(row) for row in rows]

        return run_in_session(_load)


# --- 묶음 우회 도구와 ⚠ (AC1~AC4) ---


def test_ac1_not_a_group_start_on_the_cover_version_cell_clears_the_break(client: TestClient) -> None:
    desk = Desk(client, "E_COVER")
    assert desk.breaks() == [("15.0", "1. Purpose")]
    assert "15.0" in desk.groups()

    out = desk.edit("key_start", line_ids=[desk.line("15.0")], value="")

    assert (out["applied"], out["changed"], out["moved_mappings"]) == (True, True, [])
    assert desk.breaks() == []
    groups = desk.groups()
    assert list(groups) == [FRONT_KEY, "1", "1.1"]  # 표지 줄은 모두 (front)가 된다
    assert groups[FRONT_KEY] == ["Document No.", "Version", "SOP-QA-0101", "15.0"]
    # 응답은 바뀐 문서의 묶음 전체다(/asis 꼴)
    assert [group["key"] for group in out["document"]["groups"]] == [FRONT_KEY, "1", "1.1"]
    assert out["document"]["last_edit_id"] is not None


def test_ac2_not_a_group_start_on_a_table_closes_every_number_line_in_it(client: TestClient) -> None:
    desk = Desk(client, "E_SPEC")
    assert desk.breaks() == [("7.2 kg", "6.2 Overview")]
    table = desk.read()["tables"][0]
    assert (table["index"], table["read_as"], table["read_as_auto"]) == (0, "paragraphs", "paragraphs")

    desk.edit("key_start", table_index=table["index"], value="")

    groups = desk.groups()
    assert list(groups) == ["6", "6.1", "6.2"]
    assert groups["6.1"][-2:] == ["Weight", "7.2 kg"]  # 표 안 번호 줄이 앞 열쇠로 돌아간다
    assert desk.breaks() == []


def test_ac3_moving_the_appendix_range_to_one_group_clears_the_break(client: TestClient) -> None:
    desk = Desk(client, "E_APPENDIX")
    assert desk.breaks() == [("3.5 Record the synthetic result.", "1. Scan")]

    # 부록에서 새로 열린 묶음 둘을 통째로 고른다(Shift+클릭으로 묶음 범위) — 그 묶음의 모든 줄이 함께 간다
    desk.edit("key_pin", group_ids=[desk.group_id("1"), desk.group_id("2")], value="Appendix 1")

    groups = desk.groups()
    assert list(groups) == ["1.1", "2.1", "3.5", "Appendix 1"]
    assert groups["Appendix 1"] == ["1. Scan", "Scan the synthetic range.", "2. Quantify", "Quantify the synthetic peak."]
    assert desk.breaks() == []
    # 앞 묶음 끝에 붙어 있던 부록 제목 줄은 그 줄 하나를 더 옮긴다
    desk.edit("key_pin", line_ids=[desk.line("Appendix 1.")], value="Appendix 1")
    groups = desk.groups()
    assert groups["Appendix 1"][0] == "Appendix 1. Synthetic method items" and len(groups["Appendix 1"]) == 5
    assert groups["3.5"] == ["3.5 Record the synthetic result."]


def test_ac3_a_mixed_appendix_leaves_the_body_groups_with_their_own_lines(client: TestClient) -> None:
    # 본문에 이미 1 · 2가 있으면 ⚠는 없지만(이미 나온 열쇠) 같은 도구 한 번으로 갈라낸다
    desk = Desk(client, "E_APPENDIX_MIXED")
    assert desk.breaks() == []
    assert desk.groups()["1"] == [
        "1. Purpose", "This procedure defines the synthetic method.", "1. Scan", "Scan the synthetic range.",
    ]

    # 본문과 섞인 묶음은 묶음마다 그 안의 줄 범위를 옮긴다 — 범위는 그 묶음의 줄에만 닿는다
    desk.edit(
        "key_pin", line_ids=[desk.line("1. Scan"), desk.line("Scan the synthetic range.")], span=True,
        value="  Appendix   1 ",
    )
    desk.edit(
        "key_pin", line_ids=[desk.line("2. Quantify"), desk.line("Quantify the synthetic peak.")], span=True,
        value="Appendix 1",
    )

    groups = desk.groups()
    assert groups["1"] == ["1. Purpose", "This procedure defines the synthetic method."]
    assert groups["2"] == ["2. Scope", "It applies to Plant A."]
    assert len(groups["Appendix 1"]) == 4  # 열쇠 글은 빈 글자를 다듬어 쓴다


def test_a_line_span_stays_inside_its_group_when_other_groups_lie_between(client: TestClient) -> None:
    # 묶음 1의 줄은 문서에서 떨어져 있다(본문 1 … 부록 1) — 화면은 그 묶음에서 이어 고른 줄의 두 끝을 보낸다. 사이에 낀 묶음 2 · 3의
    # 줄은 건드리지 않는다(전에는 문서 차례의 모든 줄이 잡음이 되어 묶음 3이 사라졌다)
    desk = Desk(client, "E_APPENDIX_MIXED")
    before = desk.groups()
    assert [len(before[key]) for key in ("1", "2", "3")] == [4, 4, 3]
    ends = [desk.line("This procedure defines"), desk.line("1. Scan")]

    desk.edit("noise", line_ids=ends, span=True, value=True)

    after = desk.groups()
    noise = [line["text"] for line in desk.read(hidden=True)["ungrouped_lines"]]
    assert noise == ["This procedure defines the synthetic method.", "1. Scan"]
    assert after["2"] == before["2"]
    assert after["3"][:3] == before["3"]  # 묶음 3은 그대로 있다(잡음이 된 "1. Scan" 뒤의 글이 앞 열쇠를 따라 붙을 뿐)
    assert desk.undo().status_code == 200

    desk.edit("key_pin", line_ids=ends, span=True, value="X")

    assert desk.groups()["X"] == ["This procedure defines the synthetic method.", "1. Scan"]
    assert (desk.groups()["2"], desk.groups()["3"]) == (before["2"], before["3"])


def test_a_language_edit_takes_the_picked_lines_only_never_a_span(client: TestClient) -> None:
    desk = Desk(client, "E_BULLETS")
    bullets = [desk.line(text) for text in ("• The operator prepares", "• The operator records", "• The reviewer checks")]
    desk.edit("lang", line_ids=[bullets[1]], value="ko")  # 보이는 두 줄 사이의 숨은 한글 줄

    refused = desk.post("lang", line_ids=[bullets[0], bullets[2]], span=True, value="neutral")
    desk.edit("lang", line_ids=[bullets[0], bullets[2]], value="neutral")

    assert refused.status_code == 422  # 범위로는 받지 않는다 — 사이의 숨은 번역 줄까지 바뀌면 안 된다
    langs = {line["id"]: line["lang"] for group in desk.read(hidden=True)["groups"] for line in group["lines"]}
    assert [langs[line_id] for line_id in bullets] == ["neutral", "ko", "neutral"]


def test_ac4_start_group_here_runs_to_the_next_number_and_reset_brings_it_back(client: TestClient) -> None:
    desk = Desk(client, "E_BULLETS")
    assert len(desk.groups()["4"]) == 6
    third = desk.line("• The reviewer checks")

    desk.edit("key_start", line_ids=[third], value="4.3")

    groups = desk.groups()
    assert list(groups) == ["4", "4.3", "5"]
    assert [text.split()[2] for text in groups["4.3"]] == ["reviewer", "reviewer", "manager"]  # 셋째~다섯째
    assert len(groups["4"]) == 3
    line = next(line for line in desk.read()["groups"][1]["lines"] if line["id"] == third)
    assert line["key_start"] == "4.3"

    desk.edit("reset", line_ids=[third])

    assert list(desk.groups()) == ["4", "5"] and len(desk.groups()["4"]) == 6


def test_group_tools_take_whole_groups_and_an_empty_key_is_refused(client: TestClient) -> None:
    desk = Desk(client, "E_APPENDIX")

    # 묶음을 고르면 그 묶음의 모든 줄이 간다
    desk.edit("key_pin", group_ids=[desk.group_id("1"), desk.group_id("2")], value="Appendix 1")
    refused = desk.post("key_pin", line_ids=[desk.line("1. Scan")], value="   ")
    spaced = desk.post("key_start", line_ids=[desk.line("1. Scan")], value="  ")

    assert len(desk.groups()["Appendix 1"]) == 4
    assert (refused.status_code, refused.json()["detail"]["code"]) == (422, "group_key_empty")
    assert (spaced.status_code, spaced.json()["detail"]["code"]) == (422, "group_key_empty")


def test_dismiss_turns_a_break_off_and_on(client: TestClient) -> None:
    desk = Desk(client, "E_COVER")
    line = desk.line("1. Purpose")

    desk.edit("dismiss", line_ids=[line], value=True)
    assert desk.breaks() == []
    assert "15.0" in desk.groups()  # 묶기는 그대로다

    desk.edit("dismiss", line_ids=[line], value=False)
    assert desk.breaks() == [("15.0", "1. Purpose")]


# --- 편집의 틀: 권한 · 409 · 바뀐 것 없음 (N16-T3) ---


def test_an_edit_bumps_the_revision_and_leaves_one_event_and_one_edit_row(client: TestClient) -> None:
    desk = Desk(client, "E_COVER")
    revision = desk.revision

    out = desk.edit("key_start", line_ids=[desk.line("15.0")], value="")

    async def _load(session: AsyncSession) -> tuple[list[tuple[str, dict]], list[tuple[str, str, dict]]]:
        events = await session.execute(
            select(BundleEvent.kind, BundleEvent.payload).where(BundleEvent.bundle_id == desk.bundle_id)
            .order_by(BundleEvent.id.desc()).limit(1)
        )
        edits = await session.execute(
            select(AsisEdit.op, AsisEdit.actor, AsisEdit.payload).where(AsisEdit.document_id == desk.doc)
        )
        return [tuple(row) for row in events], [tuple(row) for row in edits]

    events, edits = run_in_session(_load)
    assert (out["revision"], desk.revision) == (revision + 1, revision + 1)
    assert events[0][0] == "asis.edit" and events[0][1]["op"] == "key_start" and events[0][1]["lines"] == 1
    assert [(op, actor) for op, actor, _ in edits] == [("key_start", "qa.member")]
    # 기록에는 줄 id와 값만 — 원문 글은 없다
    payload = edits[0][2]
    assert [snapshot["key_start"] for snapshot in payload["lines"]["before"]] == [None]
    assert "text" not in payload["lines"]["before"][0] and "Purpose" not in str(payload)


def test_an_edit_that_changes_nothing_leaves_no_record(client: TestClient) -> None:
    desk = Desk(client, "E_BULLETS")
    revision = desk.revision

    out = desk.edit("reset", line_ids=[desk.line("4. Responsibilities")])

    assert (out["applied"], out["changed"], desk.revision, desk.read()["last_edit_id"]) == (True, False, revision, None)


def test_stale_revision_and_stale_edit_id_are_conflicts(client: TestClient) -> None:
    desk = Desk(client, "E_COVER")
    line = desk.line("15.0")
    stale_revision = desk.revision
    desk.edit("key_start", line_ids=[line], value="")

    old_revision = desk.post("reset", line_ids=[line], revision=stale_revision)
    payload = {"revision": desk.revision, "document_id": desk.doc, "base_edit_id": None, "op": "reset", "line_ids": [line]}
    old_edit = client.post(f"/api/bundles/{desk.bundle_id}/asis/edits", json=payload, headers=OWNER)
    old_undo = desk.undo(base_edit_id=None)

    for response, entity in ((old_revision, "bundle"), (old_edit, "asis_document"), (old_undo, "asis_document")):
        detail = response.json()["detail"]
        assert (response.status_code, detail["code"], detail["conflicts"][0]["entity"]) == (409, "revision_conflict", entity)
    assert old_edit.json()["detail"]["conflicts"][0]["current_revision"] == desk.read()["last_edit_id"]


def _two_editors(client: TestClient) -> tuple[Desk, int, int]:
    """A(OWNER)와 B(EDITOR)가 함께 손질하는 묶음 — A가 먼저 손질 하나를 남긴다(그 문서의 마지막 손질 id가 A가 본 판)."""
    desk = Desk(client, "E_BULLETS")
    add_member(client, desk.bundle_id, "qa.lead")
    third, fifth = desk.line("• The reviewer checks"), desk.line("• The manager approves")
    desk.edit("key_start", line_ids=[third], value="4.3")
    return desk, third, fifth


def test_an_edit_sent_on_the_base_seen_before_another_members_edit_is_refused(client: TestClient) -> None:
    desk, third, fifth = _two_editors(client)
    seen_revision, seen_base = desk.revision, desk.read()["last_edit_id"]
    first = desk.post("key_pin", headers=EDITOR, line_ids=[fifth], value="4.5")  # B가 먼저 저장한다
    assert first.status_code == 200, first.text
    theirs = desk.read()["last_edit_id"]

    def send(revision: int) -> dict:
        payload = {
            "revision": revision, "document_id": desk.doc, "base_edit_id": seen_base, "op": "reset", "line_ids": [third],
        }
        response = client.post(f"/api/bundles/{desk.bundle_id}/asis/edits", json=payload, headers=OWNER)
        assert response.status_code == 409, response.text
        return response.json()["detail"]

    # 묶음 revision을 새로 읽어도(줄이 다른 쓰기 뒤에 다시 보내도) A가 본 판이 어긋났으면 받지 않는다. revision도 낡았으면
    # 문서의 판을 먼저 대조한다 — 화면이 한 번의 409로 "다시 보내지 말 것"을 안다
    for detail in (send(desk.revision), send(seen_revision)):
        assert (detail["code"], detail["conflicts"]) == (
            "revision_conflict", [{"entity": "asis_document", "id": desk.doc, "current_revision": theirs}],
        )
    assert list(desk.groups()) == ["4", "4.3", "4.5", "5"]


def test_undo_takes_back_only_my_own_last_edit(client: TestClient) -> None:
    desk, _, fifth = _two_editors(client)
    first = desk.post("key_pin", headers=EDITOR, line_ids=[fifth], value="4.5")
    assert first.status_code == 200, first.text
    revision = desk.revision

    mine = desk.undo()  # 판은 새로 읽었지만 문서의 마지막 손질이 B의 것이다

    detail = mine.json()["detail"]
    assert (mine.status_code, detail["code"], detail["reason"]) == (409, "undo_conflict", "other_editor")
    assert (desk.revision, list(desk.groups())) == (revision, ["4", "4.3", "4.5", "5"])
    theirs = desk.undo(headers=EDITOR)
    assert theirs.status_code == 200, theirs.text
    again = desk.undo()
    assert again.status_code == 200, again.text
    assert list(desk.groups()) == ["4", "5"]


def test_undo_on_a_stale_view_still_says_the_last_edit_is_someone_elses(client: TestClient) -> None:
    # A의 화면이 B의 손질을 아직 읽지 않았어도(낡은 판 · 낡은 revision) 사유는 같다 — 다시 읽어 보내도 같은 답이라 화면이 갈리지 않게
    desk, _, fifth = _two_editors(client)
    seen_revision, seen_base = desk.revision, desk.read()["last_edit_id"]
    first = desk.post("key_pin", headers=EDITOR, line_ids=[fifth], value="4.5")
    assert first.status_code == 200, first.text

    payload = {"revision": seen_revision, "document_id": desk.doc, "base_edit_id": seen_base}
    mine = client.post(f"/api/bundles/{desk.bundle_id}/asis/undo", json=payload, headers=OWNER)

    detail = mine.json()["detail"]
    assert (mine.status_code, detail["code"], detail["reason"]) == (409, "undo_conflict", "other_editor")
    assert list(desk.groups()) == ["4", "4.3", "4.5", "5"]


def test_edits_are_for_members_and_for_lines_of_that_document(client: TestClient) -> None:
    desk = Desk(client, "E_COVER")
    other = Desk(client, "E_SPEC")
    line = desk.line("15.0")

    outsider = desk.post("reset", line_ids=[line], headers=OUTSIDER)
    admin = desk.post("reset", line_ids=[line], headers=ADMIN)
    foreign = desk.post("reset", line_ids=[other.line("7.2 kg")])
    no_table = desk.post("key_start", table_index=9, value="")
    no_target = desk.post("reset")
    wrong_doc = client.post(
        f"/api/bundles/{desk.bundle_id}/asis/edits", headers=OWNER,
        json={"revision": desk.revision, "document_id": other.doc, "base_edit_id": None, "op": "reset", "line_ids": [line]},
    )

    assert (outsider.status_code, outsider.json()["detail"]["code"]) == (404, "bundle_not_found")
    assert admin.status_code == 404
    assert (foreign.status_code, foreign.json()["detail"]["code"]) == (404, "asis_line_not_found")
    assert (no_table.status_code, no_table.json()["detail"]["code"]) == (404, "asis_line_not_found")
    assert no_target.status_code == 422
    assert (wrong_doc.status_code, wrong_doc.json()["detail"]["code"]) == (404, "document_not_found")


@pytest.mark.parametrize(
    "body",
    [
        {"op": "lang", "value": "fr"}, {"op": "noise", "value": "yes"}, {"op": "key_pin", "value": True},
        {"op": "read_as", "value": "rows"}, {"op": "read_as", "table_index": 0, "value": "cells"},
        {"op": "split"}, {"op": "split", "at": 0}, {"op": "join", "span": True}, {"op": "merge"},
        {"op": "key_pin", "value": "x" * 101}, {"op": "lang", "value": "en", "span": True},
        {"op": "split", "at": 2, "cuts": [2]}, {"op": "split", "cuts": []}, {"op": "split", "cuts": [3, 2]},
        {"op": "split", "cuts": [2, 2]}, {"op": "noise", "value": True, "cuts": [2]},
    ],
)
def test_malformed_edits_are_rejected_at_the_boundary(client: TestClient, body: dict) -> None:
    desk = Desk(client, "E_COVER")

    response = desk.post(body.pop("op"), line_ids=[desk.line("15.0")], **body)

    assert response.status_code == 422


# --- 되돌리기 (N16-T3) ---


def test_undo_walks_back_one_edit_at_a_time_without_end(client: TestClient) -> None:
    desk = Desk(client, "E_BULLETS")
    start = desk.groups()
    third, fifth = desk.line("• The reviewer checks"), desk.line("• The manager approves")
    desk.edit("key_start", line_ids=[third], value="4.3")
    desk.edit("key_pin", line_ids=[fifth], value="4.5")
    assert list(desk.groups()) == ["4", "4.3", "4.5", "5"]

    first = desk.undo()
    assert first.status_code == 200, first.text
    assert list(desk.groups()) == ["4", "4.3", "5"]
    second = desk.undo()
    assert second.status_code == 200 and desk.groups() == start
    nothing = desk.undo()

    assert (nothing.status_code, nothing.json()["detail"]["code"]) == (422, "nothing_to_undo")
    assert desk.read()["last_edit_id"] is None
    assert [group["key"] for group in second.json()["document"]["groups"]] == ["4", "5"]


def test_language_and_noise_edits_show_at_once_and_undo(client: TestClient) -> None:
    desk = Desk(client, "E_SPLIT", output_lang="ko")
    assert desk.groups()["1.3.1"] == ["1.3.1 합성 필터를 교체한다.", "합성 필터 번호를 기록한다."]
    second = desk.line("합성 필터 번호")

    desk.edit("lang", line_ids=[second], value="en")
    assert desk.groups()["1.3.1"] == ["1.3.1 합성 필터를 교체한다."]  # 보이는 언어가 곧바로 바뀐다
    assert desk.groups(hidden=True)["1.3.1"][1] == "합성 필터 번호를 기록한다."
    desk.edit("noise", line_ids=[desk.line("1.3.1 합성")], value=True)
    assert "1.3.1" not in desk.groups()  # 잡음 줄은 묶음을 열지 않는다
    noise = desk.read(hidden=True)["ungrouped_lines"]
    assert [(line["text"], line["noise_kind"], line.get("is_noise")) for line in noise] == [
        ("1.3.1 합성 필터를 교체한다.", None, True),
    ]
    desk.edit("noise", line_ids=[desk.line("1.3.1 합성")], value=False)
    assert desk.groups()["1.3.1"] == ["1.3.1 합성 필터를 교체한다."]

    for _ in range(3):
        assert desk.undo().status_code == 200
    assert desk.groups()["1.3.1"] == ["1.3.1 합성 필터를 교체한다.", "합성 필터 번호를 기록한다."]


def test_hide_line_keeps_the_last_line_in_the_bundle_language_of_the_group(client: TestClient) -> None:
    # 판정은 To-be와 같은 line_hide.can_hide_lines — /asis 줄의 can_hide와 손질 lang 검사가 같은 함수로 센다(사용자 결정 2026-12-10)
    desk = Desk(client, "E_SPLIT", output_lang="ko")
    heading, second = desk.line("1.3.1 합성"), desk.line("합성 필터 번호")

    def read_can_hide() -> dict[int, bool]:
        group = next(item for item in desk.read(hidden=True)["groups"] if item["key"] == "1.3.1")
        return {line["id"]: line.get("can_hide", False) for line in group["lines"]}

    assert read_can_hide() == {heading: True, second: True}
    revision = desk.revision
    both = desk.post("lang", line_ids=[heading, second], value="en")
    assert (both.status_code, both.json()["detail"]["code"]) == (422, "asis_line_hide_last")
    assert desk.revision == revision

    desk.edit("lang", line_ids=[second], value="en")  # 다른 줄이 남는 숨기기는 그대로 된다
    assert read_can_hide() == {heading: False, second: False}  # 마지막 출력 언어 줄 · 숨은 줄
    last = desk.post("lang", line_ids=[heading], value="en")

    assert (last.status_code, last.json()["detail"]["code"]) == (422, "asis_line_hide_last")
    assert desk.groups()["1.3.1"] == ["1.3.1 합성 필터를 교체한다."]
    desk.edit("lang", line_ids=[second], value="ko")  # 보이기는 막지 않는다
    assert read_can_hide() == {heading: True, second: True}


def test_hide_line_is_off_in_a_group_shown_in_the_other_language(client: TestClient) -> None:
    desk = Desk(client, "E_BULLETS", output_lang="ko")  # 영어뿐인 문서 — 한글 묶음에서는 영어로 대신 보인다(1차 D6)
    english = Desk(client, "E_BULLETS")

    lines = [line for group in desk.read(hidden=True)["groups"] for line in group["lines"]]
    shown = [line for group in english.read()["groups"] for line in group["lines"]]

    assert lines and not any(line.get("can_hide") for line in lines)
    assert any(line.get("can_hide") for line in shown)


def test_a_language_edit_refreshes_the_no_output_language_warning(client: TestClient) -> None:
    desk = Desk(client, "E_BULLETS", output_lang="ko")  # 영어뿐인 문서 — 한글 묶음에서는 영어로 대신 보인다

    def read_warnings() -> list[str]:
        documents = client.get(f"/api/bundles/{desk.bundle_id}/documents", headers=OWNER).json()["documents"]
        return [warning["kind"] for warning in documents[0]["warnings"]]

    assert read_warnings() == ["no_output_language_lines"]
    desk.edit("lang", line_ids=[desk.line("4. Responsibilities")], value="ko")
    assert read_warnings() == []
    assert desk.undo().status_code == 200
    assert read_warnings() == ["no_output_language_lines"]


# --- 사라지는 묶음의 매핑 (N16-R4 · AC5) ---


def test_ac5_a_vanishing_group_asks_first_then_moves_its_mapping_and_undo_brings_both_back(client: TestClient) -> None:
    desk = Desk(client, "E_CLAUSES", with_tobe=True)
    group_721, group_72 = desk.group_id("7.2.1"), desk.group_id("7.2")
    desk.save_mapping({"kind": "group", "id": group_721}, "ch2/2.1")
    node = desk.nodes["ch2/2.1"]
    before = desk.mappings()
    revision = desk.revision
    line = desk.line("7.2.1 Open")

    asked = desk.edit("key_start", line_ids=[line], value="")

    # 확인 없이는 쓰지 않는다 — 무엇이 어디로 옮겨지는지만 알린다
    assert (asked["applied"], asked["document"]) == (False, None)
    assert asked["moved_mappings"] == [{
        "from_key": "7.2.1", "to_key": "7.2", "mode": "moved", "lines": 0, "targets": [{"kind": "node", "node_id": node}],
    }]
    assert (desk.revision, desk.mappings(), "7.2.1" in desk.groups()) == (revision, before, True)

    done = desk.edit("key_start", line_ids=[line], value="", confirm=True)

    assert done["applied"] is True and "7.2.1" not in desk.groups()
    assert desk.mappings() == [("group", group_72, node)]

    undone = desk.undo()

    assert undone.status_code == 200, undone.text
    assert desk.group_id("7.2.1") == group_721  # 묶음도 제 id로 돌아온다
    assert desk.mappings() == before
    # 손질 앞의 매핑 저장도 그대로 되돌릴 수 있다(행과 묶음의 id가 그대로라)
    mapping_undo = client.post(f"/api/bundles/{desk.bundle_id}/mappings/undo", json={"revision": desk.revision}, headers=OWNER)
    assert mapping_undo.status_code == 200, mapping_undo.text
    assert desk.mappings() == []


def test_a_receiving_group_with_its_own_mapping_keeps_it_and_the_lines_carry_theirs(client: TestClient) -> None:
    desk = Desk(client, "E_CLAUSES", with_tobe=True)
    group_721, group_72 = desk.group_id("7.2.1"), desk.group_id("7.2")
    desk.save_mapping({"kind": "group", "id": group_721}, "ch2/2.1")
    desk.save_mapping({"kind": "group", "id": group_72}, "ch1/1.2")
    before = desk.mappings()
    opener, follower = desk.line("7.2.1 Open"), desk.line("Check the synthetic pressure.")

    done = desk.edit("key_start", line_ids=[opener], value="", confirm=True)

    assert done["moved_mappings"][0]["mode"] == "lines" and done["moved_mappings"][0]["lines"] == 2
    assert desk.mappings() == sorted([
        ("group", group_72, desk.nodes["ch1/1.2"]), ("line", opener, desk.nodes["ch2/2.1"]),
        ("line", follower, desk.nodes["ch2/2.1"]),
    ])
    assert desk.undo().status_code == 200
    assert desk.mappings() == before


def test_the_same_mapping_on_both_groups_is_dropped_and_a_group_turned_noise_loses_its_mapping(client: TestClient) -> None:
    desk = Desk(client, "E_CLAUSES", with_tobe=True)
    group_721, group_72, group_73 = desk.group_id("7.2.1"), desk.group_id("7.2"), desk.group_id("7.3")
    for group_id in (group_721, group_72, group_73):
        desk.save_mapping({"kind": "group", "id": group_id}, "ch2/2.1")
    before = desk.mappings()

    same = desk.edit("key_start", line_ids=[desk.line("7.2.1 Open")], value="", confirm=True)
    dropped = desk.edit("noise", group_ids=[group_73], value=True, confirm=True)

    assert same["moved_mappings"][0]["mode"] == "same"
    assert (dropped["moved_mappings"][0]["mode"], dropped["moved_mappings"][0]["to_key"]) == ("dropped", None)
    assert desk.mappings() == [("group", group_72, desk.nodes["ch2/2.1"])]
    assert desk.undo().status_code == 200 and desk.undo().status_code == 200
    assert desk.mappings() == before


def test_line_mappings_follow_their_lines(client: TestClient) -> None:
    desk = Desk(client, "E_BULLETS", with_tobe=True)
    third = desk.line("• The reviewer checks")
    desk.save_mapping({"kind": "line", "id": third}, "ch2/2.1")

    out = desk.edit("key_start", line_ids=[third], value="4.3")

    assert out["moved_mappings"] == [] and desk.mappings() == [("line", third, desk.nodes["ch2/2.1"])]


def test_undo_stops_when_a_later_mapping_would_be_lost(client: TestClient) -> None:
    desk = Desk(client, "E_BULLETS", with_tobe=True)
    desk.edit("key_start", line_ids=[desk.line("• The reviewer checks")], value="4.3")
    desk.save_mapping({"kind": "group", "id": desk.group_id("4.3")}, "ch2/2.1")  # 손질 뒤에 새 묶음에 준 매핑

    refused = desk.undo()

    assert (refused.status_code, refused.json()["detail"]["code"]) == (409, "undo_conflict")
    assert "4.3" in desk.groups() and len(desk.mappings()) == 1
    # 매핑을 먼저 되돌리면 손질도 되돌릴 수 있다
    client.post(f"/api/bundles/{desk.bundle_id}/mappings/undo", json={"revision": desk.revision}, headers=OWNER)
    assert desk.undo().status_code == 200 and "4.3" not in desk.groups()


def test_undo_stops_when_a_moved_mapping_was_changed_since(client: TestClient) -> None:
    desk = Desk(client, "E_CLAUSES", with_tobe=True)
    desk.save_mapping({"kind": "group", "id": desk.group_id("7.2.1")}, "ch2/2.1")
    desk.edit("key_start", line_ids=[desk.line("7.2.1 Open")], value="", confirm=True)
    desk.save_mapping({"kind": "group", "id": desk.group_id("7.2")}, "ch1/1.2")  # 옮겨 온 매핑을 다른 섹션으로 바꿨다

    refused = desk.undo()

    assert (refused.status_code, refused.json()["detail"]["code"]) == (409, "undo_conflict")


def _delete_tobe(desk: Desk) -> None:
    documents = desk.client.get(f"/api/bundles/{desk.bundle_id}/documents", headers=OWNER).json()["documents"]
    tobe = next(document for document in documents if document["side"] == "tobe")
    deleted = desk.client.delete(f"/api/documents/{tobe['id']}?revision={desk.revision}", headers=OWNER)
    assert deleted.status_code == 200, deleted.text


@pytest.mark.parametrize("both_mapped", [True, False])
def test_undo_still_works_after_the_target_section_is_gone(client: TestClient, both_mapped: bool) -> None:
    # 손질이 매핑 행을 지웠거나(same) 옮긴(moved) 뒤 To-be 문서를 지웠다 — 그 매핑은 되살릴 곳이 없다. 묶음은 그대로 되돌린다
    # (전에는 지운 행을 되살리다 FK에 걸려 500이 났고, 옮긴 행은 사라진 것을 충돌로 보아 그 문서의 되돌리기가 영영 막혔다)
    desk = Desk(client, "E_CLAUSES", with_tobe=True)
    group_721 = desk.group_id("7.2.1")
    for group_id in [group_721, desk.group_id("7.2")] if both_mapped else [group_721]:
        desk.save_mapping({"kind": "group", "id": group_id}, "ch2/2.1")
    done = desk.edit("key_start", line_ids=[desk.line("7.2.1 Open")], value="", confirm=True)
    assert done["moved_mappings"][0]["mode"] == ("same" if both_mapped else "moved")
    _delete_tobe(desk)
    assert desk.mappings() == []

    undone = desk.undo()

    assert undone.status_code == 200, undone.text
    assert desk.group_id("7.2.1") == group_721 and desk.mappings() == []
    assert desk.read()["last_edit_id"] is None  # 되돌리기 줄기가 막히지 않는다


def _post_tobe(desk: Desk, action: str, **body: Any):  # noqa: ANN202 -- httpx 응답
    """그 묶음 To-be 문서(하나)에 구조 고침(edits) · 되돌리기(undo)를 보낸다."""
    tobe = desk.client.get(f"/api/bundles/{desk.bundle_id}/tobe", headers=OWNER).json()["documents"][0]
    last = tobe["last_edit"]
    payload = {"revision": desk.revision, "document_id": tobe["id"], "base_edit_id": last["id"] if last else None, **body}
    return desk.client.post(f"/api/bundles/{desk.bundle_id}/tobe/{action}", json=payload, headers=OWNER)


@pytest.mark.parametrize("both_mapped", [True, False])
def test_undo_stops_while_the_target_section_is_merged_into_the_one_before(client: TestClient, both_mapped: bool) -> None:
    # 손질이 매핑을 옮긴(moved) · 지운(same) 마디를 그 뒤 To-be 고침이 앞 섹션에 합쳤다 — 마디는 숨었을 뿐 지워지지 않았다(잃은 대상이
    # 아니다). 옮긴 매핑은 합치기로 앞 섹션에 가 있어 손질 되돌리기는 충돌로 멈춘다(전에는 그 매핑을 조용히 지웠다). 합치기를 먼저
    # 되돌리면 손질도 되돌아간다
    desk = Desk(client, "E_CLAUSES", with_tobe=True)
    group_721, group_72 = desk.group_id("7.2.1"), desk.group_id("7.2")
    for group_id in [group_721, group_72] if both_mapped else [group_721]:
        desk.save_mapping({"kind": "group", "id": group_id}, "ch1/1.2")
    before = desk.mappings()
    desk.edit("key_start", line_ids=[desk.line("7.2.1 Open")], value="", confirm=True)
    merged = _post_tobe(desk, "edits", op="demote", node_id=desk.nodes["ch1/1.2"], confirm=True)
    assert merged.status_code == 200, merged.text
    assert desk.mappings() == [("group", group_72, desk.nodes["ch1/1.1"])]

    refused = desk.undo()

    detail = refused.json()["detail"]
    assert (refused.status_code, detail["code"], detail["reason"]) == (409, "undo_conflict", "tobe_merged")
    assert desk.mappings() == [("group", group_72, desk.nodes["ch1/1.1"])]
    assert _post_tobe(desk, "undo").status_code == 200
    assert desk.undo().status_code == 200
    assert desk.mappings() == before


def test_undo_of_a_join_still_works_after_the_target_section_is_gone(client: TestClient) -> None:
    desk = Desk(client, "E_SPLIT", output_lang="ko", with_tobe=True)
    start = desk.stored_lines()
    step, follower = desk.line("1.3.1 합성"), desk.line("합성 필터 번호")
    desk.save_mapping({"kind": "line", "id": step}, "ch2/2.1")
    assert desk.edit("join", line_ids=[step, follower], keep="back")["applied"] is True  # 앞 줄의 매핑 행을 지운다
    _delete_tobe(desk)

    undone = desk.undo()

    assert undone.status_code == 200, undone.text
    assert desk.stored_lines() == start and desk.mappings() == []


# --- 나누기 · 붙이기 (N16-R5 · T4 · AC8) ---


def test_split_keeps_the_number_on_the_front_piece_and_join_takes_the_front_number(client: TestClient) -> None:
    # v1 test_split_keeps_the_number_on_the_front_piece_and_merge_takes_the_front_number의 사례
    desk = Desk(client, "E_SPLIT", output_lang="ko")
    step = desk.line("1.3.1 합성")

    desk.edit("split", line_ids=[step], at=len("1.3.1 합성 "))

    lines = {line["text"]: line for line in desk.read()["groups"][1]["lines"]}
    assert list(lines) == ["1.3.1 합성", "필터를 교체한다.", "합성 필터 번호를 기록한다."]
    front, back = lines["1.3.1 합성"], lines["필터를 교체한다."]
    assert (front["id"], front["number"], back["number"]) == (step, "1.3.1", None)
    assert front["edited"] is True and back["edited"] is True
    assert desk.groups()["1.3.1"][:2] == ["1.3.1 합성", "필터를 교체한다."]  # 뒤 조각은 앞 조각의 열쇠를 이어받는다

    desk.edit("join", line_ids=[step])

    again = desk.read()["groups"][1]["lines"][0]
    assert (again["id"], again["number"], again["text"]) == (step, "1.3.1", "1.3.1 합성 필터를 교체한다.")
    assert desk.groups()["1.3.1"] == ["1.3.1 합성 필터를 교체한다.", "합성 필터 번호를 기록한다."]


def test_ac8_split_then_join_then_two_undos_give_back_the_first_lines_and_spans(client: TestClient) -> None:
    desk = Desk(client, "E_SPLIT", output_lang="ko")
    start = desk.stored_lines()
    step, follower = desk.line("1.3.1 합성"), desk.line("합성 필터 번호")

    desk.edit("split", line_ids=[step], at=len("1.3.1 합성 필터를 "))
    assert len(desk.stored_lines()) == len(start) + 1
    desk.edit("join", line_ids=[desk.line("교체한다."), follower])  # 뒤 조각을 그다음 줄과 붙인다
    assert [text for _, text, _, _ in desk.stored_lines()][1:3] == ["1.3.1 합성 필터를", "교체한다. 합성 필터 번호를 기록한다."]

    assert desk.undo().status_code == 200
    assert desk.undo().status_code == 200

    assert desk.stored_lines() == start  # id · 글 · 범위 · 번호가 그대로
    assert desk.read()["last_edit_id"] is None


def test_a_split_piece_that_starts_with_a_number_opens_its_own_group(client: TestClient) -> None:
    desk = Desk(client, "E_CLAUSES")
    line = desk.line("Clean the synthetic unit.")
    desk.edit("join", line_ids=[line])  # "Clean the synthetic unit." + "7.2.1 Open the synthetic valve." → 7.2.1 묶음이 사라진다
    assert desk.groups()["7.2"] == [
        "7.2 Cleaning", "Clean the synthetic unit. 7.2.1 Open the synthetic valve.", "Check the synthetic pressure.",
    ]

    desk.edit("split", line_ids=[line], at=len("Clean the synthetic unit. "))

    assert desk.groups()["7.2.1"] == ["7.2.1 Open the synthetic valve.", "Check the synthetic pressure."]


def test_split_and_join_refusals(client: TestClient) -> None:
    desk = Desk(client, "E_SPLIT", output_lang="ko")
    step, last = desk.line("1.3.1 합성"), desk.line("1.3.2 Replace")
    table_desk = Desk(client, "E_STEP_TABLE")

    edge = desk.post("split", line_ids=[step], at=len("1.3.1 합성 필터를 교체한다."))
    blank = desk.post("split", line_ids=[step], at=len("1.3.1 합성 필터를 교체한다.") + 5)
    other_lang = desk.post("join", line_ids=[desk.line("합성 필터 번호"), last])
    apart = desk.post("join", line_ids=[step, last])
    no_next = desk.post("join", line_ids=[last])
    row_line = table_desk.post("split", line_ids=[table_desk.line("Item | Value")], at=3)
    across_cells = table_desk.post("join", line_ids=[table_desk.line("Record the cleaning"), table_desk.line("Synthetic criteria")])
    same_cell = table_desk.post("join", line_ids=[table_desk.line("Clean the synthetic nozzle")])

    assert [(response.status_code, response.json()["detail"]["code"]) for response in (edge, blank)] == [
        (422, "split_at_edge"), (422, "split_at_edge"),
    ]
    assert (other_lang.status_code, other_lang.json()["detail"]["code"]) == (422, "join_language_differs")
    assert (apart.status_code, apart.json()["detail"]["code"]) == (422, "join_language_differs")
    assert (no_next.status_code, no_next.json()["detail"]["code"]) == (422, "join_not_adjacent")
    assert (row_line.status_code, row_line.json()["detail"]["code"]) == (422, "line_not_editable")
    assert (across_cells.status_code, across_cells.json()["detail"]["code"]) == (422, "join_not_adjacent")
    assert same_cell.status_code == 200, same_cell.text  # 같은 칸 안의 두 문단은 붙는다


def test_split_pieces_inherit_the_line_mapping_and_join_asks_which_to_keep(client: TestClient) -> None:
    desk = Desk(client, "E_SPLIT", output_lang="ko", with_tobe=True)
    step, follower = desk.line("1.3.1 합성"), desk.line("합성 필터 번호")
    desk.save_mapping({"kind": "line", "id": step}, "ch2/2.1")
    before = desk.mappings()

    desk.edit("split", line_ids=[step], at=len("1.3.1 합성 "))
    back = desk.line("필터를 교체한다.")
    assert desk.mappings() == sorted([("line", step, desk.nodes["ch2/2.1"]), ("line", back, desk.nodes["ch2/2.1"])])

    # 같은 매핑의 두 조각은 묻지 않고 붙는다
    assert desk.edit("join", line_ids=[step])["applied"] is True
    assert desk.mappings() == before

    # 매핑이 다른 두 줄은 어느 쪽을 남길지 묻는다 — confirm만으로는 쓰지 않는다
    asked = desk.edit("join", line_ids=[step, follower], confirm=True)
    assert asked["applied"] is False
    assert asked["question"] == {"kind": "join", "front": [{"kind": "node", "node_id": desk.nodes["ch2/2.1"]}], "back": []}
    kept_back = desk.edit("join", line_ids=[step, follower], keep="back")
    assert kept_back["applied"] is True and desk.mappings() == []
    assert desk.undo().status_code == 200
    assert desk.mappings() == before
    kept_front = desk.edit("join", line_ids=[step, follower], keep="front")
    assert kept_front["applied"] is True and desk.mappings() == before


# --- 문장마다 나누기 (C5) ---

SENTENCES = "7.2.1 Clean the synthetic nozzle. Dry the synthetic nozzle. Record the synthetic lot."
CELL = "Wipe the synthetic tray. Rinse the synthetic tray. Dry the synthetic tray."


def _sentence_cuts(desk: Desk, line_id: int, headers: dict[str, str] = OWNER):  # noqa: ANN202 -- httpx 응답
    return desk.client.get(f"/api/bundles/{desk.bundle_id}/asis/lines/{line_id}/sentence-cuts", headers=headers)


def test_sentence_cuts_are_the_starts_of_the_second_sentence_on(client: TestClient) -> None:
    desk = Desk(client, "E_SENTENCES")
    other = Desk(client, "E_SPLIT")

    three = _sentence_cuts(desk, desk.line("7.2.1 Clean"))
    cell = _sentence_cuts(desk, desk.line("Wipe the synthetic tray."))
    one = _sentence_cuts(desk, desk.line("Keep the synthetic records."))
    outsider = _sentence_cuts(desk, desk.line("7.2.1 Clean"), headers=OUTSIDER)
    other_bundle = _sentence_cuts(other, desk.line("7.2.1 Clean"))
    missing = _sentence_cuts(desk, 2_000_000_000)

    assert three.status_code == 200, three.text
    assert three.json() == {"cuts": [SENTENCES.index("Dry"), SENTENCES.index("Record")]}
    assert cell.json() == {"cuts": [CELL.index("Rinse"), CELL.index("Dry")]}
    assert one.json() == {"cuts": []}  # 문장이 하나면 나눌 자리가 없다
    assert outsider.status_code == 404
    assert (other_bundle.status_code, other_bundle.json()["detail"]["code"]) == (404, "document_not_found")
    assert (missing.status_code, missing.json()["detail"]["code"]) == (404, "asis_line_not_found")


def test_split_by_sentence_is_one_edit_and_one_undo(client: TestClient) -> None:
    desk = Desk(client, "E_SENTENCES", with_tobe=True)
    start = desk.stored_lines()
    step = desk.line("7.2.1 Clean")
    desk.save_mapping({"kind": "line", "id": step}, "ch2/2.1")
    before = desk.mappings()
    n_edits = len(run_in_session(lambda session: _list_edit_ids(session, desk.doc)))
    cuts = _sentence_cuts(desk, step).json()["cuts"]

    desk.edit("split", line_ids=[step], cuts=cuts)

    lines = {line["text"]: line for line in desk.read()["groups"][1]["lines"]}
    assert list(lines)[:3] == ["7.2.1 Clean the synthetic nozzle.", "Dry the synthetic nozzle.", "Record the synthetic lot."]
    assert [lines[text]["number"] for text in list(lines)[:3]] == ["7.2.1", None, None]  # 번호는 첫 조각에
    assert lines["7.2.1 Clean the synthetic nozzle."]["id"] == step
    assert desk.groups()["7.2.1"][:3] == list(lines)[:3]  # 뒤 조각들은 앞 조각의 묶음에 남는다
    node = desk.nodes["ch2/2.1"]
    pieces = [lines[text]["id"] for text in list(lines)[:3]]
    assert desk.mappings() == sorted(("line", piece, node) for piece in pieces)  # 조각마다 줄 매핑을 물려받는다
    assert len(run_in_session(lambda session: _list_edit_ids(session, desk.doc))) == n_edits + 1  # 손질 한 번

    assert desk.undo().status_code == 200  # 되돌리기 한 번에 원래 한 줄

    assert desk.stored_lines() == start
    assert desk.mappings() == before


def test_split_by_sentence_in_a_table_cell(client: TestClient) -> None:
    desk = Desk(client, "E_SENTENCES")
    start = desk.stored_lines()
    cell = desk.line("Wipe the synthetic tray.")

    desk.edit("split", line_ids=[cell], cuts=_sentence_cuts(desk, cell).json()["cuts"])

    assert desk.groups()["7.2.2"][-3:] == ["Wipe the synthetic tray.", "Rinse the synthetic tray.", "Dry the synthetic tray."]
    assert len(desk.stored_lines()) == len(start) + 2
    assert desk.undo().status_code == 200
    assert desk.stored_lines() == start


def test_one_cut_at_the_edge_refuses_the_whole_split(client: TestClient) -> None:
    desk = Desk(client, "E_SENTENCES")
    start = desk.stored_lines()
    step = desk.line("7.2.1 Clean")

    at_end = desk.post("split", line_ids=[step], cuts=[SENTENCES.index("Dry"), len(SENTENCES)])
    blank_piece = desk.post("split", line_ids=[step], cuts=[SENTENCES.index("Dry") - 1, SENTENCES.index("Dry")])

    assert [(response.status_code, response.json()["detail"]["code"]) for response in (at_end, blank_piece)] == [
        (422, "split_at_edge"), (422, "split_at_edge"),
    ]
    assert desk.stored_lines() == start


async def _list_edit_ids(session: AsyncSession, document_id: int) -> list[int]:
    return list(await session.scalars(select(AsisEdit.id).where(AsisEdit.document_id == document_id)))


def test_icons_follow_their_text_and_leave_a_line_that_can_no_longer_host_them(client: TestClient) -> None:
    # N06: 아이콘은 그 글이 든 줄의 토큰이다. 제목 · 묶음을 여는 줄은 품지 못한다(줄 만들기와 같은 판정 can_host_icon) —
    # 나누면 그 글이 든 조각이 갖고, 붙인 줄이 묶음을 여는 줄이 되면 뒤 글 줄 앞으로 간다
    desk = Desk(client, "E_ICON")

    def read_tokens() -> dict[str, list[int]]:
        return {
            line["text"]: [token["at"] for token in line["icon_tokens"]]
            for group in desk.read()["groups"] for line in group["lines"] if line["icon_tokens"]
        }

    wipe = desk.line("Wipe the synthetic nozzle")
    assert read_tokens() == {"Wipe the synthetic nozzle carefully.": [len("Wipe the synthetic nozzle")]}

    desk.edit("split", line_ids=[wipe], at=len("Wipe the "))
    assert read_tokens() == {"synthetic nozzle carefully.": [len("synthetic nozzle")]}  # 그 자리의 글이 든 뒤 조각이 갖는다
    assert desk.undo().status_code == 200

    desk.edit("join", line_ids=[desk.line("7.2 Cleaning"), wipe])

    assert desk.groups()["7.2"] == ["7.2 Cleaning Wipe the synthetic nozzle carefully.", "Dry the synthetic nozzle."]
    assert read_tokens() == {"Dry the synthetic nozzle.": [0]}  # 붙인 줄은 묶음을 여는 줄 — 아이콘은 뒤 글 줄 앞으로
    assert desk.undo().status_code == 200
    assert read_tokens() == {"Wipe the synthetic nozzle carefully.": [len("Wipe the synthetic nozzle")]}


# --- 표 읽는 방식 (N16-R8 · T5 · AC7) ---


def _read_as(desk: Desk) -> dict[int, str]:
    return {table["index"]: table["read_as"] for table in desk.read()["tables"]}


def test_ac7_rows_makes_one_line_per_row_and_paragraphs_brings_the_first_lines_back(client: TestClient) -> None:
    desk = Desk(client, "E_STEP_TABLE")
    start = [text for _, text, _, _ in desk.stored_lines()]
    start_groups = desk.groups()
    assert _read_as(desk) == {0: "paragraphs", 1: "rows"}

    desk.edit("read_as", table_index=0, value="rows")

    groups = desk.groups()
    assert _read_as(desk) == {0: "rows", 1: "rows"}  # 안쪽 표의 값은 그대로다
    assert groups["7.2"][1:] == ["Step | Description | Criteria"]
    assert groups["7.2.1"] == [
        "7.2.1 | Clean the synthetic nozzle thoroughly before every run. | Record the cleaning in the synthetic logbook."
        " | Synthetic criteria",
        "Item | Value", "Pressure | Low",
    ]
    assert groups["7.2.2"] == ["7.2.2 | Open the synthetic valve slowly until the pressure settles. | Synthetic value"]
    assert groups["7.3"] == ["7.3 Records", "Keep the synthetic records."]

    desk.edit("read_as", table_index=0, value="paragraphs")

    assert [text for _, text, _, _ in desk.stored_lines()] == start  # 처음 줄 수 · 차례로 돌아간다
    assert desk.groups() == start_groups


def test_an_inner_table_is_switched_on_its_own_and_undo_restores_the_row_lines(client: TestClient) -> None:
    desk = Desk(client, "E_STEP_TABLE")
    start = desk.stored_lines()

    desk.edit("read_as", table_index=1, value="paragraphs")

    assert _read_as(desk) == {0: "paragraphs", 1: "paragraphs"}
    assert desk.groups()["7.2.1"][-4:] == ["Item", "Value", "Pressure", "Low"]
    assert desk.groups()["7.2.2"][0] == "7.2.2"  # 바깥 표의 줄과 그 차례는 그대로다

    assert desk.undo().status_code == 200
    assert desk.stored_lines() == start  # 행 줄이 제 id · 글(" | "로 이은 글)로 돌아온다


def test_a_band_table_goes_back_to_a_table_and_to_a_band_again(client: TestClient) -> None:
    from tests.golden.asis_cases import CASES as GOLDEN  # 띠 표가 든 합성 문서

    desk = Desk.__new__(Desk)
    desk.client, desk.nodes = client, {}
    desk.bundle_id = create_bundle(client, output_lang="ko")["id"]
    desk.doc = desk._upload(GOLDEN["S_STEP_TABLE"](), "SYNTHETIC_SOP-QA-0101 Band.docx", "asis")["id"]
    start = desk.stored_lines()
    assert _read_as(desk)[1] == "heading" and desk.groups()["7.2"][0] == "7.2 합성 세척"

    desk.edit("read_as", table_index=1, value="paragraphs")

    assert _read_as(desk)[1] == "paragraphs"
    texts = [text for _, text, _, _ in desk.stored_lines()]
    assert "7.2" in texts and "합성 세척" in texts and "7.2 합성 세척" not in texts  # 띠 표의 칸이 제 줄이 된다
    refused = desk.post("read_as", table_index=1, value="rows")
    assert (refused.status_code, refused.json()["detail"]["code"]) == (422, "table_read_not_allowed")

    desk.edit("read_as", table_index=1, value="heading")  # Back to band table

    assert [row[1:] for row in desk.stored_lines()] == [row[1:] for row in start]
    assert desk.undo().status_code == 200 and desk.undo().status_code == 200
    assert desk.stored_lines() == start


def test_reading_a_table_another_way_keeps_a_not_a_group_start_mark(client: TestClient) -> None:
    desk = Desk(client, "E_SPEC")
    desk.edit("key_start", table_index=0, value="")
    assert desk.post("read_as", table_index=0, value="heading").json()["detail"]["code"] == "table_read_not_allowed"

    desk.edit("read_as", table_index=0, value="rows")

    assert desk.groups()["6.1"][-1] == "Weight | 7.2 kg"  # 행 줄이 "시작 아님"을 이어받아 7.2 묶음이 다시 생기지 않는다
    assert desk.breaks() == []


def test_ac7_table_line_mappings_move_when_they_agree_and_ask_when_they_differ(client: TestClient) -> None:
    desk = Desk(client, "E_STEP_TABLE", with_tobe=True)
    inner = [desk.line("Item | Value"), desk.line("Pressure | Low")]
    for line in inner:
        desk.save_mapping({"kind": "line", "id": line}, "ch2/2.1")
    node = desk.nodes["ch2/2.1"]

    moved = desk.edit("read_as", table_index=1, value="paragraphs")  # 매핑이 같으면 묻지 않고 옮긴다

    cells = [desk.line(text) for text in ("Item", "Value", "Pressure", "Low")]
    assert moved["applied"] is True
    assert desk.mappings() == sorted(("line", line, node) for line in cells)

    desk.save_mapping({"kind": "line", "id": cells[0]}, "ch1/1.2")  # 한 줄만 다른 섹션으로
    asked = desk.edit("read_as", table_index=1, value="rows")
    assert (asked["applied"], asked["question"]) == (False, {"kind": "table", "lines": 4})
    done = desk.edit("read_as", table_index=1, value="rows", confirm=True)

    assert done["applied"] is True and desk.mappings() == []
    assert desk.undo().status_code == 200
    assert len(desk.mappings()) == 4


# --- AI 순위의 예시(N12-R1) ---


def test_an_edit_and_its_undo_refresh_the_examples_of_kept_and_vanished_groups(client: TestClient) -> None:
    desk = Desk(client, "E_CLAUSES", with_tobe=True)
    group_721, group_72 = desk.group_id("7.2.1"), desk.group_id("7.2")
    desk.save_mapping({"kind": "group", "id": group_721}, "ch2/2.1")
    desk.save_mapping({"kind": "group", "id": group_72}, "ch1/1.2")

    def examples() -> list[tuple[int, str, bool]]:
        async def _load(session: AsyncSession) -> list[tuple[int, str, bool]]:
            rows = await session.execute(
                select(MappingExample.group_id, MappingExample.tobe_label, MappingExample.asis_text)
                .where(MappingExample.bundle_id == desk.bundle_id)
            )
            return sorted((row.group_id, row.tobe_label, "synthetic pressure" in row.asis_text) for row in rows)

        return run_in_session(_load)

    before = examples()
    assert before == sorted([(group_721, "Chapter 2, 2.1", True), (group_72, "Chapter 1, 1.2", False)])

    desk.edit("key_start", line_ids=[desk.line("7.2.1 Open")], value="", confirm=True)

    # 7.2.1은 사라지고 그 줄은 줄 매핑을 지닌 채 7.2로 — 남은 7.2는 Split이라 대상마다 그 대상으로 간 줄의 글
    assert examples() == sorted([(group_72, "Chapter 1, 1.2", False), (group_72, "Chapter 2, 2.1", True)])

    assert desk.undo().status_code == 200
    assert examples() == before
