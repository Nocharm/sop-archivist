"""새로 더함(To-be에만 있는 내용) 시험 공용 — 두 쪽 문서를 올린 묶음 하나에서 보내고 · 표시하고 · 되돌리고 · 읽는다. 문단은 label로, 줄은 첫 글로 부른다."""

from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.models import Bundle, DocLine, Mapping
from app.sop.tobe_coverage import RemainingItem, list_remaining
from tests.access_helpers import run_in_session
from tests.paragraph_edit_helpers import Desk, build_procedure
from tests.sop_helpers import OWNER

TOBE_NAME = "SYNTHETIC_SOP-QA-2001 To be.docx"


class MarkDesk:
    """As-is · To-be 문서 하나씩 — 고르지 않으면 둘 다 합성 절차(문단 "1" · "2" [제목, Alpha, Beta, Gamma] · "3")."""

    def __init__(self, client: TestClient, *, asis: bytes | None = None, tobe: bytes | None = None, output_lang: str = "en") -> None:
        self.client = client
        self.desk = Desk(client, output_lang=output_lang)
        self.bundle_id = self.desk.bundle_id
        self.asis = self.desk.upload(asis or build_procedure(), "asis")
        self.tobe = self.desk.upload(tobe or build_procedure(), "tobe", name=TOBE_NAME)

    # --- 이름으로 찾기 ---

    def paragraph(self, label: str, side: str = "tobe") -> int:
        """보이는 문단 — WI는 다른 언어 쪽에 같은 label의 숨은 문단이 있다."""
        document = self.desk.read(self.tobe if side == "tobe" else self.asis)
        return next(item["id"] for item in document["paragraphs"] if item["label"] == label and not item["hidden"])

    def line(self, start: str, side: str = "tobe") -> int:
        return self.desk.line(start, self.tobe if side == "tobe" else self.asis)

    # --- 쓰기 ---

    def post(self, *ops: dict[str, Any], revision: int | None = None, headers: dict[str, str] = OWNER):  # noqa: ANN201 -- httpx 응답
        body = {"revision": self.desk.revision if revision is None else revision, "ops": list(ops)}
        return self.client.post(f"/api/bundles/{self.bundle_id}/mappings/save", json=body, headers=headers)

    def save(self, *ops: dict[str, Any], headers: dict[str, str] = OWNER) -> dict[str, Any]:
        response = self.post(*ops, headers=headers)
        assert response.status_code == 200, response.text
        return response.json()

    def send(self, source: str, *targets: str, op: str = "set", headers: dict[str, str] = OWNER) -> dict[str, Any]:
        """As-is 문단을 To-be 문단들로."""
        return self.save({
            "op": op, "sources": [{"kind": "paragraph", "id": self.paragraph(source, "asis")}],
            "targets": [{"kind": "paragraph", "id": self.paragraph(target)} for target in targets],
        }, headers=headers)

    def mark(self, mark: str, *labels: str, headers: dict[str, str] = OWNER) -> dict[str, Any]:
        """To-be 문단들을 Excel에 싣거나(added) 뺀다(no_row)."""
        return self.save({"op": "mark", "mark": mark, "paragraph_ids": [self.paragraph(label) for label in labels]}, headers=headers)

    def edit_mark(self, mapping_id: int, **fields: Any) -> dict[str, Any]:
        return self.save({"op": "edit_row", "mapping_id": mapping_id, **fields})

    def send_line(self, source: str, start: str, op: str = "set") -> dict[str, Any]:
        """As-is 문단을 그 글로 시작하는 To-be 줄로."""
        return self.save({
            "op": op, "sources": [{"kind": "paragraph", "id": self.paragraph(source, "asis")}],
            "targets": [{"kind": "line", "id": self.line(start)}],
        })

    def clear(self, source: str) -> dict[str, Any]:
        return self.save({"op": "clear", "sources": [{"kind": "paragraph", "id": self.paragraph(source, "asis")}]})

    def undo(self, headers: dict[str, str] = OWNER):  # noqa: ANN201 -- httpx 응답
        return self.client.post(f"/api/bundles/{self.bundle_id}/mappings/undo", json={"revision": self.desk.revision}, headers=headers)

    def insert_mark(self, mark: str, paragraph_id: int, *, line_id: int | None = None) -> int:
        """표시 행을 DB에 바로 넣는다(쓰기 길을 거치지 않고) — 새지 않기 · 판정 시험."""

        async def _insert(session: AsyncSession) -> int:
            row = Mapping(
                bundle_id=self.bundle_id, source_kind=mark, source_id=paragraph_id, target_kind="paragraph" if line_id is None else "line",
                target_paragraph_id=paragraph_id if line_id is None else None, target_line_id=line_id, position=0,
                justification_extra="", origin="human", created_by="qa.member", updated_by="qa.member",
            )
            session.add(row)
            await session.commit()
            return row.id

        return run_in_session(_insert)

    # --- 읽기 ---

    def get(self, path: str, headers: dict[str, str] = OWNER) -> Any:  # noqa: ANN401 -- JSON
        response = self.client.get(f"/api/bundles/{self.bundle_id}{path}", headers=headers)
        assert response.status_code == 200, response.text
        return response.json()

    def remaining(self, side_doc: int | None = None) -> dict[str, tuple[str, list[str]]]:
        """남은 것 — label → (종류, 그 줄들의 글), 목록 차례. label 없는 문단은 제목으로 부른다."""

        async def _load(session: AsyncSession) -> tuple[list[RemainingItem], dict[int, str]]:
            items = await list_remaining(session, await session.get_one(Bundle, self.bundle_id))
            ids = [line_id for item in items for line_id in item.line_ids]
            return items, dict((await session.execute(select(DocLine.id, DocLine.text).where(DocLine.id.in_(ids)))).tuples().all())

        items, texts = run_in_session(_load)
        return {
            item.paragraph.label or item.paragraph.title: (item.kind, [texts[line_id] for line_id in item.line_ids])
            for item in items if side_doc is None or item.paragraph.document_id == side_doc
        }

    def marks(self) -> list[tuple[str, int | None, int | None]]:
        """(표시, To-be 문단, To-be 줄) — DB 그대로, id 차례."""
        return [(kind, paragraph_id, line_id) for kind, _, _, paragraph_id, line_id in self.desk.targets() if kind in ("added", "no_row")]

    def mark_rows(self) -> list[dict[str, Any]]:
        """표시 행의 값 전부(누가 · 언제 고쳤는지만 빼고) — 되돌린 뒤 처음과 같은지 견준다."""

        async def _load(session: AsyncSession) -> list[dict[str, Any]]:
            rows = await session.scalars(
                select(Mapping).where(Mapping.bundle_id == self.bundle_id, Mapping.source_kind.in_(("added", "no_row"))).order_by(Mapping.id)
            )
            return [
                {name: getattr(row, name) for name in Mapping.__table__.columns.keys() if name not in ("updated_by", "updated_at")}
                for row in rows
            ]

        return run_in_session(_load)
