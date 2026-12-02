"""하위 따라 잇기 계획(F18, 공용 계약 C6) — 이은 Old 번호 줄과 New 번호 줄(또는 New 절)의 바로 아래 한 단계 줄을 찾아 짝을 세운다.

읽기뿐이다: 계획은 제안이고 저장하지 않는다 — 사람이 판에서 켠 줄만 관계 묶음 저장 한 요청(여러 줄 잇기, C3)으로 잇는다.
짝 짓기 차례는 ① 번호 끝이 같은 줄 → ② 같은 글(identity_text, C2) → ③ 비슷(written.rank_new_candidates, 하한 이상) → ④ 남은 것은
차례대로이고, ①②③만 켠 채로 낸다. 점수는 응답 · 로그에 싣지 않는다(backend/CLAUDE.md 11).
"""

from collections import defaultdict
from collections.abc import Callable, Collection, Sequence
from dataclasses import dataclass
from typing import Any, Literal, Self

from pydantic import BaseModel, model_validator
from sqlalchemy import Row, case, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.ai.embeddings import load_cached_vectors
from app.sop.constants import TEXT_TARGET_KINDS, TRAILING_PARTS
from app.sop.decisions import SENTENCE_SOURCE_KINDS, DbId
from app.sop.detach import ORIGIN_NEW_DOC, UNASSIGNED
from app.sop.errors import raise_rule
from app.sop.groups import select_in_chunks
from app.sop.hidden_sections import load_hidden_target_ids
from app.sop.identity_text import get_identity_key, is_identity_too_weak, load_identity_stop_phrases
from app.sop.models import (
    Document,
    Extraction,
    SourceBlock,
    SourceTable,
    TargetSentence,
    TargetSource,
    Unit,
    UnitDecision,
    UnitPairMember,
)
from app.sop.numbering import (
    SECTION_KIND,
    get_hidden_len,
    get_number,
    get_number_tail,
    get_section_level,
    normalize_number,
)
from app.sop.segment import NUMBER_CELL, RULE_PARAGRAPH, read_heading_level
from app.sop.units import UNIT_ACTIVE
from app.sop.written import WrittenRow, rank_new_candidates

Basis = Literal["number", "identical", "similar", "order"]

# 단계 없는 제목(조항 번호도 숫자가 아닌 줄) — 가장 깊은 절이라 다음 어떤 번호 줄 · 제목에서도 끝난다(hidden_sections.LEAF_LEVEL과 같은 뜻)
LEAF_DEPTH = 99
# 같은 언어의 열린 하위 줄 수가 이 배수를 넘게 다르면(3 ↔ 10) 차례 짝을 세우지 않는다 — 근거 있는 짝만 남긴다(F18-R9). 올리면 수가 많이 달라도 차례 짝이 선다
ORDER_MAX_RATIO = 2
_LIST_LANGS = ("ko", "en")  # 제 언어 목록이 있는 언어 — 한 · 영이 번갈아 나오는 문서에서 같은 번호를 두 번 적는다


# --- 요청 · 응답 ---


class ChildrenPlanIn(BaseModel):
    """이은 Old 번호 줄과 New 쪽 하나 — New 문장(이은 곳)이거나, New 제목이 이을 대상이 아닌 문서의 절(제목 단위, F18-R2)."""

    old_unit_id: DbId
    new_target_id: DbId | None = None
    new_heading_unit_id: DbId | None = None

    @model_validator(mode="after")
    def check_new_side(self) -> Self:
        if (self.new_target_id is None) == (self.new_heading_unit_id is None):
            raise ValueError("send exactly one of new_target_id and new_heading_unit_id")
        return self


class ChildPairOut(BaseModel):
    """계획의 한 줄 — 점수는 싣지 않는다(근거 이름과 켬만).

    짝이면 두 id와 basis가 있다. 이미 이은 Old 줄은 already_linked에 지금 이음(target_id)을 적고 basis가 없다(건드리지 않는다).
    짝을 못 세운 열린 줄은 한쪽 id만 있다(basis 없음) — 화면이 두 수(Old n · New m)를 세고 사람이 짝을 바꿀 때 고른다.
    """

    old_unit_id: int | None
    target_id: int | None
    basis: Basis | None
    checked: bool
    already_linked: bool


