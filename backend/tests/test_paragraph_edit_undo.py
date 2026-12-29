"""문단 조작 되돌리기(한 문단 모델 §6.3) — 문서마다 마지막 조작 하나를 거꾸로, 줄 · 문단 · 매핑을 제 id로. 다른 사람의 조작 · 그 뒤에
생긴 매핑은 409 undo_conflict, 낡은 revision은 409 revision_conflict, 되돌릴 조작이 없으면 409 nothing_to_undo."""

from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import BundleEvent, DocLine, DocParagraph, LineTable, Mapping, StructureEdit
from tests.access_helpers import add_grant, run_in_session
from tests.docx_factory import build_docx, p
from tests.golden.asis_cases import CASES as GOLDEN
from tests.golden.asis_cases import STYLES, h
from tests.paragraph_edit_cases import CASES
from tests.paragraph_edit_helpers import Desk, build_procedure
from tests.sop_helpers import EDITOR, add_member

# 비교에서 빼는 칸 — 되살린 매핑은 되살린 사람 · 때를 새로 단다
_SKIPPED_MAPPING_FIELDS = {"updated_by", "updated_at"}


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


def _code(response: Any) -> tuple[int, str, str | None]:  # noqa: ANN401 -- httpx 응답
    detail = response.json()["detail"]
    return response.status_code, detail["code"], detail.get("reason")


def _read_state(desk: Desk) -> dict[str, Any]:
    """묶음의 줄 · 문단 · 표 · 매핑 전부(DB 그대로) — 되돌린 뒤 조작 앞과 같아야 한다."""

    def _row(row: Any, skipped: set[str] = set()) -> dict[str, Any]:  # noqa: ANN401, B006 -- ORM 행
        return {name: getattr(row, name) for name in row.__table__.columns.keys() if name not in skipped}

    async def _load(session: AsyncSession) -> dict[str, Any]:
        documents = desk.docs
        lines = await session.scalars(select(DocLine).where(DocLine.document_id.in_(documents)).order_by(DocLine.id))
        paragraphs = await session.scalars(select(DocParagraph).where(DocParagraph.document_id.in_(documents)).order_by(DocParagraph.id))
        tables = await session.scalars(select(LineTable).where(LineTable.document_id.in_(documents)).order_by(LineTable.id))
        mappings = await session.scalars(select(Mapping).where(Mapping.bundle_id == desk.bundle_id).order_by(Mapping.id))
        return {
            "lines": [_row(row) for row in lines], "paragraphs": [_row(row) for row in paragraphs],
            "tables": [_row(row) for row in tables], "mappings": [_row(row, _SKIPPED_MAPPING_FIELDS) for row in mappings],
        }

    return run_in_session(_load)


def _count_edits(document_id: int) -> int:
    return run_in_session(
        lambda session: session.scalar(select(func.count()).select_from(StructureEdit).where(StructureEdit.document_id == document_id))
    )


def _list_event_kinds(bundle_id: int) -> list[str]:
    async def _load(session: AsyncSession) -> list[str]:
        return list(await session.scalars(select(BundleEvent.kind).where(BundleEvent.bundle_id == bundle_id).order_by(BundleEvent.id)))

    return run_in_session(_load)


def _procedure(client: TestClient, side: str = "asis") -> Desk:
    desk = Desk(client)
    desk.upload(build_procedure(), side)
    return desk


def _undo_ok(desk: Desk, **body: Any) -> dict:  # noqa: ANN401
    response = desk.undo(**body)
    assert response.status_code == 200, response.text
    return response.json()


