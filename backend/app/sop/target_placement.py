"""새 문장을 문서 안 순서에 끼워 넣는 자리 계산 — 새로 놓이는 짝·번역의 기본 번호 표시와 순서(제품 명세 §7.13 섹션 번호, O10), manual_order 문서에서 번역을 출처 바로 뒤에 둔다."""

import asyncio
from collections import defaultdict
from collections.abc import Collection, Sequence
from dataclasses import dataclass
from typing import cast

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.constants import NUMBER_BULLET, NUMBER_OMITTED, NUMBERED, SLOT_HEADING, NumberStyle
from app.sop.events import record_event
from app.sop.models import TargetDoc, TargetSentence
from app.sop.outline import DocOutline
from app.sop.outputs import list_target_order
from app.sop.segment import NEUTRAL
from app.sop.snapshot import load_bundle_snapshot

ENGLISH = "en"

Spot = tuple[int, str | None, int | None, str | None]  # 새 문서·칸 키·WI 단계·부분 — 기본값이 "같은 칸"으로 보는 범위


@dataclass(frozen=True)
class NewTarget:
    """저장이 새로 만드는 새 문장 하나(칸 새 문장 아님) — 기본 표시와 붙일 순서를 정하는 재료."""

    key: str  # 저장 요청의 TargetIn.key
    place: Spot
    meaning: int  # 첫 출처 단위의 짝 id, 짝 없으면 -단위 id
    lang: str
    source_unit_id: int  # 첫 출처 단위
    is_translation: bool  # 결정된 변경 종류가 translated
    source_placed: bool  # 같은 자리에 같은 출처 단위의 번역 아닌 기존 새 문장이 있다
    # 그 자리의 기본 번호 표시 — SOP는 골격 항목의 default_style(템플릿은 6장·부록만 번호, 나머지는 글머리 기호), WI는 번호
    default_style: NumberStyle = NUMBERED


@dataclass(frozen=True)
class Arranged:
    key: str
    number_style: NumberStyle
    after_existing_source: bool  # manual_order 문서에서 기존 출처 바로 뒤에 끼운다


def get_default_style(outline: DocOutline, slot_key: str | None) -> NumberStyle:
    """그 자리에 새로 놓이는 줄의 기본 번호 표시 — SOP는 골격 항목의 default_style, 골격 항목이 아닌 자리(WI 단계·절 경로)는 번호."""
    item = outline.find(slot_key) if slot_key is not None else None
    return cast(NumberStyle, item.default_style) if item is not None else NUMBERED


def restyle_moved(style: str, outline: DocOutline, slot_key: str | None) -> str:
    """다른 절로 옮긴 기존 줄의 번호 표시 — 번호·글머리 기호는 도착한 절의 기본 표시로 바꾸고, 생략·주석은 그 줄의 성격이라 그대로 둔다.

    저장(decisions)과 순서 바꾸기(routers/sop_outputs)가 함께 쓴다(사용자 결정 2026-11-17 — 계획 "확인받을 것" 8).
    """
    # 확인 필요: SOP 절이 아닌 자리(WI 단계)로 옮긴 줄은 표시를 그대로 둔다 — 글머리 기호 줄이 WI로 가면 글머리 기호로 남는다.
    # WI의 기본(번호)으로 바꿀지는 정해지지 않았다(계획은 "WI는 그대로"라고만 한다)
    if slot_key is None or style not in (NUMBERED, NUMBER_BULLET):
        return style
    return get_default_style(outline, slot_key)


def arrange_new_targets(items: Sequence[NewTarget]) -> list[Arranged]:
    """새로 놓이는 새 문장의 기본 표시와 순서 — 돌려준 순서가 끝에 붙일 순서다(제품 명세 §7.13 섹션 번호 기본값·나중 번역).

    자리별로 의미가 처음 나온 순서를 지키고, 한 의미 안에서는 번역 아닌 문장을 영어 먼저, 번역은 같은 출처 바로 뒤(없으면
    의미 끝)에 둔다. 결과물 C의 정렬 키(outputs._get_item_key)와 같은 순서라 manual_order 문서에서도 같은 모습이 된다.
    """
    by_place: dict[Spot, dict[int, list[NewTarget]]] = {}
    for item in items:
        by_place.setdefault(item.place, {}).setdefault(item.meaning, []).append(item)
    return [
        arranged
        for meanings in by_place.values()
        for group in meanings.values()
        for arranged in _arrange_meaning(group)
    ]


def _arrange_meaning(group: list[NewTarget]) -> list[Arranged]:
    """한 자리·한 의미 — 한/영 짝이 함께 처음 놓이면 첫 영어만 그 자리의 기본 표시(번호나 글머리 기호), 나머지는 생략(1:N이면 영어들 다음 한글들)."""
    ordered = sorted((item for item in group if not item.is_translation), key=lambda item: item.lang != ENGLISH)
    here = {item.source_unit_id for item in ordered}
    for item in group:
        if item.is_translation:
            # 같은 출처의 앞 번역이 이미 들었으면 그 뒤 — 번역끼리는 보낸 순서
            at = len(ordered)
            if item.source_unit_id in here:
                at = max(i for i, other in enumerate(ordered) if other.source_unit_id == item.source_unit_id) + 1
            ordered.insert(at, item)
    langs = {item.lang for item in group if not item.is_translation}
    # 짝 id는 양수 — 짝 없는 단위(-단위 id)가 두 언어 문장의 출처여도 짝이 아니라서 번호
    is_pair_together = group[0].meaning > 0 and ENGLISH in langs and bool(langs - {ENGLISH, NEUTRAL})
    arranged = []
    for index, item in enumerate(ordered):
        if is_pair_together:
            style = item.default_style if index == 0 else NUMBER_OMITTED  # 영어가 앞으로 와서 첫 줄이 첫 영어다
        elif item.is_translation and (item.source_unit_id in here or item.source_placed):
            style = NUMBER_OMITTED
        else:
            style = item.default_style
        is_inserted = item.is_translation and item.source_placed and item.source_unit_id not in here
        arranged.append(Arranged(item.key, style, is_inserted))
    return arranged


