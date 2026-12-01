"""짝 맺기 · 풀기의 이음 맞추기(F2) — 이음이 다른 두 문장을 짝으로 맺을 때 한쪽 이음을 따르게 하고(R2), 번역 이음째 붙은 짝을 풀면 다른 언어를 뺀다(R3).

쓰기는 모두 기존 길을 탄다: 이음을 떼는 것은 detach_units, 잇는 것은 관계 묶음 저장(check_group → save_group)이라 변경 종류 · 닫힘 · 칸 제목 규칙이
그대로다. 따르는 쪽을 놓는 자리는 짝째 잇기 계획 pair_link.plan_pair_link(화면 planPairLink의 사본) — New에 같은 언어 짝 상대 문장이 있으면 그
문장, 없으면 같은 New(번역 이음). 묶음 잠금 · 되돌리기 한 단계 · 커밋은 라우터가 한다.
"""

from collections import defaultdict
from collections.abc import Collection, Iterable, Mapping, Sequence
from typing import Literal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.ai.adoption import reject_suggestions
from app.sop.constants import SLOT_HEADING
from app.sop.decisions import ORIGIN_UNITS, GroupSaveIn, TargetIn, UnitDecisionIn, check_group, save_group
from app.sop.detach import ON_HOLD, detach_units
from app.sop.events import record_event
from app.sop.groups import build_group_out, collect_component, select_in_chunks
from app.sop.models import Bundle, TargetSentence, TargetSource, Unit, UnitDecision
from app.sop.pair_link import PairLinkNew, PairLinkOld, load_partner_targets, plan_pair_link
from app.sop.pair_settle import Fate

PairFollow = Literal["ko", "en", "both"]
_ASSIGNED = "assigned"
_PAIR_SIDES = ("ko", "en")
# 아직 짝이 아닌 단위들을 한 짝으로 계획에 싣는 자리 id — plan_pair_link는 같은 pair_id를 한 짝으로 본다
_PLANNED_PAIR = 0


def list_follow_options(units: Mapping[int, Unit], fates: Mapping[int, Fate]) -> list[PairFollow]:
    """이 짝에 고를 수 있는 따르기 — 한 언어 쪽은 그 쪽의 운명이 하나일 때, '둘 다'는 정한 단위가 모두 이음(배정)일 때다.

    삭제 · 이동과 이음을 둘 다 가질 수는 없다(한 줄의 처분은 늘 하나). '둘 다'는 구성원 모두를 이음이 닿은 새 문서 모두에 실어 운명을
    하나로 만든다(미배정 구성원도 — 1:2 짝의 빈 쪽이 남아 짝이 풀리지 않게). 화면은 409 pair_fates_differ의 follow_options로 고를 단추만 켠다.
    """
    options: list[PairFollow] = [
        lang for lang in _PAIR_SIDES
        if len({fate for unit_id, fate in fates.items() if units[unit_id].lang == lang}) <= 1
    ]
    if all(fate[0] == _ASSIGNED for fate in fates.values()):
        options.append("both")
    return options