# 조작마다 (op, 고를 줄의 앞글들, 값) — 매핑이 지워지는 것은 confirm을 실어 보낸다
_EDITS = [
    ("new_paragraph", ["Beta"], {}),
    ("attach_up", ["Alpha"], {}),
    ("attach_up", ["3. Records", "Keep"], {}),  # 문단 "3"이 사라진다(문단 매핑도)
    ("send_down", ["Gamma"], {}),
    ("send_down", ["2. Procedure", "Alpha", "Beta", "Gamma"], {}),  # 문단 "2"가 사라진다
    ("hide", ["2. Procedure", "Alpha", "Beta", "Gamma"], {}),
    ("hide", ["Purpose line", "2. Procedure"], {}),  # 여러 문단에 걸친 숨기기
    ("split_line", ["Gamma"], {"at": len("Gamma ")}),
    ("split_line", ["Beta"], {"at": len("Beta ")}),  # 줄 매핑을 가진 줄 — 뒤 조각이 물려받는다
    ("join_next", ["Alpha"], {}),  # 뒤 줄 Beta의 줄 매핑이 지워진다
    ("join_next", ["2. Procedure"], {}),  # 여는 줄을 붙인다 — label을 다시 읽는다
]


@pytest.mark.parametrize(("op", "starts", "payload"), _EDITS, ids=[f"{op}-{starts[0]}" for op, starts, _ in _EDITS])
@pytest.mark.parametrize("side", ["asis", "tobe"])
def test_undo_restores_lines_paragraphs_and_mappings(
    client: TestClient, side: str, op: str, starts: list[str], payload: dict
) -> None:
    desk = _procedure(client, side)
    if side == "asis":
        desk.save_mapping("paragraph", desk.paragraph("3")["id"], {"kind": "deleted"})
        desk.save_mapping("line", desk.line("Beta"), {"kind": "deleted"})
    else:  # To-be 문단이 대상인 매핑 — As-is 문서를 하나 더 올려 그 문단을 가리킨다
        source = desk.upload(build_procedure(), "asis", "SYNTHETIC_SOP-QA-0102 Source.docx")
        desk.save_mapping("paragraph", desk.paragraph("1", source)["id"], {"kind": "paragraph", "id": desk.paragraph("3")["id"]})
        desk.save_mapping("paragraph", desk.paragraph("2", source)["id"], {"kind": "paragraph", "id": desk.paragraph("2")["id"]})
    before = _read_state(desk)
    edits = _count_edits(desk.docs[0])
    done = desk.edit(op, [desk.line(start) for start in starts], confirm=True, **payload)
    assert done["edit_id"] is not None
    assert _read_state(desk) != before

    result = _undo_ok(desk)

    assert (result["applied"], result["revision"], result["edit_id"]) == (True, done["revision"] + 1, None)
    assert _read_state(desk) == before
    assert _count_edits(desk.docs[0]) == edits
    assert _list_event_kinds(desk.bundle_id)[-2:] == ["paragraph.edit", "paragraph.undo"]
    assert desk.broken() == []


def test_undo_goes_back_one_edit_at_a_time(client: TestClient) -> None:
    desk = _procedure(client)
    start = _read_state(desk)
    desk.edit("split_line", [desk.line("Alpha")], at=len("Alpha "))
    split = _read_state(desk)
    desk.edit("join_next", [desk.line("Alpha")])
    desk.edit("new_paragraph", [desk.line("Gamma")])

    _undo_ok(desk)
    _undo_ok(desk)
    assert _read_state(desk) == split
    _undo_ok(desk)

    assert _read_state(desk) == start
    assert _code(desk.undo()) == (409, "nothing_to_undo", None)


def test_undo_of_split_by_sentence_removes_the_copied_mappings(client: TestClient) -> None:
    desk = Desk(client)
    desk.upload(CASES["E_SENTENCES"]())
    step = desk.line("7.2.1 Clean")
    desk.save_mapping("line", step, {"kind": "deleted"})
    before = _read_state(desk)
    cuts = client.get(f"/api/bundles/{desk.bundle_id}/lines/{step}/sentence-cuts", headers={"X-Dev-User": "qa.member"}).json()["cuts"]
    desk.edit("split_line", [step], cuts=cuts)
    assert len(desk.mappings()) == 3

    _undo_ok(desk)

    assert _read_state(desk) == before


