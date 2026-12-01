"""한/영 짝째 잇기의 서버 규칙(F1, 공용 계약 C1) — 같은 짝의 출처는 하나로 센다. 화면 사본 pair-link-model.ts countChangeSources(rule-cases.json pair_link)."""

from collections import Counter
from collections.abc import Collection, Mapping, Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.groups import select_in_chunks
from app.sop.models import UnitPairMember


def count_change_sources(
    source_unit_ids: Sequence[int], pair_of: Mapping[int, int], lang_of: Mapping[int, str] | None = None
) -> int:
    """변경 종류가 세는 출처 수 — pair_of(단위 → 짝 id)가 같은 단위들은 하나다. 짝 KO+EN을 한 New에 이어도 합침이 아니다.

    lang_of(단위 → 언어)를 주면 한 짝 안의 같은 언어 단위는 따로 센다 — 문단 짝(한글 두 문장 ↔ 영어 두 문장)의 한글 둘을 한 New에
    이으면 합침이다(짝마다 언어별 수 가운데 큰 것). decisions._decide_change_type과 AI 쪽 사본(apply.decide_ai_change_type ·
    match_jobs._get_group_shape)이 이 함수로 세고 lang_of를 준다.
    """
    sides: Counter[tuple[tuple[str, int], object]] = Counter()
    for unit_id in dict.fromkeys(source_unit_ids):
        if unit_id not in pair_of:
            sides[(("unit", unit_id), None)] += 1
            continue
        # 언어를 모르면 짝 안의 단위마다 따로 칸을 두어 짝 하나를 1로 센다
        sides[(("pair", pair_of[unit_id]), unit_id if lang_of is None else lang_of.get(unit_id))] += 1
    widest: dict[tuple[str, int], int] = {}
    for (group, _), count in sides.items():
        widest[group] = max(widest.get(group, 0), count)
    return sum(widest.values())


def pick_change_source(source_unit_ids: Sequence[int], lang: str, lang_of: Mapping[int, str]) -> int:
    """출처를 하나로 센 새 문장의 견줄 출처 — 새 문장과 같은 언어 단위, 없으면 첫 출처. 다른 언어 짝은 번역 이음이라 견주지 않는다."""
    return next((unit_id for unit_id in source_unit_ids if lang_of.get(unit_id) == lang), source_unit_ids[0])


async def load_pair_of(session: AsyncSession, unit_ids: Collection[int]) -> dict[int, int]:
    """단위 → 한/영 짝 id(제안 · 확정 모두) — 짝 없는 단위는 키가 없다."""
    return {
        unit_id: pair_id
        for unit_id, pair_id in await select_in_chunks(
            session,
            lambda chunk: select(UnitPairMember.unit_id, UnitPairMember.pair_id).where(UnitPairMember.unit_id.in_(chunk)),
            unit_ids,
        )
    }
