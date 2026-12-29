"""아이콘 사전 API(N06) — 묶음 판 · 이름 붙이기(N6-R5 · AC3), 이름 고르기 차례와 응답 토큰(N6-R4 · R7 · AC2 · AC4), 사전 관리와 템플릿
씨앗(N6-R2 · R6 · T4 · AC5), 뺀 것 되살리기(U-e), 권한(N6-T5)."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import undefer

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import IconKind
from scripts import synthetic_docx, synthetic_tobe
from scripts.synthetic_asis import build_interleaved_sop
from tests.access_helpers import add_grant, run_in_session
from tests.sop_helpers import EDITOR, OUTSIDER, OWNER, add_member, create_bundle, get_bundle

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
ASIS_NAME = "SYNTHETIC_SOP-QA-0111 Centrifuge cleaning.docx"
ADMIN = EDITOR  # qa.lead에게 reference.manage를 준다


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


def _upload(client: TestClient, bundle_id: int, data: bytes, name: str = ASIS_NAME, side: str = "asis") -> dict:
    response = client.post(
        f"/api/bundles/{bundle_id}/documents", data={"side": side}, files={"file": (name, data, DOCX_TYPE)}, headers=OWNER
    )
    assert response.status_code == 201, response.text
    return response.json()["document"]


def _add_wi_template(client: TestClient) -> None:
    response = client.post(
        "/api/admin/templates", data={"kind": "WI"},
        files={"file": (synthetic_tobe.TEMPLATE_FILE_NAMES["WI"], synthetic_tobe.TEMPLATE_BUILDERS["WI"](), DOCX_TYPE)},
        headers=ADMIN,
    )
    assert response.status_code == 201, response.text


def _board(client: TestClient, bundle_id: int, headers: dict = OWNER) -> dict:
    response = client.get(f"/api/bundles/{bundle_id}/icons", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def _name(client: TestClient, bundle_id: int, md5: str, headers: dict = OWNER, **names: str):  # noqa: ANN202 -- httpx 응답
    revision = get_bundle(client, bundle_id)["revision"]
    return client.put(f"/api/bundles/{bundle_id}/icons/{md5}", json={"revision": revision, **names}, headers=headers)


def _asis_tokens(client: TestClient, bundle_id: int, *, with_hidden: bool = False) -> list[dict]:
    """As-is 줄의 아이콘 토큰(문서 차례) — 줄 응답이 이름(묶음 > 사전)을 실어 보낸다. 화면은 그 이름을 그린다(이름표를 따로 붙이지 않는다)."""
    response = client.get(f"/api/bundles/{bundle_id}/paragraphs", params={"side": "asis"}, headers=OWNER)
    return [
        token
        for document in response.json()["documents"] for line in document["lines"] if with_hidden or not line["hidden"]
        for token in line["icon_tokens"]
    ]


def _find_paragraph(client: TestClient, bundle_id: int, side: str, label: str) -> dict:
    response = client.get(f"/api/bundles/{bundle_id}/paragraphs", params={"side": side}, headers=OWNER)
    return next(item for item in response.json()["documents"][0]["paragraphs"] if item["label"] == label)


def _admin(client: TestClient) -> dict:
    response = client.get("/api/admin/icons", headers=ADMIN)
    assert response.status_code == 200, response.text
    return response.json()


def _safety_md5() -> str:
    import hashlib

    return hashlib.md5(synthetic_docx.draw_icon("safety")).hexdigest()  # noqa: S324 -- 그림 종류의 열쇠(보안 용도 아님)


# --- 템플릿 씨앗 (N6-R2 · T4) ---


def test_t4_wi_template_key_symbols_become_candidates_with_english_names(client: TestClient) -> None:
    _add_wi_template(client)

    candidates = _admin(client)["candidates"]

    assert [(item["origin"], item["name"]) for item in candidates] == [
        ("template", "Quality/Process Precautions"), ("template", "Safety"), ("template", "Why"),
    ]
    assert all("name_ko" not in item and "name_en" not in item for item in candidates)  # 이름은 하나(언어마다 따로 두지 않는다)
    assert _admin(client)["dictionary"] == []  # 관리자가 올리기 전에는 사전이 아니다
    image = client.get(f"/api/admin/icons/{candidates[1]['md5']}/image", headers=ADMIN)
    assert image.status_code == 200 and image.headers["content-type"] == "image/png" and image.content[:4] == b"\x89PNG"


# --- 판과 이름 (N6-R4 · R5 · R7, AC2 · AC3 · AC4 · AC5) ---


def test_ac2_one_dictionary_name_names_the_asis_token_in_every_bundle_language(client: TestClient) -> None:
    _add_wi_template(client)
    md5 = _safety_md5()
    added = client.post("/api/admin/icons", json={"md5": md5, "name": "안전"}, headers=ADMIN)
    assert added.status_code == 201, added.text
    bundle = create_bundle(client)
    english = create_bundle(client, "SYNTHETIC en", output_lang="en")
    _upload(client, bundle["id"], build_interleaved_sop())
    _upload(client, english["id"], build_interleaved_sop())

    assert [(token["md5"], token["name"]) for token in _asis_tokens(client, bundle["id"])] == [(md5, "안전")]
    assert {token["name"] for token in _asis_tokens(client, english["id"])} == {"안전"}  # 출력 언어와 상관없이 이름 하나
    board = _board(client, bundle["id"])
    assert board["unnamed"] == 0 and [(kind["name"], kind["source"]) for kind in board["kinds"]] == [("안전", "dictionary")]


def test_ac3_naming_a_kind_follows_every_same_picture_and_drops_the_count(client: TestClient) -> None:
    bundle = create_bundle(client)
    _upload(client, bundle["id"], build_interleaved_sop())
    board = _board(client, bundle["id"])
    assert board["unnamed"] == 1
    kind = board["kinds"][0]
    # 한글 줄 · 영어 줄에 하나씩이지만 ko 묶음은 출력 언어 줄만 센다(짝인 두 언어가 두 번 세지 않게)
    assert (kind["count"], kind["name"], kind["places"]) == (1, None, ["SOP-QA-0111 › 7.1"])
    assert client.get(f"/api/bundles/{bundle['id']}/mappings", headers=OWNER).json()["unnamed_icons"] == 1  # 배정 화면 알림의 수

    response = _name(client, bundle["id"], kind["md5"], name="안전")

    assert response.status_code == 200, response.text
    assert response.json()["unnamed"] == 0 and response.json()["kinds"][0]["source"] == "bundle"
    names = [token["name"] for token in _asis_tokens(client, bundle["id"], with_hidden=True)]
    assert names == ["안전", "안전"]  # 숨은 영어 줄의 같은 그림도 같은 이름 하나를 따라간다
    assert client.get(f"/api/bundles/{bundle['id']}/mappings", headers=OWNER).json()["unnamed_icons"] == 0
    cleared = _name(client, bundle["id"], kind["md5"], name="")
    assert cleared.json()["unnamed"] == 1


def test_ac4_a_name_from_another_bundle_is_only_a_suggestion(client: TestClient) -> None:
    first = create_bundle(client, "SYNTHETIC first")
    second = create_bundle(client, "SYNTHETIC second")
    _upload(client, first["id"], build_interleaved_sop())
    _upload(client, second["id"], build_interleaved_sop())
    md5 = _board(client, first["id"])["kinds"][0]["md5"]
    assert _name(client, first["id"], md5, name="주의").status_code == 200

    kind = _board(client, second["id"])["kinds"][0]

    assert (kind["name"], kind["suggestion"]) == (None, {"name": "주의"})
    assert [token["name"] for token in _asis_tokens(client, second["id"])] == [None]  # 누르기 전에는 [icon]
    used = _name(client, second["id"], md5, name=kind["suggestion"]["name"])
    assert used.json()["kinds"][0]["name"] == "주의"


def test_ac5_a_bundle_name_added_to_the_dictionary_names_new_bundles(client: TestClient) -> None:
    first = create_bundle(client, "SYNTHETIC first")
    _upload(client, first["id"], build_interleaved_sop())
    md5 = _board(client, first["id"])["kinds"][0]["md5"]
    _name(client, first["id"], md5, name="안전")
    candidates = _admin(client)["candidates"]
    assert [(item["md5"], item["origin"], item["name"], item["bundles"]) for item in candidates] == [(md5, "bundle", "안전", 1)]
    assert candidates[0]["variants"] == [{"name": "안전", "bundles": 1}]
    image = client.get(f"/api/admin/icons/{md5}/image", headers=ADMIN)  # 구성원이 아니어도 후보 그림만은 본다
    assert image.status_code == 200

    added = client.post("/api/admin/icons", json={"md5": md5, "name": "Safety"}, headers=ADMIN)

    assert added.status_code == 201 and (added.json()["origin"], added.json()["name"]) == ("admin", "Safety")
    newer = create_bundle(client, "SYNTHETIC newer", output_lang="en")
    _upload(client, newer["id"], build_interleaved_sop())
    assert {token["name"] for token in _asis_tokens(client, newer["id"])} == {"Safety"}
    assert _board(client, first["id"])["kinds"][0]["source"] == "bundle"  # 묶음 이름은 그대로 이긴다
    assert _admin(client)["candidates"] == []


def test_a_bundle_name_beats_the_dictionary_and_admin_edits_and_deletes(client: TestClient) -> None:
    bundle = create_bundle(client)
    _upload(client, bundle["id"], build_interleaved_sop())
    md5 = _board(client, bundle["id"])["kinds"][0]["md5"]
    _name(client, bundle["id"], md5, name="묶음 이름")
    client.post("/api/admin/icons", json={"md5": md5, "name": "사전 이름"}, headers=ADMIN)

    assert [token["name"] for token in _asis_tokens(client, bundle["id"])] == ["묶음 이름"]
    patched = client.patch(f"/api/admin/icons/{md5}", json={"name": " Dictionary "}, headers=ADMIN)
    assert (patched.status_code, patched.json()["name"]) == (200, "Dictionary")
    emptied = client.patch(f"/api/admin/icons/{md5}", json={"name": " "}, headers=ADMIN)
    assert (emptied.status_code, emptied.json()["detail"]["code"]) == (422, "icon_name_required")
    assert client.patch(f"/api/admin/icons/{md5}", json={"name_en": "Old"}, headers=ADMIN).status_code == 422  # 언어 칸은 없다
    assert client.post("/api/admin/icons", json={"md5": md5, "name": "또"}, headers=ADMIN).json()["detail"]["code"] == "icon_exists"
    assert client.delete(f"/api/admin/icons/{md5}", headers=ADMIN).status_code == 204
    assert [item["md5"] for item in _admin(client)["candidates"]] == [md5]  # 묶음 이름이 남아 다시 후보다
    assert client.post(f"/api/admin/icons/{md5}/dismiss", headers=ADMIN).status_code == 204
    assert _admin(client)["candidates"] == []


def test_dismissed_template_candidate_and_empty_names_are_refused_or_hidden(client: TestClient) -> None:
    _add_wi_template(client)
    md5 = _admin(client)["candidates"][0]["md5"]

    empty = client.post("/api/admin/icons", json={"md5": md5}, headers=ADMIN)
    unknown = client.post("/api/admin/icons", json={"md5": "0" * 32, "name": "x"}, headers=ADMIN)
    dismissed = client.post(f"/api/admin/icons/{md5}/dismiss", headers=ADMIN)

    assert (empty.status_code, empty.json()["detail"]["code"]) == (422, "icon_name_required")
    assert (unknown.status_code, unknown.json()["detail"]["code"]) == (404, "icon_not_found")
    assert dismissed.status_code == 204 and md5 not in [item["md5"] for item in _admin(client)["candidates"]]
    assert client.get(f"/api/admin/icons/{'0' * 32}/image", headers=ADMIN).status_code == 404


# --- 뺀 것 되살리기 (U-e, A2) ---


def _icon_row(md5: str) -> IconKind | None:
    async def _read(session: AsyncSession) -> IconKind | None:
        return (await session.execute(select(IconKind).options(undefer(IconKind.sample)).where(IconKind.md5 == md5))).scalar_one_or_none()

    return run_in_session(_read)


def test_a_dismissed_bundle_candidate_is_listed_and_restored(client: TestClient) -> None:
    bundle = create_bundle(client)
    _upload(client, bundle["id"], build_interleaved_sop())
    md5 = _board(client, bundle["id"])["kinds"][0]["md5"]
    _name(client, bundle["id"], md5, name="안전")
    assert client.post(f"/api/admin/icons/{md5}/dismiss", headers=ADMIN).status_code == 204

    dismissed = _admin(client)["dismissed"]

    assert [(item["md5"], item["origin"], item["name"], item["dismissed_by"]) for item in dismissed] == [(md5, "bundle", "안전", "qa.lead")]
    assert dismissed[0]["dismissed_at"] is not None
    assert client.get(f"/api/admin/icons/{md5}/image", headers=ADMIN).status_code == 200  # 뺀 것도 그림을 보인다
    restored = client.post(f"/api/admin/icons/{md5}/restore", headers=ADMIN)
    assert restored.status_code == 204, restored.text
    after = _admin(client)
    assert [(item["md5"], item["origin"], item["name"]) for item in after["candidates"]] == [(md5, "bundle", "안전")]
    assert after["dismissed"] == []


def test_a_dismissed_template_candidate_is_restored_with_its_name(client: TestClient) -> None:
    _add_wi_template(client)
    md5 = _safety_md5()
    assert client.post(f"/api/admin/icons/{md5}/dismiss", headers=ADMIN).status_code == 204
    dismissed = _admin(client)["dismissed"]
    # 템플릿 씨앗 행은 올린 사람 · 때만 남아 있어 뺀 사람 · 때를 모른다(스키마를 바꾸지 않는다)
    assert [(item["md5"], item["origin"], item["name"], item["dismissed_by"], item["dismissed_at"]) for item in dismissed] == [
        (md5, "template", "Safety", None, None),
    ]

    restored = client.post(f"/api/admin/icons/{md5}/restore", headers=ADMIN)

    assert restored.status_code == 204, restored.text
    candidates = {item["md5"]: item for item in _admin(client)["candidates"]}
    assert (candidates[md5]["origin"], candidates[md5]["name"]) == ("template", "Safety")
    assert _admin(client)["dismissed"] == []


def test_a_template_upload_restores_a_dismissed_kind_and_fills_its_name_and_picture(client: TestClient) -> None:
    bundle = create_bundle(client)
    _upload(client, bundle["id"], build_interleaved_sop())
    md5 = _safety_md5()
    _name(client, bundle["id"], md5, name="안전")
    assert client.post(f"/api/admin/icons/{md5}/dismiss", headers=ADMIN).status_code == 204
    marker = _icon_row(md5)
    assert marker is not None and (marker.status, marker.sample, marker.content_type) == ("dismissed", None, "")

    _add_wi_template(client)

    candidates = {item["md5"]: item for item in _admin(client)["candidates"]}
    assert (candidates[md5]["origin"], candidates[md5]["name"]) == ("template", "Safety")
    assert _admin(client)["dismissed"] == []
    row = _icon_row(md5)
    assert row is not None and row.status == "candidate" and row.sample is not None and row.content_type == "image/png"


def test_a_template_upload_restores_a_dismissed_template_candidate(client: TestClient) -> None:
    _add_wi_template(client)
    md5 = _safety_md5()
    client.post(f"/api/admin/icons/{md5}/dismiss", headers=ADMIN)

    _add_wi_template(client)

    assert md5 in [item["md5"] for item in _admin(client)["candidates"]]
    assert _admin(client)["dismissed"] == []


def test_a_template_upload_leaves_a_dictionary_kind_alone(client: TestClient) -> None:
    _add_wi_template(client)
    md5 = _safety_md5()
    client.post("/api/admin/icons", json={"md5": md5, "name": "Safe"}, headers=ADMIN)

    _add_wi_template(client)

    dictionary = {item["md5"]: item for item in _admin(client)["dictionary"]}
    assert dictionary[md5]["name"] == "Safe"
    assert md5 not in [item["md5"] for item in _admin(client)["candidates"]]


def test_restore_needs_reference_manage_and_a_dismissed_kind(client: TestClient) -> None:
    _add_wi_template(client)
    md5 = _safety_md5()

    candidate = client.post(f"/api/admin/icons/{md5}/restore", headers=ADMIN)
    unknown = client.post(f"/api/admin/icons/{'0' * 32}/restore", headers=ADMIN)
    client.post(f"/api/admin/icons/{md5}/dismiss", headers=ADMIN)
    outsider = client.post(f"/api/admin/icons/{md5}/restore", headers=OWNER)

    assert (candidate.status_code, candidate.json()["detail"]["code"]) == (404, "icon_not_found")
    assert (unknown.status_code, unknown.json()["detail"]["code"]) == (404, "icon_not_found")
    assert outsider.status_code == 403
    assert [item["md5"] for item in _admin(client)["dismissed"]] == [md5]


# --- 권한 (N6-T5) ---


def test_t5_bundle_icons_are_for_members_and_the_dictionary_for_reference_manage(client: TestClient) -> None:
    bundle = create_bundle(client)
    _upload(client, bundle["id"], build_interleaved_sop())
    md5 = _board(client, bundle["id"])["kinds"][0]["md5"]
    revision = get_bundle(client, bundle["id"])["revision"]

    assert client.get(f"/api/bundles/{bundle['id']}/icons", headers=OUTSIDER).status_code == 404
    outsider = client.put(f"/api/bundles/{bundle['id']}/icons/{md5}", json={"revision": revision, "name": "x"}, headers=OUTSIDER)
    assert outsider.status_code == 404
    stale = client.put(f"/api/bundles/{bundle['id']}/icons/{md5}", json={"revision": revision - 1, "name": "x"}, headers=OWNER)
    assert stale.status_code == 409
    missing = _name(client, bundle["id"], "f" * 32, name="x")
    assert (missing.status_code, missing.json()["detail"]["code"]) == (404, "icon_not_found")
    add_member(client, bundle["id"], "qa.lead")
    assert _name(client, bundle["id"], md5, headers=EDITOR, name="안전").status_code == 200
    assert _name(client, bundle["id"], md5, name_ko="안전").status_code == 422  # 언어 칸은 없다(이름 하나)
    for method, path in (
        ("get", "/api/admin/icons"), ("post", "/api/admin/icons"), ("patch", f"/api/admin/icons/{md5}"),
        ("delete", f"/api/admin/icons/{md5}"), ("post", f"/api/admin/icons/{md5}/dismiss"), ("get", f"/api/admin/icons/{md5}/image"),
        ("post", f"/api/admin/icons/{md5}/restore"),
    ):
        assert client.request(method, path, headers=OWNER).status_code == 403, path


def test_dictionary_kinds_are_not_counted_as_icons_outside_the_template(client: TestClient) -> None:
    # N05 참고 값(템플릿 밖 아이콘)은 사전에 있는 종류를 빼고, 사전이 바뀌면 문서 목록을 읽을 때 다시 매긴다
    response = client.post(
        "/api/admin/templates", data={"kind": "SOP"},
        files={"file": (synthetic_tobe.TEMPLATE_FILE_NAMES["SOP"], synthetic_tobe.TEMPLATE_BUILDERS["SOP"](), DOCX_TYPE)},
        headers=ADMIN,
    )
    assert response.status_code == 201, response.text
    bundle = create_bundle(client)
    wi = _upload(client, bundle["id"], synthetic_tobe.build_tobe_wi(), synthetic_tobe.TOBE_WI_FILE_NAME, "tobe")

    def odd() -> int:
        listed = client.get(f"/api/bundles/{bundle['id']}/documents", headers=OWNER).json()["documents"]
        return next(row for row in listed if row["id"] == wi["id"])["template"]["odd_icons"]

    assert odd() == 3
    md5 = _safety_md5()
    assert _name(client, bundle["id"], md5, name="Safety").status_code == 200
    assert client.post("/api/admin/icons", json={"md5": md5, "name": "Safety"}, headers=ADMIN).status_code == 201
    assert odd() == 2


def test_places_name_a_document_without_a_number_like_excel(client: TestClient) -> None:
    # 문서 번호가 없으면 Excel 문서 칸(get_doc_label)처럼 확장자를 뗀 파일 이름으로 자리를 적는다
    bundle = create_bundle(client)
    _upload(client, bundle["id"], build_interleaved_sop(), "SYNTHETIC_asis_ko_en_interleaved.docx")

    assert _board(client, bundle["id"])["kinds"][0]["places"] == ["SYNTHETIC_asis_ko_en_interleaved › 7.1"]


def test_a_kind_only_in_the_other_language_still_counts_once(client: TestClient) -> None:
    # ko 묶음에 영어 줄에만 나오는 아이콘 — 출력 언어 줄이 없으면 그 언어 줄로 한 번 센다(종류를 놓치지 않게)
    from tests.docx_factory import build_docx
    from tests.golden.asis_cases import MEDIA, STYLES, h, inline_icon

    english = build_docx(h("7.1 Synthetic check", 2) + inline_icon("Check the synthetic mark", " before use."), styles=STYLES, media=MEDIA)
    bundle = create_bundle(client)
    _upload(client, bundle["id"], english, "SYNTHETIC_SOP-QA-0121 English.docx")

    kinds = _board(client, bundle["id"])["kinds"]

    assert [(kind["count"], kind["places"]) for kind in kinds] == [(1, ["SOP-QA-0121 › 7.1"])]


def test_compare_shows_the_named_icons_it_judged_with(client: TestClient) -> None:
    # 같은 문서를 As-is · To-be로 — 아이콘 자리가 같아 Same이고, 비교 보기는 판정이 견준 이름의 토큰을 함께 싣는다(N6-R8)
    bundle = create_bundle(client)
    _upload(client, bundle["id"], build_interleaved_sop())
    _upload(client, bundle["id"], build_interleaved_sop(), "SYNTHETIC_SOP-QA-0111 Centrifuge cleaning v2.docx", "tobe")
    md5 = _board(client, bundle["id"])["kinds"][0]["md5"]
    _name(client, bundle["id"], md5, name="안전")
    paragraph = _find_paragraph(client, bundle["id"], "asis", "7.1")
    target = _find_paragraph(client, bundle["id"], "tobe", "7.1")
    saved = client.post(
        f"/api/bundles/{bundle['id']}/mappings/save", headers=OWNER,
        json={"revision": get_bundle(client, bundle["id"])["revision"],
              "ops": [{"op": "set", "sources": [{"kind": "paragraph", "id": paragraph["id"]}], "targets": [{"kind": "paragraph", "id": target["id"]}]}]},
    )
    mapping_id = saved.json()["rows_changed"][0]["id"]

    compare = client.get(f"/api/bundles/{bundle['id']}/mappings/{mapping_id}/compare", headers=OWNER).json()["places"][0]

    # 비교 보기는 줄 글 한 줄씩이라 아이콘은 판정이 견준 `[이름]` 글로 실린다(N6-R8) — 아이콘 토큰 목록은 없다
    assert compare["state"] == "same" and compare["counts"] == {"changed": 0, "added": 0, "removed": 0, "same": 3}
    texts = ["".join(piece["text"] for piece in line["segments"]) for line in compare["lines"]]
    assert [text for text in texts if "[" in text] == ["세척 전 안전 표시[안전]를 확인한다."]


def test_heading_rows_of_the_excel_get_no_icon_name(client: TestClient) -> None:
    # 제목 줄은 아이콘을 품지 않으니(can_host_icon) Simple Description이 제목인 행에 `[이름]`이 붙지 않는다
    bundle = create_bundle(client)
    _upload(client, bundle["id"], build_interleaved_sop())
    _name(client, bundle["id"], _board(client, bundle["id"])["kinds"][0]["md5"], name="안전")

    preview = client.get(f"/api/bundles/{bundle['id']}/export/preview", headers=OWNER).json()

    rows = next(sheet for sheet in preview["sheets"] if sheet["name"] == "Restructuring")["rows"]
    descriptions = {row["cells"][2]: row["cells"][3] for row in rows}
    assert descriptions["7.1"] == "준비" and not any("[" in text for text in descriptions.values())
