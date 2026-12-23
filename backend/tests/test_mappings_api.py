"""매핑 API — 저장(set · add · clear · edit, 검사 거절, revision — N9-T2), 되돌리기(N9-T3), 사유 목록(N9-T4), 읽기와 진행 수(숨은
문단 빼기), 물려받은 풀이(줄 > 문단 > 문서 — AC2 · AC3 · AC5), 문서 · To-be 문단을 지우면 그 매핑도(N2-R10), Justification 고유값 ·
일괄 바꾸기(사용자 결정 2026-12-06). As-is 대상은 문서 · 문단 · 줄, To-be 대상은 문단 · Deleted · N/A(한 문단 모델)."""

from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import ingest
from app.sop.extract import worker
from app.sop.events import record_event
from app.sop.extract.types import ExtractLimits
from app.sop.mappings import MAPPING_EVENT_SCHEMA
from app.sop.models import BundleEvent, DocLine, DocParagraph, JustificationPhrase, Mapping
from scripts.synthetic_asis import build_step_table_sop
from scripts.synthetic_tobe import TOBE_SOP_FILE_NAME, TOBE_WI_FILE_NAME, build_tobe_sop, build_tobe_wi
from tests.access_helpers import add_grant, run_in_session
from tests.golden.asis_cases import CASES
from tests.sop_helpers import ADMIN, EDITOR, OUTSIDER, OWNER, add_member, create_bundle, get_bundle

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


