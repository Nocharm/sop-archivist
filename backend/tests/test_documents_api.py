"""문서 API — 업로드(권한 · 거절 행 · 겹침, N2-T4 · AC3), 변경 추적 경고(AC1), 그림 행과 내려받기(AC4 · N2-R6), 다른 언어만(AC5),
정보 고치기, 지우기 영향 수와 CASCADE(N2-T5 · AC6)."""

import hashlib
from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.db import SessionLocal
from app.models import Employee
from app.sop.documents import build_content_disposition
from app.sop.models import (
    Block, BundleEvent, BundleMember, DocImage, DocLine, DocParagraph, DocTable, Document, DocumentFile, Extraction,
)
from tests.access_helpers import add_grant, run_in_session
from tests.docx_factory import (
    TINY_PNG,
    build_docx,
    deleted,
    format_changed,
    inserted,
    make_drawing_run,
    move_range,
    moved_paragraph,
    p,
    run,
    tbl,
    tracked_paragraph,
)
from tests.sop_helpers import ADMIN, EDITOR, OUTSIDER, OWNER, add_member, create_bundle, get_bundle

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
ICON, WIDE, TALL = 288_000, 1_800_000, 1_080_000  # 0.8cm · 5cm · 3cm (EMU)
KO_DOCX = build_docx(p("1. 목적") + p("저울로 시료의 무게를 잰다.") + p("2. 범위") + p("이 절차는 시험실에 적용한다."))
EN_DOCX = build_docx(p("1. Purpose") + p("Weigh the sample on Instrument X.") + p("2. Scope") + p("This applies to Plant A."))


