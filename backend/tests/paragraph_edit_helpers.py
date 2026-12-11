"""문단 조작 시험 공용 — 합성 묶음에 문서를 올리고, 조작 · 되돌리기를 보내고, 문단 · 줄 · 매핑을 글로 읽는다(두 쪽 같은 길)."""

from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.models import DocLine, Mapping
from app.sop.paragraph_store import find_broken_paragraphs
from tests.access_helpers import run_in_session
from tests.docx_factory import build_docx, p
from tests.golden.asis_cases import MEDIA, STEP_NUMBERING, STYLES, h
from tests.sop_helpers import OWNER, create_bundle, get_bundle

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
# 문단 셋 — "1" [제목, 한 줄], "2" [제목, Alpha, Beta, Gamma], "3" [제목, 한 줄]. 계획의 P = [a, b, c, d]가 "2"다
PROCEDURE = (
    h("1. Purpose") + p("Purpose line one.")
    + h("2. Procedure") + p("Alpha step text.") + p("Beta step text.") + p("Gamma step text.")
    + h("3. Records") + p("Keep the records.")
)


def build_procedure() -> bytes:
    return build_docx(PROCEDURE, styles=STYLES, numbering=STEP_NUMBERING, media=MEDIA)


class Desk:
    """합성 묶음 하나 — 문서를 올리고(쪽마다), 조작을 보내고, 문단 · 줄을 글로 읽는다. 문서를 고르지 않으면 처음 올린 문서다."""

    def __init__(self, client: TestClient, *, output_lang: str = "en") -> None:
        self.client = client
        self.bundle_id = create_bundle(client, output_lang=output_lang)["id"]
        self.docs: list[int] = []
        self.sides: dict[int, str] = {}

    def upload(self, data: bytes, side: str = "asis", name: str = "SYNTHETIC_SOP-QA-0101 Edit.docx") -> int:
        response = self.client.post(
            f"/api/bundles/{self.bundle_id}/documents", data={"side": side}, files={"file": (name, data, DOCX_TYPE)},
            headers=OWNER,
        )
        assert response.status_code == 201, response.text
        document_id = response.json()["document"]["id"]
        self.docs.append(document_id)
        self.sides[document_id] = side
        return document_id

    @property
    def revision(self) -> int:
        return get_bundle(self.client, self.bundle_id)["revision"]

    def read(self, doc: int | None = None) -> dict:
        document_id = doc or self.docs[0]
        response = self.client.get(
            f"/api/bundles/{self.bundle_id}/paragraphs", params={"side": self.sides[document_id]}, headers=OWNER
        )
        assert response.status_code == 200, response.text
        return next(item for item in response.json()["documents"] if item["id"] == document_id)

    def outline(self, doc: int | None = None) -> list[tuple[str, list[str]]]:
        """(문단 label, 줄 글들) — 문서 차례, 숨은 줄 포함."""
        document = self.read(doc)
        return [
            (paragraph["label"], [line["text"] for line in document["lines"] if line["paragraph_id"] == paragraph["id"]])
            for paragraph in document["paragraphs"]
        ]

    def paragraph(self, label: str, doc: int | None = None) -> dict:
        return next(paragraph for paragraph in self.read(doc)["paragraphs"] if paragraph["label"] == label)

    def line(self, start: str, doc: int | None = None) -> int:
        return next(line["id"] for line in self.read(doc)["lines"] if line["text"].startswith(start))

    def lines_of(self, paragraph_id: int, doc: int | None = None) -> list[int]:
        return [line["id"] for line in self.read(doc)["lines"] if line["paragraph_id"] == paragraph_id]

    def post(
        self, op: str, line_ids: list[int], *, doc: int | None = None, revision: int | None = None, confirm: bool = False,
        headers: dict[str, str] = OWNER, **payload: Any,
    ):  # noqa: ANN201 -- httpx 응답
        body = {
            "op": op, "document_id": doc or self.docs[0], "line_ids": line_ids,
            "base_revision": self.revision if revision is None else revision, "confirm": confirm, "payload": payload,
        }
        return self.client.post(f"/api/bundles/{self.bundle_id}/paragraph-edits", json=body, headers=headers)

    def edit(self, op: str, line_ids: list[int], **body: Any) -> dict:
        response = self.post(op, line_ids, **body)
        assert response.status_code == 200, response.text
        return response.json()

    def undo(self, *, doc: int | None = None, revision: int | None = None, headers: dict[str, str] = OWNER):  # noqa: ANN201 -- httpx 응답
        body = {"document_id": doc or self.docs[0], "base_revision": self.revision if revision is None else revision}
        return self.client.post(f"/api/bundles/{self.bundle_id}/paragraph-edits/undo", json=body, headers=headers)

    def save_mapping(self, kind: str, source_id: int, target: dict[str, Any]) -> None:
        body = {"revision": self.revision, "ops": [{"op": "set", "sources": [{"kind": kind, "id": source_id}], "targets": [target]}]}
        response = self.client.post(f"/api/bundles/{self.bundle_id}/mappings/save", json=body, headers=OWNER)
        assert response.status_code == 200, response.text

    def clear_mapping(self, kind: str, source_id: int) -> None:
        body = {"revision": self.revision, "ops": [{"op": "clear", "sources": [{"kind": kind, "id": source_id}]}]}
        response = self.client.post(f"/api/bundles/{self.bundle_id}/mappings/save", json=body, headers=OWNER)
        assert response.status_code == 200, response.text

    def mappings(self) -> list[tuple[int, str, int, str, int | None]]:
        """(id, 대상 종류, 대상 id, To-be 종류, To-be 문단) — DB 그대로."""

        async def _load(session: AsyncSession) -> list[tuple[int, str, int, str, int | None]]:
            rows = await session.execute(
                select(Mapping.id, Mapping.source_kind, Mapping.source_id, Mapping.target_kind, Mapping.target_paragraph_id)
                .where(Mapping.bundle_id == self.bundle_id).order_by(Mapping.id)
            )
            return [tuple(row) for row in rows]

        return run_in_session(_load)

    def targets(self) -> list[tuple[str, int, str, int | None, int | None]]:
        """(출처 종류, 출처 id, 대상 종류, To-be 문단, To-be 줄) — DB 그대로, id 차례."""

        async def _load(session: AsyncSession) -> list[tuple[str, int, str, int | None, int | None]]:
            rows = await session.execute(
                select(Mapping.source_kind, Mapping.source_id, Mapping.target_kind, Mapping.target_paragraph_id, Mapping.target_line_id)
                .where(Mapping.bundle_id == self.bundle_id).order_by(Mapping.id)
            )
            return [tuple(row) for row in rows]

        return run_in_session(_load)

    def stored_lines(self, doc: int | None = None) -> list[tuple[Any, ...]]:
        """(id, 글, 범위, 번호, 문단, 숨김, 차례) — 되돌린 뒤 처음과 같은지 견주는 꼴."""
        document_id = doc or self.docs[0]

        async def _load(session: AsyncSession) -> list[tuple[Any, ...]]:
            rows = await session.execute(
                select(DocLine.id, DocLine.text, DocLine.spans, DocLine.number, DocLine.paragraph_id, DocLine.hidden, DocLine.order_index)
                .where(DocLine.document_id == document_id).order_by(DocLine.order_index, DocLine.id)
            )
            return [tuple(row) for row in rows]

        return run_in_session(_load)

    def broken(self) -> list[int]:
        return run_in_session(lambda session: find_broken_paragraphs(session, self.docs))