# --- 바로 아래 한 단계(순수) ---


@dataclass(frozen=True)
class ChildLine:
    """문서 본문 흐름의 활성 줄 하나(정렬 키 순) — 하위 줄을 찾는 데 필요한 것만.

    number는 절을 여는 번호 칸 값이다 — 묶인 칸 문장과 사람이 고치지 않은 숫자 칸 번호("1" "2" 칸)는 절을 열지 않으니 None으로 받는다.
    level은 제목 줄(제목 단위와 제목에서 바꾼 문장 from_heading)의 단계(segment.read_heading_level).
    """

    id: int
    kind: str
    lang: str
    number: str | None = None
    level: int | None = None
    from_heading: bool = False


def _read_parts(line: ChildLine) -> tuple[int, ...] | None:
    """숫자 번호의 마디("7.1." → (7, 1)) — 숫자 번호가 아니면(번호 없음 · 점 기호 · "a)" · "5-003") None."""
    number = (line.number or "").strip()
    if get_section_level(number) == 0:
        return None
    return tuple(int(part) for part in number.rstrip(".").split("."))


def _is_titled(line: ChildLine) -> bool:
    """제목 줄인가 — 제목 단위와, 제목 스타일의 긴 조항이라 문장이 된 줄(from_heading)."""
    return line.kind == SECTION_KIND or line.from_heading


def _is_opener(line: ChildLine) -> bool:
    """절을 여는 줄 — 제목 줄과 숫자 번호 줄. 그 아래 줄은 이 줄의 것이다."""
    return _is_titled(line) or _read_parts(line) is not None


def _read_rank(line: ChildLine, has_levels: bool) -> int:
    """제목 줄끼리 견주는 단계 — 단계가 하나도 없는 문서는 모든 제목이 1단계, 단계가 있는 문서의 단계 없는 제목은 가장 깊다
    (hidden_sections.find_section_units와 같은 뜻)."""
    if line.level is not None:
        return line.level
    return LEAF_DEPTH if has_levels else 1


def _closes(opener: ChildLine, line: ChildLine, has_levels: bool) -> bool:
    """line이 opener가 연 절을 끝내는가. 번호 마디 수와 제목 단계는 다른 자라 서로 견주지 않는다 — 번호는 번호끼리, 제목은 제목끼리.

    둘 다 숫자 번호면 줄기로 본다: 하위 번호(7.1 아래 7.1.3)는 안이고, 같은 줄기의 같은 · 다음 번호(7.1 뒤 7.2 · 8)는 끝낸다. 다만
    제목 아래 본문 문단의 한 마디 번호("7." 아래 "8.")는 다시 매긴 목록의 항목일 수 있어 끝내지 않는다 — 제목은 제목이 닫는다.
    줄기가 다른 번호(7.1 아래 다시 매긴 1. 2.)와 번호 없는 줄은, 그 줄이 제목 줄일 때만 끝낸다: 제목 아래에서는 같은 · 높은 단계의
    제목이, 번호 문단 아래에서는 어느 제목이든.
    """
    own, other = _read_parts(opener), _read_parts(line)
    if own is not None and other is not None:
        if len(other) > len(own) and other[:len(own)] == own:
            return False
        at = len(other) - 1
        if len(other) <= len(own) and other[:at] == own[:at] and other[at] >= own[at]:
            return _is_titled(line) or not _is_titled(opener) or len(other) > 1
    if not _is_titled(line):
        return False
    if not _is_titled(opener):
        return True
    return _read_rank(line, has_levels) <= _read_rank(opener, has_levels)


