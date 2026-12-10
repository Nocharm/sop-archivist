"""배정 물려받기 판정 — 줄의 To-be 대상(resolve_targets)과 As-is 문단 상태(read_paragraph_state), 보낸 곳이 지워진 까닭(find_target_removal).
DB를 모르는 순수 함수이고, 이 판정은 여기에만 둔다(G15) — 화면 · Excel · 진행 수 · 추천이 모두 이 함수가 낸 값을 쓴다.

As-is 대상은 문서 · 문단 · 줄 셋이고 아래 것이 이긴다(줄 > 문단 > 문서): 줄 자신의 행이 있으면 그것, 없으면 그 문단의 행,
그것도 없으면 그 문서의 행, 다 없으면 미배정이다. 한 대상의 여러 행(1:다)은 position 차례다. To-be 대상은 문단 · 줄 · Deleted —
줄 대상의 문단은 행에 없고 읽는 쪽이 그 줄의 지금 문단을 준다(line_paragraph, 줄 단위 매핑 설계 §5.2).
"""

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Protocol, TypeVar

from app.sop.constants import PARAGRAPH_STATES, SOURCE_DOCUMENT, SOURCE_LINE, SOURCE_PARAGRAPH, TARGET_LINE

STATE_UNASSIGNED, STATE_ASSIGNED, STATE_SPLIT, STATE_PARTIAL, STATE_EMPTY = PARAGRAPH_STATES
SourceKey = tuple[str, int]  # (source_kind, source_id)


class MappingRow(Protocol):
    """판정이 읽는 매핑 행의 칸 — ORM 행(models.Mapping)과 시험의 가짜 행이 함께 맞춘다."""

    @property
    def id(self) -> int: ...

    @property
    def source_kind(self) -> str: ...

    @property
    def source_id(self) -> int: ...

    @property
    def target_kind(self) -> str: ...

    @property
    def target_paragraph_id(self) -> int | None: ...

    @property
    def target_line_id(self) -> int | None: ...

    @property
    def position(self) -> int: ...


RowT = TypeVar("RowT", bound=MappingRow)


@dataclass(frozen=True)
class SourceRef:
    """풀 대상의 자리 — 줄은 셋 다, 문단 머리는 line_id 없이, 문서 머리는 document_id만."""

    line_id: int | None
    paragraph_id: int | None
    document_id: int


@dataclass(frozen=True)
class Target:
    kind: str  # paragraph | line | deleted
    paragraph_id: int | None  # To-be 문단(줄 대상이면 그 줄의 지금 문단) — Deleted면 None
    via: str  # 어느 대상의 행에서 왔나 — line | paragraph | document
    mapping_id: int
    line_id: int | None = None  # 줄 대상의 To-be 줄 — 그 밖에는 None

    @property
    def key(self) -> tuple[str, int | None, int | None]:
        """대상 집합의 열쇠 — 같은 문단이라도 문단째와 줄, 다른 줄은 다른 대상이다."""
        return self.kind, self.paragraph_id, self.line_id


def index_rows(rows: Iterable[RowT]) -> dict[SourceKey, list[RowT]]:
    """매핑 행 → As-is 대상별 목록(position 차례, 같으면 id 차례) — resolve_targets의 rows_by_source."""
    by_source: dict[SourceKey, list[RowT]] = {}
    for row in rows:
        by_source.setdefault((row.source_kind, row.source_id), []).append(row)
    for found in by_source.values():
        found.sort(key=lambda row: (row.position, row.id))
    return by_source


def resolve_targets(
    line: SourceRef, rows_by_source: Mapping[SourceKey, Sequence[MappingRow]], line_paragraph: Mapping[int, int] | None = None,
) -> list[Target]:
    """줄의 To-be 대상 — 줄 자신의 행 → 그 문단의 행 → 그 문서의 행 가운데 처음 있는 것. 다 없으면 빈 목록(미배정).

    rows_by_source의 목록은 position 차례여야 한다(index_rows). 자리가 없는 수준(문단 머리의 줄)은 건너뛴다. line_paragraph는 To-be
    줄 → 지금 문단(줄 대상의 paragraph_id를 채운다) — 주지 않으면 줄 대상의 paragraph_id는 None이다.
    """
    levels = ((SOURCE_LINE, line.line_id), (SOURCE_PARAGRAPH, line.paragraph_id), (SOURCE_DOCUMENT, line.document_id))
    for kind, source_id in levels:
        rows = rows_by_source.get((kind, source_id)) if source_id is not None else None
        if rows:
            return [_make_target(row, kind, line_paragraph) for row in rows]
    return []