def test_undo_of_read_table_brings_back_the_row_lines(client: TestClient) -> None:
    desk = Desk(client)
    desk.upload(CASES["E_STEP_TABLE"]())
    start = _read_state(desk)
    desk.save_mapping("line", desk.line("Clean the synthetic nozzle"), {"kind": "deleted"})
    mapped = _read_state(desk)
    desk.edit("read_table", [], table_index=0, read_as="rows", confirm=True)
    rows = _read_state(desk)
    desk.edit("read_table", [], table_index=0, read_as="paragraphs")

    _undo_ok(desk)  # 행 줄을 제 id · 제 글(칸을 " | "로 이은 글)로 되살린다
    assert _read_state(desk) == rows
    _undo_ok(desk)  # 지운 칸 줄과 그 줄 매핑도

    assert _read_state(desk) == mapped
    assert start["lines"] == mapped["lines"]


def test_undo_of_a_band_table_read_brings_back_the_icons(client: TestClient) -> None:
    desk = Desk(client)
    desk.upload(GOLDEN["S_STEP_TABLE"]())
    before = _read_state(desk)
    desk.edit("read_table", [], table_index=1, read_as="paragraphs")

    _undo_ok(desk)

    assert _read_state(desk) == before


def test_undo_after_other_users_edit_conflicts(client: TestClient) -> None:
    desk = _procedure(client)
    add_member(client, desk.bundle_id, "qa.lead")
    desk.edit("hide", [desk.line("Alpha")])

    theirs = desk.undo(headers=EDITOR)
    desk.post("show", [desk.line("Alpha")], headers=EDITOR)
    mine = desk.undo()

    assert _code(theirs) == (409, "undo_conflict", "other_editor")
    assert _code(mine) == (409, "undo_conflict", "other_editor")
    assert desk.undo(headers=EDITOR).status_code == 200  # 제 조작은 되돌린다


def test_stale_revision_conflicts(client: TestClient) -> None:
    desk = _procedure(client)
    revision = desk.edit("hide", [desk.line("Alpha")])["revision"]

    stale = desk.undo(revision=revision - 1)

    assert _code(stale) == (409, "revision_conflict", None)
    assert stale.json()["detail"]["conflicts"][0]["current_revision"] == revision


def test_undo_after_reread_nothing_to_undo(client: TestClient) -> None:
    desk = _procedure(client)
    assert _code(desk.undo()) == (409, "nothing_to_undo", None)
    desk.edit("hide", [desk.line("Alpha")])

    reread = client.post(f"/api/documents/{desk.docs[0]}/reread", json={"revision": desk.revision}, headers={"X-Dev-User": "qa.member"})
    assert reread.status_code == 200, reread.text

    assert _code(desk.undo()) == (409, "nothing_to_undo", None)


def test_undo_is_per_document(client: TestClient) -> None:
    desk = _procedure(client)
    other = desk.upload(build_procedure(), "tobe", "SYNTHETIC_SOP-QA-0102 Target.docx")
    desk.edit("hide", [desk.line("Alpha")])
    desk.edit("hide", [desk.line("Beta", other)], doc=other)

    _undo_ok(desk)  # 첫 문서의 마지막 조작 — 다른 문서의 조작이 뒤에 있어도

    hidden = {(document, line["text"]) for document in desk.docs for line in desk.read(document)["lines"] if line["hidden"]}
    assert (desk.docs[0], "Alpha step text.") not in hidden
    assert (other, "Beta step text.") in hidden
    assert _count_edits(desk.docs[0]) == 0 and _count_edits(other) == 1


def test_a_mapping_on_what_the_edit_made_blocks_the_undo(client: TestClient) -> None:
    desk = _procedure(client)
    desk.edit("new_paragraph", [desk.line("Beta")])
    made = desk.read()["paragraphs"][2]["id"]
    desk.save_mapping("paragraph", made, {"kind": "deleted"})

    refused = desk.undo()

    assert _code(refused) == (409, "undo_conflict", "mappings")


