"""To-be 문단에 건 표시 — 새로 더함(added, 결과 Excel의 "-" 행)과 뺌(no_row, 행이 필요 없음). 매핑 표에 As-is 종류 둘로 산다(새로 더함 설계
§4 — 저장 · 되돌리기 · 두 칸의 길을 그대로 쓴다). 매핑을 읽는 곳은 is_asis_row()로 걸러 표시를 As-is 행으로 세지 않고, 표시가 필요한 곳만
load_marks로 읽는다.

표시 행의 source_id는 표시할 때의 To-be 문단 id로 되돌리기의 열쇠일 뿐이다 — 줄 표시는 줄을 따라 다른 문단으로 갈 수 있어, 문단으로 묶을 때는
늘 지금 대상의 문단을 본다.
"""

from sqlalchemy import ColumnElement, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.constants import ASIS_SOURCE_KINDS, MARK_KINDS
from app.sop.models import Mapping


def is_asis_row() -> ColumnElement[bool]:
    """As-is 대상의 행인가(표시가 아닌가) — mappings를 읽는 질의의 조건."""
    return Mapping.source_kind.in_(ASIS_SOURCE_KINDS)


async def load_marks(session: AsyncSession, bundle_id: int) -> list[Mapping]:
    """묶음의 표시 행(id 차례)."""
    return list(await session.scalars(
        select(Mapping).where(Mapping.bundle_id == bundle_id, Mapping.source_kind.in_(MARK_KINDS)).order_by(Mapping.id)
        .execution_options(populate_existing=True)
    ))
