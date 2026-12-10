"""scripts.seed_v2_demo — 합성 묶음 둘(ko · en)과 owner의 묶음 만들기 권한, 묶음마다 데모 문서 넷(두 쪽 모두 줄 · 문단까지), 영어
묶음의 데모 매핑, 다시 돌려도 그대로(멱등), 합성 DOCX 부품."""

import pathlib

import pytest
from fastapi.testclient import TestClient

from app.sop.extract.docx_reader import read_docx
from app.sop.extract.types import ExtractLimits
from app.sop.templates import list_templates
from scripts import synthetic_docx
from scripts.demo_docs import DEMO_DOCUMENTS, write_demo_documents
from scripts.seed_v2_demo import (
    DEMO_BUNDLES,
    SEED_EDITOR,
    SEED_OWNER,
    seed_asis_documents,
    seed_axis_demo,
    seed_templates,
    seed_demo_bundles,
    seed_demo_documents,
    seed_demo_mappings,
)
from scripts.synthetic_asis import ASIS_DEMO_DOCUMENTS
from tests.access_helpers import add_grant, run_in_session
from tests.sop_helpers import EDITOR, OUTSIDER, OWNER

pytestmark = pytest.mark.usefixtures("clean_bundles", "clean_directory", "demo_access", "enforce")


def test_seed_makes_one_korean_and_one_english_bundle(client: TestClient) -> None:
    first = run_in_session(seed_demo_bundles)
    second = run_in_session(seed_demo_bundles)

    assert first == second and len(first) == 2
    listed = client.get("/api/bundles", headers=OWNER).json()
    assert sorted((row["title"], row["output_lang"], row["my_role"]) for row in listed) == sorted(
        (demo.title, demo.output_lang, "owner") for demo in DEMO_BUNDLES
    )
    assert {row["output_lang"] for row in listed} == {"ko", "en"}
    # 시드는 만든 직후 같은 세션에서 구성원을 더한다 — 그 다시 읽기에 임시 코드가 되살아나지 않는다
    assert all(row["code"] == f"BND-{row['id']:04d}" for row in listed), [row["code"] for row in listed]
    assert all(row["title"].startswith("SYNTHETIC") for row in listed)
    detail = client.get(f"/api/bundles/{first[0]}", headers=EDITOR).json()
    assert [(member["login_id"], member["role"]) for member in detail["members"]] == [
        (SEED_OWNER, "owner"), (SEED_EDITOR, "editor"),
    ]
    assert client.get("/api/bundles", headers=OUTSIDER).json() == []


def test_seed_lets_the_owner_create_bundles_under_enforced_permissions(client: TestClient) -> None:
    body = {"title": "SYNTHETIC smoke", "output_lang": "en"}

    before = client.post("/api/bundles", json=body, headers=OWNER)
    run_in_session(seed_demo_bundles)
    after = client.post("/api/bundles", json=body, headers=OWNER)

    assert (before.status_code, after.status_code) == (403, 201)
    assert "bundle.create" in client.get("/api/me", headers=OWNER).json()["permissions"]


def test_synthetic_docx_parts_build_a_readable_document() -> None:
    document = synthetic_docx.new_docx("SOP-QA-0101", "Balance")
    synthetic_docx.add_paragraphs(document, "1. Purpose", "Weigh the sample on Instrument X.")
    synthetic_docx.add_table(document, [["Step", "Action"], ["1", "Tare the balance.\nRecord the value."]])
    data = synthetic_docx.save_docx(document)

    limits = ExtractLimits(
        max_unzipped_bytes=20 * 1024 * 1024, max_zip_entries=2000, max_compression_ratio=200,
        max_chars=100_000,
    )
    texts = [block.text for block in read_docx(data, limits).blocks]

    assert data == synthetic_docx.save_docx(document)  # 같은 입력이면 같은 바이트
    assert "Weigh the sample on Instrument X." in texts and "Tare the balance.\nRecord the value." in texts
    assert synthetic_docx.FILE_PREFIX == "SYNTHETIC_"