def test_a_mapping_to_a_new_to_be_paragraph_blocks_the_undo(client: TestClient) -> None:
    desk = _procedure(client, "tobe")
    source = desk.upload(build_procedure(), "asis", "SYNTHETIC_SOP-QA-0102 Source.docx")
    desk.edit("new_paragraph", [desk.line("Beta")])
    made = desk.read()["paragraphs"][2]["id"]
    desk.save_mapping("paragraph", desk.paragraph("1", source)["id"], {"kind": "paragraph", "id": made})

    assert _code(desk.undo()) == (409, "undo_conflict", "mappings")


def test_a_changed_copied_mapping_blocks_the_undo(client: TestClient) -> None:
    desk = _procedure(client)
    desk.save_mapping("line", desk.line("Beta"), {"kind": "deleted"})
    desk.edit("split_line", [desk.line("Beta")], at=len("Beta "))
    desk.clear_mapping("line", desk.line("step text."))  # 뒤 조각이 물려받은 행을 고친다

    assert _code(desk.undo()) == (409, "undo_conflict", "mappings")


def test_undo_skips_a_to_be_target_that_is_gone(client: TestClient) -> None:
    desk = _procedure(client)
    target = desk.upload(build_procedure(), "tobe", "SYNTHETIC_SOP-QA-0102 Target.docx")
    desk.save_mapping("paragraph", desk.paragraph("3")["id"], {"kind": "paragraph", "id": desk.paragraph("3", target)["id"]})
    desk.edit("attach_up", [desk.line("3. Records"), desk.line("Keep")], confirm=True)
    deleted = client.delete(f"/api/documents/{target}", params={"revision": desk.revision}, headers={"X-Dev-User": "qa.member"})
    assert deleted.status_code in (200, 204), deleted.text

    _undo_ok(desk)

    assert desk.paragraph("3")["label"] == "3"
    assert desk.mappings() == []  # 대상 문단이 없어 그 행은 되살리지 않는다


def test_a_source_saved_again_after_its_target_went_blocks_the_undo(client: TestClient) -> None:
    desk = _procedure(client, "tobe")
    source = desk.upload(build_procedure(), "asis", "SYNTHETIC_SOP-QA-0102 Source.docx")
    first = desk.paragraph("1", source)["id"]
    desk.save_mapping("paragraph", first, {"kind": "paragraph", "id": desk.paragraph("3")["id"]})
    desk.edit("attach_up", [desk.line("3. Records"), desk.line("Keep")], confirm=True)  # To-be "3"이 사라져 그 행도 지워진다
    desk.save_mapping("paragraph", first, {"kind": "deleted"})  # 그 뒤 사람이 같은 As-is 문단을 다시 저장했다

    refused = desk.undo()

    assert _code(refused) == (409, "undo_conflict", "mappings")  # 되살리면 [3, Deleted]가 된다 — 저장 API로는 못 만드는 꼴
    assert [(kind, target) for _, source_kind, source_id, kind, target in desk.mappings() if source_id == first] == [("deleted", None)]


def test_moving_a_document_to_as_is_clears_its_edits(client: TestClient) -> None:
    desk = _procedure(client, "tobe")
    source = desk.upload(CASES["E_SENTENCES"](), "asis", "SYNTHETIC_SOP-QA-0102 Source.docx")
    head = desk.read(source)["paragraphs"][0]["id"]
    desk.save_mapping("paragraph", head, {"kind": "paragraph", "id": desk.paragraph("3")["id"]})
    desk.edit("attach_up", [desk.line("3. Records"), desk.line("Keep")], confirm=True)
    desk.edit("hide", [desk.line("Alpha")])
    impact = client.get(f"/api/documents/{desk.docs[0]}/impact", headers={"X-Dev-User": "qa.member"}).json()

    moved = client.post(
        f"/api/documents/{desk.docs[0]}/side-answer", json={"revision": desk.revision, "answer": "move"},
        headers={"X-Dev-User": "qa.member"},
    )

    assert moved.status_code == 200, moved.text
    assert impact["edits"] == 2
    assert _count_edits(desk.docs[0]) == 0
    desk.sides[desk.docs[0]] = "asis"
    assert _code(desk.undo()) == (409, "nothing_to_undo", None)  # To-be 때의 조작이 As-is 문단을 가리키는 매핑을 되살리지 않는다
    assert desk.mappings() == []


