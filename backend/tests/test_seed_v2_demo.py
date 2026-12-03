"""scripts.seed_v2_demo — 합성 묶음 둘(ko · en)과 owner의 묶음 만들기 권한, 다시 돌려도 그대로(멱등), 합성 DOCX 부품."""

import pytest
from fastapi.testclient import TestClient

from app.sop.extract.docx_reader import read_docx
from app.sop.extract.types import ExtractLimits
from scripts import synthetic_docx
from scripts.seed_v2_demo import DEMO_BUNDLES, SEED_EDITOR, SEED_OWNER, seed_demo_bundles
from tests.access_helpers import run_in_session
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
        max_unzipped_bytes=20 * 1024 * 1024, max_zip_entries=2000, max_compression_ratio=200, max_pdf_pages=500,
        max_chars=100_000,
    )
    texts = [block.text for block in read_docx(data, limits).blocks]

    assert data == synthetic_docx.save_docx(document)  # 같은 입력이면 같은 바이트
    assert "Weigh the sample on Instrument X." in texts and "Tare the balance.\nRecord the value." in texts
    assert synthetic_docx.FILE_PREFIX == "SYNTHETIC_"
