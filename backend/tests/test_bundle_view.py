"""`bundle.view`(구성원이 아니어도 모든 묶음을 읽기만, 사용자 결정 2026-12-14) — 읽기(GET)와 찾기는 열고, 쓰기 · 추천은 닫는다.

권한 판정을 켠 채 본다 — 끄면 dev 모드는 모두가 전권(`bundle.view` 포함)이라 "구성원이 아니면 404"가 보이지 않는다.
"""

import pytest
from fastapi.testclient import TestClient

from app.sop.membership import can_read_bundle
from tests.access_helpers import add_grant
from tests.docx_factory import build_docx, p
from tests.sop_helpers import OWNER, create_bundle, get_bundle

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
VIEWER = {"X-Dev-User": "prod.member"}  # bundle.view만
MANAGER = {"X-Dev-User": "ops.member"}  # bundle.admin만 — 개요 · 문서 목록 · 지우기는 되지만 내용은 읽지 않는다
STRANGER = {"X-Dev-User": "qa.lead"}  # 권한도 구성원 자리도 없다


@pytest.fixture(autouse=True)
def _grants(clean_bundles: None, clean_directory: None, enforce: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "")
    add_grant("user", "qa.member", permission="bundle.create")
    add_grant("user", "prod.member", permission="bundle.view")
    add_grant("user", "ops.member", permission="bundle.admin")


def _make_bundle(client: TestClient) -> tuple[int, int]:
    """As-is 문서 하나가 든 묶음 — (묶음 id, 문서 id)."""
    bundle_id = create_bundle(client)["id"]
    data = build_docx(p("1. 목적") + p("저울로 시료의 무게를 잰다."))
    uploaded = client.post(
        f"/api/bundles/{bundle_id}/documents", data={"side": "asis"},
        files={"file": ("SYNTHETIC_SOP-QA-0101 view.docx", data, DOCX_TYPE)}, headers=OWNER,
    )
    assert uploaded.status_code == 201, uploaded.text
    return bundle_id, uploaded.json()["document"]["id"]


def _read_paths(bundle_id: int, document_id: int) -> list[str]:
    """화면이 읽는 길 — Documents(목록 · 원본) · Assign(두 쪽 문단 · 매핑 · 아이콘 · 찾기 상태 · 문단 시트) · Export(미리보기 · Excel)."""
    base = f"/api/bundles/{bundle_id}"
    return [
        base, f"{base}/members", f"{base}/documents", f"/api/documents/{document_id}/file", f"/api/documents/{document_id}/drawings",
        f"{base}/paragraphs?side=asis", f"{base}/paragraphs?side=tobe", f"{base}/mappings", f"{base}/icons", f"{base}/meaning",
        f"{base}/justifications", f"{base}/paragraph-sheet?side=asis&document_id={document_id}", f"{base}/paragraph-excel?side=asis",
        f"{base}/export/preview", f"{base}/export.xlsx",
    ]


def test_viewer_lists_and_reads_every_bundle_without_being_a_member(client: TestClient) -> None:
    bundle_id, document_id = _make_bundle(client)

    listed = [row["id"] for row in client.get("/api/bundles", headers=VIEWER).json()]
    opened = get_bundle(client, bundle_id, VIEWER)

    assert listed == [bundle_id]
    assert (opened["my_role"], opened["can_read"], opened["can_manage_members"], opened["can_delete"]) == (None, True, False, False)
    for path in _read_paths(bundle_id, document_id):
        assert client.get(path, headers=VIEWER).status_code == 200, path
    found = client.post(f"/api/bundles/{bundle_id}/meaning-search", json={"text": "무게", "side": "asis"}, headers=VIEWER)
    assert found.status_code != 404, found.text  # 찾기는 읽기다(임베딩이 꺼져 있으면 상태만 온다)


def test_viewer_writes_nothing_and_asks_no_suggestions(client: TestClient) -> None:
    bundle_id, document_id = _make_bundle(client)
    revision = get_bundle(client, bundle_id)["revision"]
    base = f"/api/bundles/{bundle_id}"

    refused = {
        "save": client.post(f"{base}/mappings/save", json={"revision": revision, "ops": [{"op": "set", "sources": [], "targets": []}]}, headers=VIEWER),
        "undo": client.post(f"{base}/mappings/undo", json={"revision": revision}, headers=VIEWER),
        "suggest": client.post(f"{base}/recommendations", json={"paragraph_ids": [1]}, headers=VIEWER),
        "upload": client.post(f"{base}/documents", data={"side": "tobe"}, files={"file": ("SYNTHETIC_x.docx", b"x", DOCX_TYPE)}, headers=VIEWER),
        "edit bundle": client.patch(base, json={"revision": revision, "title": "SYNTHETIC renamed"}, headers=VIEWER),
        "delete bundle": client.delete(f"{base}?revision={revision}", headers=VIEWER),
        "delete document": client.delete(f"/api/documents/{document_id}?revision={revision}", headers=VIEWER),
    }

    # 쓰기 길은 구성원만 — 구성원이 아니면 그 묶음 · 문서가 없는 것과 같은 404(있는지 알리는 403이 아니다)
    assert {name: response.status_code for name, response in refused.items()} == dict.fromkeys(refused, 404)
    assert get_bundle(client, bundle_id)["revision"] == revision


def test_bundle_admin_alone_sees_the_bundle_but_not_its_content(client: TestClient) -> None:
    bundle_id, document_id = _make_bundle(client)
    base = f"/api/bundles/{bundle_id}"

    opened = get_bundle(client, bundle_id, MANAGER)

    assert (opened["can_read"], opened["can_delete"]) == (False, True)
    assert client.get(f"{base}/documents", headers=MANAGER).status_code == 200
    for path in (f"/api/documents/{document_id}/file", f"{base}/paragraphs?side=asis", f"{base}/mappings", f"{base}/export/preview"):
        assert client.get(path, headers=MANAGER).status_code == 404, path


def test_no_grant_no_membership_sees_nothing(client: TestClient) -> None:
    bundle_id, document_id = _make_bundle(client)

    assert client.get("/api/bundles", headers=STRANGER).json() == []
    for path in _read_paths(bundle_id, document_id):
        assert client.get(path, headers=STRANGER).status_code == 404, path


def test_a_member_still_reads_as_before(client: TestClient) -> None:
    bundle_id, document_id = _make_bundle(client)

    opened = get_bundle(client, bundle_id)

    assert (opened["my_role"], opened["can_read"]) == ("owner", True)
    for path in _read_paths(bundle_id, document_id):
        assert client.get(path, headers=OWNER).status_code == 200, path


def test_reading_a_bundle_is_one_verdict_for_members_and_bundle_view() -> None:
    # 묶음 응답의 can_read와 읽기 경로(view=True)가 같은 함수를 쓴다(v2.5.x 검토 N4)
    assert can_read_bundle("member", ()) is True
    assert can_read_bundle(None, ("bundle.view",)) is True
    assert can_read_bundle(None, ("bundle.admin",)) is False  # bundle.admin만으로는 내용을 열지 않는다