@pytest.fixture(autouse=True)
def permissions(
    clean_bundles: None, clean_directory: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    add_grant("user", "qa.member", permission="bundle.create")

    async def _clear_phrases(session: AsyncSession) -> None:
        for phrase in await session.scalars(select(JustificationPhrase)):
            await session.delete(phrase)
        await session.commit()

    run_in_session(_clear_phrases)


@pytest.fixture(autouse=True)
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


def _upload(client: TestClient, bundle_id: int, data: bytes, name: str, side: str) -> dict:
    response = client.post(
        f"/api/bundles/{bundle_id}/documents", data={"side": side}, files={"file": (name, data, DOCX_TYPE)},
        headers=OWNER,
    )
    assert response.status_code == 201, response.text
    return response.json()["document"]


FRONT = "(front)"  # 번호 없는 첫 문단(label 빈 글)의 열쇠


def _read_side(client: TestClient, bundle_id: int, side: str) -> list[dict]:
    response = client.get(f"/api/bundles/{bundle_id}/paragraphs", params={"side": side}, headers=OWNER)
    assert response.status_code == 200, response.text
    return response.json()["documents"]


def _list_paths(document: dict) -> dict[str, int]:
    """보이는 문단마다 윗 문단 label을 이은 경로 → id(처음 나온 것) — WI는 "Chapter 1/1.1/A", 조항 SOP는 "6/6.1"."""
    paths: dict[str, int] = {}
    stack: list[tuple[int, str]] = []
    for paragraph in document["paragraphs"]:
        if paragraph["hidden"]:
            continue
        while stack and stack[-1][0] >= paragraph["level"]:
            stack.pop()
        stack.append((paragraph["level"], paragraph["label"] or FRONT))
        paths.setdefault("/".join(label for _, label in stack), paragraph["id"])
    return paths


def _tobe_paragraph(client: TestClient, bundle_id: int, document_id: int, label: str) -> int:
    document = next(item for item in _read_side(client, bundle_id, "tobe") if item["id"] == document_id)
    return next(p["id"] for p in document["paragraphs"] if p["label"] == label and not p["hidden"])


class Desk:
    """합성 묶음 하나 — As-is 문서 하나(문단 (front) · 7.4 · 7.4.1 · 7.4.1.1 · 7.4.2 · 7.5)와 To-be WI 하나."""

    def __init__(self, client: TestClient, bundle_id: int | None = None) -> None:
        self.client = client
        self.bundle_id = bundle_id or create_bundle(client)["id"]
        self.asis_doc = _upload(client, self.bundle_id, CASES["S_AC1"](), "SYNTHETIC_SOP-QA-0101 AC1.docx", "asis")["id"]
        self.tobe_doc = _upload(client, self.bundle_id, build_tobe_wi(), TOBE_WI_FILE_NAME, "tobe")["id"]
        asis = _read_side(client, self.bundle_id, "asis")[0]
        self.paragraphs = {paragraph["label"] or FRONT: paragraph["id"] for paragraph in asis["paragraphs"]}
        keys = {paragraph["id"]: paragraph["label"] or FRONT for paragraph in asis["paragraphs"]}
        # 보이는 내용 줄(표 자리 줄 · 숨은 줄 빼고) — 문단 상태가 세는 줄
        self.lines: dict[str, list[int]] = {key: [] for key in self.paragraphs}
        for line in asis["lines"]:
            if not line["hidden"] and line["kind"] in ("heading", "sentence", "cell"):
                self.lines[keys[line["paragraph_id"]]].append(line["id"])
        self.tobe = _list_paths(_read_side(client, self.bundle_id, "tobe")[0])

    @property
    def revision(self) -> int:
        return get_bundle(self.client, self.bundle_id)["revision"]

    def source(self, key: str) -> dict:
        return {"kind": "paragraph", "id": self.paragraphs[key]}

    def target(self, path: str) -> dict:
        return {"kind": "paragraph", "id": self.tobe[path]}

    def post(self, ops: list[dict], *, revision: int | None = None, headers: dict[str, str] = OWNER):  # noqa: ANN201 -- httpx 응답
        body = {"revision": revision if revision is not None else self.revision, "ops": ops}
        return self.client.post(f"/api/bundles/{self.bundle_id}/mappings/save", json=body, headers=headers)

    def save(self, *ops: dict, headers: dict[str, str] = OWNER) -> dict:
        response = self.post(list(ops), headers=headers)
        assert response.status_code == 200, response.text
        return response.json()

    def undo(self, headers: dict[str, str] = OWNER, revision: int | None = None):  # noqa: ANN201 -- httpx 응답
        body = {"revision": revision if revision is not None else self.revision}
        return self.client.post(f"/api/bundles/{self.bundle_id}/mappings/undo", json=body, headers=headers)

    def read(self, headers: dict[str, str] = OWNER) -> dict:
        response = self.client.get(f"/api/bundles/{self.bundle_id}/mappings", headers=headers)
        assert response.status_code == 200, response.text
        return response.json()

    def states(self) -> dict[str, str]:
        by_id = {paragraph["id"]: paragraph["state"] for paragraph in self.read()["paragraphs"]}
        return {key: by_id[paragraph_id] for key, paragraph_id in self.paragraphs.items()}

    def targets(self, key: str) -> list[tuple[str, int | None, str]]:
        paragraph = next(item for item in self.read()["paragraphs"] if item["id"] == self.paragraphs[key])
        return [(target["kind"], target["paragraph_id"], target["via"]) for target in paragraph["targets"]]


@pytest.fixture
def desk(client: TestClient) -> Desk:
    return Desk(client)


def _set(sources: list[dict], targets: list[dict], **extra: object) -> dict:
    return {"op": "set", "sources": sources, "targets": targets, **extra}


def _count(model: type, *where: object) -> int:
    async def _run(session: AsyncSession) -> int:
        return await session.scalar(select(func.count()).select_from(model).where(*where)) or 0

    return run_in_session(_run)


# --- 읽기 ---


def test_a_fresh_bundle_reads_unassigned_paragraphs_and_progress(desk: Desk) -> None:
    out = desk.read()

    assert out["rows"] == [] and out["revision"] == desk.revision
    assert out["documents"] == [{"id": desk.asis_doc, "targets": []}]
    assert [paragraph["state"] for paragraph in out["paragraphs"]] == ["unassigned"] * 6
    assert all(paragraph["targets"] == [] and paragraph["line_targets"] is None for paragraph in out["paragraphs"])
    assert out["progress"] == {"paragraphs": 6, "assigned": 0, "split": 0, "partial": 0, "unassigned": 6}


def test_mappings_open_to_members_only(client: TestClient, desk: Desk) -> None:
    add_member(client, desk.bundle_id, "qa.lead")
    url = f"/api/bundles/{desk.bundle_id}/mappings"

    assert client.get(url, headers=EDITOR).status_code == 200
    # 쓰기는 구성원만 — 아니면 묶음이 없는 것과 같다. 구성원이 아닌 사람의 읽기(bundle.view · bundle.admin)는 판정을 켠 tests/test_bundle_view.py가 본다 — 판정을 끈 dev 모드는 모두가 전권이다
    assert desk.post([_set([desk.source("7.4")], [desk.target("Chapter 3")])], headers=OUTSIDER).status_code == 404
    assert desk.undo(headers=ADMIN).status_code == 404


# --- 저장 ---


def test_set_replaces_the_targets_of_a_paragraph_and_bumps_the_revision(desk: Desk) -> None:
    before = desk.revision

    out = desk.save(_set([desk.source("7.4.1")], [desk.target("Chapter 2/2.1")]))

    assert out["revision"] == before + 1 == desk.revision
    assert [(row["source_kind"], row["source_id"], row["target_paragraph_id"], row["position"], row["origin"]) for row in out["rows_changed"]] == [
        ("paragraph", desk.paragraphs["7.4.1"], desk.tobe["Chapter 2/2.1"], 0, "human"),
    ]
    assert out["rows_deleted"] == [] and out["documents"] == []
    assert [(paragraph["id"], paragraph["state"]) for paragraph in out["paragraphs"]] == [(desk.paragraphs["7.4.1"], "assigned")]
    assert out["paragraphs"][0]["targets"] == [
        {"kind": "paragraph", "paragraph_id": desk.tobe["Chapter 2/2.1"], "via": "paragraph", "mapping_id": out["rows_changed"][0]["id"],
         "line_id": None},
    ]

    again = desk.save(_set([desk.source("7.4.1")], [desk.target("Chapter 3")], origin="recommended"))

    assert again["rows_deleted"] == [out["rows_changed"][0]["id"]]
    assert [(row["target_paragraph_id"], row["origin"]) for row in again["rows_changed"]] == [(desk.tobe["Chapter 3"], "recommended")]
    assert desk.targets("7.4.1") == [("paragraph", desk.tobe["Chapter 3"], "paragraph")]
    assert _count(Mapping, Mapping.bundle_id == desk.bundle_id) == 1


def test_set_keeps_the_row_of_a_target_that_stays(desk: Desk) -> None:
    # 1:다에서 대상 하나를 뺄 때 — 남는 대상의 행(사유 · 요약)은 그대로다
    first = desk.save(_set([desk.source("7.4")], [desk.target("Chapter 1/1.1"), desk.target("Chapter 3")]))
    kept = next(row for row in first["rows_changed"] if row["target_paragraph_id"] == desk.tobe["Chapter 3"])
    desk.save({"op": "edit", "mapping_id": kept["id"], "justification_extra": "Moved to cleanup."})

    out = desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")]))

    assert len(out["rows_deleted"]) == 1
    rows = desk.read()["rows"]
    assert [(row["id"], row["position"], row["justification_extra"]) for row in rows] == [(kept["id"], 0, "Moved to cleanup.")]


def test_add_appends_a_second_target_and_ignores_one_already_there(desk: Desk) -> None:
    # N9-AC5: 또 보내기(1:다)
    desk.save(_set([desk.source("7.5")], [desk.target("Chapter 2/2.1")]))

    out = desk.save({"op": "add", "sources": [desk.source("7.5")], "targets": [desk.target("Chapter 3"), desk.target("Chapter 2/2.1")]})

    assert [(row["target_paragraph_id"], row["position"]) for row in out["rows_changed"]] == [(desk.tobe["Chapter 3"], 1)]
    assert desk.targets("7.5") == [("paragraph", desk.tobe["Chapter 2/2.1"], "paragraph"), ("paragraph", desk.tobe["Chapter 3"], "paragraph")]
    assert desk.states()["7.5"] == "assigned"


def test_clear_removes_own_rows_so_the_paragraph_inherits_again(desk: Desk) -> None:
    # N9-AC2: 문서째 보내면 모든 묶음이 물려받고, 한 묶음을 따로 보내면 그 묶음만 자기 대상이다
    whole = desk.save(_set([{"kind": "document", "id": desk.asis_doc}], [desk.target("Chapter 1")]))

    assert whole["documents"] == [
        {"id": desk.asis_doc, "targets": [
            {"kind": "paragraph", "paragraph_id": desk.tobe["Chapter 1"], "via": "document", "mapping_id": whole["rows_changed"][0]["id"],
             "line_id": None},
        ]},
    ]
    assert {paragraph["state"] for paragraph in whole["paragraphs"]} == {"assigned"} and len(whole["paragraphs"]) == 6
    assert all(paragraph["targets"][0]["via"] == "document" for paragraph in whole["paragraphs"])

    desk.save(_set([desk.source("7.4.2")], [desk.target("Chapter 2/2.1")]))

    assert desk.targets("7.4.2") == [("paragraph", desk.tobe["Chapter 2/2.1"], "paragraph")]
    assert desk.targets("7.4.1") == [("paragraph", desk.tobe["Chapter 1"], "document")]

    desk.save({"op": "clear", "sources": [desk.source("7.4.2")]})

    assert desk.targets("7.4.2") == [("paragraph", desk.tobe["Chapter 1"], "document")]
    assert desk.read()["progress"]["assigned"] == 6


def test_a_line_of_its_own_splits_the_paragraph(desk: Desk) -> None:
    # N9-AC3: 문단 안 줄 하나를 다른 곳으로 보내면 Split, 진행 띠의 갈라짐 수가 는다
    desk.save(_set([desk.source("7.4.1")], [desk.target("Chapter 1/1.2")]))
    first, second = desk.lines["7.4.1"]

    out = desk.save(_set([{"kind": "line", "id": second}], [desk.target("Chapter 3")]))

    paragraph = out["paragraphs"][0]
    assert (paragraph["id"], paragraph["state"]) == (desk.paragraphs["7.4.1"], "split")
    assert [(target["paragraph_id"], target["via"]) for target in paragraph["targets"]] == [(desk.tobe["Chapter 1/1.2"], "paragraph")]
    assert {int(line_id): [(t["paragraph_id"], t["via"]) for t in targets] for line_id, targets in paragraph["line_targets"].items()} == {
        first: [(desk.tobe["Chapter 1/1.2"], "paragraph")], second: [(desk.tobe["Chapter 3"], "line")],
    }
    assert desk.read()["progress"] == {"paragraphs": 6, "assigned": 0, "split": 1, "partial": 0, "unassigned": 5}


def test_a_line_sent_from_an_unassigned_paragraph_makes_it_partial(desk: Desk) -> None:
    desk.save(_set([{"kind": "line", "id": desk.lines["7.4.1"][0]}], [{"kind": "deleted"}]))

    assert desk.states()["7.4.1"] == "partial"
    assert desk.read()["progress"]["partial"] == 1


def test_several_sources_go_in_one_save_and_one_undo(desk: Desk) -> None:
    # N9-AC4: 여러 문단을 골라 Deleted — 한 요청, 되돌리기도 한 번
    keys = [FRONT, "7.4", "7.4.1", "7.4.1.1", "7.4.2", "7.5"]

    out = desk.save(_set([desk.source(key) for key in keys], [{"kind": "deleted"}]))

    assert len(out["rows_changed"]) == 6 and {row["target_kind"] for row in out["rows_changed"]} == {"deleted"}
    assert set(desk.states().values()) == {"assigned"}

    undone = desk.undo()

    assert undone.status_code == 200, undone.text
    assert len(undone.json()["rows_deleted"]) == 6 and undone.json()["rows_changed"] == []
    assert {paragraph["state"] for paragraph in undone.json()["paragraphs"]} == {"unassigned"}
    assert desk.read()["rows"] == []


def test_edit_changes_only_the_sent_fields(desk: Desk) -> None:
    row = desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")], justification_extra="First."))["rows_changed"][0]

    # op edit는 Change summary를 받지 않는다(사용자 결정 2026-12-11 — 글은 edit_row로 Excel 행 단위로 넣는다). 모르는 칸은 422, 저장도 안 된다
    refused = desk.post([{"op": "edit", "mapping_id": row["id"], "change_summary": "Wording only."}])
    assert refused.status_code == 422 and desk.read()["rows"][0]["justification_extra"] == "First."

    out = desk.save({"op": "edit", "mapping_id": row["id"], "unchanged_override": "changed"})

    edited = out["rows_changed"][0]
    assert (edited["justification_extra"], edited["unchanged_override"]) == ("First.", "changed")
    assert "change_summary" not in edited
    assert [(paragraph["id"], paragraph["state"]) for paragraph in out["paragraphs"]] == [(desk.paragraphs["7.4"], "assigned")]  # 풀이는 그대로

    cleared = desk.save({"op": "edit", "mapping_id": row["id"], "unchanged_override": None, "justification_extra": ""})

    assert (cleared["rows_changed"][0]["unchanged_override"], cleared["rows_changed"][0]["justification_extra"]) == (None, "")


def test_save_records_one_event_without_source_text(desk: Desk) -> None:
    desk.save(_set([desk.source("7.4.1")], [desk.target("Chapter 3")]))

    async def _load(session: AsyncSession) -> dict:
        event = await session.scalar(
            select(BundleEvent).where(BundleEvent.bundle_id == desk.bundle_id, BundleEvent.kind == "mappings.save")
        )
        assert event is not None
        return event.payload

    payload = run_in_session(_load)
    assert payload["sources"] == [["paragraph", desk.paragraphs["7.4.1"]]] and payload["before"] == []
    assert [(row["target_kind"], row["target_paragraph_id"]) for row in payload["after"]] == [("paragraph", desk.tobe["Chapter 3"])]
    assert "합성" not in str(payload)  # 원문 글은 기록에 없다
    assert payload["schema"] == MAPPING_EVENT_SCHEMA


def test_events_from_before_0016_are_not_read(desk: Desk) -> None:
    # 0016은 문서 이하를 비우고 기록은 남긴다 — 옛 저장(마디 꼴)을 되돌리려다 500이 되거나, 옛 지우기의 줄 id가 새 줄로 읽혀 Target
    # removed가 잘못 뜨지 않게 schema 없는 기록은 읽지 않는다
    line = desk.lines["7.4"][0]

    async def _old_events(session: AsyncSession) -> None:
        old_row = {"id": 1, "source_kind": "group", "source_id": 1, "target_kind": "node", "target_id": 1, "position": 0}
        record_event(session, bundle_id=desk.bundle_id, actor="qa.member", kind="mappings.save", payload={
            "sources": [["group", 1]], "before": [], "after": [old_row], "undone": False,
        })
        record_event(session, bundle_id=desk.bundle_id, actor="qa.member", kind="document.delete", payload={
            "document_id": 99, "side": "tobe", "mappings": 1, "removed_sources": [["line", line]], "document_name": "WI-OLD",
        })
        await session.commit()

    run_in_session(_old_events)

    nothing = desk.undo()
    assert (nothing.status_code, nothing.json()["detail"]["code"]) == (422, "nothing_to_undo")
    assert all(paragraph["target_removed"] is None for paragraph in desk.read()["paragraphs"])


def test_a_save_from_before_0017_that_had_na_is_not_undone(desk: Desk) -> None:
    # 0017은 N/A 대상을 없앴다 — 그 앞의 저장이 되살릴 N/A 행은 CHECK에 걸려 500이 되지 않고 409로 거절한다
    paragraph = desk.paragraphs["7.4"]

    async def _na_save(session: AsyncSession) -> None:
        na_row = {
            "id": 1, "source_kind": "paragraph", "source_id": paragraph, "target_kind": "na", "target_paragraph_id": None, "position": 0,
        }
        record_event(session, bundle_id=desk.bundle_id, actor="qa.member", kind="mappings.save", payload={
            "sources": [["paragraph", paragraph]], "before": [na_row], "after": [], "undone": False, "schema": MAPPING_EVENT_SCHEMA,
        })
        await session.commit()

    run_in_session(_na_save)

    refused = desk.undo()
    assert (refused.status_code, refused.json()["detail"]["code"]) == (409, "undo_conflict")
    assert desk.states()["7.4"] == "unassigned"


@pytest.mark.parametrize(
    ("build", "code"),
    [
        (lambda desk: _set([desk.source("7.4")], [{"kind": "paragraph", "id": 999_999}]), "target_paragraph_not_in_bundle"),
        # As-is 문단은 To-be 대상이 아니다 — 같은 표의 문단이라도 쪽을 가린다
        (lambda desk: _set([desk.source("7.4")], [desk.source("7.5")]), "target_paragraph_not_in_bundle"),
        (lambda desk: _set([{"kind": "paragraph", "id": 999_999}], [desk.target("Chapter 3")]), "source_not_in_bundle"),
        (lambda desk: _set([{"kind": "document", "id": desk.tobe_doc}], [desk.target("Chapter 3")]), "source_not_in_bundle"),
        (lambda desk: _set([desk.source("7.4")], [{"kind": "deleted"}, desk.target("Chapter 3")]), "delete_with_target"),
        (lambda desk: _set([desk.source("7.4")], [{"kind": "paragraph"}]), "target_paragraph_required"),
        (lambda desk: _set([desk.source("7.4")], [{"kind": "deleted", "id": desk.tobe["Chapter 3"]}]), "target_paragraph_required"),
    ],
)
def test_save_rejects_a_bad_target_or_source(desk: Desk, build, code: str) -> None:  # noqa: ANN001 -- 표의 람다
    before = desk.revision

    response = desk.post([build(desk)])

    assert (response.status_code, response.json()["detail"]["code"]) == (422, code), response.text
    assert desk.revision == before and desk.read()["rows"] == []


def test_a_letter_paragraph_is_a_target_and_one_undo_takes_it_back(desk: Desk) -> None:
    # 한 문단 모델: WI 글자 문단(A · B)도 어느 level의 문단처럼 대상이다 — 옛 To-be 묶음 행 · 줄 마디는 없어졌다
    out = desk.save(_set([desk.source("7.4")], [desk.target("Chapter 1/1.1/A"), desk.target("Chapter 1/1.1/B")]))

    assert [(row["target_kind"], row["target_paragraph_id"]) for row in out["rows_changed"]] == [
        ("paragraph", desk.tobe["Chapter 1/1.1/A"]), ("paragraph", desk.tobe["Chapter 1/1.1/B"]),
    ]
    assert desk.targets("7.4") == [("paragraph", desk.tobe["Chapter 1/1.1/A"], "paragraph"), ("paragraph", desk.tobe["Chapter 1/1.1/B"], "paragraph")]

    undone = desk.undo()

    assert undone.status_code == 200, undone.text
    assert desk.read()["rows"] == [] and desk.states()["7.4"] == "unassigned"


def test_a_paragraph_of_another_bundle_is_not_a_target(client: TestClient, desk: Desk) -> None:
    other = Desk(client)

    response = desk.post([_set([desk.source("7.4")], [other.target("Chapter 3")])])

    assert (response.status_code, response.json()["detail"]["code"]) == (422, "target_paragraph_not_in_bundle")
    assert desk.post([_set([other.source("7.4")], [desk.target("Chapter 3")])]).json()["detail"]["code"] == "source_not_in_bundle"


def test_add_cannot_mix_deleted_with_a_paragraph(desk: Desk) -> None:
    desk.save(_set([desk.source("7.4")], [{"kind": "deleted"}]))

    mixed = desk.post([{"op": "add", "sources": [desk.source("7.4")], "targets": [desk.target("Chapter 3")]}])
    desk.save(_set([desk.source("7.5")], [desk.target("Chapter 3")]))
    reverse = desk.post([{"op": "add", "sources": [desk.source("7.5")], "targets": [{"kind": "deleted"}]}])

    assert [(r.status_code, r.json()["detail"]["code"]) for r in (mixed, reverse)] == [(422, "delete_with_target")] * 2
    # 같은 Deleted를 또 더하는 것은 "이미 있으면 그대로"다
    assert desk.save({"op": "add", "sources": [desk.source("7.4")], "targets": [{"kind": "deleted"}]})["rows_changed"] == []


@pytest.mark.parametrize(
    ("build", "left"),
    [
        (lambda desk: [_set([desk.source("7.4")], [desk.target("Chapter 3")]), _set([desk.source("7.4")], [desk.target("Chapter 2/2.1")])], ["Chapter 2/2.1"]),
        (lambda desk: [_set([desk.source("7.4")], [desk.target("Chapter 3")]), {"op": "clear", "sources": [desk.source("7.4")]}], []),
        (
            lambda desk: [
                {"op": "add", "sources": [desk.source("7.4")], "targets": [desk.target("Chapter 3")]},
                _set([desk.source("7.4")], [desk.target("Chapter 1/1.1")]),
            ],
            ["Chapter 1/1.1"],
        ),
    ],
)
def test_two_ops_on_the_same_source_in_one_request(desk: Desk, build, left: list[str]) -> None:  # noqa: ANN001 -- 표의 람다
    # 앞 op가 더한 행을 뒤 op가 지운다 — 한 요청 안에서도 차례대로 적용된다
    before = desk.revision

    out = desk.save(*build(desk))

    assert [row["target_paragraph_id"] for row in desk.read()["rows"]] == [desk.tobe[path] for path in left]
    assert (out["changed"], desk.revision) == (bool(left), before + (1 if left else 0))


def test_sending_the_same_target_again_changes_nothing_and_costs_no_undo(desk: Desk) -> None:
    # 같은 묶음에 D를 두 번 — 둘째는 바뀐 것이 없다: revision도 기록도 그대로라 Ctrl+Z 한 번이 첫 저장을 되돌린다
    first = desk.save(_set([desk.source("7.4")], [{"kind": "deleted"}]))
    revision = desk.revision

    again = desk.save(_set([desk.source("7.4")], [{"kind": "deleted"}]))

    assert (first["changed"], again["changed"], again["revision"], desk.revision) == (True, False, revision, revision)
    assert (again["rows_changed"], again["rows_deleted"]) == ([], [])
    assert [paragraph["state"] for paragraph in again["paragraphs"]] == ["assigned"]  # 풀이는 그대로 싣는다
    assert _count(BundleEvent, BundleEvent.bundle_id == desk.bundle_id, BundleEvent.kind == "mappings.save") == 1
    assert desk.undo().status_code == 200
    assert desk.states()["7.4"] == "unassigned"


def test_a_kept_target_takes_the_origin_of_the_latest_pick(desk: Desk) -> None:
    # 이미 보낸 대상을 추천으로 다시 고르면 origin이 따라간다 — 그것만 바뀌어도 저장 한 번이다
    row = desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")]))["rows_changed"][0]

    out = desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")], origin="recommended"))

    assert out["changed"] is True
    assert [(item["id"], item["origin"]) for item in out["rows_changed"]] == [(row["id"], "recommended")]


def test_save_with_a_stale_revision_is_a_conflict(client: TestClient, desk: Desk) -> None:
    # N9-AC8 서버 쪽: 늦게 보낸 쪽은 409를 받고, 다시 읽은 revision으로 보내면 들어간다
    add_member(client, desk.bundle_id, "qa.lead")
    seen = desk.revision
    desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")]), headers=EDITOR)

    late = desk.post([_set([desk.source("7.5")], [desk.target("Chapter 3")])], revision=seen)

    assert late.status_code == 409
    assert late.json()["detail"] == {
        "code": "revision_conflict", "conflicts": [{"entity": "bundle", "id": desk.bundle_id, "current_revision": seen + 1}],
    }
    assert desk.post([_set([desk.source("7.5")], [desk.target("Chapter 3")])], revision=desk.read()["revision"]).status_code == 200
    assert desk.states()["7.4"] == desk.states()["7.5"] == "assigned"


def test_edit_of_an_unknown_mapping_is_not_found(desk: Desk) -> None:
    response = desk.post([{"op": "edit", "mapping_id": 999_999, "justification_extra": "x"}])

    assert (response.status_code, response.json()["detail"]["code"]) == (404, "mapping_not_found")


@pytest.mark.parametrize(
    "body",
    [
        {"revision": 1, "ops": []},
        {"revision": 1, "ops": [{"op": "move", "sources": [{"kind": "paragraph", "id": 1}]}]},
        {"revision": 1, "ops": [{"op": "clear", "sources": []}]},
        {"revision": 1, "ops": [{"op": "set", "sources": [{"kind": "block", "id": 1}], "targets": [{"kind": "deleted"}]}]},
        {"revision": 1, "ops": [{"op": "edit", "mapping_id": 1, "justification_extra": "x" * 1001}]},
        # N/A 대상은 없앴다(0017, 사용자 결정 2026-12-10) — 범위 밖은 숨김이다
        {"revision": 1, "ops": [{"op": "set", "sources": [{"kind": "paragraph", "id": 1}], "targets": [{"kind": "na"}]}]},
        {"revision": 1, "ops": [{"op": "edit", "mapping_id": 1, "unchanged_override": "same"}]},
        {"revision": 1, "ops": [{"op": "set", "sources": [{"kind": "paragraph", "id": 1}], "targets": [{"kind": "deleted"}], "origin": "robot"}]},
    ],
)
def test_save_validates_the_request_shape(desk: Desk, body: dict) -> None:
    response = desk.client.post(f"/api/bundles/{desk.bundle_id}/mappings/save", json=body, headers=OWNER)

    assert response.status_code == 422


# --- 되돌리기 ---


def test_undo_restores_my_last_save_one_at_a_time(desk: Desk) -> None:
    # N9-AC1 서버 쪽: 보낸 것을 되돌리면 미배정으로 돌아간다. 다음 되돌리기는 그 앞의 저장으로 간다
    first = desk.save(_set([desk.source("7.4")], [desk.target("Chapter 1/1.1")], justification_extra="Kept."))
    desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")]))

    undone = desk.undo()

    assert undone.status_code == 200, undone.text
    restored = undone.json()["rows_changed"]
    # 되살린 행은 그 저장 앞의 값 그대로다(id · 사유)
    assert [(row["id"], row["target_paragraph_id"], row["justification_extra"]) for row in restored] == [
        (first["rows_changed"][0]["id"], desk.tobe["Chapter 1/1.1"], "Kept."),
    ]
    assert desk.targets("7.4") == [("paragraph", desk.tobe["Chapter 1/1.1"], "paragraph")]

    assert desk.undo().status_code == 200
    assert desk.states()["7.4"] == "unassigned"
    nothing = desk.undo()
    assert (nothing.status_code, nothing.json()["detail"]["code"]) == (422, "nothing_to_undo")


def test_undo_is_refused_after_someone_else_changed_the_same_source(client: TestClient, desk: Desk) -> None:
    add_member(client, desk.bundle_id, "qa.lead")
    desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")]))
    desk.save(_set([desk.source("7.4")], [desk.target("Chapter 2/2.1")]), headers=EDITOR)
    before = desk.revision

    refused = desk.undo()

    assert (refused.status_code, refused.json()["detail"]["code"]) == (409, "undo_conflict")
    assert desk.revision == before and desk.targets("7.4") == [("paragraph", desk.tobe["Chapter 2/2.1"], "paragraph")]
    # 그 사람이 자기 저장을 되돌리면 내 저장이 남긴 값으로 돌아오고, 그러면 내 것도 되돌릴 수 있다
    assert desk.undo(headers=EDITOR).status_code == 200
    assert desk.undo().status_code == 200
    assert desk.states()["7.4"] == "unassigned"


def test_undo_touches_only_my_saves_and_another_source_does_not_block_it(client: TestClient, desk: Desk) -> None:
    add_member(client, desk.bundle_id, "qa.lead")
    desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")]))
    desk.save(_set([desk.source("7.5")], [desk.target("Chapter 3")]), headers=EDITOR)

    assert desk.undo().status_code == 200  # 다른 사람은 다른 묶음을 고쳤다

    assert desk.states()["7.4"] == "unassigned" and desk.states()["7.5"] == "assigned"
    assert desk.undo().json()["detail"]["code"] == "nothing_to_undo"  # 남의 저장은 내 되돌리기가 아니다


def test_undo_checks_the_revision_and_has_nothing_left_once_the_target_document_is_gone(client: TestClient, desk: Desk) -> None:
    desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")]))
    desk.save({"op": "clear", "sources": [desk.source("7.4")]})

    assert desk.undo(revision=1).status_code == 409

    response = client.delete(f"/api/documents/{desk.tobe_doc}?revision={desk.revision}", headers=OWNER)
    assert response.status_code == 200, response.text
    gone = desk.undo()  # 되살릴 행의 To-be 문단이 지워졌다 — 그 저장들은 되돌리기 차례에서 빠진다

    assert (gone.status_code, gone.json()["detail"]["code"]) == (422, "nothing_to_undo")


# --- Pick list(사유 · Change summary 고르는 목록) ---


def _picks(client: TestClient, headers: dict[str, str] = OWNER) -> list[dict]:
    """고르는 목록(GET /pick-lists)의 Justification 칸 — 관리자가 올린 켜진 문구만."""
    response = client.get("/api/pick-lists", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["justification"]


def _admin_picks(client: TestClient) -> list[dict]:
    """관리 목록(GET /admin/pick-lists) — 후보 · 꺼진 문구까지. reference.manage를 가진 qa.lead로 읽는다."""
    add_grant("user", "qa.lead", permission="reference.manage")
    response = client.get("/api/admin/pick-lists", headers=EDITOR)
    assert response.status_code == 200, response.text
    return response.json()["items"]


def test_a_new_justification_is_gathered_as_a_candidate_and_the_same_text_counts_up(client: TestClient, desk: Desk) -> None:
    # N9-T4 · AC6: 새 글은 후보(listed=false)로 모이고, 빈 글자만 다른 같은 글은 쓰인 수가 는다. 관리자가 올리기 전에는 고르는 목록에 없다
    desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")], justification_extra="Moved to  the WI."))
    desk.save(_set([desk.source("7.5")], [desk.target("Chapter 3")], justification_extra="Split by task."))
    row = desk.read()["rows"][0]
    desk.save({"op": "edit", "mapping_id": row["id"], "justification_extra": "Moved to the WI. "})

    items = [item for item in _admin_picks(client) if item["field"] == "justification"]

    assert sorted((item["text"], item["use_count"], item["lang"], item["listed"], item["active"]) for item in items) == [
        ("Moved to the WI.", 2, "en", False, True), ("Split by task.", 1, "en", False, True),  # 글이 쓰인 말로 적힌다(묶음 언어 ko가 아니다)
    ]
    assert _picks(client, OUTSIDER) == []  # 후보는 다른 묶음 사람의 고르는 목록에 섞이지 않는다
    # 매핑의 사유는 쓴 그대로(앞뒤 빈 글자만 뗀다)
    assert desk.read()["rows"][0]["justification_extra"] == "Moved to the WI."


def test_one_save_counts_a_phrase_once_however_many_sources(client: TestClient, desk: Desk) -> None:
    desk.save(_set([desk.source("7.4"), desk.source("7.5")], [desk.target("Chapter 3")], justification_extra="Same reason."))

    assert [(item["text"], item["use_count"]) for item in _admin_picks(client)] == [("Same reason.", 1)]


def test_reference_managers_list_candidates_edit_and_switch_off_picks(client: TestClient, desk: Desk) -> None:
    desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")], justification_extra="Typo reasn."))
    desk.save(_set([desk.source("7.5")], [desk.target("Chapter 3")], justification_extra="Other."))
    listed = _admin_picks(client)
    typo = next(item for item in listed if item["text"] == "Typo reasn.")
    other = next(item for item in listed if item["text"] == "Other.")
    url = f"/api/admin/pick-lists/{typo['id']}"

    assert client.get("/api/admin/pick-lists", headers=OWNER).status_code == 403
    assert client.patch(url, json={"active": False}, headers=OWNER).status_code == 403
    assert client.post("/api/admin/pick-lists", json={"field": "justification", "text": "x", "lang": "en"}, headers=OWNER).status_code == 403
    assert _picks(client) == []  # 저장하며 쓴 글은 후보일 뿐이다
    raised = client.patch(url, json={"listed": True}, headers=EDITOR)  # 후보를 목록에 올린다
    fixed = client.patch(url, json={"text": " Typo  reason. "}, headers=EDITOR)
    taken = client.patch(url, json={"text": "Other."}, headers=EDITOR)
    assert (raised.status_code, raised.json()["listed"]) == (200, True)
    assert [item["text"] for item in _picks(client)] == ["Typo reason."]
    off = client.patch(url, json={"active": False}, headers=EDITOR)

    assert (fixed.status_code, fixed.json()["text"], fixed.json()["created_by"]) == (200, "Typo reason.", "qa.member")
    assert (taken.status_code, taken.json()["detail"]["code"]) == (409, "phrase_exists")
    assert (off.status_code, off.json()["active"]) == (200, False)
    assert _picks(client) == []  # 꺼진 것은 고르는 목록에서 빠진다
    assert client.patch(f"/api/admin/pick-lists/{other['id']}", json={"listed": True}, headers=EDITOR).status_code == 200
    assert client.patch("/api/admin/pick-lists/999999", json={"active": True}, headers=EDITOR).status_code == 404
    # 이미 저장된 매핑의 사유는 그대로다
    assert {row["justification_extra"] for row in desk.read()["rows"]} == {"Typo reasn.", "Other."}


def test_a_manager_adds_a_pick_straight_to_the_list_or_raises_a_candidate_by_adding_it(client: TestClient, desk: Desk) -> None:
    desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")], justification_extra="Gathered reason."))
    add_grant("user", "qa.lead", permission="reference.manage")
    body = {"field": "justification", "text": " Gathered  reason. ", "lang": "en"}

    raised = client.post("/api/admin/pick-lists", json=body, headers=EDITOR)  # 이미 후보로 모인 같은 글 — 그 행이 올라간다
    again = client.post("/api/admin/pick-lists", json=body, headers=EDITOR)
    fresh = client.post("/api/admin/pick-lists", json={"field": "change_summary", "text": "Wording only.", "lang": "en"}, headers=EDITOR)

    assert (raised.status_code, raised.json()["listed"], raised.json()["use_count"]) == (201, True, 1)
    assert (again.status_code, again.json()["detail"]["code"]) == (409, "phrase_exists")
    assert (fresh.status_code, fresh.json()["field"], fresh.json()["listed"]) == (201, "change_summary", True)
    lists = client.get("/api/pick-lists", headers=OUTSIDER).json()
    assert [item["text"] for item in lists["justification"]] == ["Gathered reason."]
    assert [item["text"] for item in lists["change_summary"]] == ["Wording only."]


# --- 문서 · 묶음을 지울 때 ---


def test_deleting_a_document_counts_and_removes_its_mappings(client: TestClient, desk: Desk) -> None:
    # N2-R10: As-is 문서는 그 문서 · 문단 · 줄에서 나간 매핑, To-be 문서는 그 문서의 문단으로 간 매핑
    sop = _upload(client, desk.bundle_id, build_tobe_sop(), TOBE_SOP_FILE_NAME, "tobe")
    clause = _tobe_paragraph(client, desk.bundle_id, sop["id"], "6.1")
    desk.save(
        _set([{"kind": "document", "id": desk.asis_doc}], [desk.target("Chapter 1")]),
        _set([desk.source("7.4")], [desk.target("Chapter 3"), {"kind": "paragraph", "id": clause}]),
        _set([{"kind": "line", "id": desk.lines["7.4.1"][0]}], [{"kind": "deleted"}]),
    )

    def impact(document_id: int) -> int:
        return client.get(f"/api/documents/{document_id}/impact", headers=OWNER).json()["mappings"]

    assert (impact(desk.asis_doc), impact(desk.tobe_doc), impact(sop["id"])) == (4, 2, 1)

    assert client.delete(f"/api/documents/{sop['id']}?revision={desk.revision}", headers=OWNER).status_code == 200
    assert _count(Mapping, Mapping.bundle_id == desk.bundle_id) == 3
    assert client.delete(f"/api/documents/{desk.asis_doc}?revision={desk.revision}", headers=OWNER).status_code == 200
    assert _count(Mapping, Mapping.bundle_id == desk.bundle_id) == 0


def test_target_paragraph_delete_cascades_mapping(desk: Desk) -> None:
    # 매핑의 To-be 문단은 FK(CASCADE)다 — 문단이 지워지면(스텝 4의 위에 붙이기 등) 그 문단으로 간 행만 함께 지워진다
    desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")]), _set([desk.source("7.5")], [desk.target("Chapter 2")]))
    gone = desk.tobe["Chapter 3"]

    async def _drop_paragraph(session: AsyncSession) -> None:
        await session.execute(delete(DocLine).where(DocLine.paragraph_id == gone))  # 줄이 문단을 NO ACTION으로 가리킨다
        await session.execute(delete(DocParagraph).where(DocParagraph.id == gone))
        await session.commit()

    run_in_session(_drop_paragraph)

    assert [(row["source_id"], row["target_paragraph_id"]) for row in desk.read()["rows"]] == [
        (desk.paragraphs["7.5"], desk.tobe["Chapter 2"]),
    ]
    assert desk.states()["7.4"] == "unassigned"


def test_hidden_paragraph_not_counted_in_progress(desk: Desk) -> None:
    # Review Focus 2: 줄이 모두 숨은 문단은 숨은 문단이다 — 풀이에는 싣지만(hidden) 진행 수에서는 빠진다. 보낸 행이 있어도 같다
    desk.save(_set([desk.source("7.5")], [desk.target("Chapter 3")]))

    async def _hide(session: AsyncSession) -> None:
        await session.execute(update(DocLine).where(DocLine.paragraph_id == desk.paragraphs["7.5"]).values(hidden=True))
        await session.commit()

    run_in_session(_hide)
    out = desk.read()

    hidden = next(paragraph for paragraph in out["paragraphs"] if paragraph["id"] == desk.paragraphs["7.5"])
    assert (hidden["hidden"], hidden["state"]) == (True, "empty")  # 보이는 내용 줄이 없다
    assert out["progress"] == {"paragraphs": 5, "assigned": 0, "split": 0, "partial": 0, "unassigned": 5}
    assert not any(paragraph["hidden"] for paragraph in out["paragraphs"] if paragraph["id"] != desk.paragraphs["7.5"])
    assert get_bundle(desk.client, desk.bundle_id)["progress"] == {"paragraphs": 5, "assigned": 0}


# --- To-be 문서를 지워 보낸 곳이 사라진 묶음(Target removed, U10 · D25) ---


def _delete_document(client: TestClient, desk: Desk, document_id: int) -> None:
    response = client.delete(f"/api/documents/{document_id}?revision={desk.revision}", headers=OWNER)
    assert response.status_code == 200, response.text


def _removed(desk: Desk, headers: dict[str, str] = OWNER) -> dict[str, dict | None]:
    by_id = {paragraph["id"]: paragraph["target_removed"] for paragraph in desk.read(headers)["paragraphs"]}
    return {key: by_id[paragraph_id] for key, paragraph_id in desk.paragraphs.items()}


def _tobe_name(client: TestClient, desk: Desk, document_id: int) -> str:
    found = next(document for document in _read_side(client, desk.bundle_id, "tobe") if document["id"] == document_id)
    return found["doc_no"] or found["title"]


def test_deleting_a_tobe_document_marks_the_paragraphs_that_lost_their_target(client: TestClient, desk: Desk) -> None:
    sop = _upload(client, desk.bundle_id, build_tobe_sop(), TOBE_SOP_FILE_NAME, "tobe")
    clause = _tobe_paragraph(client, desk.bundle_id, sop["id"], "6.1")
    desk.save(
        _set([desk.source("7.4")], [desk.target("Chapter 3")]),
        _set([desk.source("7.5")], [desk.target("Chapter 3"), {"kind": "paragraph", "id": clause}]),  # 다른 문서의 곳이 남는다
    )
    name = _tobe_name(client, desk, desk.tobe_doc)

    _delete_document(client, desk, desk.tobe_doc)
    marks = _removed(desk)

    assert marks["7.4"] is not None
    assert (marks["7.4"]["document_name"], marks["7.4"]["actor"]) == (name, "qa.member")
    assert marks["7.4"]["at"]
    # 보낸 곳이 남은 묶음 · 처음부터 보내지 않은 묶음에는 까닭이 없다
    assert marks["7.5"] is None and marks[FRONT] is None and marks["7.4.1"] is None
    assert desk.states()["7.4"] == "unassigned"
    # 기록에는 함께 지운 매핑의 As-is 대상(ID)과 문서 이름만 — 원문 글은 없다
    event = run_in_session(lambda session: session.scalar(
        select(BundleEvent).where(BundleEvent.bundle_id == desk.bundle_id, BundleEvent.kind == "document.delete")
    ))
    assert sorted(map(tuple, event.payload["removed_sources"])) == [("paragraph", desk.paragraphs["7.4"]), ("paragraph", desk.paragraphs["7.5"])]
    assert event.payload["document_name"] == name
    # 구성원이 아니면 묶음이 없는 것과 같다(그대로)
    assert client.get(f"/api/bundles/{desk.bundle_id}/mappings", headers=OUTSIDER).status_code == 404
    assert sop["side"] == "tobe"


def test_moving_a_tobe_document_to_asis_marks_the_paragraphs_that_lost_their_target(client: TestClient, desk: Desk) -> None:
    desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")]))
    name = _tobe_name(client, desk, desk.tobe_doc)

    moved = client.post(
        f"/api/documents/{desk.tobe_doc}/side-answer", json={"revision": desk.revision, "answer": "move"}, headers=OWNER,
    )

    assert moved.status_code == 200, moved.text
    marks = _removed(desk)
    # 쪽 바꾸기도 문서 지우기와 같은 꼴로 남긴다 — 보낸 곳이 사라진 묶음에 까닭이 보인다
    assert marks["7.4"] is not None and (marks["7.4"]["document_name"], marks["7.4"]["actor"]) == (name, "qa.member")
    assert marks["7.5"] is None
    event = run_in_session(lambda session: session.scalar(
        select(BundleEvent).where(BundleEvent.bundle_id == desk.bundle_id, BundleEvent.kind == "document.side_answer")
    ))
    assert event.payload["schema"] == 3 and event.payload["removed_sources"] == [["paragraph", desk.paragraphs["7.4"]]]


def _move_to_asis(client: TestClient, desk: Desk, document_id: int) -> None:
    body = {"revision": desk.revision, "answer": "move"}
    response = client.post(f"/api/documents/{document_id}/side-answer", json=body, headers=OWNER)
    assert response.status_code == 200, response.text


@pytest.mark.parametrize("take_away", [_delete_document, _move_to_asis])
def test_undo_goes_past_the_saves_a_gone_tobe_document_broke(
    client: TestClient, desk: Desk, take_away: Callable[[TestClient, Desk, int], None],
) -> None:
    # 되돌릴 수 없게 된 저장이 맨 앞에 남으면 다른 문서로 보낸 그 앞의 멀쩡한 저장까지 늘 409였다
    sop = _upload(client, desk.bundle_id, build_tobe_sop(), TOBE_SOP_FILE_NAME, "tobe")
    clause = {"kind": "paragraph", "id": _tobe_paragraph(client, desk.bundle_id, sop["id"], "6.1")}
    desk.save(_set([desk.source("7.5")], [clause]))
    desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")]))
    desk.save(_set([desk.source("7.4.1")], [desk.target("Chapter 2")]))
    desk.save({"op": "clear", "sources": [desk.source("7.4.1")]})  # 지울 때 행은 없지만 되돌리면 없어진 곳을 가리킨다
    take_away(client, desk, desk.tobe_doc)

    undone = desk.undo()

    assert undone.status_code == 200, undone.text
    assert desk.read()["rows"] == []
    assert desk.undo().json()["detail"]["code"] == "nothing_to_undo"


def test_undo_goes_past_the_saves_a_gone_asis_document_broke(client: TestClient, desk: Desk) -> None:
    other = _upload(client, desk.bundle_id, build_step_table_sop(), "SYNTHETIC_SOP-QA-0102.docx", "asis")["id"]
    whole, deleted = {"kind": "document", "id": desk.asis_doc}, [{"kind": "deleted"}]
    desk.save(_set([{"kind": "document", "id": other}], deleted))
    desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")]))
    desk.save(_set([whole], deleted))
    desk.save({"op": "clear", "sources": [whole]})  # 문서째 보낸 행은 지울 때 이미 없다
    _delete_document(client, desk, desk.asis_doc)

    undone = desk.undo()

    assert undone.status_code == 200, undone.text
    assert desk.read()["rows"] == []
    assert desk.undo().json()["detail"]["code"] == "nothing_to_undo"


def test_sending_the_paragraph_again_clears_the_mark(client: TestClient, desk: Desk) -> None:
    sop = _upload(client, desk.bundle_id, build_tobe_sop(), TOBE_SOP_FILE_NAME, "tobe")
    desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")]))
    _delete_document(client, desk, desk.tobe_doc)
    clause = _tobe_paragraph(client, desk.bundle_id, sop["id"], "6.1")

    write = desk.save(_set([desk.source("7.4")], [{"kind": "paragraph", "id": clause}]))

    # 저장 응답의 풀이도 같은 판정이다 — 화면은 다시 읽기 전에 칩을 내린다
    assert [paragraph["target_removed"] for paragraph in write["paragraphs"] if paragraph["id"] == desk.paragraphs["7.4"]] == [None]
    assert _removed(desk)["7.4"] is None
    # 지운 뒤 그 대상을 사람이 한 번 건드렸으면 옛 까닭은 끝났다 — 다시 비워도(Clear) 몇 달 전 까닭이 다시 뜨지 않는다
    desk.save({"op": "clear", "sources": [desk.source("7.4")]})
    assert desk.states()["7.4"] == "unassigned" and _removed(desk)["7.4"] is None


def test_a_document_wide_target_sent_again_then_cleared_marks_no_other_paragraph(client: TestClient, desk: Desk) -> None:
    sop = _upload(client, desk.bundle_id, build_tobe_sop(), TOBE_SOP_FILE_NAME, "tobe")
    asis_doc = {"kind": "document", "id": desk.asis_doc}
    desk.save(_set([asis_doc], [desk.target("Chapter 1")]), _set([desk.source("7.4")], [desk.target("Chapter 3")]))
    _delete_document(client, desk, desk.tobe_doc)
    clause = _tobe_paragraph(client, desk.bundle_id, sop["id"], "6.1")
    assert all(mark is not None for mark in _removed(desk).values())

    desk.save(_set([asis_doc], [{"kind": "paragraph", "id": clause}]))
    desk.save({"op": "clear", "sources": [asis_doc]})
    marks = _removed(desk)

    # 건드린 열쇠(문서째)만 끝난다 — 문서째로 물려받던 묶음들에는 옛 까닭이 붙지 않고, 손대지 않은 7.4 자신의 행은 그대로 까닭이다
    assert set(desk.states().values()) == {"unassigned"}
    assert marks["7.4"] is not None
    assert all(mark is None for key, mark in marks.items() if key != "7.4")


def test_a_save_on_another_paragraph_after_the_delete_leaves_the_mark(client: TestClient, desk: Desk) -> None:
    sop = _upload(client, desk.bundle_id, build_tobe_sop(), TOBE_SOP_FILE_NAME, "tobe")
    desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")]))
    _delete_document(client, desk, desk.tobe_doc)
    clause = _tobe_paragraph(client, desk.bundle_id, sop["id"], "6.1")

    desk.save(_set([desk.source("7.5")], [{"kind": "paragraph", "id": clause}]))

    # 지우기만 있고 그 대상은 손댄 적이 없다 — 다른 묶음의 저장은 까닭을 끝내지 않는다
    assert _removed(desk)["7.4"] is not None and sop["side"] == "tobe"


def test_a_document_wide_or_line_target_lost_marks_the_paragraphs_still_to_do(client: TestClient, desk: Desk) -> None:
    sop = _upload(client, desk.bundle_id, build_tobe_sop(), TOBE_SOP_FILE_NAME, "tobe")
    clause = _tobe_paragraph(client, desk.bundle_id, sop["id"], "6.1")
    desk.save(
        _set([{"kind": "document", "id": desk.asis_doc}], [desk.target("Chapter 1")]),
        _set([desk.source("7.5")], [{"kind": "paragraph", "id": clause}]),
        # 줄만 보낸 묶음(나머지 줄은 문서째 행을 물려받는다)
        _set([{"kind": "line", "id": desk.lines["7.4.1"][0]}], [desk.target("Chapter 3")]),
    )

    _delete_document(client, desk, desk.tobe_doc)
    marks, states = _removed(desk), desk.states()

    # 문서째 행이 사라져 할 일로 돌아간 묶음에는 까닭, 제 곳이 남은 7.5에는 없다
    assert states["7.4"] == "unassigned" and marks["7.4"] is not None
    assert states["7.5"] == "assigned" and marks["7.5"] is None
    assert marks["7.4.1"] is not None  # 줄의 곳과 물려받던 곳이 함께 사라졌다
    assert sop["side"] == "tobe"


def test_deleting_an_asis_document_leaves_no_mark(client: TestClient, desk: Desk) -> None:
    other = _upload(client, desk.bundle_id, CASES["S_INTERLEAVED"](), "SYNTHETIC_SOP-QA-0102 interleaved.docx", "asis")
    desk.save(_set([{"kind": "document", "id": desk.asis_doc}], [desk.target("Chapter 1")]))

    _delete_document(client, desk, desk.asis_doc)

    paragraphs = desk.read()["paragraphs"]
    assert paragraphs and all(paragraph["document_id"] == other["id"] and paragraph["target_removed"] is None for paragraph in paragraphs)
    event = run_in_session(lambda session: session.scalar(
        select(BundleEvent).where(BundleEvent.bundle_id == desk.bundle_id, BundleEvent.kind == "document.delete")
    ))
    assert "removed_sources" not in event.payload


def test_a_mark_does_not_leak_into_another_bundle(client: TestClient, desk: Desk) -> None:
    other = Desk(client)
    desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")]))
    other.save(_set([other.source("7.4")], [other.target("Chapter 3")]))

    _delete_document(client, desk, desk.tobe_doc)

    assert _removed(desk)["7.4"] is not None
    assert all(mark is None for mark in _removed(other).values())
    assert other.states()["7.4"] == "assigned"


def test_bundle_list_and_overview_carry_the_progress(client: TestClient, desk: Desk) -> None:
    desk.save(_set([desk.source("7.4"), desk.source("7.5")], [desk.target("Chapter 3")]))
    desk.save(_set([{"kind": "line", "id": desk.lines["7.4.1"][0]}], [{"kind": "deleted"}]))

    listed = client.get("/api/bundles", headers=OWNER).json()

    assert get_bundle(client, desk.bundle_id)["progress"] == {"paragraphs": 6, "assigned": 2}
    assert [item["progress"] for item in listed if item["id"] == desk.bundle_id] == [{"paragraphs": 6, "assigned": 2}]


# --- Justification 고유값 · 일괄 바꾸기 (사용자 결정 2026-12-06) ---


def _list_justifications(desk: Desk, headers: dict[str, str] = OWNER):  # noqa: ANN202 -- httpx 응답
    return desk.client.get(f"/api/bundles/{desk.bundle_id}/justifications", headers=headers)


def _replace_justification(desk: Desk, old: str, new: str, *, revision: int | None = None, headers: dict[str, str] = OWNER):  # noqa: ANN202 -- httpx 응답
    body = {"revision": revision if revision is not None else desk.revision, "from": old, "to": new}
    return desk.client.post(f"/api/bundles/{desk.bundle_id}/justifications/replace", json=body, headers=headers)


def _seed_justifications(desk: Desk) -> None:
    """7.4 · 7.5 묶음 행은 "Reworded."(7.5는 DB에 앞뒤 공백까지), 7.4.1 첫 줄 행은 "Moved."."""
    desk.save(
        _set([desk.source("7.4"), desk.source("7.5")], [desk.target("Chapter 3")], justification_extra="Reworded."),
        _set([{"kind": "line", "id": desk.lines["7.4.1"][0]}], [desk.target("Chapter 3")], justification_extra="Moved."),
    )

    async def _pad(session: AsyncSession) -> None:
        row = await session.scalar(select(Mapping).where(Mapping.source_kind == "paragraph", Mapping.source_id == desk.paragraphs["7.5"]))
        row.justification_extra = "  Reworded. "
        await session.commit()

    run_in_session(_pad)


def test_justifications_list_distinct_texts_with_rows_and_paragraphs(desk: Desk) -> None:
    _seed_justifications(desk)

    response = _list_justifications(desk)

    assert response.status_code == 200, response.text
    # 앞뒤 공백만 무시하고 같은 글 — 글 차례(대소문자를 접어서), 빈 사유는 싣지 않는다
    assert response.json() == {
        "items": [{"text": "Moved.", "rows": 1, "paragraphs": 1}, {"text": "Reworded.", "rows": 2, "paragraphs": 2}],
        "revision": desk.revision,
    }
    assert _list_justifications(desk, OUTSIDER).status_code == 404  # 매핑 읽기와 같게 구성원만


def test_replace_rewrites_every_row_with_that_text_in_one_save_and_one_undo(desk: Desk) -> None:
    _seed_justifications(desk)
    before = desk.revision

    response = _replace_justification(desk, " Reworded. ", "Wording aligned.")

    assert response.status_code == 200, response.text
    out = response.json()
    assert (out["changed"], out["revision"]) == (True, before + 1)
    assert sorted(row["source_id"] for row in out["rows_changed"]) == sorted([desk.paragraphs["7.4"], desk.paragraphs["7.5"]])
    assert {row["justification_extra"] for row in out["rows_changed"]} == {"Wording aligned."}
    assert [item["text"] for item in _list_justifications(desk).json()["items"]] == ["Moved.", "Wording aligned."]
    assert "Wording aligned." in {item["text"] for item in _admin_picks(desk.client)}  # 쓴 글은 후보로 모인다

    undone = desk.undo()  # Ctrl+Z 한 번이 두 행을 함께 되돌린다
    assert undone.status_code == 200, undone.text
    assert [item["text"] for item in _list_justifications(desk).json()["items"]] == ["Moved.", "Reworded."]

    cleared = _replace_justification(desk, "Reworded.", "")  # 빈 글로 바꾸기 = 지우기
    assert cleared.status_code == 200, cleared.text
    assert [item["text"] for item in _list_justifications(desk).json()["items"]] == ["Moved."]


def test_replace_rejects_an_unknown_text_a_stale_list_and_outsiders(desk: Desk) -> None:
    _seed_justifications(desk)

    missing = _replace_justification(desk, "Never written.", "x")
    assert (missing.status_code, missing.json()["detail"]["code"]) == (404, "justification_not_found")
    stale = _replace_justification(desk, "Moved.", "x", revision=desk.revision - 1)
    assert (stale.status_code, stale.json()["detail"]["code"]) == (409, "revision_conflict")
    assert _replace_justification(desk, "Moved.", "x", headers=OUTSIDER).status_code == 404
    assert _replace_justification(desk, "   ", "x").status_code == 422  # 바꿀 글은 비울 수 없다
    assert _replace_justification(desk, "Moved.", "x" * 1001).status_code == 422  # 사유 상한 1,000자


# --- 줄 대상(줄 단위 매핑 설계 §5.3, 0019) ---


def _tobe_lines(desk: Desk) -> tuple[dict, list[dict]]:
    """To-be 문서와, 보이는 내용 줄이 둘 이상인 첫 문단의 그 줄들(대표 줄 빼고, 문서 차례)."""
    document = _read_side(desk.client, desk.bundle_id, "tobe")[0]
    for paragraph in document["paragraphs"]:
        lines = [
            line for line in document["lines"]
            if line["paragraph_id"] == paragraph["id"] and line["is_content"] and not line["hidden"] and not line["is_head"]
        ]
        if len(lines) >= 2:
            return paragraph, lines
    raise AssertionError("no To-be paragraph with two content lines")


def _line(line_id: int) -> dict:
    return {"kind": "line", "id": line_id}


def _edit_tobe(desk: Desk, op: str, line_ids: list[int], *, confirm: bool = False):  # noqa: ANN202 -- httpx 응답
    body = {
        "op": op, "document_id": desk.tobe_doc, "line_ids": line_ids, "base_revision": desk.revision, "confirm": confirm,
        "payload": {},
    }
    return desk.client.post(f"/api/bundles/{desk.bundle_id}/paragraph-edits", json=body, headers=OWNER)


def _paragraph_targets(desk: Desk, key: str) -> list[dict]:
    paragraph = next(item for item in desk.read()["paragraphs"] if item["id"] == desk.paragraphs[key])
    return [{field: target[field] for field in ("kind", "paragraph_id", "line_id")} for target in paragraph["targets"]]


def test_save_line_targets_four_combos(desk: Desk) -> None:
    # As-is 문단|줄 → To-be 문단|줄 네 조합과 떨어진 줄 여럿 — 문단과 그 안 줄을 함께 받아도 유일 제약에 걸리지 않는다(Review Focus 1)
    paragraph, (first, second, *_) = _tobe_lines(desk)
    asis_line = desk.lines["7.4.1"][0]

    desk.save(
        _set([desk.source("7.4")], [_line(first["id"])]),
        _set([{"kind": "line", "id": asis_line}], [_line(second["id"])]),
        _set([desk.source("7.5")], [{"kind": "paragraph", "id": paragraph["id"]}, _line(first["id"])]),
        _set([desk.source("7.4.2")], [_line(first["id"]), _line(second["id"])]),
    )

    line_target = {"kind": "line", "paragraph_id": paragraph["id"]}
    assert _paragraph_targets(desk, "7.4") == [{**line_target, "line_id": first["id"]}]
    assert _paragraph_targets(desk, "7.5") == [
        {"kind": "paragraph", "paragraph_id": paragraph["id"], "line_id": None}, {**line_target, "line_id": first["id"]},
    ]
    assert _paragraph_targets(desk, "7.4.2") == [{**line_target, "line_id": first["id"]}, {**line_target, "line_id": second["id"]}]
    assert desk.states()["7.5"] == "assigned"
    rows = {(row["source_kind"], row["source_id"], row["target_kind"], row["target_line_id"]) for row in desk.read()["rows"]}
    assert ("line", asis_line, "line", second["id"]) in rows
    assert ("paragraph", desk.paragraphs["7.5"], "paragraph", None) in rows


def test_save_line_target_refusals(desk: Desk) -> None:
    paragraph, (first, second, *_) = _tobe_lines(desk)
    # 고를 수 없는 줄 = 상자 안 그림(뼈대 표 안 그림은 object.can_pick으로 고를 수 있다 — 합성 WI에는 상자 안 그림이 없다)
    _upload(desk.client, desk.bundle_id, build_step_table_sop(), "SYNTHETIC_SOP-QA-0117 Steps.docx", "tobe")
    not_pickable = next(line for line in _read_side(desk.client, desk.bundle_id, "tobe")[1]["lines"] if line["kind"] == "figure")
    assert not_pickable["object"] is None and not not_pickable["hidden"]
    hidden = _edit_tobe(desk, "hide", [second["id"]])
    assert hidden.status_code == 200, hidden.text
    before = desk.revision

    for targets, code in (
        ([_line(999_999)], "target_line_not_in_bundle"),
        ([_line(desk.lines["7.4"][0])], "target_line_not_in_bundle"),  # As-is 줄은 To-be 대상이 아니다
        ([_line(second["id"])], "target_line_hidden"),
        ([_line(not_pickable["id"])], "target_line_not_pickable"),
        ([{"kind": "deleted"}, _line(first["id"])], "delete_with_target"),
        ([{"kind": "line"}], "target_paragraph_required"),
    ):
        response = desk.post([_set([desk.source("7.4")], targets)])
        assert (response.status_code, response.json()["detail"]["code"]) == (422, code), (targets, response.text)
    assert desk.revision == before and desk.read()["rows"] == []
    assert paragraph["id"]  # 쓰지 않은 값 경고 막기


def test_rereading_or_deleting_the_tobe_document_removes_line_targets_with_a_mark(client: TestClient, desk: Desk) -> None:
    # 줄로 보낸 To-be 문서를 지우면 줄 대상 행도 함께 지워지고 As-is에 Target removed가 남는다(Review Focus 2)
    _, (first, *_) = _tobe_lines(desk)
    desk.save(_set([desk.source("7.4")], [_line(first["id"])]))

    _delete_document(client, desk, desk.tobe_doc)

    assert desk.read()["rows"] == []
    assert desk.states()["7.4"] == "unassigned" and _removed(desk)["7.4"] is not None


def test_undo_of_a_save_whose_target_line_was_joined_away_is_a_conflict(desk: Desk) -> None:
    # 줄 대상을 지운 저장을 되돌리려는데 그 줄이 붙이기로 사라졌다 — 500이 아니라 409(Review Focus 3)
    document = _read_side(desk.client, desk.bundle_id, "tobe")[0]
    shown = [line for line in document["lines"] if not line["hidden"]]
    front, back = next(
        (a, b) for a, b in zip(shown, shown[1:], strict=False)
        if a["can_join"] and b["is_content"] and not b["is_head"] and a["paragraph_id"] == b["paragraph_id"]
    )
    desk.save(_set([desk.source("7.4")], [_line(back["id"])]))
    desk.save({"op": "clear", "sources": [desk.source("7.4")]})
    joined = _edit_tobe(desk, "join_next", [front["id"]])
    assert joined.status_code == 200 and joined.json()["applied"], joined.text

    response = desk.undo()

    assert (response.status_code, response.json()["detail"]["code"]) == (409, "undo_conflict")


def test_undo_back_to_a_hidden_target_line_is_a_conflict(desk: Desk) -> None:
    # 검토 지적: 되살릴 줄 대상이 그 사이 숨었으면 잃은 것으로 본다(숨은 줄에는 매핑이 없어야 한다)
    _, lines = _tobe_lines(desk)
    target = lines[0]["id"]
    desk.save(_set([desk.source("7.4.1")], [_line(target)]))
    desk.save(_set([desk.source("7.4.1")], [desk.target("Chapter 3")]))
    assert _edit_tobe(desk, "hide", [target], confirm=True).status_code == 200

    response = desk.undo()

    assert (response.status_code, response.json()["detail"]["code"]) == (409, "undo_conflict")


def test_undo_restores_line_targets(desk: Desk) -> None:
    _, (first, second, *_) = _tobe_lines(desk)
    desk.save(_set([desk.source("7.4")], [_line(first["id"]), _line(second["id"])]))
    desk.save(_set([desk.source("7.4")], [desk.target("Chapter 3")]))

    response = desk.undo()

    assert response.status_code == 200, response.text
    assert [target["line_id"] for target in _paragraph_targets(desk, "7.4")] == [first["id"], second["id"]]


# --- 차례대로 짝지어 보내기(pairs — 설계 2026-12-15 pair-send §3) ---


def _pairs(items: list[tuple[list[dict], list[dict]]], *, mode: str = "set", **extra: object) -> dict:
    return {"op": "pairs", "mode": mode, "items": [{"sources": sources, "targets": targets} for sources, targets in items], **extra}


def test_pairs_send_each_source_to_its_own_target_in_one_save_and_one_undo(desk: Desk) -> None:
    before = desk.revision
    pairs = [("7.4", "Chapter 1/1.1"), ("7.4.1", "Chapter 1/1.2"), ("7.5", "Chapter 3")]

    out = desk.save(_pairs([([desk.source(key)], [desk.target(path)]) for key, path in pairs], justification_extra="Same order."))

    assert out["revision"] == before + 1
    assert {(row["source_id"], row["target_paragraph_id"], row["justification_extra"]) for row in out["rows_changed"]} == {
        (desk.paragraphs[key], desk.tobe[path], "Same order.") for key, path in pairs
    }
    for key, path in pairs:
        assert desk.targets(key) == [("paragraph", desk.tobe[path], "paragraph")]
    assert _count(BundleEvent, BundleEvent.bundle_id == desk.bundle_id, BundleEvent.kind == "mappings.save") == 1

    undone = desk.undo()

    assert undone.status_code == 200, undone.text
    assert desk.read()["rows"] == []


def test_pairs_take_a_joined_pair_of_two_targets_or_two_sources(desk: Desk) -> None:
    # 1:2(대상 둘) 뒤에 1:1이 이어지고, 2:1(출발 둘)도 짝 하나다 — 창의 Join above
    desk.save(_pairs([
        ([desk.source("7.4")], [desk.target("Chapter 1/1.1"), desk.target("Chapter 1/1.2")]),
        ([desk.source("7.4.1"), desk.source("7.4.1.1")], [desk.target("Chapter 2/2.1")]),
        ([desk.source("7.5")], [desk.target("Chapter 3")]),
    ]))

    assert desk.targets("7.4") == [("paragraph", desk.tobe["Chapter 1/1.1"], "paragraph"), ("paragraph", desk.tobe["Chapter 1/1.2"], "paragraph")]
    assert desk.targets("7.4.1") == desk.targets("7.4.1.1") == [("paragraph", desk.tobe["Chapter 2/2.1"], "paragraph")]
    assert desk.targets("7.5") == [("paragraph", desk.tobe["Chapter 3"], "paragraph")]


def test_pairs_set_replaces_and_pairs_add_keeps_what_was_sent(desk: Desk) -> None:
    desk.save(_set([desk.source("7.4"), desk.source("7.5")], [desk.target("Chapter 3")]))

    desk.save(_pairs([([desk.source("7.4")], [desk.target("Chapter 1/1.1")])]))
    desk.save(_pairs([([desk.source("7.5")], [desk.target("Chapter 1/1.2")])], mode="add"))

    assert desk.targets("7.4") == [("paragraph", desk.tobe["Chapter 1/1.1"], "paragraph")]
    assert desk.targets("7.5") == [("paragraph", desk.tobe["Chapter 3"], "paragraph"), ("paragraph", desk.tobe["Chapter 1/1.2"], "paragraph")]


def test_pairs_refuse_a_source_in_two_pairs_and_save_nothing(desk: Desk) -> None:
    before = desk.revision

    response = desk.post([_pairs([
        ([desk.source("7.4")], [desk.target("Chapter 1/1.1")]),
        ([desk.source("7.4")], [desk.target("Chapter 3")]),
    ])])

    assert response.status_code == 422, response.text
    assert response.json()["detail"] == {"code": "pair_source_repeated", "source": {"kind": "paragraph", "id": desk.paragraphs["7.4"]}}
    assert desk.revision == before and desk.read()["rows"] == []


def test_pairs_refuse_more_rows_than_one_send_holds(desk: Desk) -> None:
    # 짝마다 출발 20 × 대상 20 = 400행, 11짝이면 4,400 — 행 수는 대상을 찾기 전에 센다
    items = [
        ([{"kind": "line", "id": 1 + item * 20 + offset} for offset in range(20)], [{"kind": "paragraph", "id": 1 + target} for target in range(20)])
        for item in range(11)
    ]

    response = desk.post([_pairs(items)])

    assert response.status_code == 422, response.text
    assert response.json()["detail"] == {"code": "pair_rows_over", "rows": 4_400, "limit": 4_000}


def test_pairs_check_their_targets_like_set(desk: Desk) -> None:
    response = desk.post([_pairs([([desk.source("7.4")], [{"kind": "deleted"}, desk.target("Chapter 3")])])])

    assert response.status_code == 422, response.text
    assert desk.read()["rows"] == []