def _is_twin(parent: ChildLine, line: ChildLine) -> bool:
    """부모와 번호가 같은 다른 언어 줄 — 한 · 영이 번갈아 나오는 문서에서 한글 "7.1" 바로 뒤의 영어 "7.1". 부모의 구역을 닫지 않는다."""
    if not parent.number or parent.lang not in _LIST_LANGS or line.lang not in _LIST_LANGS or line.lang == parent.lang:
        return False
    return normalize_number(line.number or "") == normalize_number(parent.number)


def find_children(lines: Sequence[ChildLine], parent_id: int, mate_ids: Collection[int] = ()) -> tuple[int, ...]:
    """parent_id 줄의 바로 아래 한 단계 줄(문서 순) — 손자와 옆 절은 아니다(F18-R1 · f18-depth).

    부모는 절을 여는 줄(제목 줄 · 숫자 번호 줄)이어야 한다. 그 아래에서 부모의 절을 끝내는 줄(_closes)이 나오면 끝난다 — 언어와 상관없이
    본다(한글 없이 한 번만 적힌 "7.2 HPLC"는 영어로 읽히지만 7.1을 끝낸다). 건너뛰는 것은 부모의 쌍둥이뿐이다: 번호가 같은 다른 언어 줄과
    mate_ids(부모의 한/영 짝 상대 — 번호 없는 제목의 짝은 번호로 알 수 없다). 그 아래 줄은 제 위에 열린 절이 부모뿐일 때 하위다
    (7.1 아래 7.1.1, 건너뛴 7 아래 7.1.1도, 번호 없는 문장 · 글머리 줄은 가장 가까운 위 절이 부모일 때).
    """
    index = next((at for at, line in enumerate(lines) if line.id == parent_id), None)
    if index is None or not _is_opener(lines[index]):
        return ()
    parent = lines[index]
    has_levels = any(_is_titled(line) and line.level is not None for line in lines)
    open_lines: list[ChildLine] = []  # 부모 아래 지금 열려 있는 절(바깥 → 안)
    children: list[int] = []
    for line in lines[index + 1:]:
        if line.id in mate_ids or _is_twin(parent, line):
            continue
        if _closes(parent, line, has_levels):
            break
        while open_lines and _closes(open_lines[-1], line, has_levels):
            open_lines.pop()
        if not open_lines:
            children.append(line.id)
        if _is_opener(line):
            open_lines.append(line)
    return tuple(children)


# --- 짝 짓기(순수) ---


@dataclass(frozen=True)
class ChildOld:
    """Old 하위 줄 하나 — number는 번호 칸 값, number_len은 글 앞에서 번호 칸으로 간 글자 수(numbering.get_hidden_len).
    linked_target_id는 이미 이은 새 문장(여럿이면 하나) — 있으면 짝 짓기에 들지 않는다."""

    unit_id: int
    lang: str
    text: str
    number: str | None = None
    number_len: int = 0
    linked_target_id: int | None = None


@dataclass(frozen=True)
class ChildNew:
    """New 하위 줄의 열린 새 문장 하나(출처 없음 · 미확정) — 번호는 그 문장이 온 New 단위의 것. is_cell은 표 칸 새 문장(F5)."""

    target_id: int
    lang: str
    text: str
    number: str | None = None
    number_len: int = 0
    is_cell: bool = False


@dataclass(frozen=True)
class ChildPair:
    old_unit_id: int | None
    target_id: int | None
    basis: Basis | None
    checked: bool
    already_linked: bool = False


# Old 하위 줄 하나와 아직 짝이 없는 같은 언어 New 줄들 → 하한을 넘는 (새 문장 id, 점수). 점수는 가까운 짝을 먼저 맺는 데만 쓴다
SimilarRank = Callable[[ChildOld, Sequence[ChildNew]], Sequence[tuple[int, float]]]


def _is_far_apart(old_count: int, new_count: int) -> bool:
    small, large = sorted((old_count, new_count))
    return large > small * ORDER_MAX_RATIO