async def follow_links(
    session: AsyncSession,
    bundle_id: int,
    units: Mapping[int, Unit],
    fates: Mapping[int, Fate],
    follow: PairFollow,
    actor: str,
    reason: str = "",
) -> None:
    """짝이 될 단위들의 이음을 follow 쪽에 맞춘다 — 짝 행을 만든 뒤(변경 종류가 짝을 하나로 세게) 같은 트랜잭션에서 부른다.

    ko · en: 다른 언어 단위의 지금 판단을 떼고(detach_units — 그 관계 묶음의 나머지는 보류) 따를 쪽의 운명으로 — 삭제 · 이동이면 같은 처분 · 사유,
    이음이면 따를 쪽 New에 언어끼리(짝째 잇기 계획). 따를 쪽이 아직 정하지 않았으면 떼기만 한다.
    both: 아무것도 떼지 않고 구성원 모두를 이음이 닿은 새 문서마다 그 문서의 New에 더한다(이미 그 문서에 이은 단위는 그대로) — 두 이음을
    둘 다에, 미배정 구성원까지 같은 운명으로. 그러면 짝의 단위가 새 문서 둘 이상에 가는 중복 배정이라 사유(reason)가 있어야 한다(없으면 관계
    묶음 저장이 422 invalid_group duplicate_without_reason). ko · en은 따를 쪽의 사유를 따른다.
    따를 쪽 판단이 보류면 저장도 보류(그 사유 그대로)다 — 짝만 맺었는데 확정으로 바뀌거나 보류 사유가 지워지지 않게.
    """
    bundle = await session.get(Bundle, bundle_id)
    by_lang = {lang: [unit_id for unit_id, unit in units.items() if unit.lang == lang] for lang in _PAIR_SIDES}
    if follow == "both":
        members = list(units)
        sides = [(by_lang["ko"], members), (by_lang["en"], members)]
        hold = _read_hold((await _load_decisions(session, [unit_id for unit_id in members if unit_id in fates])).values())
        await _save_followers(session, bundle, units, sides, actor, reason, hold)
        return
    leaders = by_lang[follow]
    followers = [unit_id for unit_id in units if unit_id not in leaders]
    await _detach(session, bundle_id, followers, actor)
    leader = next((unit_id for unit_id in leaders if unit_id in fates), None)
    if leader is None:
        return
    fate = fates[leader]
    reason = (await _load_decisions(session, [leader]))[leader].reason
    hold = _read_hold((await _load_decisions(session, [unit_id for unit_id in leaders if unit_id in fates])).values())
    if fate[0] == _ASSIGNED:
        await _save_followers(session, bundle, units, [(leaders, followers)], actor, reason, hold)
        return
    decisions = await _load_decisions(session, followers)
    payload = GroupSaveIn(
        action="hold" if hold is not None else "confirm", hold_reason=hold or "", targets=[],
        units=[
            UnitDecisionIn(
                unit_id=unit_id, revision=decisions[unit_id].revision, disposition=fate[0],
                move_target_code=fate[1], reason=reason,
            )
            for unit_id in followers
        ],
    )
    await save_group(session, bundle, await check_group(session, bundle, payload), actor)


def _read_hold(decisions: Iterable[UnitDecision]) -> str | None:
    """따를 판단의 보류 사유 — 보류(사유 있음)가 하나라도 있으면 그 사유, 아니면 None(확정으로 저장)."""
    return next((row.hold_reason for row in decisions if row.status == ON_HOLD and row.hold_reason.strip()), None)


async def _detach(session: AsyncSession, bundle_id: int, unit_ids: Sequence[int], actor: str) -> None:
    """배정 지우기와 같은 떼기 — 판단에 이어 둔 AI 제안은 떼기가 칸을 비우기 전에 버림으로 남긴다(decisions.clear_units)."""
    decisions = await _load_decisions(session, unit_ids)
    suggestion_ids = sorted({row.suggestion_id for row in decisions.values() if row.suggestion_id is not None})
    if suggestion_ids:
        await reject_suggestions(session, suggestion_ids, actor)
    report = await detach_units(session, bundle_id=bundle_id, unit_ids=unit_ids, cause="cleared", actor=actor)
    if report.reset_unit_ids:
        record_event(
            session, bundle_id=bundle_id, actor=actor, action="decision.clear", target_type="unit", target_ids=list(unit_ids),
        )
    await session.flush()


async def _load_decisions(session: AsyncSession, unit_ids: Collection[int]) -> dict[int, UnitDecision]:
    rows = await select_in_chunks(
        session,
        lambda chunk: select(UnitDecision).where(UnitDecision.unit_id.in_(chunk)).execution_options(populate_existing=True),
        unit_ids,
    )
    return {row[0].unit_id: row[0] for row in rows}


async def _load_linked_targets(session: AsyncSession, unit_ids: Collection[int]) -> list[TargetSentence]:
    """단위를 출처로 둔 새 문장(출처 순서와 무관하게 id 순)."""
    rows = await select_in_chunks(
        session,
        lambda chunk: select(TargetSentence)
        .join(TargetSource, TargetSource.target_id == TargetSentence.id)
        .where(TargetSource.unit_id.in_(chunk))
        .execution_options(populate_existing=True),
        unit_ids,
    )
    return sorted({row[0].id: row[0] for row in rows}.values(), key=lambda target: target.id)


