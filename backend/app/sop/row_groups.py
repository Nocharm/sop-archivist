"""Excel 행 묶기 — As-is 문단의 줄들을 대상 집합이 같은 구간(Run)으로 나누고, 구간의 대상을 행 대상(RowTarget)으로 묶고, 같은 글을 나눠 갖는 행을
카드(RowCard)로 모은다. 결과 Excel(export_rows)과 매핑 읽기 · 쓰기(mappings)가 이 함수들을 함께 쓴다(G15 — Change summary · Justification이
Excel 행마다 하나라서, 화면의 카드와 Excel 행이 같은 판정이어야 한다). 순수 함수, DB를 모른다(설계 2026-12-10 두 칸 §3).
"""

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Generic, Protocol, TypeVar

from app.sop.constants import SOURCE_DOCUMENT, TARGET_DELETED, TARGET_LINE
from app.sop.mapping_rules import Target

LineT = TypeVar("LineT")


class LinePlace(Protocol):
    """To-be 줄의 자리 — 묶음 안 줄 차례는 문서 차례다."""

    @property
    def order(self) -> int: ...


@dataclass(frozen=True)
class Run(Generic[LineT]):
    """한 As-is 문단 안에서 대상 집합이 같은 내용 줄이 이어진 구간 — targets는 그 첫 줄의 풀이(position 차례), line_targets는 줄마다의
    풀이(같은 대상이라도 줄마다 다른 매핑 행에서 왔을 수 있다 — 행의 사람 글은 이것을 모두 본다)."""

    lines: tuple[LineT, ...]
    targets: tuple[Target, ...]
    line_targets: tuple[tuple[Target, ...], ...]


def _get_target_set(targets: Iterable[Target]) -> frozenset[tuple[str, int | None, int | None]]:
    """구간 열쇠 — 줄 대상은 줄까지 본다(다른 To-be 줄로 간 As-is 줄은 다른 구간, 줄 단위 매핑 설계 §5.6)."""
    return frozenset(target.key for target in targets)


def split_runs(resolved: Iterable[tuple[LineT, Sequence[Target]]]) -> list[Run[LineT]]:
    """문단의 내용 줄과 풀이(문서 차례)를 구간으로 — 대상 집합이 같은 이웃 줄끼리 한 구간이다."""
    groups: list[tuple[list[LineT], list[tuple[Target, ...]], frozenset[tuple[str, int | None, int | None]]]] = []
    for line, targets in resolved:
        key = _get_target_set(targets)
        if groups and groups[-1][2] == key:
            groups[-1][0].append(line)
            groups[-1][1].append(tuple(targets))
        else:
            groups.append(([line], [tuple(targets)], key))
    return [Run(lines=tuple(lines), targets=per_line[0], line_targets=tuple(per_line)) for lines, per_line, _ in groups]


@dataclass(frozen=True)
class RowTarget:
    """행 하나의 대상 — 문단 · Deleted는 대상 하나, 줄 대상은 같은 To-be 문단의 줄 묶음(line_ids는 문서 차례, 줄 단위 매핑 설계 §5.6).
    mapping_id는 그 묶음에서 처음 본 매핑 행(화면 meta)."""

    kind: str
    paragraph_id: int | None
    line_ids: tuple[int, ...]
    mapping_id: int

    @property
    def key(self) -> tuple[str, int | None, tuple[int, ...]]:
        return self.kind, self.paragraph_id, self.line_ids

    def is_covered_by(self, target: Target) -> bool:
        """그 풀이가 이 행 대상의 것인가 — 줄 대상은 묶음의 줄, 그 밖은 (종류, 문단)."""
        if self.kind == TARGET_LINE:
            return target.kind == TARGET_LINE and target.line_id in self.line_ids
        return target.kind == self.kind and target.paragraph_id == self.paragraph_id


def group_row_targets(targets: Sequence[Target], places: Mapping[int, LinePlace]) -> list[RowTarget]:
    """구간의 대상들을 행 대상으로 — 문단 · Deleted는 하나씩, 줄 대상은 To-be 문단마다 한 묶음(첫 등장 차례, 줄은 문서 차례). 자리를
    모르는 줄(지워진 줄 — 쓰기 길이 막지만 낡은 스냅숏)은 행을 내지 않는다."""
    groups: dict[tuple[str, int | None], list[Target]] = {}
    for target in targets:
        if target.kind == TARGET_LINE and (target.line_id is None or target.line_id not in places):
            continue
        groups.setdefault((target.kind, target.paragraph_id), []).append(target)
    found = []
    for (kind, paragraph_id), items in groups.items():
        line_ids = tuple(sorted(
            dict.fromkeys(item.line_id for item in items if item.line_id is not None), key=lambda line_id: places[line_id].order,
        )) if kind == TARGET_LINE else ()
        found.append(RowTarget(kind=kind, paragraph_id=paragraph_id, line_ids=line_ids, mapping_id=items[0].mapping_id))
    return found


def list_covering_ids(line_targets: Iterable[Sequence[Target]], target: RowTarget) -> list[int]:
    """줄들에게 그 행 대상(줄 묶음이면 묶음의 줄)을 준 매핑 행 id 전부 — 줄 차례, 같은 행은 한 번. 문단 · 문서의 행과 줄 자신의 행이
    섞일 수 있다."""
    return list(dict.fromkeys(item.mapping_id for targets in line_targets for item in targets if target.is_covered_by(item)))