def pair_children(
    olds: Sequence[ChildOld],
    news: Sequence[ChildNew],
    similar_rank: SimilarRank,
    *,
    stop_phrases: frozenset[str] = frozenset(),
) -> list[ChildPair]:
    """Old 하위 줄과 New 하위 줄의 짝(F18-R3) — Old 문서 순, 짝 없는 New는 뒤에 New 문서 순.

    언어끼리만 맺는다. ① 번호 끝 마디가 같은 줄(7.1.3 ↔ 7.1.3, 다시 매긴 5.2 ↔ 2.2) → ② 정규화한 글이 같은 줄(너무 약한 글은 아니다)
    → ③ 비슷한 줄(similar_rank가 낸 것 가운데 가까운 짝부터) → ④ 남은 줄은 차례대로. ①②③은 켠 채, ④는 꺼 둔다.
    New 표 칸으로 가는 짝은 근거가 있어도 꺼 둔다 — 칸 하나만 이으면 표를 반만 정한다(같은 글 판의 D5와 같다, 사람이 일부러 켠다).
    그 언어의 열린 줄 수가 크게 다르면(ORDER_MAX_RATIO) ④를 세우지 않는다(F18-R9). 이미 이은 Old 줄은 already_linked로만 싣는다(F18-R6).
    """
    open_olds = [old for old in olds if old.linked_target_id is None]
    mate_of: dict[int, tuple[int, Basis]] = {}  # Old 단위 → (새 문장, 근거)
    taken: set[int] = set()

    def link(old: ChildOld, new: ChildNew, basis: Basis) -> None:
        mate_of[old.unit_id] = (new.target_id, basis)
        taken.add(new.target_id)

    def list_free(lang: str) -> list[ChildNew]:
        return [new for new in news if new.lang == lang and new.target_id not in taken]

    def match_by(basis: Basis, read_old: Callable[[ChildOld], object], read_new: Callable[[ChildNew], object]) -> None:
        for old in open_olds:
            key = read_old(old)
            if old.unit_id in mate_of or key is None:
                continue
            found = next((new for new in list_free(old.lang) if read_new(new) == key), None)
            if found is not None:
                link(old, found, basis)

    def read_identity(lang: str, text: str, number_len: int) -> str | None:
        normalized = get_identity_key(lang, text, number_len)[1]
        return None if is_identity_too_weak(normalized, stop_phrases) else normalized

    match_by("number", lambda old: get_number_tail(old.number), lambda new: get_number_tail(new.number))
    match_by(
        "identical",
        lambda old: read_identity(old.lang, old.text, old.number_len),
        lambda new: read_identity(new.lang, new.text, new.number_len),
    )
    # ③ 가까운 짝부터 — 앞 줄이 뒤 줄의 더 가까운 짝을 먼저 가져가지 않게 모아서 점수 순으로 맺는다
    ranked = [
        (-score, at, target_id)
        for at, old in enumerate(open_olds) if old.unit_id not in mate_of
        for target_id, score in similar_rank(old, list_free(old.lang))
    ]
    new_of = {new.target_id: new for new in news}
    for _, at, target_id in sorted(ranked):
        old = open_olds[at]
        if old.unit_id not in mate_of and target_id not in taken and target_id in new_of:
            link(old, new_of[target_id], "similar")
    # ④ 언어마다 따로 센다 — 한글 줄 수는 맞는데 영어 줄만 많은 문서에서 한글 차례 짝까지 버리지 않게
    for lang in dict.fromkeys(old.lang for old in open_olds):
        own = [old for old in open_olds if old.lang == lang]
        if _is_far_apart(len(own), sum(1 for new in news if new.lang == lang)):
            continue
        for old in own:
            free = list_free(lang)
            if old.unit_id not in mate_of and free:
                link(old, free[0], "order")
    pairs = []
    for old in olds:
        if old.linked_target_id is not None:
            pairs.append(ChildPair(old.unit_id, old.linked_target_id, None, checked=False, already_linked=True))
            continue
        target_id, basis = mate_of.get(old.unit_id, (None, None))
        is_cell = target_id is not None and new_of[target_id].is_cell
        pairs.append(ChildPair(old.unit_id, target_id, basis, checked=basis is not None and basis != "order" and not is_cell))
    pairs.extend(ChildPair(None, new.target_id, None, checked=False) for new in news if new.target_id not in taken)
    return pairs