def test_mapping_undo_never_brings_back_a_target_that_is_no_longer_to_be(client: TestClient) -> None:
    # 검토 M1 — "Is this To-be?"에 Move로 답해 To-be 문서가 As-is가 되면(id 그대로) 그 문단을 대상으로 되살리지 않는다. 그 저장은
    # 되돌리기 차례에서 빠지고, 같은 출발의 앞 저장도 함께 빠진다(지금 행과 늘 다르다)
    desk = _procedure(client, "tobe")
    other = desk.upload(GOLDEN["S_STEP_TABLE"](), "tobe", "SYNTHETIC_SOP-QA-0103 Other.docx")
    source = desk.upload(CASES["E_SENTENCES"](), "asis", "SYNTHETIC_SOP-QA-0102 Source.docx")
    head = desk.read(source)["paragraphs"][0]["id"]
    desk.save_mapping("paragraph", head, {"kind": "paragraph", "id": desk.paragraph("3")["id"]})
    kept = desk.read(other)["paragraphs"][0]["id"]
    desk.save_mapping("paragraph", head, {"kind": "paragraph", "id": kept})
    moved = client.post(
        f"/api/documents/{desk.docs[0]}/side-answer", json={"revision": desk.revision, "answer": "move"},
        headers={"X-Dev-User": "qa.member"},
    )
    assert moved.status_code == 200, moved.text

    undone = client.post(f"/api/bundles/{desk.bundle_id}/mappings/undo", json={"revision": desk.revision}, headers={"X-Dev-User": "qa.member"})

    assert _code(undone)[:2] == (422, "nothing_to_undo")
    assert [(kind, target) for _, source_kind, source_id, kind, target in desk.mappings() if source_id == head] == [("paragraph", kept)]


def test_a_new_paragraph_right_under_the_title_takes_the_title_and_undoes_in_two_steps(client: TestClient) -> None:
    # 사용자 결정 2026-12-10 — 제목 바로 아래 줄로 새 문단을 열면 그 줄이 제목을 대체하고(같은 문단 · 같은 label, 제목 줄은 숨음),
    # Ctrl+Z 한 번은 나누기만 남기고, 한 번 더면 처음으로
    desk = _procedure(client)
    start = _read_state(desk)
    title, alpha = desk.line("2. Procedure"), desk.line("Alpha")

    result = desk.edit("new_paragraph", [alpha])

    assert result["edits"] == 2 and _count_edits(desk.docs[0]) == 2
    assert desk.outline()[1] == ("2", ["2. Procedure", "Alpha step text.", "Beta step text.", "Gamma step text."])
    lines = {line["id"]: line for line in desk.read()["lines"]}
    assert lines[title]["hidden"] and not lines[alpha]["hidden"]
    _undo_ok(desk)
    assert desk.outline()[1:3] == [("2", ["2. Procedure"]), ("", ["Alpha step text.", "Beta step text.", "Gamma step text."])]
    assert not {line["id"]: line for line in desk.read()["lines"]}[title]["hidden"]
    _undo_ok(desk)
    assert _read_state(desk) == start


