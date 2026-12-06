"""보이는 To-be 마디만 읽는 한 길(G15) — 앞 섹션에 합쳐 숨긴 마디(tobe_nodes.retired_edit_id, 2026-12-06 명세 ③)를 거른다.

마디를 섹션 목록으로 읽는 곳(나무 · 원본 자리 · 추천 색인 · Excel · 아이콘 자리 · 예시 · 매핑 저장 대상 · 바뀌지 않음 · Seed)은 모두
`select_live_nodes`로 시작한다 — `select(TobeNode…)`를 새로 쓰면 `tests/test_invariants.py`가 잡는다. 숨긴 마디까지 읽어야 하는 곳은
구조 고침과 그 되돌리기(`tobe_edit.py`), 그리고 여기의 가름 함수(매핑 저장 · As-is 손질 되돌리기가 숨긴 마디를 다른 사유로 거절)뿐이다. 숨긴 마디에는 줄 · 아랫마디 · 매핑이 남지 않는다(합칠 때 앞 섹션으로 옮긴다).
"""

from collections.abc import Collection
from typing import Any

from sqlalchemy import Select, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.constants import TOBE_SIDE
from app.sop.models import Document, TobeNode


def select_live_nodes(*entities: Any) -> Select[Any]:
    """`select(*entities)`에 "숨기지 않은 마디만"을 더한 질의 — 칸 고르기 · 조인 · 거름은 부르는 쪽이 잇는다."""
    return select(*entities).where(TobeNode.retired_edit_id.is_(None))


async def split_unlisted_nodes(session: AsyncSession, node_ids: Collection[int]) -> tuple[set[int], set[int]]:
    """그 마디들 가운데 (지워진 것, 앞 섹션에 합쳐 숨긴 것) — 기록의 매핑을 되살리는 되돌리기(As-is 손질)가 둘을 가른다: 지워진 마디의
    매핑은 마디와 함께 사라졌고(FK CASCADE) 숨긴 마디의 매핑은 합치기가 앞 섹션으로 옮겼다(그대로 되살리면 숨긴 마디로 간다)."""
    if not node_ids:
        return set(), set()
    found = dict((await session.execute(
        select(TobeNode.id, TobeNode.retired_edit_id).where(TobeNode.id.in_(list(node_ids)))
    )).tuples().all())
    return set(node_ids) - set(found), {node_id for node_id, retired in found.items() if retired is not None}


async def find_retired_nodes(session: AsyncSession, bundle_id: int, node_ids: Collection[int]) -> set[int]:
    """이 묶음 To-be 마디들 가운데 앞 섹션에 합쳐 숨긴 것 — 매핑 저장이 "없는 마디"와 "합쳐진 마디"를 다른 사유로 거절하려고 읽는다.
    묶음으로 거른다: 다른 묶음의 마디 id를 넣어 숨김 여부를 캐 보지 못하게(존재 여부가 새지 않게)."""
    if not node_ids:
        return set()
    return set(await session.scalars(
        select(TobeNode.id)
        .join(Document, Document.id == TobeNode.document_id)
        .where(
            TobeNode.id.in_(list(node_ids)), TobeNode.retired_edit_id.is_not(None),
            Document.bundle_id == bundle_id, Document.side == TOBE_SIDE,
        )
    ))