# --- 읽기 ---


async def _load_lines(session: AsyncSession, extraction_id: int) -> list[Row[Any]]:
    """그 추출의 본문 흐름 활성 줄(정렬 키 순, 잡음 표시 줄 제외) — 본문 뒤 부분(머리말 · 꼬리말 · 각주)이 처음 나오면 끝난다
    (match._plan_targets · hidden_sections.find_section_units와 같은 흐름). 질의 한 번."""
    rows = (
        await session.execute(
            select(
                Unit.id, Unit.kind, Unit.lang, Unit.text, Unit.group_unit_id, Unit.number_read, Unit.number_source,
                Unit.number_len, Unit.number_set, Unit.from_heading, SourceBlock.part, SourceBlock.heading_level,
                # 띠 표 단계는 규칙 2부터 읽는다(match._load_wants와 같다)
                case(
                    ((Unit.kind == SECTION_KIND) & (Extraction.split_rule >= RULE_PARAGRAPH), SourceTable.signals)
                ).label("band_signals"),
            )
            .join(SourceBlock, (SourceBlock.extraction_id == Unit.extraction_id) & (SourceBlock.seq == Unit.pos_seq))
            .join(Extraction, Extraction.id == Unit.extraction_id)
            .outerjoin(SourceTable, SourceTable.id == Unit.table_id)
            .where(Unit.extraction_id == extraction_id, Unit.status == UNIT_ACTIVE, Unit.noise_kind.is_(None))
            .order_by(Unit.pos_seq, Unit.pos_start, Unit.id)
        )
    ).all()
    flow_end = next((at for at, row in enumerate(rows) if row.part in TRAILING_PARTS), len(rows))
    return list(rows[:flow_end])


def _is_cell_number(row: Row[Any]) -> bool:
    """사람이 고치지 않은 숫자 칸 번호("1" "2" 칸) — 그 표 안의 번호라 문서의 절을 열지도, 번호 근거가 되지도 않는다."""
    return row.number_source == NUMBER_CELL and row.number_set is None


def _to_child_line(row: Row[Any]) -> ChildLine:
    # 묶인 칸 문장의 번호도 그 표 안의 것이다 — 문서의 절을 열지 않는다
    opens = row.group_unit_id is None and not _is_cell_number(row)
    is_titled = row.kind == SECTION_KIND or row.from_heading
    level = read_heading_level(row.heading_level, row.band_signals) if is_titled else None
    return ChildLine(row.id, row.kind, row.lang, get_number(row) if opens else None, level, bool(row.from_heading))


async def _load_pair_mates(session: AsyncSession, unit_id: int) -> list[int]:
    """그 단위와 한/영 짝 상대 — 짝의 두 쪽이 저마다 제 언어의 하위를 가진다."""
    mates = await session.scalars(
        select(UnitPairMember.unit_id).where(
            UnitPairMember.pair_id.in_(select(UnitPairMember.pair_id).where(UnitPairMember.unit_id == unit_id))
        )
    )
    return [unit_id, *(mate for mate in mates if mate != unit_id)]


async def _find_children(session: AsyncSession, extraction_id: int, parent_id: int) -> list[Row[Any]]:
    """부모 줄(과 짝 상대)의 바로 아래 한 단계 줄 — 문서 순."""
    rows = await _load_lines(session, extraction_id)
    lines = [_to_child_line(row) for row in rows]
    mates = await _load_pair_mates(session, parent_id)
    wanted: set[int] = set()
    for unit_id in mates:
        wanted.update(find_children(lines, unit_id, mate_ids=mates))
    return [row for row in rows if row.id in wanted]