def test_seed_uploads_the_demo_documents_once(client: TestClient) -> None:
    bundle_ids = run_in_session(seed_demo_bundles)

    first = run_in_session(lambda session: seed_demo_documents(session, bundle_ids))
    second = run_in_session(lambda session: seed_demo_documents(session, bundle_ids))

    assert (first, second) == (len(bundle_ids) * len(DEMO_DOCUMENTS), 0)
    listed = client.get(f"/api/bundles/{bundle_ids[0]}/documents", headers=OWNER).json()["documents"]
    assert [(row["side"], row["kind"], row["doc_no"], row["status"]) for row in listed] == [
        ("asis", "SOP", "SOP-QA-0101", "ready"), ("asis", "SOP", "SOP-QA-0102", "ready"), ("tobe", "WI", "WI-QA-0201", "ready"),
        ("tobe", "SOP", "SOP-QA-0101", "ready"),
    ]
    # 두 쪽 모두 올리는 흐름에서 줄 · 문단이 생긴다(같은 counts 꼴), 판은 문서 첫 장의 변경 요약 표에서 읽는다
    assert [row["version"] for row in listed[2:]] == ["1.0", "2.0"]
    assert all(sorted(row["counts"]) == ["lines", "paragraphs"] and row["counts"]["paragraphs"] > 0 for row in listed)
    assert [row["warnings"] for row in listed[2:]] == [[], []]
    assert [warning["kind"] for warning in listed[1]["warnings"]] == ["tracked_changes_accepted"]
    assert all(row["file_name"].startswith(synthetic_docx.FILE_PREFIX) for row in listed)
    bundle = client.get(f"/api/bundles/{bundle_ids[0]}", headers=OWNER).json()
    assert (bundle["n_asis_docs"], bundle["n_tobe_docs"]) == (2, 2)
    tobe = client.get(f"/api/bundles/{bundle_ids[0]}/paragraphs?side=tobe", headers=OWNER).json()["documents"]
    assert [(document["doc_no"], len(document["paragraphs"])) for document in tobe] == [
        ("WI-QA-0201", listed[2]["counts"]["paragraphs"]), ("SOP-QA-0101", listed[3]["counts"]["paragraphs"]),
    ]


def test_demo_documents_are_written_for_the_smoke(tmp_path: pathlib.Path) -> None:
    paths = write_demo_documents(tmp_path / "docs")

    assert [path.name for path in paths] == [demo.file_name for demo in DEMO_DOCUMENTS]
    assert all(path.read_bytes()[:2] == b"PK" for path in paths)


def test_seed_uploads_the_synthetic_asis_documents_with_their_paragraphs(client: TestClient) -> None:
    # N3-R8: 언어 배치마다 하나 — 한/영 반쪽 문서는 (front) · 7.1~7.4 다섯 문단이고 ko 출력에서 7.4만 영어 줄이 보통 줄로 보인다
    bundle_ids = run_in_session(seed_demo_bundles)

    first = run_in_session(lambda session: seed_asis_documents(session, bundle_ids))
    second = run_in_session(lambda session: seed_asis_documents(session, bundle_ids))

    assert (first, second) == (len(bundle_ids) * len(ASIS_DEMO_DOCUMENTS), 0)
    asis = client.get(f"/api/bundles/{bundle_ids[0]}/paragraphs?side=asis", headers=OWNER).json()["documents"]
    assert len(asis) == len(ASIS_DEMO_DOCUMENTS) and all(document["paragraphs"] for document in asis)
    separate = asis[2]
    # 국문 반쪽(7.1~7.3)과 영문 반쪽(7.1~7.4)이 따로 선 문단이다 — 영문에만 7.4가 있다
    assert [paragraph["label"] for paragraph in separate["paragraphs"]] == ["", "7.1", "7.2", "7.3", "7.1", "7.2", "7.3", "7.4"]
    by_paragraph = {paragraph["id"]: paragraph["label"] for paragraph in separate["paragraphs"]}
    assert {line["lang"] for line in separate["lines"] if by_paragraph.get(line["paragraph_id"]) == "7.4"} == {"en"}
    tokens = [token for line in asis[0]["lines"] for token in line["icon_tokens"]]
    assert len(tokens) == 2  # 아이콘 둘 — 문단 모델은 출력 언어로 가리지 않고 줄에 그대로 둔다


def test_seed_maps_a_few_paragraphs_of_the_english_bundle_once(client: TestClient) -> None:
    # 배정 화면의 상태를 보이는 데모 매핑 — 배정됨 · 1:다 · 갈라짐 · Deleted(바뀐 글). 한글 묶음은 미배정 그대로다
    bundle_ids = run_in_session(seed_demo_bundles)
    run_in_session(lambda session: seed_demo_documents(session, bundle_ids))
    run_in_session(lambda session: seed_asis_documents(session, bundle_ids))

    first = run_in_session(lambda session: seed_demo_mappings(session, bundle_ids[1]))
    second = run_in_session(lambda session: seed_demo_mappings(session, bundle_ids[1]))

    assert (first, second) == (7, 0)
    mapped = client.get(f"/api/bundles/{bundle_ids[1]}/mappings", headers=OWNER).json()
    asis = client.get(f"/api/bundles/{bundle_ids[1]}/paragraphs?side=asis", headers=OWNER).json()["documents"]
    document = asis[2]  # 데모 문서 둘 다음의 첫 합성 As-is(한/영 연달아)
    states = {paragraph["id"]: paragraph["state"] for paragraph in mapped["paragraphs"]}
    assert {paragraph["label"]: states[paragraph["id"]] for paragraph in document["paragraphs"]} == {
        "": "unassigned", "7.1": "assigned", "7.2": "unassigned", "7.2.1": "assigned", "7.3": "split",
        "7.4": "unassigned", "7.4.1": "unassigned", "7.5": "assigned",
    }
    assert mapped["progress"]["split"] == 1 and mapped["progress"]["assigned"] == 4
    unchanged = [row["unchanged"]["state"] for row in mapped["rows"] if row["unchanged"] is not None]
    assert unchanged.count("same") == 1 and unchanged.count("changed") == 4
    # 데모가 쓴 사유는 후보로 모일 뿐 고르는 목록에는 관리자가 올리기 전까지 없다
    assert client.get("/api/pick-lists", headers=OWNER).json() == {"justification": [], "change_summary": []}
    add_grant("user", "qa.lead", permission="reference.manage")
    candidates = client.get("/api/admin/pick-lists", headers=EDITOR).json()["items"]
    assert [(item["text"], item["field"], item["listed"]) for item in candidates] == [
        ("Synthetic: the retention rule moved to the SOP.", "justification", False),
    ]
    untouched = client.get(f"/api/bundles/{bundle_ids[0]}/mappings", headers=OWNER).json()
    assert untouched["rows"] == [] and untouched["progress"]["assigned"] == 0