async def _save_followers(
    session: AsyncSession,
    bundle: Bundle,
    units: Mapping[int, Unit],
    sides: Sequence[tuple[Sequence[int], Sequence[int]]],
    actor: str,
    reason: str,
    hold: str | None,
) -> None:
    """(따를 단위들, 따르는 단위들)마다 따를 단위의 New에 따르는 단위를 더해 관계 묶음 저장 한 번으로 쓴다.

    따르는 단위를 놓는 New는 짝째 잇기 계획(plan_pair_link)이 정한다. 칸 제목은 칸마다 언어별 한 행이라 같은 칸의 칸 제목으로 보낸다(서버가
    출처 언어의 행에 잇는다). 닫힘(not_closed)을 지키려고 더할 New에서 닿는 관계 묶음 전체를 지금 모습 그대로 함께 싣는다.
    따르는 단위의 사유는 reason(비면 제 사유) — 새 문서가 둘 이상이 되면 중복 배정 사유다. 따르는 단위는 이미 이음이 있는 새 문서의
    New에는 더하지 않는다(그 문서 안의 이음은 그대로 — 운명은 새 문서까지만 본다). hold가 있으면 보류 저장(그 사유)이다.
    """
    adds: dict[int, list[int]] = defaultdict(list)
    headings: list[TargetIn] = []
    docs_of: dict[int, set[int]] = defaultdict(set)
    for unit_id, doc_id in await select_in_chunks(
        session,
        lambda chunk: select(TargetSource.unit_id, TargetSentence.target_doc_id)
        .join(TargetSentence, TargetSentence.id == TargetSource.target_id)
        .where(TargetSource.unit_id.in_(chunk)),
        {unit_id for _, followers in sides for unit_id in followers},
    ):
        docs_of[unit_id].add(doc_id)

    def is_new_doc_for(unit_id: int, doc_id: int) -> bool:
        return doc_id not in docs_of[unit_id]

    for leaders, followers in sides:
        rows = await _load_linked_targets(session, leaders)
        sentences = [row for row in rows if row.kind != SLOT_HEADING]
        partners = await load_partner_targets(session, sentences)
        olds = [PairLinkOld(unit_id, units[unit_id].lang, _PLANNED_PAIR) for unit_id in (*leaders, *followers)]
        news = [
            PairLinkNew(row.id, row.lang, partners[row.id].id if row.id in partners else None) for row in sentences
        ]
        plan = plan_pair_link(olds, news)
        doc_of = {row.id: row.target_doc_id for row in sentences} | {
            partner.id: partner.target_doc_id for partner in partners.values()
        }
        # 이 쪽에서 더한 새 문서 - 쪽을 다 돈 뒤 docs_of에 올린다. 쪽 안에서는 따를 단위의 모양(한 문서 안 여러 New)을 그대로 따르고,
        # 다음 쪽('둘 다'의 다른 언어)이 같은 문서의 다른 New에 또 잇지 않게 한다(한 문서 안 중복 이음)
        placed: list[tuple[int, int]] = []
        for target_id, planned in plan.sources_by_target.items():
            taken = [
                unit_id for unit_id in planned
                if unit_id in followers and unit_id not in adds[target_id] and is_new_doc_for(unit_id, doc_of[target_id])
            ]
            adds[target_id] += taken
            placed += [(unit_id, doc_of[target_id]) for unit_id in taken]
        for row in rows:
            heading_followers = [unit_id for unit_id in followers if is_new_doc_for(unit_id, row.target_doc_id)]
            if row.kind == SLOT_HEADING and heading_followers:
                headings.append(TargetIn(
                    key=f"h{len(headings)}", target_doc_id=row.target_doc_id, slot_key=row.slot_key,
                    wi_step=row.wi_step, wi_part=row.wi_part, kind=SLOT_HEADING, source_unit_ids=heading_followers,
                ))
                placed += [(unit_id, row.target_doc_id) for unit_id in heading_followers]
        for unit_id, doc_id in placed:
            docs_of[unit_id].add(doc_id)
    followers_all = {unit_id for _, followers in sides for unit_id in followers}
    group = await build_group_out(session, unit_ids=followers_all, target_ids=list(adds))
    targets: list[TargetIn] = []
    for target in group.targets:
        sources = [*target.source_unit_ids, *(unit_id for unit_id in adds.get(target.id, ()) if unit_id not in target.source_unit_ids)]
        is_owned_child = target.parent_target_id is not None and target.origin == ORIGIN_UNITS
        targets.append(TargetIn(
            key=f"t{target.id}", id=target.id, revision=target.revision, kind=target.kind,
            target_doc_id=target.target_doc_id, slot_key=target.slot_key, wi_step=target.wi_step, wi_part=target.wi_part,
            source_unit_ids=sources, parent_key=f"t{target.parent_target_id}" if is_owned_child else None,
        ))
    payload = GroupSaveIn(
        action="hold" if hold is not None else "confirm",
        hold_reason=hold or "",
        units=[
            UnitDecisionIn(
                unit_id=unit.unit_id, revision=unit.decision.revision,
                disposition=_ASSIGNED if unit.unit_id in followers_all else unit.decision.disposition,
                move_target_code=unit.decision.move_target_code,
                reason=(reason or unit.decision.reason) if unit.unit_id in followers_all else unit.decision.reason,
            )
            for unit in group.units
        ],
        targets=[*targets, *headings],
    )
    await save_group(session, bundle, await check_group(session, bundle, payload), actor)