async def _load_old_parent(session: AsyncSession, bundle_id: int, unit_id: int) -> int:
    """Old 부모 단위의 추출 — 이 묶음의 Old 문서 활성 단위가 아니면 404."""
    extraction_id = await session.scalar(
        select(Unit.extraction_id)
        .join(Extraction, Extraction.id == Unit.extraction_id)
        .join(Document, Document.id == Extraction.document_id)
        .where(Unit.id == unit_id, Unit.status == UNIT_ACTIVE, Document.bundle_id == bundle_id, Document.side == "old")
    )
    if extraction_id is None:
        raise_rule(404, "unit_not_found", unit_ids=[unit_id])
    return extraction_id


async def _load_new_parent(session: AsyncSession, bundle_id: int, body: ChildrenPlanIn) -> tuple[int, int] | None:
    """New 부모 단위와 그 추출 — 이은 새 문장이 온 New 단위이거나 고른 절의 제목 단위. 원문 없이 쓴 새 문장은 하위가 없다(None)."""
    unit_id = body.new_heading_unit_id
    if body.new_target_id is not None:
        target = (
            await session.execute(
                select(TargetSentence.id, TargetSentence.new_unit_id).where(
                    TargetSentence.id == body.new_target_id, TargetSentence.bundle_id == bundle_id
                )
            )
        ).one_or_none()
        if target is None:
            raise_rule(404, "target_not_found", target_ids=[body.new_target_id])
        if target.new_unit_id is None:
            return None
        unit_id = target.new_unit_id
    statement = (
        select(Unit.extraction_id)
        .join(Extraction, Extraction.id == Unit.extraction_id)
        .join(Document, Document.id == Extraction.document_id)
        .where(Unit.id == unit_id, Unit.status == UNIT_ACTIVE, Document.bundle_id == bundle_id, Document.side == "new")
    )
    if body.new_heading_unit_id is not None:
        statement = statement.where(Unit.kind == SECTION_KIND)
    extraction_id = await session.scalar(statement)
    if extraction_id is None or unit_id is None:
        raise_rule(404, "unit_not_found", unit_ids=[unit_id])
    return unit_id, extraction_id


async def _build_olds(session: AsyncSession, rows: Sequence[Row[Any]], hidden: Collection[int]) -> list[ChildOld]:
    """Old 하위 줄 — 문장 · 제목 · 벗긴 칸 문장(묶인 칸 문장은 표의 판단을 따라 뺀다). 이미 정한 줄(삭제 · 이동 · 보류)은 건너뛰고
    (확정을 덮어쓰지 않는다), 보이는 새 문장에 이은 줄은 그 이음을 적는다. 숨긴 구역에만 이은 줄은 다시 할 일이라 열린 줄이다(D10)."""
    rows = [row for row in rows if row.kind in SENTENCE_SOURCE_KINDS and row.group_unit_id is None]
    unit_ids = [row.id for row in rows]
    is_open = {
        unit_id: status == UNASSIGNED and disposition == UNASSIGNED
        for unit_id, status, disposition in await select_in_chunks(
            session,
            lambda chunk: select(UnitDecision.unit_id, UnitDecision.status, UnitDecision.disposition).where(
                UnitDecision.unit_id.in_(chunk)
            ),
            unit_ids,
        )
    }
    links: dict[int, list[int]] = defaultdict(list)
    for unit_id, target_id in await select_in_chunks(
        session,
        lambda chunk: select(TargetSource.unit_id, TargetSource.target_id).where(TargetSource.unit_id.in_(chunk)),
        unit_ids,
    ):
        links[unit_id].append(target_id)
    olds = []
    for row in rows:
        shown = sorted(target_id for target_id in links.get(row.id, ()) if target_id not in hidden)
        if not shown and not links.get(row.id) and not is_open.get(row.id, False):
            continue
        number = None if _is_cell_number(row) else get_number(row)
        olds.append(ChildOld(row.id, row.lang, row.text, number, get_hidden_len(row), shown[0] if shown else None))
    return olds


