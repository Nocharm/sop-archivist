"""문단 · 줄 읽기 경합 — 두 SELECT 사이에 남의 문단 조작이 커밋되면 줄이 모르는 문단을 가리킨다(500 KeyError였다). 어긋나면 다시 읽는다."""

import logging
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.sop import paragraph_edit, paragraph_store
from tests.docx_factory import build_docx
from tests.golden.asis_cases import MEDIA, STEP_NUMBERING, STYLES
from tests.paragraph_edit_helpers import Desk
from tests.sop_helpers import OWNER
from tests.test_paragraph_objects import OBJECTS, api  # noqa: F401 -- api는 usefixtures가 이름으로 부르는 fixture


def test_line_parents_are_checked_per_line() -> None:
    class _Row:
        def __init__(self, id: int = 0, paragraph_id: int = 0) -> None:  # noqa: A002 -- 행의 칸 이름
            self.id, self.paragraph_id = id, paragraph_id

    assert paragraph_store.has_line_parents([_Row(1), _Row(2)], [_Row(paragraph_id=1), _Row(paragraph_id=2)])
    assert not paragraph_store.has_line_parents([_Row(1)], [_Row(paragraph_id=1), _Row(paragraph_id=2)])
    assert paragraph_store.has_line_parents([_Row(1)], [])


@pytest.mark.usefixtures("api")
def test_reading_a_side_rereads_when_a_paragraph_edit_lands_between_the_two_reads(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    desk = Desk(client)
    doc = desk.upload(build_docx(OBJECTS, styles=STYLES, numbering=STEP_NUMBERING, media=MEDIA))
    expected = desk.read(doc)
    real = paragraph_store._read_side_rows
    calls: list[int] = []

    async def racing(session: Any, document_ids: Any) -> Any:  # noqa: ANN401 -- 감싼 함수 그대로
        paragraphs, lines = await real(session, document_ids)
        calls.append(1)
        if len(calls) == 1:  # 첫 읽기: 문단 SELECT 뒤에 새 문단이 커밋된 꼴 — 마지막 문단 행이 빠지고 그 줄만 보인다
            paragraphs = {key: rows[:-1] for key, rows in paragraphs.items()}
        return paragraphs, lines

    monkeypatch.setattr(paragraph_store, "_read_side_rows", racing)

    assert desk.read(doc) == expected
    assert len(calls) == 2


@pytest.mark.usefixtures("api")
def test_a_side_that_never_settles_fails_loudly(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    desk = Desk(client)
    desk.upload(build_docx(OBJECTS, styles=STYLES, numbering=STEP_NUMBERING, media=MEDIA))
    monkeypatch.setattr(paragraph_store, "has_line_parents", lambda paragraphs, lines: False)

    with caplog.at_level(logging.ERROR, logger="app.activity.middleware"):
        response = desk.client.get(f"/api/bundles/{desk.bundle_id}/paragraphs", params={"side": "asis"}, headers=OWNER)

    # 활동 기록 미들웨어가 500으로 답하고 트레이스백은 서버 로그에만 남긴다
    assert response.status_code == 500
    errors = [record.exc_info[1] for record in caplog.records if record.exc_info]
    assert any(isinstance(exc, RuntimeError) and "kept changing" in str(exc) for exc in errors)


@pytest.mark.usefixtures("api")
def test_edit_state_rereads_when_rows_disagree(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    desk = Desk(client)
    doc = desk.upload(build_docx(OBJECTS, styles=STYLES, numbering=STEP_NUMBERING, media=MEDIA))
    figure = next(line["id"] for line in desk.read(doc)["lines"] if line["kind"] == "figure" and line["table_index"] is None)
    real = paragraph_edit.has_line_parents
    calls: list[bool] = []

    def flaky(paragraphs: Any, lines: Any) -> bool:  # noqa: ANN401
        calls.append(True)
        return len(calls) > 1 and real(paragraphs, lines)

    monkeypatch.setattr(paragraph_edit, "has_line_parents", flaky)

    response = desk.client.get(f"/api/bundles/{desk.bundle_id}/paragraphs/object-preview", params={"line_id": figure}, headers=OWNER)

    assert response.status_code == 200, response.text
    assert len(calls) == 2