@pytest.fixture(autouse=True)
def permissions(
    clean_bundles: None, clean_directory: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    """권한 판정을 켜고 dev.admin만 sysadmin으로 둔다 — qa.member에게 묶음 만들기를 준다."""
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    add_grant("user", "qa.member", permission="bundle.create")


@pytest.fixture
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    """추출을 자식 프로세스 없이 이 프로세스에서 돌린다(보조 변환 없음) — 시험마다 자식 둘을 띄우는 몇 초를 아낀다.
    자식 프로세스를 거치는 길은 변경 추적 시험 하나가 끝까지 본다."""

    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


def _upload(
    client: TestClient, bundle_id: int, data: bytes, name: str = "SYNTHETIC_SOP-QA-0101 Balance v2.0.docx",
    side: str = "asis", headers: dict[str, str] = OWNER,
) -> dict:
    response = client.post(
        f"/api/bundles/{bundle_id}/documents", data={"side": side}, files={"file": (name, data, DOCX_TYPE)},
        headers=headers,
    )
    assert response.status_code == 201, response.text
    return response.json()


def _count(model: type, where: Callable[[type], object] | None = None) -> int:
    async def _load(session: AsyncSession) -> int:
        query = select(func.count()).select_from(model)
        return await session.scalar(query.where(where(model)) if where is not None else query) or 0

    return run_in_session(_load)


def _events(bundle_id: int) -> list[tuple[str, dict]]:
    async def _load(session: AsyncSession) -> list[tuple[str, dict]]:
        rows = await session.scalars(select(BundleEvent).where(BundleEvent.bundle_id == bundle_id).order_by(BundleEvent.id))
        return [(row.kind, row.payload) for row in rows if row.kind.startswith("document.")]

    return run_in_session(_load)


# --- 업로드 (N2-T4 · N2-R1 · N2-R4 · N2-R7) ---


@pytest.mark.usefixtures("inline_extract")
def test_upload_reads_the_document_and_fills_its_info(client: TestClient) -> None:
    bundle = create_bundle(client)

    out = _upload(client, bundle["id"], KO_DOCX)

    document = out["document"]
    assert (document["side"], document["kind"], document["doc_no"], document["version"], document["title"]) == (
        "asis", "SOP", "SOP-QA-0101", "2.0", "SYNTHETIC Balance",
    )
    assert (document["status"], document["reject_code"], document["warnings"], document["lang_layout"]) == (
        "ready", None, [], "ko_only",
    )
    # 파서(한 문단 모델)가 counts를 채운다 — "1. 목적" · "2. 범위"는 제목 꼴 한 마디 번호라 문단을 하나씩 연다
    # axis는 N07이 채운다 — 값 목록이 비어 있으면 아무것도 고르지 않은 줄이다
    empty_axis = {"plants": [], "instruments": [], "source": None, "raw": None, "needs_review": False}
    assert (document["template"], document["axis"], document["counts"]) == (None, empty_axis, {"lines": 4, "paragraphs": 2})
    assert document["file_name"] == "SYNTHETIC_SOP-QA-0101 Balance v2.0.docx" and document["uploaded_by"] == "qa.member"
    assert out["bundle_revision"] == bundle["revision"] + 1 == get_bundle(client, bundle["id"])["revision"]
    listed = client.get(f"/api/bundles/{bundle['id']}/documents", headers=OWNER).json()
    assert [row["id"] for row in listed["documents"]] == [document["id"]]
    assert listed["bundle_revision"] == out["bundle_revision"]
    assert listed["max_file_bytes"] == 25 * 1024 * 1024  # Settings SOP_MAX_FILE_MB 기본값
    assert (get_bundle(client, bundle["id"])["n_asis_docs"], get_bundle(client, bundle["id"])["n_tobe_docs"]) == (1, 0)
    assert _events(bundle["id"]) == [("document.upload", {"document_id": document["id"], "side": "asis", "status": "ready"})]


@pytest.mark.usefixtures("inline_extract")
@pytest.mark.parametrize(
    ("name", "side", "kind"),
    [
        ("SYNTHETIC_WI-QA-0201 Tare.docx", "tobe", "WI"),
        # As-is는 파일 이름의 SOP-를 읽는다 — To-be는 템플릿 점수로 짐작해 구조 없는 이 문서는 other다(N5-R5, test_template_rules)
        ("SYNTHETIC_SOP-QA-0101.docx", "asis", "SOP"),
        ("SYNTHETIC notes.docx", "tobe", "other"),
    ],
)
def test_kind_starts_from_the_file_name(client: TestClient, name: str, side: str, kind: str) -> None:
    bundle = create_bundle(client)

    assert _upload(client, bundle["id"], KO_DOCX, name, side=side)["document"]["kind"] == kind


@pytest.mark.usefixtures("inline_extract")
def test_editor_uploads_and_outsider_gets_404(client: TestClient) -> None:
    bundle = create_bundle(client)
    add_member(client, bundle["id"], "qa.lead", "editor")
    files = {"file": ("SYNTHETIC_a.docx", KO_DOCX, DOCX_TYPE)}

    by_editor = client.post(f"/api/bundles/{bundle['id']}/documents", data={"side": "tobe"}, files=files, headers=EDITOR)
    by_outsider = client.post(f"/api/bundles/{bundle['id']}/documents", data={"side": "asis"}, files=files, headers=OUTSIDER)
    by_admin = client.post(f"/api/bundles/{bundle['id']}/documents", data={"side": "asis"}, files=files, headers=ADMIN)

    assert by_editor.status_code == 201
    assert (by_outsider.status_code, by_outsider.json()["detail"]["code"]) == (404, "bundle_not_found")
    # bundle.admin은 읽고 지울 수 있지만 묶음 안의 일은 구성원만 한다
    assert (by_admin.status_code, by_admin.json()["detail"]["code"]) == (404, "bundle_not_found")
    assert client.get(f"/api/bundles/{bundle['id']}/documents", headers=OUTSIDER).status_code == 404
    assert client.get(f"/api/bundles/{bundle['id']}/documents", headers=ADMIN).status_code == 200


@pytest.mark.usefixtures("inline_extract")
@pytest.mark.parametrize(
    ("name", "data", "code"),
    [
        ("SYNTHETIC_scan.pdf", b"%PDF-1.7 synthetic", "unsupported_file_type"),
        ("SYNTHETIC_notes.txt", b"plain", "unsupported_file_type"),
        ("SYNTHETIC_broken.docx", b"not a zip", "not_a_zip_or_encrypted"),
        ("SYNTHETIC_empty.docx", build_docx(""), "empty_document"),
    ],
    ids=["pdf", "txt", "not-zip", "empty"],
)
def test_refused_file_stays_as_a_rejected_row(client: TestClient, name: str, data: bytes, code: str) -> None:
    bundle = create_bundle(client)

    out = _upload(client, bundle["id"], data, name)

    assert (out["document"]["status"], out["document"]["reject_code"], out["document"]["lang_layout"]) == (
        "rejected", code, None,
    )
    assert [row["status"] for row in client.get(f"/api/bundles/{bundle['id']}/documents", headers=OWNER).json()["documents"]] == [
        "rejected"
    ]
    assert get_bundle(client, bundle["id"])["n_asis_docs"] == 0  # 읽힌 문서만 센다
    assert _count(DocumentFile) == 0 and _count(Extraction) == 0  # 원본 · 추출은 ready만


@pytest.mark.usefixtures("inline_extract")
def test_too_large_file_is_rejected_without_parsing(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    bundle = create_bundle(client)
    monkeypatch.setattr("app.settings.settings.sop_max_file_mb", 0)

    out = _upload(client, bundle["id"], KO_DOCX)

    assert (out["document"]["status"], out["document"]["reject_code"]) == ("rejected", "too_large")


@pytest.mark.usefixtures("inline_extract")
def test_same_file_on_the_same_side_is_refused_but_the_other_side_takes_it(client: TestClient) -> None:
    bundle = create_bundle(client)
    first = _upload(client, bundle["id"], KO_DOCX)

    again = client.post(
        f"/api/bundles/{bundle['id']}/documents", data={"side": "asis"},
        files={"file": ("SYNTHETIC_renamed.docx", KO_DOCX, DOCX_TYPE)}, headers=OWNER,
    )
    other_side = _upload(client, bundle["id"], KO_DOCX, side="tobe")

    assert again.status_code == 409
    assert again.json()["detail"] == {"code": "duplicate_document", "document_id": first["document"]["id"]}
    assert other_side["document"]["status"] == "ready"
    assert get_bundle(client, bundle["id"])["revision"] == other_side["bundle_revision"]  # 거절된 요청은 revision을 올리지 않는다


@pytest.mark.usefixtures("inline_extract")
def test_a_rejected_pdf_is_also_refused_the_second_time(client: TestClient) -> None:
    bundle = create_bundle(client)
    _upload(client, bundle["id"], b"%PDF-1.7 synthetic", "SYNTHETIC_scan.pdf")

    again = client.post(
        f"/api/bundles/{bundle['id']}/documents", data={"side": "asis"},
        files={"file": ("SYNTHETIC_scan.pdf", b"%PDF-1.7 synthetic", "application/pdf")}, headers=OWNER,
    )

    assert (again.status_code, again.json()["detail"]["code"]) == (409, "duplicate_document")


@pytest.mark.usefixtures("inline_extract")
@pytest.mark.parametrize(
    ("side", "name", "status"),
    [("old", "SYNTHETIC_a.docx", 422), ("asis", "x" * 251 + ".docx", 422)],
    ids=["unknown-side", "long-name"],
)
def test_bad_upload_input_is_422(client: TestClient, side: str, name: str, status: int) -> None:
    bundle = create_bundle(client)

    response = client.post(
        f"/api/bundles/{bundle['id']}/documents", data={"side": side}, files={"file": (name, KO_DOCX, DOCX_TYPE)},
        headers=OWNER,
    )

    assert response.status_code == status


async def _remove_editor(session: AsyncSession, bundle_id: int) -> None:
    member = await session.get(BundleMember, (bundle_id, "qa.lead"))
    assert member is not None
    await session.delete(member)


async def _deactivate_editor(session: AsyncSession, bundle_id: int) -> None:
    employee = await session.get(Employee, "qa.lead")
    assert employee is not None
    employee.active = False


@pytest.mark.parametrize(
    ("change", "status", "code"),
    [(_remove_editor, 404, "bundle_not_found"), (_deactivate_editor, 403, "inactive_account")],
    ids=["removed", "deactivated"],
)
def test_access_lost_during_the_parse_stores_nothing(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, change: Callable, status: int, code: str
) -> None:
    # 파싱하는 동안 DB 연결을 놓는다 — 그사이 구성원에서 빠지거나 퇴직하면 쓰기 직전 다시 본 판정이 막는다
    bundle = create_bundle(client)
    add_member(client, bundle["id"], "qa.lead", "editor")
    revision = get_bundle(client, bundle["id"])["revision"]

    async def parse_while_access_changes(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        async with SessionLocal() as session:
            await change(session, bundle["id"])
            await session.commit()
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", parse_while_access_changes)

    response = client.post(
        f"/api/bundles/{bundle['id']}/documents", data={"side": "asis"},
        files={"file": ("SYNTHETIC_a.docx", KO_DOCX, DOCX_TYPE)}, headers=EDITOR,
    )

    assert (response.status_code, response.json()["detail"]["code"]) == (status, code)
    assert _count(Document) == 0 and _count(DocumentFile) == 0 and _count(Extraction) == 0
    assert get_bundle(client, bundle["id"])["revision"] == revision
    assert _events(bundle["id"]) == []


# --- 변경 추적 (N2-AC1, 자식 프로세스를 끝까지 거친다) ---


def test_tracked_changes_upload_is_ready_with_the_counts(client: TestClient) -> None:
    body = (
        tracked_paragraph(run("Weigh the sample") + inserted(" carefully"))
        + tracked_paragraph(run("Record the value") + deleted(" twice"))
        + tracked_paragraph(deleted("Removed line"), mark_kind="del")
        + tracked_paragraph(run("Keep") + deleted(" gone"))
        + move_range("moveFrom", "move1", moved_paragraph("moveFrom", "Moved line"))
        + p("Closing note")
        + move_range("moveTo", "move1", moved_paragraph("moveTo", "Moved line"))
        + tracked_paragraph(inserted("Inserted paragraph"), mark_kind="ins")
        + tracked_paragraph(format_changed("Bold now"))
    )
    bundle = create_bundle(client, output_lang="en")

    document = _upload(client, bundle["id"], build_docx(body), "SYNTHETIC_SOP-QA-0102 Tracked.docx")["document"]

    assert document["status"] == "ready"
    assert document["warnings"] == [
        {
            "kind": "tracked_changes_accepted",
            "detail": {"insertions": 2, "deletions": 3, "moves": 1, "format_changes": 1, "total": 7},
        }
    ]

    async def _texts(session: AsyncSession) -> list[str]:
        return list(await session.scalars(select(Block.text).order_by(Block.seq)))

    texts = run_in_session(_texts)
    assert "Weigh the sample carefully" in texts and "Inserted paragraph" in texts and texts.count("Moved line") == 1
    assert not any(word in text for text in texts for word in ("twice", "Removed", "gone"))


# --- 그림 (N2-AC4 · N2-R5 · N2-R6) ---


def _picture_docx() -> bytes:
    body = (
        f"<w:p>{run('Icon ')}{make_drawing_run('icon.png', cx=ICON, cy=ICON)}</w:p>"
        f"<w:p>{make_drawing_run('chart.png', cx=WIDE, cy=TALL, anchor=True)}</w:p>"
        + tbl([["Step", "Do it"]])
    )
    return build_docx(body, media={"icon.png": TINY_PNG, "chart.png": TINY_PNG + b"\0"})


@pytest.mark.usefixtures("inline_extract")
def test_each_picture_gets_a_row_with_its_size_in_emu(client: TestClient) -> None:
    bundle = create_bundle(client)

    document = _upload(client, bundle["id"], _picture_docx())["document"]

    async def _rows(session: AsyncSession) -> list[tuple[str, int | None, int | None, str, str]]:
        rows = await session.scalars(select(DocImage).where(DocImage.document_id == document["id"]).order_by(DocImage.block_seq))
        return [(row.image_part, row.cx, row.cy, row.md5, row.content_type) for row in rows]

    assert run_in_session(_rows) == [
        ("word/media/icon.png", ICON, ICON, hashlib.md5(TINY_PNG, usedforsecurity=False).hexdigest(), "image/png"),
        ("word/media/chart.png", WIDE, TALL, hashlib.md5(TINY_PNG + b"\0", usedforsecurity=False).hexdigest(), "image/png"),
    ]


@pytest.mark.usefixtures("inline_extract")
def test_picture_download_serves_the_bytes_to_members_only(client: TestClient) -> None:
    bundle = create_bundle(client)
    document = _upload(client, bundle["id"], _picture_docx())["document"]
    md5 = hashlib.md5(TINY_PNG, usedforsecurity=False).hexdigest()
    path = f"/api/documents/{document['id']}/images/{md5}"

    served = client.get(path, headers=OWNER)
    cached = client.get(path, headers={**OWNER, "If-None-Match": f'"{md5}"'})

    assert (served.status_code, served.content, served.headers["content-type"]) == (200, TINY_PNG, "image/png")
    assert served.headers["etag"] == f'"{md5}"' and served.headers["cache-control"].startswith("private")
    assert cached.status_code == 304
    assert client.get(path, headers=OUTSIDER).json()["detail"]["code"] == "document_not_found"
    assert client.get(path, headers=ADMIN).status_code == 404  # 그림은 구성원만
    assert client.get(f"/api/documents/{document['id']}/images/{'0' * 32}", headers=OWNER).json()["detail"]["code"] == (
        "image_not_found"
    )
    assert client.get(f"/api/documents/{document['id']}/images/not-an-md5", headers=OWNER).status_code == 422


# --- 원본 파일 (A4 원본 보기) ---


@pytest.mark.usefixtures("inline_extract")
def test_original_file_serves_the_uploaded_bytes_to_members_only(client: TestClient) -> None:
    bundle = create_bundle(client)
    add_member(client, bundle["id"], "qa.lead", "editor")
    name = "SYNTHETIC_SOP-QA-0101 저울 v2.0.docx"
    document = _upload(client, bundle["id"], KO_DOCX, name)["document"]
    path = f"/api/documents/{document['id']}/file"

    served = client.get(path, headers=OWNER)

    assert (served.status_code, served.content, served.headers["content-type"]) == (200, KO_DOCX, DOCX_TYPE)
    # 원문 파일이라 브라우저 · 중간 캐시에 남기지 않는다
    assert served.headers["cache-control"] == "no-store" and served.headers["x-content-type-options"] == "nosniff"
    assert "filename*=UTF-8''SYNTHETIC_SOP-QA-0101%20%EC%A0%80%EC%9A%B8%20v2.0.docx" in served.headers["content-disposition"]
    assert client.get(path, headers=EDITOR).content == KO_DOCX
    # 구성원이 아니면 있는 문서도 없는 문서와 같은 404 — 묶음을 고치지 않는 관리자(bundle.admin)에게도 열지 않는다
    missing = client.get("/api/documents/999999/file", headers=OWNER)
    assert (missing.status_code, missing.json()["detail"]["code"]) == (404, "document_not_found")
    for headers in (OUTSIDER, ADMIN):
        refused = client.get(path, headers=headers)
        assert (refused.status_code, refused.json()) == (404, missing.json())


def test_content_disposition_never_carries_a_quote_or_a_line_break() -> None:
    # 올린 파일 이름이 머리 줄을 끊거나 따옴표를 닫지 못하게 — ASCII 이름은 _로, UTF-8 이름은 퍼센트 인코딩으로
    header = build_content_disposition('SYNTHETIC "quoted"\r\nX-Injected: 1\\저울.docx')

    assert header == (
        'attachment; filename="SYNTHETIC _quoted___X-Injected: 1___.docx"; '
        "filename*=UTF-8''SYNTHETIC%20%22quoted%22%0D%0AX-Injected%3A%201%5C%EC%A0%80%EC%9A%B8.docx"
    )
    assert "\r" not in header and "\n" not in header and header.count('"') == 2


def test_original_file_of_a_rejected_document_is_not_found(client: TestClient) -> None:
    bundle = create_bundle(client)
    document = _upload(client, bundle["id"], b"%PDF-1.7 synthetic", "SYNTHETIC_scan.pdf")["document"]

    refused = client.get(f"/api/documents/{document['id']}/file", headers=OWNER)

    assert document["status"] == "rejected"  # 받지 않은 파일은 바이트를 남기지 않는다
    assert (refused.status_code, refused.json()["detail"]["code"]) == (404, "file_not_found")


# --- 다른 언어만 (N2-AC5 · N2-R8) ---


@pytest.mark.usefixtures("inline_extract")
@pytest.mark.parametrize(
    ("output_lang", "data", "warned"),
    [("ko", EN_DOCX, {"output_lang": "ko", "shown_lang": "en"}), ("en", EN_DOCX, None), ("en", KO_DOCX, {"output_lang": "en", "shown_lang": "ko"})],
    ids=["en-only-in-ko", "en-only-in-en", "ko-only-in-en"],
)
def test_a_document_without_output_language_lines_is_warned(
    client: TestClient, output_lang: str, data: bytes, warned: dict | None
) -> None:
    bundle = create_bundle(client, output_lang=output_lang)

    document = _upload(client, bundle["id"], data)["document"]

    language = [warning["detail"] for warning in document["warnings"] if warning["kind"] == "no_output_language_lines"]
    assert language == ([warned] if warned else [])


# --- 정보 고치기 (N2-R4) ---


@pytest.mark.usefixtures("inline_extract")
def test_patch_changes_the_info_and_bumps_the_revision(client: TestClient) -> None:
    bundle = create_bundle(client)
    uploaded = _upload(client, bundle["id"], KO_DOCX, "SYNTHETIC notes.docx")
    document_id = uploaded["document"]["id"]

    response = client.patch(
        f"/api/documents/{document_id}",
        json={"revision": uploaded["bundle_revision"], "doc_no": " SOP-QA-0109 ", "version": "3.1", "title": "Balance", "kind": "SOP"},
        headers=OWNER,
    )

    assert response.status_code == 200, response.text
    out = response.json()
    assert {key: out["document"][key] for key in ("doc_no", "version", "title", "kind")} == {
        "doc_no": "SOP-QA-0109", "version": "3.1", "title": "Balance", "kind": "SOP",
    }
    assert out["bundle_revision"] == uploaded["bundle_revision"] + 1
    assert _events(bundle["id"])[-1] == (
        "document.update", {"document_id": document_id, "fields": ["doc_no", "version", "title", "kind"]},
    )


@pytest.mark.usefixtures("inline_extract")
@pytest.mark.parametrize(
    ("body", "status", "code"),
    [
        ({"revision": 1, "title": "Stale"}, 409, "revision_conflict"),
        ({"revision": 99, "kind": "wi"}, 422, None),
        ({"revision": 99}, 422, None),
        ({"revision": 99, "side": "tobe"}, 422, None),
        ({"revision": 99, "doc_no": "x" * 101}, 422, None),
    ],
    ids=["stale", "bad-kind", "nothing", "side", "long-number"],
)
def test_patch_refusals(client: TestClient, body: dict, status: int, code: str | None) -> None:
    bundle = create_bundle(client)
    document_id = _upload(client, bundle["id"], KO_DOCX)["document"]["id"]

    response = client.patch(f"/api/documents/{document_id}", json=body, headers=OWNER)

    assert response.status_code == status
    if code is not None:
        assert response.json()["detail"]["code"] == code


@pytest.mark.usefixtures("inline_extract")
def test_patch_is_for_members_who_write(client: TestClient) -> None:
    bundle = create_bundle(client)
    uploaded = _upload(client, bundle["id"], KO_DOCX)
    path = f"/api/documents/{uploaded['document']['id']}"
    body = {"revision": uploaded["bundle_revision"], "title": "x"}

    assert client.patch(path, json=body, headers=OUTSIDER).json()["detail"]["code"] == "document_not_found"
    assert client.patch(path, json=body, headers=ADMIN).status_code == 404
    assert client.patch("/api/documents/999999", json=body, headers=OWNER).json()["detail"]["code"] == "document_not_found"


# --- 지우기 (N2-T5 · N2-R10 · N2-AC6) ---


@pytest.mark.usefixtures("inline_extract")
def test_delete_reports_the_impact_and_cascades(client: TestClient) -> None:
    bundle = create_bundle(client)
    uploaded = _upload(client, bundle["id"], _picture_docx())
    document_id = uploaded["document"]["id"]
    assert min(_count(Block), _count(DocTable), _count(DocImage), _count(Extraction), _count(DocumentFile)) > 0

    impact = client.get(f"/api/documents/{document_id}/impact", headers=OWNER)
    stale = client.delete(f"/api/documents/{document_id}?revision=1", headers=OWNER)
    deleted_out = client.delete(f"/api/documents/{document_id}?revision={uploaded['bundle_revision']}", headers=OWNER)

    # 매핑 · 구조 조작이 없는 문서 — 매핑 지우기는 test_mappings_api, 조작 기록은 test_paragraph_store가 본다
    assert impact.json() == {"mappings": 0, "edits": 0}
    assert (stale.status_code, stale.json()["detail"]["code"]) == (409, "revision_conflict")
    assert deleted_out.status_code == 200 and deleted_out.json() == {"bundle_revision": uploaded["bundle_revision"] + 1}
    assert [_count(model) for model in (Block, DocTable, DocImage, Extraction, DocumentFile, DocLine, DocParagraph)] == [0] * 7
    assert client.get(f"/api/bundles/{bundle['id']}/documents", headers=OWNER).json()["documents"] == []
    # schema 3 — 0016 뒤의 기록(문단 id)만 Target removed · 되돌리기가 읽는다(mappings.MAPPING_EVENT_SCHEMA)
    assert _events(bundle["id"])[-1] == (
        "document.delete", {"document_id": document_id, "side": "asis", "mappings": 0, "schema": 3},
    )
    # 지운 뒤에는 같은 파일을 다시 올릴 수 있다(바꿔 올리는 길은 지우고 다시 올리기다)
    assert _upload(client, bundle["id"], _picture_docx())["document"]["status"] == "ready"


@pytest.mark.usefixtures("inline_extract")
def test_editor_deletes_and_outsider_cannot(client: TestClient) -> None:
    bundle = create_bundle(client)
    add_member(client, bundle["id"], "qa.lead", "editor")
    document_id = _upload(client, bundle["id"], KO_DOCX)["document"]["id"]
    revision = get_bundle(client, bundle["id"])["revision"]

    refused = client.delete(f"/api/documents/{document_id}?revision={revision}", headers=OUTSIDER)
    by_editor = client.delete(f"/api/documents/{document_id}?revision={revision}", headers=EDITOR)

    assert (refused.status_code, refused.json()["detail"]["code"]) == (404, "document_not_found")
    assert by_editor.status_code == 200
