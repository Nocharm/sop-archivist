"""도형 흐름도 그림 — 문서 마지막 추출의 도형 그림 블록을 목록으로 읽고, 하나를 PNG로 그린다(Preview 간이 그림). 글은 로그에 남기지 않는다."""

import asyncio

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.drawing_image import render_drawing_png
from app.sop.errors import raise_rule
from app.sop.extract.drawing import SIGNAL_DRAWING
from app.sop.models import Block, Document, Extraction


class DrawingOut(BaseModel):
    key: int  # 마지막 추출의 블록 seq — 문서 안에서 하나
    xml_path: str
    index: int  # 같은 xml_path 문단 안에서 몇 번째 도형 그림인지(0부터)
    w: int  # EMU 그대로
    h: int


async def _load_drawing_blocks(session: AsyncSession, document: Document) -> list[Block]:
    """마지막 추출에서 도형 신호가 있는 그림 블록을 seq 순으로. 추출이 없으면 빈 목록."""
    extraction_id = await session.scalar(
        select(Extraction.id).where(Extraction.document_id == document.id).order_by(Extraction.id.desc()).limit(1)
    )
    if extraction_id is None:
        return []
    blocks = await session.scalars(
        select(Block).where(Block.extraction_id == extraction_id, Block.kind == "figure").order_by(Block.seq)
    )
    return [block for block in blocks if isinstance(block.signals, dict) and block.signals.get(SIGNAL_DRAWING)]


async def list_drawings(session: AsyncSession, document: Document) -> list[DrawingOut]:
    seen: dict[str, int] = {}
    rows: list[DrawingOut] = []
    for block in await _load_drawing_blocks(session, document):
        drawing = block.signals[SIGNAL_DRAWING]
        index = seen.get(block.xml_path, 0)
        seen[block.xml_path] = index + 1
        rows.append(DrawingOut(
            key=block.seq, xml_path=block.xml_path, index=index, w=int(drawing.get("w", 0)), h=int(drawing.get("h", 0)),
        ))
    return rows


async def render_drawing(session: AsyncSession, document: Document, key: int) -> bytes:
    """key의 도형 그림을 PNG로 — 없거나 재료가 틀려 못 그리면 404 drawing_not_found."""
    block = next((block for block in await _load_drawing_blocks(session, document) if block.seq == key), None)
    if block is None:
        raise_rule(404, "drawing_not_found")
    try:
        # 그리기는 CPU 일이라 이벤트 루프를 붙들지 않게 스레드로
        return await asyncio.to_thread(render_drawing_png, block.signals[SIGNAL_DRAWING])
    except ValueError:
        raise_rule(404, "drawing_not_found")