async def insert_after(session: AsyncSession, source: TargetSentence) -> int:
    """출처 뒤 새 문장을 한 칸씩 밀고 출처 바로 뒤 order_index를 돌려준다 — 칸 새 문장은 순서에 들지 않아 건드리지 않는다.

    문서가 manual_order일 때만 부른다(아니면 순서는 결과물이 정한다). 묶음 잠금 안에서 부르므로 한 번의 UPDATE로 충분하다.
    """
    await session.execute(
        update(TargetSentence)
        .where(
            TargetSentence.target_doc_id == source.target_doc_id,
            TargetSentence.parent_target_id.is_(None),
            TargetSentence.order_index > source.order_index,
        )
        .values(order_index=TargetSentence.order_index + 1)
    )
    return source.order_index + 1


async def open_gap(session: AsyncSession, target_doc_id: int, at: int, count: int) -> None:
    """order_index가 at 이상인 그 문서의 최상위 새 문장을 count칸 민다 — insert_after와 같은 조건, 묶음 잠금 안에서 부른다."""
    await session.execute(
        update(TargetSentence)
        .where(
            TargetSentence.target_doc_id == target_doc_id,
            TargetSentence.parent_target_id.is_(None),
            TargetSentence.order_index >= at,
        )
        .values(order_index=TargetSentence.order_index + count)
    )


async def _list_computed_order(session: AsyncSession, bundle_id: int, target_doc_id: int) -> list[int]:
    """순서를 굳히지 않은 문서에서 결과물 C가 보일 순서 — 숨긴 구역의 새 문장도 제자리에 넣어 읽는다(풀면 그 자리로 돌아온다)."""
    # 글자를 빼고 읽으면(include_text=False) 같은 세션의 단위 글이 미적재 열이 되어 뒤의 저장이 읽지 못한다
    snap = await load_bundle_snapshot(session, bundle_id, keep_hidden=True)
    return await asyncio.to_thread(list_target_order, snap, target_doc_id)


async def list_stored_order(
    session: AsyncSession, bundle_id: int, doc: TargetDoc, tops: Collection[TargetSentence]
) -> list[int]:
    """그 문서 최상위 새 문장(tops, 숨긴 것 포함)의 지금 순서 — 굳힌 문서는 order_index, 아니면 결과물 C가 보일 순서다.

    쓰기 전에 부른다(스냅숏이 저장된 값을 읽는다). 계산 순서에 없는 줄은 끝에 id 순으로 붙여 하나도 빠지지 않는다.
    """
    if doc.manual_order:
        return [row.id for row in sorted(tops, key=lambda row: (row.order_index, row.id))]
    computed = await _list_computed_order(session, bundle_id, doc.id)
    known = {row.id for row in tops}
    order = [target_id for target_id in computed if target_id in known]
    return [*order, *sorted(known - set(order))]


def merge_hidden_order(current: Sequence[int], shown: Sequence[int]) -> list[int]:
    """사람이 정한 보이는 줄의 순서(shown)에 숨긴 줄을 끼운다 — 숨긴 줄은 지금 순서(current)에서 바로 앞에 있던 보이는 줄 뒤를 따라간다.

    Order 화면은 숨긴 구역의 문장을 보지 못해 보내지 않는다(F9). 앞에 보이는 줄이 없던 숨긴 줄은 맨 앞에 남는다 — 숨김을 풀면 제자리다.
    """
    shown_ids = set(shown)
    followers: dict[int | None, list[int]] = defaultdict(list)
    anchor: int | None = None
    for target_id in current:
        if target_id in shown_ids:
            anchor = target_id
        else:
            followers[anchor].append(target_id)
    return [*followers[None], *(member for target_id in shown for member in (target_id, *followers[target_id]))]


async def freeze_order(session: AsyncSession, bundle_id: int, doc: TargetDoc, actor: str) -> None:
    """지금 결과물 C가 보이는 순서를 order_index로 굳히고 manual_order를 켠다 — PUT /targets/order와 같은 일(끌어다 놓기 설계 §8).

    문서마다 한 번만 도는 길이다(그 뒤로는 manual_order). 칸 제목과 칸 새 문장은 순서가 없어 건드리지 않는다.
    """
    order = await _list_computed_order(session, bundle_id, doc.id)
    rows = {
        row.id: row
        for row in await session.scalars(
            select(TargetSentence).where(
                TargetSentence.target_doc_id == doc.id,
                TargetSentence.parent_target_id.is_(None),
                TargetSentence.kind != SLOT_HEADING,
            )
        )
    }
    for order_index, target_id in enumerate(order):
        rows[target_id].order_index = order_index
    doc.manual_order = True
    record_event(session, bundle_id=bundle_id, actor=actor, action="targets.reorder", target_type="target_doc", target_ids=[doc.id])
