"""템플릿 관리 API(N5-R2 · AC5) · 문서 점수와 참고 값 다시 매기기(N5-R4 · R8 · AC4) · 종류 고치기(N5-R5) · 옛 꼴 물음(N5-T4 · AC2 · AC3)."""

from dataclasses import replace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import BundleEvent, DocLine, Mapping
from scripts import synthetic_tobe
from tests.access_helpers import add_grant, run_in_session
from tests.sop_helpers import EDITOR, OWNER, create_bundle, get_bundle

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
OLD_NAME = synthetic_tobe.OLD_FORMAT_FILE_NAME


@pytest.fixture(autouse=True)
def setup(
    clean_bundles: None, clean_directory: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    add_grant("user", "qa.member", permission="bundle.create")
    add_grant("user", "qa.lead", permission="reference.manage")

    async def run_inline(
        data: bytes, file_format: str, limits: ExtractLimits, *, target: object = worker.run_extraction, **_: object
    ) -> worker.WorkerResult:
        return target(data, file_format, limits)  # type: ignore[operator]  # 자식 대신 같은 프로세스에서

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


def _post_template(client: TestClient, kind: str, data: bytes, name: str, headers: dict = EDITOR):  # noqa: ANN202 -- httpx 응답
    return client.post("/api/admin/templates", data={"kind": kind}, files={"file": (name, data, DOCX_TYPE)}, headers=headers)


def _add_template(client: TestClient, kind: str) -> dict:
    response = _post_template(client, kind, synthetic_tobe.TEMPLATE_BUILDERS[kind](), synthetic_tobe.TEMPLATE_FILE_NAMES[kind])
    assert response.status_code == 201, response.text
    return response.json()


def _upload(client: TestClient, bundle_id: int, data: bytes, name: str, side: str = "tobe") -> dict:
    response = client.post(
        f"/api/bundles/{bundle_id}/documents", data={"side": side}, files={"file": (name, data, DOCX_TYPE)}, headers=OWNER
    )
    assert response.status_code == 201, response.text
    return response.json()["document"]


def _list(client: TestClient, bundle_id: int) -> dict[int, dict]:
    response = client.get(f"/api/bundles/{bundle_id}/documents", headers=OWNER)
    assert response.status_code == 200, response.text
    return {document["id"]: document for document in response.json()["documents"]}


def _answer(client: TestClient, bundle_id: int, document_id: int, answer: str, revision: int | None = None):  # noqa: ANN202
    revision = revision if revision is not None else get_bundle(client, bundle_id)["revision"]
    return client.post(
        f"/api/documents/{document_id}/side-answer", json={"revision": revision, "answer": answer}, headers=OWNER
    )


# --- N5-R2 · AC5 관리 ---


def test_only_reference_managers_use_the_template_routes(client: TestClient) -> None:
    created = _add_template(client, "WI")

    forbidden = [
        client.get("/api/admin/templates", headers=OWNER),
        _post_template(client, "WI", synthetic_tobe.build_template_wi(), "SYNTHETIC_t.docx", headers=OWNER),
        client.delete(f"/api/admin/templates/{created['id']}", headers=OWNER),
    ]

    assert [response.status_code for response in forbidden] == [403] * 3


def test_templates_check_themselves_and_the_latest_of_a_kind_is_active(client: TestClient) -> None:
    sop, first_wi, general = (_add_template(client, kind) for kind in ("SOP", "WI", "general"))
    second_wi = _add_template(client, "WI")

    listed = client.get("/api/admin/templates", headers=EDITOR).json()["templates"]

    assert (sop["score"], first_wi["score"], general["score"], general["checks"]) == (100, 100, None, {})
    assert not set(synthetic_tobe.TEMPLATE_UNUSED_STYLES) & set(first_wi["styles"])  # 쓰지 않는 잡음 스타일은 빠진다
    assert len(first_wi["small_images"]) == 3  # Key Symbol 칸의 합성 아이콘 셋
    assert [(row["kind"], row["id"], row["active"]) for row in listed] == [
        ("SOP", sop["id"], True), ("WI", second_wi["id"], True), ("WI", first_wi["id"], False),
        ("general", general["id"], True),
    ]
    assert client.delete(f"/api/admin/templates/{second_wi['id']}", headers=EDITOR).status_code == 204
    after = {row["id"]: row["active"] for row in client.get("/api/admin/templates", headers=EDITOR).json()["templates"]}
    assert after[first_wi["id"]] is True  # 지우면 바로 앞 것이 다시 활성
    assert client.delete(f"/api/admin/templates/{second_wi['id']}", headers=EDITOR).status_code == 404


def test_a_template_that_fails_its_checks_is_kept_and_a_non_docx_is_refused(client: TestClient) -> None:
    odd = _post_template(client, "SOP", synthetic_tobe.build_template_wi(), "SYNTHETIC_wrong_kind.docx")
    pdf = _post_template(client, "SOP", b"%PDF-1.7 synthetic", "SYNTHETIC_scan.pdf")

    assert odd.status_code == 201 and odd.json()["score"] < 100  # 저장은 하고 어긋난 항목을 보인다
    assert [key for key, passed in odd.json()["checks"].items() if not passed]
    assert (pdf.status_code, pdf.json()["detail"]["code"]) == (422, "unsupported_file_type")


# --- 문서 점수 · 참고 값 (AC1 · AC4 · R8) ---


def test_scores_come_without_templates_and_references_follow_the_active_templates(client: TestClient) -> None:
    bundle = create_bundle(client)
    wi = _upload(client, bundle["id"], synthetic_tobe.build_tobe_wi(), synthetic_tobe.TOBE_WI_FILE_NAME)
    sop = _upload(client, bundle["id"], synthetic_tobe.build_tobe_sop(), synthetic_tobe.TOBE_SOP_FILE_NAME)

    # AC4: 템플릿이 없어도 점수는 나오고 참고 값은 비어 있다
    assert (wi["kind"], wi["kind_source"], wi["template"]["score"], wi["template"]["style_share"]) == ("WI", "guess", 100, None)
    assert (sop["kind"], sop["template"]["score"], sop["template"]["odd_icons"]) == ("SOP", 100, None)
    assert wi["ask_side"] is False and len(wi["template"]["checks"]) == 6

    _add_template(client, "WI")
    _add_template(client, "SOP")
    listed = _list(client, bundle["id"])

    # R8: 템플릿이 바뀌면 문서 화면을 열 때 참고 값만 다시 매긴다
    refreshed = listed[wi["id"]]["template"]
    assert refreshed["checks"] == wi["template"]["checks"] and refreshed["score"] == 100
    assert refreshed["style_share"] is not None and 0 < refreshed["style_share"] < 1  # 합성 표 칸은 스타일 없는 문단이 많다
    assert refreshed["odd_icons"] == 0
    assert listed[sop["id"]]["template"]["style_share"] is not None


def test_asis_documents_keep_their_name_kind_and_show_no_score(client: TestClient) -> None:
    bundle = create_bundle(client)

    asis = _upload(client, bundle["id"], synthetic_tobe.build_old_format(), OLD_NAME, side="asis")

    assert (asis["kind"], asis["template"], asis["ask_side"]) == ("SOP", None, False)


def test_a_person_fixing_the_kind_is_kept_and_the_score_follows(client: TestClient) -> None:
    bundle = create_bundle(client)
    wi = _upload(client, bundle["id"], synthetic_tobe.build_tobe_wi(), synthetic_tobe.TOBE_WI_FILE_NAME)

    revision = get_bundle(client, bundle["id"])["revision"]
    fixed = client.patch(f"/api/documents/{wi['id']}", json={"revision": revision, "kind": "SOP"}, headers=OWNER).json()["document"]

    assert (fixed["kind"], fixed["kind_source"]) == ("SOP", "human")
    assert fixed["template"]["score"] < 50 and len(fixed["template"]["checks"]) == 5
    assert fixed["ask_side"] is True  # 사람이 고친 종류로도 옛 꼴 점수면 물을 수 있다(아직 묻지 않았다)


# --- N5-T4 · AC2 · AC3 옛 꼴 물음 ---


def test_an_old_format_tobe_asks_once_and_keep_ends_it(client: TestClient) -> None:
    bundle = create_bundle(client)
    old = _upload(client, bundle["id"], synthetic_tobe.build_old_format(), OLD_NAME)
    assert (old["kind"], old["template"]["score"], old["template"]["old_format"], old["ask_side"]) == ("SOP", 20, True, True)

    kept = _answer(client, bundle["id"], old["id"], "keep")
    revision = get_bundle(client, bundle["id"])["revision"]
    again = _answer(client, bundle["id"], old["id"], "keep")

    assert kept.status_code == 200 and kept.json()["document"]["ask_side"] is False
    assert kept.json()["document"]["side"] == "tobe"
    assert again.status_code == 200 and again.json()["bundle_revision"] == revision  # 바뀐 것이 없어 revision 그대로
    assert _list(client, bundle["id"])[old["id"]]["ask_side"] is False
    assert _answer(client, bundle["id"], old["id"], "keep", revision=1).status_code == 409


def test_an_old_format_wi_scores_33_and_a_chapter_shape_miss_does_not_ask(client: TestClient) -> None:
    bundle = create_bundle(client)
    old_wi = _upload(
        client, bundle["id"], synthetic_tobe.build_old_format("WI-QA-0299", with_contents_table=True),
        "SYNTHETIC_tobe_WI-QA-0299 old.docx",
    )
    lines_only = replace(synthetic_tobe.TOBE_WI_SPEC.chapters[2], list_note_ko="", list_note_en="")
    chapters = tuple(
        replace(lines_only if n in (4, 5) else synthetic_tobe.TOBE_WI_SPEC.chapters[0], number=n, has_head_title=True)
        for n in range(1, 6)
    )
    shaped = _upload(
        client, bundle["id"], synthetic_tobe.build_wi(replace(synthetic_tobe.TOBE_WI_SPEC, chapters=chapters, doc_no="WI-QA-0205")),
        "SYNTHETIC_tobe_WI-QA-0205.docx",
    )

    assert (old_wi["kind"], old_wi["template"]["score"], old_wi["ask_side"]) == ("WI", 33, True)
    assert (shaped["template"]["score"], shaped["template"]["checks"]["chapter_tables"], shaped["ask_side"]) == (83, False, False)


def _count_rows(model: type, *where: object) -> int:
    async def _run(session: AsyncSession) -> int:
        return await session.scalar(select(func.count()).select_from(model).where(*where)) or 0

    return run_in_session(_run)


def test_move_to_asis_keeps_the_lines_and_drops_the_mappings(client: TestClient) -> None:
    bundle = create_bundle(client)
    source = _upload(client, bundle["id"], synthetic_tobe.build_old_format("SOP-QA-0105"), "SYNTHETIC_SOP-QA-0105 v1.docx", "asis")
    old = _upload(client, bundle["id"], synthetic_tobe.build_old_format(), OLD_NAME)
    target = next(item for item in _read_side(client, bundle["id"], "tobe")[0]["paragraphs"] if not item["hidden"])
    saved = client.post(
        f"/api/bundles/{bundle['id']}/mappings/save",
        json={"revision": get_bundle(client, bundle["id"])["revision"], "ops": [
            {"op": "set", "sources": [{"kind": "document", "id": source["id"]}], "targets": [{"kind": "paragraph", "id": target["id"]}]},
        ]},
        headers=OWNER,
    )
    assert saved.status_code == 200, saved.text
    lines_before = _count_rows(DocLine, DocLine.document_id == old["id"])

    moved = _answer(client, bundle["id"], old["id"], "move")

    assert moved.status_code == 200, moved.text
    document = moved.json()["document"]
    assert (document["side"], document["ask_side"], document["template"]) == ("asis", False, None)
    assert document["counts"]["lines"] > 0 and document["counts"]["paragraphs"] > 0
    assert _count_rows(DocLine, DocLine.document_id == old["id"]) == lines_before  # 두 쪽 같은 표라 줄 · 문단은 다시 짓지 않고 그대로다
    assert _count_rows(Mapping, Mapping.bundle_id == bundle["id"]) == 0  # 그 문서의 문단으로 간 매핑은 함께 지운다
    assert old["id"] in {item["id"] for item in _read_side(client, bundle["id"], "asis")}
    events = run_in_session(lambda session: _last_event(session, bundle["id"]))
    # 보낸 곳이 사라진 As-is 대상은 문서 지우기와 같은 꼴로 싣는다(Target removed, D25)
    assert events == ("document.side_answer", {
        "document_id": old["id"], "answer": "move", "mappings": 1, "edits": 0, "schema": 3, "removed_sources": [["document", source["id"]]],
        "document_name": old["doc_no"] or old["title"] or OLD_NAME,
    })

    # 업로드 때 As-is로 올린 같은 파일과 같은 줄 · 문단이다(같은 함수)
    other = create_bundle(client, "SYNTHETIC other")
    direct = _upload(client, other["id"], synthetic_tobe.build_old_format(), OLD_NAME, "asis")
    assert direct["counts"] == document["counts"]
    assert _paragraph_labels(client, other["id"]) == _paragraph_labels(client, bundle["id"], old["id"])


async def _last_event(session: AsyncSession, bundle_id: int) -> tuple[str, dict]:
    event = await session.scalar(
        select(BundleEvent).where(BundleEvent.bundle_id == bundle_id).order_by(BundleEvent.id.desc()).limit(1)
    )
    assert event is not None
    return event.kind, event.payload


def _read_side(client: TestClient, bundle_id: int, side: str) -> list[dict]:
    response = client.get(f"/api/bundles/{bundle_id}/paragraphs", params={"side": side}, headers=OWNER)
    assert response.status_code == 200, response.text
    return response.json()["documents"]


def _paragraph_labels(client: TestClient, bundle_id: int, document_id: int | None = None) -> list[str]:
    documents = _read_side(client, bundle_id, "asis")
    document = next(item for item in documents if document_id is None or item["id"] == document_id)
    return [paragraph["label"] for paragraph in document["paragraphs"]]


def test_moving_is_refused_for_asis_and_for_a_file_already_on_the_asis_side(client: TestClient) -> None:
    bundle = create_bundle(client)
    asis = _upload(client, bundle["id"], synthetic_tobe.build_old_format(), OLD_NAME, "asis")
    tobe = _upload(client, bundle["id"], synthetic_tobe.build_old_format(), OLD_NAME)

    refused = _answer(client, bundle["id"], asis["id"], "move")
    duplicate = _answer(client, bundle["id"], tobe["id"], "move")

    assert (refused.status_code, refused.json()["detail"]["code"]) == (409, "document_not_tobe")
    assert (duplicate.status_code, duplicate.json()["detail"]["code"]) == (409, "duplicate_document")
    assert _list(client, bundle["id"])[tobe["id"]]["side"] == "tobe"


def test_excel_writes_the_score_and_flags_an_old_format_kept_as_tobe(client: TestClient) -> None:
    # N11-R4 · R7: Documents 시트의 Template score와 경고 말, 남은 일 "옛 꼴인데 To-be로 둔 문서"
    bundle = create_bundle(client)
    _upload(client, bundle["id"], synthetic_tobe.build_tobe_wi(), synthetic_tobe.TOBE_WI_FILE_NAME)
    old = _upload(client, bundle["id"], synthetic_tobe.build_old_format(), OLD_NAME)
    _answer(client, bundle["id"], old["id"], "keep")

    preview = client.get(f"/api/bundles/{bundle['id']}/export/preview", headers=OWNER).json()

    items = {item["key"]: item for item in preview["unresolved"]}
    assert (items["oldFormatTobe"]["count"], items["oldFormatTobe"]["notice"]) == (1, False)
    sheet = next(sheet for sheet in preview["sheets"] if sheet["name"] == "Documents")
    rows = {row["cells"][1]: row["cells"] for row in sheet["rows"]}
    assert [rows["WI-QA-0201"][5], rows["SOP-QA-0104"][5]] == ["100", "20"]
    assert rows["SOP-QA-0104"][6].endswith("Old format kept as To-be")


def test_refreshed_references_equal_the_ones_an_upload_computes(client: TestClient) -> None:
    # R8: 다시 매긴 참고 값(저장한 재료로)은 템플릿이 있을 때 올린 같은 문서의 값(사실로)과 같다
    bundle = create_bundle(client)
    before = _upload(client, bundle["id"], synthetic_tobe.build_tobe_wi(), synthetic_tobe.TOBE_WI_FILE_NAME)
    _add_template(client, "WI")
    _add_template(client, "SOP")
    refreshed = _list(client, bundle["id"])[before["id"]]["template"]

    other = create_bundle(client, "SYNTHETIC other")
    fresh = _upload(client, other["id"], synthetic_tobe.build_tobe_wi(), synthetic_tobe.TOBE_WI_FILE_NAME)["template"]

    assert refreshed == fresh
    assert refreshed["style_share"] is not None


def test_a_refresh_does_not_overwrite_a_rescore_committed_meanwhile(client: TestClient) -> None:
    # GET이 옛 점수(WI)를 든 채 다시 매기는 사이 사람이 종류를 SOP로 고쳐 커밋했다 — 다시 매기기는 지금 행을 다시 읽어 참고 값 칸만 바꾼다
    from app.sop.models import Document
    from app.sop.templates import refresh_template_refs

    bundle = create_bundle(client)
    wi = _upload(client, bundle["id"], synthetic_tobe.build_tobe_wi(), synthetic_tobe.TOBE_WI_FILE_NAME)

    async def _load_stale(session: AsyncSession) -> Document:
        document = await session.scalar(select(Document).where(Document.id == wi["id"]))
        assert document is not None
        session.expunge(document)  # GET이 읽어 들고 있는 옛 값(WI 100, 템플릿 없음)
        return document

    stale = run_in_session(_load_stale)
    revision = get_bundle(client, bundle["id"])["revision"]
    assert client.patch(f"/api/documents/{wi['id']}", json={"revision": revision, "kind": "SOP"}, headers=OWNER).status_code == 200
    _add_template(client, "WI")

    async def _refresh(session: AsyncSession) -> tuple[bool, dict]:
        changed = await refresh_template_refs(session, [stale])
        await session.commit()
        return changed, await session.scalar(select(Document.template_score).where(Document.id == wi["id"]))

    changed, stored = run_in_session(_refresh)

    assert changed and stale.template_score == stored
    assert len(stored["checks"]) == 5 and stored["score"] < 50  # 사람이 고친 SOP 점수가 남는다(옛 WI 100이 아니다)
    assert stored["style_share"] is not None and stored["basis"] != []


def test_moving_rereads_a_guessed_kind_from_the_file_name(client: TestClient) -> None:
    bundle = create_bundle(client)
    guessed = _upload(client, bundle["id"], synthetic_tobe.build_old_format("SOP-QA-0106"), "SYNTHETIC notes old.docx")
    assert guessed["kind"] == "SOP"  # To-be는 점수로 SOP

    moved = _answer(client, bundle["id"], guessed["id"], "move").json()["document"]

    assert (moved["side"], moved["kind"], moved["kind_source"]) == ("asis", "other", "guess")  # As-is는 파일 이름으로


def test_a_template_over_the_size_limit_is_refused(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.settings.settings.sop_max_file_mb", 0)

    refused = _post_template(client, "WI", synthetic_tobe.build_template_wi(), "SYNTHETIC_template_WI.docx")

    assert (refused.status_code, refused.json()["detail"]["code"]) == (422, "too_large")
    assert client.get("/api/admin/templates", headers=EDITOR).json()["templates"] == []