def test_seed_adds_the_plant_list_and_the_axis_demo_documents_once(client: TestClient) -> None:
    # N7-R8: 목록 Plant A(PA · P-A) · Plant B · Instrument X, 둘째 WI(Plant B), 제목에 (PA)가 있는 As-is(Plant A 미리 고름 · 확인 표시)
    from app.sop.axis import load_axis_values

    bundle_ids = run_in_session(seed_demo_bundles)
    run_in_session(lambda session: seed_demo_documents(session, bundle_ids))

    first = run_in_session(lambda session: seed_axis_demo(session, bundle_ids[:1]))
    second = run_in_session(lambda session: seed_axis_demo(session, bundle_ids[:1]))

    assert (first, second) == (2, 0)
    values = run_in_session(load_axis_values)
    assert [(value.kind, value.name, value.aliases) for value in values] == [
        ("plant", "Plant A", ["PA", "P-A"]), ("plant", "Plant B", []), ("instrument", "Instrument X", []),
    ]
    listed = client.get(f"/api/bundles/{bundle_ids[0]}/documents", headers=OWNER).json()["documents"]
    plants = {row["doc_no"] or row["file_name"]: [item["name"] for item in row["axis"]["plants"]] for row in listed}
    assert plants["WI-QA-0201"] == ["Plant A"] and plants["WI-QA-0202"] == ["Plant B"]
    sop = next(row for row in listed if row["side"] == "tobe" and row["kind"] == "SOP")
    assert [item["name"] for item in sop["axis"]["instruments"]] == ["Instrument X"]  # 값 목록을 넣으면 이미 올린 To-be가 다시 읽힌다
    tagged = next(row for row in listed if row["title"].endswith("(PA)"))
    assert (tagged["axis"]["source"], tagged["axis"]["needs_review"], [item["name"] for item in tagged["axis"]["plants"]]) == (
        "title", True, ["Plant A"],
    )
    assert len(client.get(f"/api/bundles/{bundle_ids[1]}/documents", headers=OWNER).json()["documents"]) == len(DEMO_DOCUMENTS)


def test_seed_uploads_the_synthetic_templates_once_and_scores_the_demo_tobe(client: TestClient) -> None:
    # N5-R9: 합성 SOP · WI · General 템플릿 — 자기 점검 100(General은 항목 없음), 데모 To-be 둘은 100점에 참고 값이 찬다
    first = run_in_session(seed_templates)
    second = run_in_session(seed_templates)
    bundle_ids = run_in_session(seed_demo_bundles)
    run_in_session(lambda session: seed_demo_documents(session, bundle_ids[:1]))

    templates = [row.model_dump() for row in run_in_session(list_templates).templates]
    listed = client.get(f"/api/bundles/{bundle_ids[0]}/documents", headers=OWNER).json()["documents"]

    assert (first, second) == (3, 0)
    assert [(row["kind"], row["score"], row["active"]) for row in templates] == [
        ("SOP", 100, True), ("WI", 100, True), ("general", None, True),
    ]
    scored = [row["template"] for row in listed if row["side"] == "tobe"]
    assert [item["score"] for item in scored] == [100, 100]
    assert all(item["style_share"] is not None and item["odd_icons"] == 0 for item in scored)
    # 템플릿을 올리면 작은 그림이 아이콘 사전 후보가 된다(N6-R2) — WI Key Symbol 셋은 영어 이름이 찬 채
    from app.sop.icons import load_icon_admin

    candidates = run_in_session(load_icon_admin).candidates
    assert [item.name_en for item in candidates if item.name_en] == ["Quality/Process Precautions", "Safety", "Why"]