def _make_target(row: MappingRow, via: str, line_paragraph: Mapping[int, int] | None) -> Target:
    if row.target_kind == TARGET_LINE and row.target_line_id is not None:
        paragraph_id = (line_paragraph or {}).get(row.target_line_id)
        return Target(kind=row.target_kind, paragraph_id=paragraph_id, via=via, mapping_id=row.id, line_id=row.target_line_id)
    return Target(kind=row.target_kind, paragraph_id=row.target_paragraph_id, via=via, mapping_id=row.id)


def read_paragraph_state(resolved_lines: Sequence[Sequence[Target]]) -> str:
    """As-is 문단 상태 — 보이는 내용 줄마다 푼 결과(resolve_targets)로 정한다.

    empty: 보이는 내용 줄이 없다(그림만) — 진행 수와 Excel에서 빠진다. unassigned: 모두 빈 목록. partial: 일부만 빈 목록.
    assigned: 모두 같은 대상 집합(어느 수준에서 물려받았는지 · 차례는 가리지 않는다). split: 대상 집합이 둘 이상.
    """
    if not resolved_lines:
        return STATE_EMPTY
    target_sets = {frozenset(target.key for target in targets) for targets in resolved_lines}
    if frozenset() in target_sets:
        return STATE_UNASSIGNED if len(target_sets) == 1 else STATE_PARTIAL
    return STATE_ASSIGNED if len(target_sets) == 1 else STATE_SPLIT


read_group_state = read_paragraph_state  # 옛 이름 — 아직 옮기지 않은 소비처(스텝 3.3 · 3.4)용, 3.5가 지운다

# 까닭을 남기는 문단 상태 — 보낸 곳이 사라져 다시 할 일이 된 문단만(제 곳이 남은 assigned · split에는 까닭이 필요 없다)
_STATES_TO_DO = frozenset({STATE_UNASSIGNED, STATE_PARTIAL})


@dataclass(frozen=True)
class TargetRemoval:
    """To-be 문서를 지우거나 다시 읽거나 As-is로 옮길 때 함께 지운 매핑의 As-is 대상들 — `document.delete` · `document.reread` ·
    `document.side_answer` 기록 한 줄(D25). event_id는 기록 차례(뒤의 쓰기와 견준다)."""

    event_id: int
    keys: frozenset[SourceKey]
    document_name: str
    at: datetime
    actor: str


def find_target_removal(
    keys: Iterable[SourceKey], state: str, removals: Sequence[TargetRemoval], touched: Mapping[SourceKey, int],
    rows_by_source: Mapping[SourceKey, Sequence[MappingRow]],
) -> TargetRemoval | None:
    """As-is 문단의 Target removed 까닭(D25) — 문단이 할 일(unassigned · partial)이고, 그 문단에 닿는 대상(keys: 문단 · 그 문서 · 그 안 줄)
    가운데 To-be 문서를 지우며 행을 잃은 뒤로 매핑 쓰기가 한 번도 건드리지 않은(지금 행도 없는) 것이 있으면 가장 나중의 지우기. 없으면 None.

    removals는 오래된 것부터, touched는 대상마다 그것을 건드린 마지막 매핑 쓰기(저장 · 되돌리기 — set · add · clear 모두) 기록 id.
    지운 뒤 사람이 그 대상을 건드렸으면 그 지우기는 그 대상에 더는 까닭이 아니다 — 새로 보낸 뒤 Clear해도 옛 까닭이 다시 뜨지 않는다.
    열쇠 단위라 문서째 행을 다시 보내고 비워도 문단 자신의 행이 잃은 까닭은 남는다.
    """
    if state not in _STATES_TO_DO:
        return None
    lost = [key for key in keys if not rows_by_source.get(key)]
    for removal in reversed(removals):
        if any(key in removal.keys and touched.get(key, 0) < removal.event_id for key in lost):
            return removal
    return None
