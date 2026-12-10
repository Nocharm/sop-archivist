"""새로 더함 · 뺌 표시(mappings의 added · no_row) — As-is 행을 읽는 곳에 새지 않고, 싣기 · 빼기 · As-is를 보내면 지우기 · 되돌리기가 매핑
저장 길 그대로 돈다(새로 더함 설계 §4 · §8)."""

import pytest
from fastapi.testclient import TestClient

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from tests.access_helpers import add_grant
from tests.sop_helpers import OWNER
from tests.tobe_only_helpers import MarkDesk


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


# --- 새지 않기 (Task 1.1) ---


def test_marks_are_not_asis_rows(client: TestClient) -> None:
    desk = MarkDesk(client)
    desk.send("1", "1")
    asked = {"paragraph_ids": [desk.paragraph("2", "asis"), desk.paragraph("3", "asis")]}

    def read() -> dict[str, object]:
        mappings = desk.get("/mappings")
        ranked = client.post(f"/api/bundles/{desk.bundle_id}/recommendations", json=asked, headers=OWNER)
        assert ranked.status_code == 200, ranked.text
        return {
            **{name: mappings[name] for name in ("rows", "progress", "documents", "paragraphs")},
            "recommendations": ranked.json(), "exact": desk.get("/exact-matches"),
            "excel_rows": [sheet["total"] for sheet in desk.get("/export/preview")["sheets"]],
        }

    before = read()
    desk.insert_mark("added", desk.paragraph("2"))
    desk.insert_mark("no_row", desk.paragraph("3"))

    assert read() == before