# --- 풀기(R3) ---


async def find_translation_riders(session: AsyncSession, unit_ids: Collection[int]) -> list[int]:
    """짝 전체가 같은 New에 붙어 있을 때(번역 이음) 그 New와 언어가 다른 단위 — 짝을 풀면 이음에서 뺄 단위다(F2-R3).

    모든 구성 단위가 같은 New들(하나 이상)의 출처이고 그 New들의 언어가 한/영 하나이며 그 언어의 구성 단위가 있을 때만이다.
    언어끼리 다른 New에 이어져 있으면(짝째 잇기의 언어끼리) 빈 목록 — 이음은 그대로다.
    """
    unit_rows = await select_in_chunks(session, lambda chunk: select(Unit.id, Unit.lang).where(Unit.id.in_(chunk)), unit_ids)
    lang_of = dict(unit_rows)
    linked: dict[int, set[int]] = defaultdict(set)
    target_langs: dict[int, str] = {}
    for unit_id, target_id, lang in await select_in_chunks(
        session,
        lambda chunk: select(TargetSource.unit_id, TargetSentence.id, TargetSentence.lang)
        .join(TargetSentence, TargetSentence.id == TargetSource.target_id)
        .where(TargetSource.unit_id.in_(chunk), TargetSentence.kind != SLOT_HEADING),
        unit_ids,
    ):
        linked[unit_id].add(target_id)
        target_langs[target_id] = lang
    shared = {frozenset(linked.get(unit_id, ())) for unit_id in unit_ids}
    langs = set(target_langs.values())
    if len(shared) != 1 or not next(iter(shared)) or len(langs) != 1:
        return []
    (lang,) = langs
    if lang not in _PAIR_SIDES or lang not in lang_of.values():
        return []
    return sorted(unit_id for unit_id in unit_ids if lang_of.get(unit_id) in _PAIR_SIDES and lang_of[unit_id] != lang)


async def release_riders(session: AsyncSession, bundle_id: int, unit_ids: Sequence[int], actor: str) -> None:
    """번역 이음째 붙어 있던 다른 언어 단위를 미배정으로 — 떼기는 detach_units이고, 남는 쪽(같은 언어 단위 · 그 New)은 보류하지 않는다.

    남는 쪽의 이음은 그대로라(같은 짝의 출처는 하나로 셌으니 변경 종류도 같은 언어 출처로 정해져 있었다) 떼기가 관계 묶음의 나머지에
    거는 보류(관련 단위가 바뀜)를 떼기 전 상태로 돌린다 — 사람이 푼 짝 하나 때문에 확정한 줄을 다시 보게 하지 않는다.
    """
    component_units, component_targets = await collect_component(session, unit_ids=unit_ids, target_ids=())
    before_units = {
        unit_id: (row.status, row.hold_reason, row.confirmed_by, row.confirmed_at)
        for unit_id, row in (await _load_decisions(session, component_units)).items()
    }
    target_rows = await select_in_chunks(
        session, lambda chunk: select(TargetSentence).where(TargetSentence.id.in_(chunk)), component_targets
    )
    before_targets = {row[0].id: (row[0].status, row[0].hold_reason, row[0].confirmed_by, row[0].confirmed_at) for row in target_rows}
    decisions = await _load_decisions(session, unit_ids)
    suggestion_ids = sorted({row.suggestion_id for row in decisions.values() if row.suggestion_id is not None})
    if suggestion_ids:
        await reject_suggestions(session, suggestion_ids, actor)
    report = await detach_units(session, bundle_id=bundle_id, unit_ids=unit_ids, cause="cleared", actor=actor)
    held_units = await _load_decisions(session, report.held_unit_ids)
    for unit_id, row in held_units.items():
        row.status, row.hold_reason, row.confirmed_by, row.confirmed_at = before_units[unit_id]
    for target_id in report.held_target_ids:
        target = await session.get(TargetSentence, target_id)
        if target is not None and target_id in before_targets:
            target.status, target.hold_reason, target.confirmed_by, target.confirmed_at = before_targets[target_id]
    record_event(
        session, bundle_id=bundle_id, actor=actor, action="decision.clear", target_type="unit", target_ids=list(unit_ids),
    )
    await session.flush()
