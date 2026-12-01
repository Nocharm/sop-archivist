"""한/영 짝째 잇기의 서버 규칙(F1, 공용 계약 C1) — 같은 짝의 출처는 하나로 센다. 화면 사본 pair-link-model.ts countChangeSources(rule-cases.json pair_link)."""

from collections import Counter, defaultdict
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.groups import select_in_chunks
from app.sop.models import TargetSentence, UnitPairMember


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


# --- 짝째 잇기 계획 — 화면 pair-link-model.ts planPairLink의 서버 사본(rule-cases.json pair_plan). 일괄 수락이 부른다 ---

_LANGUAGES = frozenset({"ko", "en"})
_DEAD = frozenset({"delete", "move_external"})


@dataclass(frozen=True)
class PairLinkOld:
    id: int
    lang: str
    pair_id: int | None
    disposition: str | None = None  # 지금 처분 — 짝 안에 살아 있는 단위가 있으면 삭제·이동한 단위는 싣지 않는다


@dataclass(frozen=True)
class PairLinkNew:
    key: int
    lang: str
    partner_target_id: int | None = None  # 같은 New 문서의 한/영 짝 상대 — 고른 New에 없으면 다른 언어로 더한다


@dataclass(frozen=True)
class PairLinkMove:
    unit_id: int
    from_key: int
    to_key: int


@dataclass(frozen=True)
class PairLinkPlan:
    sources_by_target: dict[int, list[int]]  # New → 출처로 실을 Old 단위(같은 언어 먼저)
    translation_targets: frozenset[int]  # 다른 언어 Old가 실리는 New(번역 이음)
    moved: list[PairLinkMove]  # 다른 New에 이어져 있다가 이번 New로 옮겨 가는 이음


def collect_pair_units(olds: Sequence[PairLinkOld], pool: Sequence[PairLinkOld] = ()) -> list[PairLinkOld]:
    """이음에 실을 Old 단위 — 고른 단위와 그 짝 전부(F1-R1). 짝 안에 살아 있는 단위가 있으면 삭제·이동한 단위는 뺀다(되살리지 않는다)."""
    picked: dict[int, PairLinkOld] = {}
    for unit in olds:
        picked.setdefault(unit.id, unit)
    pairs = {unit.pair_id for unit in picked.values() if unit.pair_id is not None}
    for unit in pool:
        if unit.pair_id is not None and unit.pair_id in pairs:
            picked.setdefault(unit.id, unit)
    units = list(picked.values())

    def group_of(unit: PairLinkOld) -> tuple[str, int]:
        return ("unit", unit.id) if unit.pair_id is None else ("pair", unit.pair_id)

    living = {group_of(unit) for unit in units if unit.disposition not in _DEAD}
    return [unit for unit in units if unit.disposition not in _DEAD or group_of(unit) not in living]


def _expand_partners(news: Sequence[PairLinkNew]) -> list[tuple[int, str]]:
    """고른 New와 그 짝 상대 — 상대가 고른 것에 없으면 다른 언어(ko ↔ en)로 더한다."""
    out: dict[int, str] = {}
    for item in news:
        out.setdefault(item.key, item.lang)
    for item in news:
        partner_lang = {"ko": "en", "en": "ko"}.get(item.lang)
        if item.partner_target_id is not None and partner_lang is not None:
            out.setdefault(item.partner_target_id, partner_lang)
    return list(out.items())


def plan_pair_link(
    olds: Sequence[PairLinkOld],
    news: Sequence[PairLinkNew],
    pool: Sequence[PairLinkOld] = (),
    links: Mapping[int, Sequence[int]] | None = None,
) -> PairLinkPlan:
    """짝째 잇기 계획(F1-R1~R4) — 같은 언어 New가 있으면 언어끼리, 없는 언어의 Old는 고른 New 모두에(번역 이음).

    Old에 없는 언어의 New는 줄 단위 모두가 출처다(번역). 짝을 풀지 않는다 — release_unit_ids를 만들지 않는다.
    """
    units = collect_pair_units(olds, pool)
    targets = _expand_partners(news)
    new_langs = {lang for _, lang in targets}
    sources_by_target: dict[int, list[int]] = {}
    translation: set[int] = set()
    for key, lang in targets:
        same = [unit for unit in units if unit.lang == lang]
        strays = [unit for unit in units if unit.lang != lang and unit.lang not in new_langs]
        sources = [*same, *strays] if same else units
        sources_by_target[key] = [unit.id for unit in sources]
        if lang in _LANGUAGES and any(unit.lang in _LANGUAGES and unit.lang != lang for unit in sources):
            translation.add(key)
    moved: list[PairLinkMove] = []
    for unit in units:
        nexts = [key for key, _ in targets if unit.id in sources_by_target[key]]
        if not nexts:
            continue
        moved += [
            PairLinkMove(unit.id, from_key, nexts[0])
            for from_key in (links or {}).get(unit.id, ())
            if from_key not in nexts
        ]
    return PairLinkPlan(sources_by_target, frozenset(translation), moved)


async def load_partner_targets(session: AsyncSession, targets: Collection[TargetSentence]) -> dict[int, TargetSentence]:
    """입구 2 새 문장 → 같은 New 문서의 한/영 짝 상대가 만든 새 문장(written._find_partner_targets와 같은 규칙: 짝이 두 단위이고 둘 다 문장이 있을 때)."""
    own = {target.new_unit_id: target for target in targets if target.new_unit_id is not None}
    if not own:
        return {}
    members: dict[int, set[int]] = defaultdict(set)
    for pair_id, unit_id in await select_in_chunks(
        session,
        lambda chunk: select(UnitPairMember.pair_id, UnitPairMember.unit_id).where(
            UnitPairMember.pair_id.in_(select(UnitPairMember.pair_id).where(UnitPairMember.unit_id.in_(chunk)))
        ),
        list(own),
    ):
        members[pair_id].add(unit_id)
    others = {unit_id for unit_ids in members.values() for unit_id in unit_ids} - set(own)
    by_unit = dict(own)
    for (row,) in await select_in_chunks(
        session,
        lambda chunk: select(TargetSentence).where(
            TargetSentence.new_unit_id.in_(chunk), TargetSentence.parent_target_id.is_(None)
        ),
        others,
    ):
        by_unit.setdefault(row.new_unit_id, row)
    partners: dict[int, TargetSentence] = {}
    for unit_ids in members.values():
        if len(unit_ids) != 2 or not unit_ids <= by_unit.keys():
            continue
        first, second = (by_unit[unit_id] for unit_id in unit_ids)
        if first.new_unit_id in own:
            partners[first.id] = second
        if second.new_unit_id in own:
            partners[second.id] = first
    return partners