def join_distinct(texts: Iterable[str]) -> str:
    """빈 글을 빼고 같은 글은 한 번만, 차례대로 줄바꿈으로 잇는다 — 한 행에 든 여러 매핑 행의 사람 글."""
    return "\n".join(dict.fromkeys(text.strip() for text in texts if text.strip()))


def join_justifications(items: Iterable[tuple[str, str]]) -> str:
    """한 행의 Justification — (As-is 대상 종류, 글)들을 잇는다. 문단 · 줄의 행에 쓴 글이 있으면 그것만이고, 없을 때만 문서째 행의 글을 물려받는다
    (아래 것이 이긴다). 카드는 문단 · 줄의 행에만 쓰므로, 문서의 글까지 이으면 고쳐도 남고 저장할 때마다 겹친다. Excel 칸과 카드가 함께 쓴다."""
    listed = list(items)
    return join_distinct(text for kind, text in listed if kind != SOURCE_DOCUMENT) or join_distinct(text for _, text in listed)


@dataclass(frozen=True)
class RowCard:
    """보낸 곳 카드 하나 = 같은 글을 나눠 갖는 Excel 행들 — 행 대상이 같고 덮는 매핑 행을 하나라도 나눠 가진 행은 한 카드다(가운데 줄만 다른
    곳으로 간 문단의 앞뒤 구간: 글이 같은 매핑 행에 있어 한쪽만 고칠 수 없다). 그래서 문단 · 줄 매핑 행 하나는 많아야 카드 하나에 든다.

    mapping_ids는 덮는 행 전부, writable_ids는 글을 쓸 행 — 문서째 매핑 행은 문서의 다른 문단까지 덮어 여기서 고치지 않는다."""

    id: int  # writable_ids(없으면 mapping_ids)의 가장 작은 id — 화면과 API가 카드를 부르는 이름
    mapping_ids: tuple[int, ...]
    writable_ids: tuple[int, ...]
    line_ids: tuple[int, ...]  # As-is 내용 줄(문서 차례) — 내용 줄이 없는 문단의 카드는 빈 목록
    target: RowTarget

    @property
    def is_editable(self) -> bool:
        return bool(self.writable_ids)


def list_row_siblings(card: RowCard, cards: Iterable[RowCard]) -> list[RowCard]:
    """한 문단의 카드 가운데 card와 한 행에 모이는 것(자신도, 차례대로) — 같은 As-is 줄을 덮는 카드다(사용자 결정 2026-12-30). Deleted는 늘 제 행이다.
    글을 나눠 갖는 구간들은 이미 카드 하나라, 덮는 줄이 같은 것과 결과 표에서 한 행인 것(export_rows.list_row_sources)은 같은 말이다."""
    if card.target.kind == TARGET_DELETED:
        return [card]
    return [item for item in cards if item.target.kind != TARGET_DELETED and item.line_ids == card.line_ids]


def build_row_cards(
    resolved: Sequence[tuple[int, Sequence[Target]]], places: Mapping[int, LinePlace], source_kinds: Mapping[int, str], *,
    head: Sequence[Target] = (),
) -> list[RowCard]:
    """As-is 문단 하나의 카드들(첫 줄 차례) — resolved는 (내용 줄 id, 풀이). 내용 줄이 없는 문단(그림뿐)은 Excel 행이 없지만 보낸 곳을 보이고
    뺄 수 있게 문단 머리의 풀이(head)로 카드를 낸다. source_kinds는 매핑 행 id → As-is 대상 종류."""
    runs: list[tuple[tuple[int, ...], tuple[Target, ...], tuple[tuple[Target, ...], ...]]] = [
        (run.lines, run.targets, run.line_targets) for run in split_runs(resolved)
    ]
    if not resolved and head:
        runs = [((), tuple(head), (tuple(head),))]
    merged: list[tuple[RowTarget, dict[int, None], dict[int, None]]] = []  # (행 대상, 덮는 행, 줄) — dict은 차례를 지키는 집합
    for lines, targets, line_targets in runs:
        for target in group_row_targets(targets, places):
            covering = dict.fromkeys(list_covering_ids(line_targets, target))
            line_set = dict.fromkeys(lines)
            joined = [item for item in merged if item[0].key == target.key and not covering.keys().isdisjoint(item[1])]
            if not joined:
                merged.append((target, covering, line_set))
                continue
            first = joined[0]
            for item in joined[1:]:  # 이 구간이 앞의 두 묶음을 잇는다
                first[1].update(item[1])
                first[2].update(item[2])
                merged.remove(item)
            first[1].update(covering)
            first[2].update(line_set)
    order = {line_id: at for at, (line_id, _) in enumerate(resolved)}
    cards = []
    for target, covering, line_set in merged:
        writable = tuple(mapping_id for mapping_id in covering if source_kinds.get(mapping_id) != SOURCE_DOCUMENT)
        cards.append(RowCard(
            id=min(writable or covering), mapping_ids=tuple(covering), writable_ids=writable,
            line_ids=tuple(sorted(line_set, key=order.__getitem__)), target=target,
        ))
    return cards