async def _build_news(
    session: AsyncSession, bundle_id: int, rows: Sequence[Row[Any]], hidden: Collection[int]
) -> list[ChildNew]:
    """New 하위 줄의 열린 새 문장 — 문장 · 새로 올린 문서의 제목(F8)과 표 칸 새 문장(F5), New 문서 순. 출처가 있거나 확정한 문장 · 캡션 · 숨긴 구역(F9)은 뺀다."""
    row_of = {row.id: (at, row) for at, row in enumerate(rows)}
    targets = await select_in_chunks(
        session,
        lambda chunk: select(
            TargetSentence.id, TargetSentence.new_unit_id, TargetSentence.lang, TargetSentence.confirmed_text,
            TargetSentence.parent_target_id,
        ).where(
            TargetSentence.new_unit_id.in_(chunk), TargetSentence.bundle_id == bundle_id,
            TargetSentence.origin == ORIGIN_NEW_DOC, TargetSentence.kind.in_(TEXT_TARGET_KINDS),
            TargetSentence.status == UNASSIGNED,
            # 캡션 새 문장(부모만 있고 칸 좌표 없음)은 표 · 그림의 이름이라 잇는 줄이 아니다
            TargetSentence.parent_target_id.is_(None) | TargetSentence.cell_row.is_not(None),
            ~select(TargetSource.target_id).where(TargetSource.target_id == TargetSentence.id).exists(),
        ),
        list(row_of),
    )
    news = []
    for target in sorted(targets, key=lambda item: (row_of[item.new_unit_id][0], item.id)):
        if target.id in hidden:
            continue
        unit = row_of[target.new_unit_id][1]
        # 번호 열은 새 문장의 글이 제 단위 글 그대로일 때만 믿는다(match.list_identical_candidates와 같다)
        is_own_text = unit.text == target.confirmed_text
        news.append(ChildNew(
            target.id, target.lang, target.confirmed_text,
            get_number(unit) if is_own_text and not _is_cell_number(unit) else None,
            get_hidden_len(unit) if is_own_text else 0, is_cell=target.parent_target_id is not None,
        ))
    return news


async def plan_children(session: AsyncSession, bundle_id: int, body: ChildrenPlanIn) -> list[ChildPairOut]:
    """이은 Old 번호 줄 ↔ New 번호 줄(또는 New 절)의 하위 따라 잇기 계획 — 읽기뿐이고 임베딩 캐시만 읽는다(LLM · 임베딩 호출 없음)."""
    old_extraction_id = await _load_old_parent(session, bundle_id, body.old_unit_id)
    new_parent = await _load_new_parent(session, bundle_id, body)
    if new_parent is None:
        return []
    hidden = await load_hidden_target_ids(session, bundle_id)
    olds = await _build_olds(session, await _find_children(session, old_extraction_id, body.old_unit_id), hidden)
    news = await _build_news(session, bundle_id, await _find_children(session, new_parent[1], new_parent[0]), hidden)
    if not olds or not news:
        return []
    vectors = await load_cached_vectors([*(old.text for old in olds), *(new.text for new in news)])

    def rank_similar(old: ChildOld, free: Sequence[ChildNew]) -> list[tuple[int, float]]:
        rows = [WrittenRow(new.target_id, new.lang, "sentence", new.text) for new in free]
        ranked = rank_new_candidates(old.text, vectors.get(old.text), rows, vectors, limit=max(len(rows), 1))
        return [(target_id, score) for target_id, score, _ in ranked]

    stop_phrases = await load_identity_stop_phrases(session)
    return [
        ChildPairOut(
            old_unit_id=pair.old_unit_id, target_id=pair.target_id, basis=pair.basis, checked=pair.checked,
            already_linked=pair.already_linked,
        )
        for pair in pair_children(olds, news, rank_similar, stop_phrases=stop_phrases)
    ]