def test_the_title_take_over_skips_a_hidden_twin_title_above(client: TestClient) -> None:
    # 숨은 번역 짝 제목이 여는 줄이고 보이는 제목이 그 아래여도(두 언어 문서) 보이는 제목 바로 아래 줄은 제목을 대체한다
    desk = _procedure(client)
    desk.edit("hide", [desk.line("2. Procedure")])
    desk.edit("new_paragraph", [desk.line("Beta")])  # 보이는 첫 줄은 Alpha — Beta가 그 바로 아래

    lines = {line["text"]: line for line in desk.read()["lines"]}
    assert desk.outline()[1][0] == "2" and lines["Alpha step text."]["hidden"] and not lines["Beta step text."]["hidden"]


def test_a_numbered_line_right_under_the_title_only_splits(client: TestClient) -> None:
    # 사용자 결정 2026-12-15 — 제목 바로 아래 줄이라도 새 문단이 제 번호(하위 · 같은 수준 조항)를 읽으면 제목을 대신하지 않는다
    desk = Desk(client)
    desk.upload(build_docx(h("6 Procedure") + h("6.1 Prepare", 2) + h("6.1.1 Check", 3) + p("Check step text."), styles=STYLES))
    desk.edit("attach_up", [desk.line("6.1.1 Check"), desk.line("Check step text.")])

    result = desk.edit("new_paragraph", [desk.line("6.1.1 Check")])

    assert result["edits"] == 1 and _count_edits(desk.docs[0]) == 2
    assert desk.outline()[1:] == [("6.1", ["6.1 Prepare"]), ("6.1.1", ["6.1.1 Check", "Check step text."])]
    assert not any(line["hidden"] for line in desk.read()["lines"])


@pytest.mark.parametrize("side", ["asis", "tobe"])
def test_each_picked_line_opens_its_own_paragraph_and_one_undo_takes_all_back(client: TestClient, side: str) -> None:
    # 사용자 결정 2026-12-29 — 고른 줄마다 하나씩. 제목 바로 아래 줄(Alpha)이 들어도 제목을 대체하지 않고, 사이의 줄(Beta)은 위 새 문단에
    desk = Desk(client)
    desk.upload(build_procedure(), side)
    start = _read_state(desk)

    result = desk.edit("new_paragraph", [desk.line("Gamma"), desk.line("Alpha")], each=True)

    assert result["edits"] == 1 and _count_edits(desk.docs[0]) == 1
    assert desk.outline()[1:4] == [("2", ["2. Procedure"]), ("", ["Alpha step text.", "Beta step text."]), ("", ["Gamma step text."])]
    assert [paragraph["order_index"] for paragraph in desk.read()["paragraphs"]] == [0, 1, 2, 3, 4]
    assert not any(line["hidden"] for line in desk.read()["lines"]) and desk.broken() == []
    _undo_ok(desk)
    assert _read_state(desk) == start


def test_each_is_refused_with_the_title_and_on_other_edits(client: TestClient) -> None:
    desk = _procedure(client)
    assert _code(desk.post("new_paragraph", [desk.line("2. Procedure"), desk.line("Alpha")], each=True))[:2] == (422, "paragraph_edit_head")
    assert desk.post("hide", [desk.line("Alpha")], each=True).status_code == 422


def test_an_edit_that_changes_nothing_writes_no_record(client: TestClient) -> None:
    # 검토 F1 — 바뀐 것이 없는 조작(같은 줄을 빠르게 두 번 숨김)은 기록이 없다고 알린다: 화면 되돌리기 차례가 그 칸을 쌓지 않는다
    desk = _procedure(client)
    alpha = desk.line("Alpha")
    desk.edit("hide", [alpha])

    again = desk.edit("hide", [alpha])

    assert (again["edit_id"], again["edits"]) == (None, 0) and _count_edits(desk.docs[0]) == 1


def test_a_new_paragraph_further_down_only_splits(client: TestClient) -> None:
    desk = _procedure(client)

    result = desk.edit("new_paragraph", [desk.line("Beta")])

    assert result["edits"] == 1 and _count_edits(desk.docs[0]) == 1
    assert desk.outline()[1:3] == [("2", ["2. Procedure", "Alpha step text."]), ("", ["Beta step text.", "Gamma step text."])]
