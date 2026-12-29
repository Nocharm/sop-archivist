"""고친 파일로 바꾸기 — 옛 파일과 새 파일의 문단을 글로 맞추고, 글이 같은 곳의 손질(숨기기 · 붙이기 · 나누기 · 이름 · 표 읽기 · 오브젝트)을 새
구조로 옮긴다. DB를 모르는 순수 계산이다(사용자 결정 2026-12-29).

맞추기는 저장된 추출을 다시 파싱한 것(손질 전 모습)과 새 파일을 파싱한 것끼리 한다 — 손질한 구조와 견주면 손댄 문단이 모두 달라 보인다.
매핑이 따라가는 것은 글이 같은 줄 · 문단뿐이다: 번호만 밀린 것은 같은 글이고(normalize_identity), 같은 글이 여럿이면 앞뒤 문단으로만
가리며 그래도 모르면 잇지 않는다. 바뀐 문단끼리의 연결(ReplacePlan.links)은 "이전에 보낸 곳"을 보여 주는 제안일 뿐 매핑을 옮기지 않는다.
"""

from collections import Counter, defaultdict
from collections.abc import Collection, Hashable, Iterable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from difflib import SequenceMatcher

from app.sop.carry_rules import Carry, StoredLine, build_carry
from app.sop.identity_text import fold_blanks, normalize_identity
from app.sop.paragraphs import (
    KIND_NONE, ParsedDocument, ParsedLine, ParsedParagraph, build_head_context, is_object_kind, read_paragraph_head,
)

TABLE_KIND = "table"  # 표 자리 줄 — 글이 없다
MIN_LINK_RATIO = 0.5  # 바뀐 두 줄을 같은 줄의 앞뒤로 보는 글자 겹침 하한 — 낮추면 지운 문단과 새 문단이 "바뀐 문단"으로 이어져 보인다
MAX_GAP_PAIRS = 2_000  # 한 틈에서 견주는 줄 짝 수 상한 — 통째로 바뀐 문서에서 글 견주기가 제곱으로 늘지 않게
MAX_LIKENESS_CHARS = 2_000  # 두 줄의 겹침을 볼 때 읽는 앞 글자 수 — 아주 긴 줄 하나가 바꾸기를 붙들지 않게
MAX_LIKENESS_COST = 40_000_000  # 문서 하나에서 글자끼리 견주는 수(왼쪽 × 오른쪽)의 합 상한 — 넘으면 남은 줄은 잇지 않는다(제안만 줄고 매핑은 같다)

Key = Hashable | None  # None은 그 줄 · 문단만으로는 맞추지 않는다는 뜻
Place = tuple[int, int]  # (블록 seq, 그 안 시작 자리)


@dataclass(frozen=True)
class BlockFacts:
    """블록 하나에서 맞추기가 읽는 것."""

    text: str
    xml_path: str
    table_index: int | None
    row_index: int | None
    col_index: int | None
    image: str = ""  # 그림 블록이면 그 그림 파일의 MD5 — 그림만 바뀐 문단을 같은 문단으로 보지 않는다


@dataclass(frozen=True)
class StoredStructure:
    """저장된(손질된) 구조 — parsed의 줄 · 문단과 같은 차례의 id · 이름 · 원래 줄 id."""

    parsed: ParsedDocument
    line_ids: Sequence[int]
    paragraph_ids: Sequence[int]
    names: Mapping[int, str]  # 문단 id → 이름(빈 이름은 싣지 않는다)
    edited_from: Mapping[int, list[int]]  # 나누거나 붙인 줄 id → 원래 줄 id
    read_as: Mapping[int, str]  # 사람이 자동과 다르게 읽은 표 → 읽는 방식


@dataclass(frozen=True)
class ReplacePlan:
    parsed: ParsedDocument  # 손질을 옮긴 새 구조
    carry: Carry
    names: dict[int, str]  # 옛 문단 id → 이름(남는 문단만)
    edited_from: dict[int, list[int]]
    read_as: dict[int, str]  # 새 표 순번 → 읽는 방식(손질을 옮긴 표만)
    links: dict[int, list[int]]  # 새 문단의 차례 → 이어지는 바뀐 옛 문단 id(가까운 것부터)
    line_links: dict[int, int]  # 새 줄의 차례 → 그 자리의 바뀐 옛 줄 id
    renumbered: frozenset[int]  # 번호만 바뀐 남는 문단(옛 id)


# --- 글로 맞추기 ---


def align_keys(old: Sequence[Key], new: Sequence[Key], pairs: dict[int, int], *, in_order: bool = True) -> dict[int, int]:
    """열쇠가 같은 자리를 잇는다(pairs에 더한다): 양쪽에 하나뿐인 것 → 이은 자리의 바로 앞뒤로 번지기 → (in_order) 남은 수가 같으면 차례대로.
    앞뒤가 엇갈리는 자리(한쪽 둘이 하나를 가리킴)는 정하지 않는다."""
    used = set(pairs.values())
    old_at: dict[Hashable, list[int]] = defaultdict(list)
    new_at: dict[Hashable, list[int]] = defaultdict(list)
    for index, key in enumerate(old):
        if key is not None and index not in pairs:
            old_at[key].append(index)
    for index, key in enumerate(new):
        if key is not None and index not in used:
            new_at[key].append(index)
    for key, found in old_at.items():
        if len(found) == 1 and len(new_at.get(key, ())) == 1:
            pairs[found[0]] = new_at[key][0]
            used.add(new_at[key][0])
    _spread(old, new, pairs, used, list(pairs.items()))
    for key, found in old_at.items() if in_order else ():
        left = [index for index in found if index not in pairs]
        right = [index for index in new_at.get(key, ()) if index not in used]
        if left and len(left) == len(right):
            pairs.update(zip(left, right, strict=True))
            used.update(right)
    return pairs


def _spread(old: Sequence[Key], new: Sequence[Key], pairs: dict[int, int], used: set[int], frontier: list[tuple[int, int]]) -> None:
    """이은 자리의 앞뒤가 같은 글이면 잇기를 되풀이한다 — 방금 이은 자리의 이웃만 다시 본다."""
    while frontier:
        wanted: dict[int, set[int]] = defaultdict(set)
        claimed: dict[int, set[int]] = defaultdict(set)
        for left, right in frontier:
            for step in (1, -1):
                a, b = left + step, right + step
                if 0 <= a < len(old) and 0 <= b < len(new) and a not in pairs and b not in used and old[a] is not None and old[a] == new[b]:
                    wanted[a].add(b)
                    claimed[b].add(a)
        frontier = [
            (a, next(iter(targets))) for a, targets in wanted.items()
            if len(targets) == 1 and len(claimed[next(iter(targets))]) == 1
        ]
        pairs.update(frontier)
        used.update(right for _, right in frontier)


def _read_image(line: ParsedLine, blocks: Mapping[int, BlockFacts]) -> str:
    found = blocks.get(line.block_seq)
    return found.image if found is not None else ""


def _build_exact_key(line: ParsedLine, blocks: Mapping[int, BlockFacts]) -> Hashable:
    return line.kind, fold_blanks(line.text), _read_image(line, blocks)


def _build_identity_key(line: ParsedLine, blocks: Mapping[int, BlockFacts]) -> Hashable:
    return line.kind, normalize_identity(line.text, line.number_hidden_len), _read_image(line, blocks)


def group_lines(parsed: ParsedDocument) -> list[list[int]]:
    """문단마다 줄의 차례 목록."""
    members: list[list[int]] = [[] for _ in parsed.paragraphs]
    for index, line in enumerate(parsed.lines):
        members[line.paragraph_index].append(index)
    return members


@dataclass
class _Matched:
    """옛 파싱 ↔ 새 파싱 — 모두 차례(목록 자리)로."""

    paragraphs: dict[int, int]
    renumbered: set[int]  # 번호를 떼고서야 같은 옛 문단
    lines: dict[int, int]
    changed_lines: dict[int, int] = field(default_factory=dict)  # 글이 바뀐 것으로 이은 줄(제안 · 경계에만 쓴다)


def match_parses(
    old: ParsedDocument, new: ParsedDocument, old_blocks: Mapping[int, BlockFacts], new_blocks: Mapping[int, BlockFacts]
) -> _Matched:
    """두 파싱의 같은 문단 · 줄. 문단은 번호를 뗀 글로 — 하나뿐인 것과 그 이웃이 먼저, 그래도 여럿이면 번호까지 같은 것, 마지막에 차례대로. 번호를
    뗀 글의 수가 두 판에서 다른 문단(같은 글 가운데 하나를 지우거나 더했다)은 번호로 고르지 않고 이웃으로만 잇는다(지운 7.2의 번호를 7.3이
    물려받았을 수 있다) — 그 줄도 따로 잇지 않는다."""
    old_members, new_members = group_lines(old), group_lines(new)
    old_exact = [tuple(_build_exact_key(old.lines[at], old_blocks) for at in own) for own in old_members]
    new_exact = [tuple(_build_exact_key(new.lines[at], new_blocks) for at in own) for own in new_members]
    old_plain = [tuple(_build_identity_key(old.lines[at], old_blocks) for at in own) for own in old_members]
    new_plain = [tuple(_build_identity_key(new.lines[at], new_blocks) for at in own) for own in new_members]
    old_count, new_count = Counter(old_plain), Counter(new_plain)
    unsure = {
        exact for exact, plain in [*zip(old_exact, old_plain, strict=True), *zip(new_exact, new_plain, strict=True)]
        if old_count[plain] != new_count[plain]
    }
    pairs = align_keys(old_plain, new_plain, {}, in_order=False)
    align_keys([None if key in unsure else key for key in old_exact], [None if key in unsure else key for key in new_exact], pairs)
    align_keys(old_plain, new_plain, pairs)
    lines = {
        left: right for a, b in pairs.items() for left, right in zip(old_members[a], new_members[b], strict=True)
    }
    # 바뀐 문단 안의 그대로인 줄 — 이은 문단의 줄을 뺀 나머지끼리
    matched_new = set(lines.values())
    def is_twin(plain: tuple[Hashable, ...]) -> bool:  # 양쪽에 다 있는데 어느 것인지 모르는 문단
        return old_count[plain] > 0 and new_count[plain] > 0

    rest_old = [at for at, line in enumerate(old.lines) if at not in lines and not is_twin(old_plain[line.paragraph_index])]
    rest_new = [at for at, line in enumerate(new.lines) if at not in matched_new and not is_twin(new_plain[line.paragraph_index])]
    for a, b in align_keys(
        [_build_exact_key(old.lines[at], old_blocks) for at in rest_old], [_build_exact_key(new.lines[at], new_blocks) for at in rest_new], {},
    ).items():
        lines[rest_old[a]] = rest_new[b]
    found = _Matched(paragraphs=pairs, renumbered={a for a, b in pairs.items() if old_exact[a] != new_exact[b]}, lines=lines)
    found.changed_lines = _link_changed_lines(old.lines, new.lines, lines)
    return found


def _link_changed_lines(old: Sequence[ParsedLine], new: Sequence[ParsedLine], lines: Mapping[int, int]) -> dict[int, int]:
    """이은 줄 사이의 틈마다 글이 바뀐 줄끼리 차례대로 잇는다 — 글자가 반 넘게 겹칠 때만. 매핑을 옮기지 않고, 경계와 "이전에 보낸 곳"에만 쓴다."""
    back = {right: left for left, right in lines.items()}
    links: dict[int, int] = {}
    taken: set[int] = set()
    cost = MAX_LIKENESS_COST  # 문서 전체에 하나 — 틈이 많아도 합이 넘지 않는다
    at = 0
    while at < len(old):
        if at in lines:
            at += 1
            continue
        end = at
        while end < len(old) and end not in lines:
            end += 1
        run: list[int] = []
        after = lines[at - 1] + 1 if at > 0 else 0
        while after < len(new) and after not in back:
            run.append(after)
            after += 1
        before = lines[end] - 1 if end < len(old) else len(new) - 1
        tail: list[int] = []
        while before >= 0 and before not in back:
            tail.append(before)
            before -= 1
        candidates = sorted({*run, *tail} - taken)
        budget = MAX_GAP_PAIRS
        start = 0
        for index in range(at, end):
            best, best_ratio = -1, MIN_LINK_RATIO
            for position in range(start, len(candidates)):
                if budget <= 0 or cost <= 0:
                    break
                budget -= 1
                cost -= min(len(old[index].text), MAX_LIKENESS_CHARS) * min(len(new[candidates[position]].text), MAX_LIKENESS_CHARS)
                ratio = _read_likeness(old[index], new[candidates[position]])
                if ratio > best_ratio:
                    best, best_ratio = position, ratio
            if best >= 0:
                links[index] = candidates[best]
                taken.add(candidates[best])
                start = best + 1
        at = end
    return links


def _read_likeness(old: ParsedLine, new: ParsedLine) -> float:
    if old.kind != new.kind or not old.text or not new.text:
        return 0.0
    left = normalize_identity(old.text, old.number_hidden_len)
    right = normalize_identity(new.text, new.number_hidden_len)
    if left == right:
        return 1.0
    matcher = SequenceMatcher(None, left[:MAX_LIKENESS_CHARS], right[:MAX_LIKENESS_CHARS], autojunk=False)
    if matcher.real_quick_ratio() <= MIN_LINK_RATIO or matcher.quick_ratio() <= MIN_LINK_RATIO:
        return 0.0
    return matcher.ratio()


# --- 손질 옮기기 ---


def _build_span_key(line: ParsedLine) -> Hashable:
    """손질하지 않은 줄을 알아보는 열쇠 — 저장된 줄과 옛 파싱은 같은 추출에서 나와 자리가 같다."""
    return tuple(tuple(span) for span in line.spans), line.kind, line.block_seq, line.table_index, line.row_index, line.col_index


def _read_place(line: ParsedLine) -> tuple[int, int, int]:
    """원문 자리 — paragraph_edit._read_sort_key와 같은 차례(표 자리 줄이 그 칸 글 앞)."""
    return line.block_seq, line.spans[0][1] if line.spans else -1, 0 if line.kind == TABLE_KIND else 1


def _match_untouched(old: Sequence[ParsedLine], stored: Sequence[ParsedLine]) -> dict[int, int]:
    """저장된 줄의 차례 → 같은 자리의 옛 파싱 줄(손질하지 않은 줄만)."""
    places: dict[Hashable, list[int]] = defaultdict(list)
    for index, line in enumerate(old):
        places[_build_span_key(line)].append(index)
    found: dict[int, int] = {}
    for index, line in enumerate(stored):
        left = places.get(_build_span_key(line))
        if left:
            found[index] = left.pop(0)
    return found


class _Groups:
    """서로 겹치는 자리를 덮는 줄끼리의 묶음(합치기 찾기)."""

    def __init__(self) -> None:
        self.parent: dict[tuple[str, int], tuple[str, int]] = {}

    def find(self, node: tuple[str, int]) -> tuple[str, int]:
        self.parent.setdefault(node, node)
        while self.parent[node] != node:
            self.parent[node] = self.parent[self.parent[node]]
            node = self.parent[node]
        return node

    def join(self, left: tuple[str, int], right: tuple[str, int]) -> None:
        self.parent[self.find(left)] = self.find(right)

    def list_groups(self) -> list[list[tuple[str, int]]]:
        groups: dict[tuple[str, int], list[tuple[str, int]]] = defaultdict(list)
        for node in list(self.parent):
            groups[self.find(node)].append(node)
        return list(groups.values())


STORED, FRESH = "stored", "fresh"


def _group_edited_lines(old: Sequence[ParsedLine], stored: StoredStructure, untouched: Mapping[int, int]) -> list[tuple[list[int], list[int]]]:
    """나누거나 붙이거나 표를 다르게 읽은 자리마다 (저장된 줄들, 그 글을 품던 옛 파싱 줄들). 다르게 읽은 표는 통째로 한 묶음이다."""
    groups = _Groups()
    direct = set(untouched.values())
    covers: dict[int, list[tuple[int, int, tuple[str, int]]]] = defaultdict(list)
    for name, lines, skipped in ((STORED, stored.parsed.lines, set(untouched)), (FRESH, old, direct)):
        for index, line in enumerate(lines):
            node = (name, index)
            is_reread = line.table_index in stored.read_as
            if index in skipped and not is_reread:
                continue
            groups.find(node)
            if is_reread:
                groups.join(node, (TABLE_KIND, line.table_index or 0))
            for seq, start, end in line.spans:
                covers[seq].append((start, end, node))
    for spans in covers.values():
        spans.sort(key=lambda item: (item[0], item[1]))
        reach, last = -1, None
        for start, end, node in spans:
            if last is not None and start < reach:
                groups.join(node, last)
            if end > reach:
                reach, last = end, node
    return [
        (sorted(index for name, index in group if name == STORED), sorted(index for name, index in group if name == FRESH))
        for group in groups.list_groups()
    ]


@dataclass
class _Item:
    """새 구조에 놓을 줄 하나."""

    line: ParsedLine
    stored_at: int | None = None  # 이은 저장 줄의 차례 — id를 지킨다
    host_at: int | None = None  # 문단 경계를 물려줄 저장 줄(이은 줄이 아니어도 그 자리의 줄)
    starts_host: bool = False  # host_at 줄의 글 머리부터인가(나눈 뒤 조각이 아니라)
    opens: bool = False  # 새 파싱에서 문단의 첫 줄이었다
    fresh_paragraph: int | None = None
    fresh_at: int | None = None


def _move_line(
    line: ParsedLine, base: ParsedLine, blocks: Mapping[int, int], new_blocks: Mapping[int, BlockFacts], *, keeps_number: bool
) -> ParsedLine:
    """손질한 줄을 새 파일의 자리로 — 글 · 종류 · 언어는 사람이 만든 그대로, 자리 칸은 새 블록에서, 곁 칸은 그 자리의 새 줄(base)에서."""
    spans = [[blocks[seq], start, end] for seq, start, end in line.spans]
    first_seq = spans[0][0] if spans else blocks[line.block_seq]
    first = new_blocks[first_seq]
    number = {} if keeps_number else {
        "number": base.number, "number_hidden_len": base.number_hidden_len, "number_source": base.number_source,
    }
    return replace(
        line, spans=spans, block_seq=first_seq, xml_path=first.xml_path, part=base.part,
        table_index=first.table_index if line.table_index is not None else None,
        row_index=first.row_index if line.row_index is not None else None,
        col_index=first.col_index if line.col_index is not None else None,
        style=base.style, heading_level=base.heading_level, frame_row=base.frame_row, wi_part=base.wi_part,
        noise_kind=base.noise_kind, before_body=base.before_body, in_restarted_list=base.in_restarted_list, **number,
    )


class _Builder:
    def __init__(
        self, old: ParsedDocument, stored: StoredStructure, new: ParsedDocument,
        old_blocks: Mapping[int, BlockFacts], new_blocks: Mapping[int, BlockFacts],
    ) -> None:
        self.old, self.stored, self.new = old, stored, new
        self.old_blocks, self.new_blocks = old_blocks, new_blocks
        self.matched = match_parses(old, new, old_blocks, new_blocks)
        self.untouched = _match_untouched(old.lines, stored.parsed.lines)
        self.blocks: dict[int, int] = {}
        for left, right in self.matched.lines.items():
            before, after = old.lines[left], new.lines[right]
            self.blocks.setdefault(before.block_seq, after.block_seq)
            if len(before.spans) == len(after.spans):
                for a, b in zip(before.spans, after.spans, strict=True):
                    self.blocks.setdefault(a[0], b[0])
        self.members = group_lines(stored.parsed)
        self.objects = {index for index, item in enumerate(stored.parsed.paragraphs) if is_object_kind(item.label_kind)}
        self.read_as: dict[int, str] = {}

    def build(self) -> ReplacePlan:
        items = self._place_lines()
        items, objects = self._take_objects(items)
        paragraphs = self._cut_paragraphs(items)
        parsed_paragraphs = self._read_labels(paragraphs)
        self._insert_objects(paragraphs, parsed_paragraphs, objects)
        return self._finish(paragraphs, parsed_paragraphs)

    def _is_same_block(self, seq: int) -> bool:
        moved = self.blocks.get(seq)
        return moved is not None and self.old_blocks[seq].text == self.new_blocks[moved].text

    def _place_lines(self) -> list[_Item]:
        """새 파싱의 줄에 손질을 얹는다 — 손대지 않은 줄은 새 줄 그대로(숨김만 사람의 것), 나누거나 붙인 자리는 저장된 줄로 갈아 끼운다."""
        firsts = {own[0] for own in group_lines(self.new) if own}
        items = [
            _Item(line=line, opens=index in firsts, fresh_paragraph=line.paragraph_index, fresh_at=index)
            for index, line in enumerate(self.new.lines)
        ]
        at_place = {(line.block_seq, line.spans[0][1]): index for index, line in enumerate(self.stored.parsed.lines) if line.spans}
        by_old = {old_at: stored_at for stored_at, old_at in self.untouched.items()}
        for old_at, new_at in [*self.matched.changed_lines.items(), *self.matched.lines.items()]:
            line = self.old.lines[old_at]
            host = by_old.get(old_at)
            if host is None and line.spans:
                host = at_place.get((line.block_seq, line.spans[0][1]))
            items[new_at].host_at = host
            items[new_at].starts_host = host is not None
        removed: set[int] = set()
        placed: list[_Item] = []
        for stored_ats, old_ats in _group_edited_lines(self.old.lines, self.stored, self.untouched):
            if not stored_ats or not old_ats or not self._can_move(stored_ats, old_ats):
                continue
            new_ats = [self.matched.lines[at] for at in old_ats]
            removed.update(new_ats)
            opening = {_read_place(self.new.lines[at])[:2] for at in new_ats if at in firsts}
            for stored_at in stored_ats:
                placed.append(self._move_stored(stored_at, old_ats, opening))
        done = {item.stored_at for item in placed}
        for stored_at, old_at in self.untouched.items():
            new_at = self.matched.lines.get(old_at)
            if new_at is None or new_at in removed or stored_at in done:
                continue
            before, after = self.stored.parsed.lines[stored_at], self.new.lines[new_at]
            hidden = before.hidden if before.hidden != self.old.lines[old_at].hidden else after.hidden
            items[new_at].line = replace(after, hidden=hidden)
            items[new_at].stored_at = stored_at
        kept = [item for index, item in enumerate(items) if index not in removed]
        return _merge_by_place(kept, sorted(placed, key=lambda item: _read_place(item.line)))

    def _can_move(self, stored_ats: Sequence[int], old_ats: Sequence[int]) -> bool:
        """그 자리의 글이 통째로 그대로인가 — 나눈 자리는 글자 수로 적혀 있어 블록 글이 한 글자라도 다르면 옮기지 않는다."""
        if any(at not in self.matched.lines for at in old_ats):
            return False
        lines = [*(self.stored.parsed.lines[at] for at in stored_ats), *(self.old.lines[at] for at in old_ats)]
        seqs = {line.block_seq for line in lines} | {span[0] for line in lines for span in line.spans}
        return all(self._is_same_block(seq) for seq in seqs)

    def _move_stored(self, stored_at: int, old_ats: Sequence[int], opening: Collection[Place]) -> _Item:
        line = self.stored.parsed.lines[stored_at]
        place = _read_place(line)
        before = [at for at in old_ats if _read_place(self.old.lines[at])[:2] <= place[:2]]
        old_base = max(before, key=lambda at: _read_place(self.old.lines[at])) if before else old_ats[0]
        was = self.old.lines[old_base]
        base = self.new.lines[self.matched.lines[old_base]]
        same_number = (line.number, line.number_source, line.number_hidden_len) == (was.number, was.number_source, was.number_hidden_len)
        moved = _move_line(line, base, self.blocks, self.new_blocks, keeps_number=not same_number)
        if line.table_index in self.stored.read_as and moved.table_index is not None:
            self.read_as[moved.table_index] = self.stored.read_as[line.table_index]
        return _Item(
            line=moved, stored_at=stored_at, host_at=stored_at, starts_host=True, opens=_read_place(moved)[:2] in opening,
            fresh_paragraph=base.paragraph_index,
        )

    def _take_objects(self, items: list[_Item]) -> tuple[list[_Item], list[tuple[int, list[_Item]]]]:
        """통째로 그대로인 표 · 그림 오브젝트의 줄을 빼 둔다(문단을 자른 뒤 원래 문단 뒤에 세운다). 한 줄이라도 바뀌거나 표에 줄이 더해진
        오브젝트는 풀린다 — 그 줄은 새 파싱의 경계를 따른다."""
        by_stored = {item.stored_at: item for item in items if item.stored_at is not None}
        taken: list[tuple[int, list[_Item]]] = []
        moved: set[int] = set()
        for index in sorted(self.objects):
            own = self.members[index]
            if any(at not in by_stored for at in own):
                continue
            # 그 오브젝트의 표에 줄이 더해졌는지만 본다 — 캡션 · 그림은 WI 틀 표의 칸에 들 수 있어 그 표 번호로는 가리지 않는다
            is_table = self.stored.parsed.paragraphs[index].label_kind == TABLE_KIND
            tables = {by_stored[at].line.table_index for at in own if by_stored[at].line.kind == TABLE_KIND} if is_table else set()
            wanted = set(own)
            if any(item.line.table_index in tables and item.stored_at not in wanted for item in items):
                continue
            taken.append((index, [by_stored[at] for at in own]))
            moved |= wanted
        dissolved = {at for index in self.objects for at in self.members[index]} - moved
        rest = [item for item in items if item.stored_at is None or item.stored_at not in moved]
        for item in rest:
            if item.host_at in dissolved:
                item.host_at = None
        return rest, taken

    def _cut_paragraphs(self, items: Sequence[_Item]) -> list[list[_Item]]:
        """문단 경계 — 저장된 문단의 첫 줄이면 열고, 지금 문단에 그 저장 문단의 줄이 있으면 잇는다(붙이기). 저장된 문단을 모르는 줄(새로 넣은
        글)과 머리를 잃은 줄은 새 파싱의 경계를 따른다."""
        first_of = {own[0]: index for index, own in enumerate(self.members)}
        out: list[list[_Item]] = []
        current: set[int] = set()
        for item in items:
            host = self.stored.parsed.lines[item.host_at].paragraph_index if item.host_at is not None else None
            if not out:
                is_new = True
            elif host is not None and host in current:
                is_new = False
            elif item.host_at in first_of and item.starts_host:
                is_new = True
            else:
                is_new = item.opens
            if is_new:
                out.append([])
                current = set()
            out[-1].append(item)
            if host is not None:
                current.add(host)
        return out

    def _read_labels(self, paragraphs: Sequence[Sequence[_Item]]) -> list[ParsedParagraph]:
        """문단마다 번호 — 새 파싱도 거기서 문단을 열었으면 그 번호, 사람이 연 문단이면 조작과 같은 판정으로 첫 줄에서 읽는다."""
        lines = [replace(item.line, paragraph_index=index) for index, own in enumerate(paragraphs) for item in own]
        starts = []
        at = 0
        for own in paragraphs:
            starts.append(at)
            at += len(own)
        out: list[ParsedParagraph] = []
        for index, own in enumerate(paragraphs):
            first = own[0]
            if first.opens and first.fresh_paragraph is not None:
                out.append(replace(self.new.paragraphs[first.fresh_paragraph], order_index=index))
                continue
            level = out[-1].level if out else 1
            if first.host_at is not None:
                level = self.stored.parsed.paragraphs[self.stored.parsed.lines[first.host_at].paragraph_index].level
            offset = next((at for at, item in enumerate(own) if item.line.kind != TABLE_KIND), 0)
            made = ParsedParagraph(order_index=index, level=level, label="", label_kind=KIND_NONE)
            head = read_paragraph_head(lines[starts[index] + offset], build_head_context(lines, [*out, made], starts[index] + offset))
            if head is not None:
                made = ParsedParagraph(order_index=index, level=head.level, label=head.label, label_kind=head.label_kind)
            out.append(made)
        return out

    def _insert_objects(
        self, paragraphs: list[list[_Item]], parsed: list[ParsedParagraph], objects: Sequence[tuple[int, list[_Item]]]
    ) -> None:
        """오브젝트를 원래 문단(원문 자리가 바로 앞인 줄의 문단) 뒤에 — 한 문단에 여럿이면 원문 차례(paragraph_edit._apply_make_object와 같다)."""
        hosts: dict[int, list[tuple[tuple[int, int, int], int, list[_Item]]]] = defaultdict(list)
        for index, own in objects:
            start = _read_place(own[0].line)
            places = [
                (_read_place(item.line), at) for at, items in enumerate(paragraphs) for item in items if _read_place(item.line) < start
            ]
            hosts[max(places)[1] if places else 0].append((start, index, own))
        for at in sorted(hosts, reverse=True):
            level = parsed[at].level + 1
            for _, index, own in sorted(hosts[at], key=lambda item: item[0], reverse=True):
                paragraphs.insert(at + 1, own)
                parsed.insert(at + 1, replace(self.stored.parsed.paragraphs[index], level=level))

    def _finish(self, paragraphs: Sequence[Sequence[_Item]], parsed_paragraphs: Sequence[ParsedParagraph]) -> ReplacePlan:
        placed = [(index, item) for index, own in enumerate(paragraphs) for item in own]
        parsed = ParsedDocument(
            lines=[replace(item.line, order_index=at, paragraph_index=index) for at, (index, item) in enumerate(placed)],
            paragraphs=[replace(paragraph, order_index=index) for index, paragraph in enumerate(parsed_paragraphs)],
            tables=self.new.tables,
        )
        ids = self.stored.line_ids
        line_ids = {at: ids[item.stored_at] for at, (_, item) in enumerate(placed) if item.stored_at is not None}
        carry = build_carry(list_stored_lines(self.stored), parsed, line_ids)
        kept = set(carry.paragraph_ids.values())
        kept_lines = set(line_ids.values())
        back = {new_at: old_at for old_at, new_at in self.matched.changed_lines.items()}
        by_old = {old_at: stored_at for stored_at, old_at in self.untouched.items()}
        line_links = {
            at: ids[by_old[back[item.fresh_at]]] for at, (_, item) in enumerate(placed)
            if item.stored_at is None and item.fresh_at in back and back[item.fresh_at] in by_old
        }
        return ReplacePlan(
            parsed=parsed, carry=carry, names={key: name for key, name in self.stored.names.items() if key in kept},
            edited_from={key: list(value) for key, value in self.stored.edited_from.items() if key in kept_lines},
            read_as=dict(self.read_as), links=self._link_paragraphs(paragraphs, carry), line_links=line_links,
            renumbered=self._find_renumbered(carry),
        )

    def _link_paragraphs(self, paragraphs: Sequence[Sequence[_Item]], carry: Carry) -> dict[int, list[int]]:
        """남지 않은 새 문단마다 이어지는 옛 문단 — 함께 가진 줄의 글자 수가 많은 것부터. 그대로 남은 옛 문단에는 잇지 않는다."""
        kept = set(carry.paragraph_ids.values())
        links: dict[int, list[int]] = {}
        for index, own in enumerate(paragraphs):
            if index in carry.paragraph_ids:
                continue
            weights: Counter[int] = Counter()
            for item in own:
                at = item.stored_at if item.stored_at is not None else item.host_at
                if at is None:
                    continue
                paragraph_id = self.stored.paragraph_ids[self.stored.parsed.lines[at].paragraph_index]
                if paragraph_id not in kept:
                    weights[paragraph_id] += len(item.line.text) + 1
            if weights:
                links[index] = [paragraph_id for paragraph_id, _ in weights.most_common()]
        return links

    def _find_renumbered(self, carry: Carry) -> frozenset[int]:
        """번호 글만 바뀐 남는 문단 — 확인 창이 세어 보인다."""
        kept = set(carry.paragraph_ids.values())
        renumbered = {at for index in self.matched.renumbered for at in group_lines(self.old)[index]} if self.matched.renumbered else set()
        return frozenset(
            paragraph_id for paragraph_id, own in zip(self.stored.paragraph_ids, self.members, strict=True)
            if paragraph_id in kept and any(self.untouched.get(at) in renumbered for at in own)
        )


def _merge_by_place(kept: Sequence[_Item], placed: Sequence[_Item]) -> list[_Item]:
    """새 줄 목록에 옮긴 줄을 원문 자리 차례로 끼운다 — 두 목록 안의 차례는 그대로 지킨다."""
    merged: list[_Item] = []
    at = 0
    for item in placed:
        while at < len(kept) and _read_place(kept[at].line) <= _read_place(item.line):
            merged.append(kept[at])
            at += 1
        merged.append(item)
    return [*merged, *kept[at:]]


def list_stored_lines(stored: StoredStructure) -> list[StoredLine]:
    """남는 매핑을 정하는 판정(carry_rules.build_carry)의 재료."""
    out = []
    for line_id, line in zip(stored.line_ids, stored.parsed.lines, strict=True):
        paragraph = stored.parsed.paragraphs[line.paragraph_index]
        out.append(StoredLine(
            id=line_id, paragraph_id=stored.paragraph_ids[line.paragraph_index], object_paragraph=is_object_kind(paragraph.label_kind),
            kind=line.kind, text=line.text, hidden=line.hidden, block_seq=line.block_seq, xml_path=line.xml_path,
            row_index=line.row_index, col_index=line.col_index, spans=line.spans,
        ))
    return out


def plan_replacement(
    old: ParsedDocument, stored: StoredStructure, new: ParsedDocument, *,
    old_blocks: Mapping[int, BlockFacts], new_blocks: Mapping[int, BlockFacts],
) -> ReplacePlan:
    """old는 저장된 추출을 자동 읽기로 다시 파싱한 것, stored는 지금 구조, new는 새 파일의 파싱."""
    return _Builder(old, stored, new, old_blocks, new_blocks).build()


def pick_best_link(links: Mapping[int, Sequence[int]]) -> dict[int, int]:
    """바뀐 옛 문단 → 그것을 잇는 새 문단 하나(차례) — 나뉜 문단이면 그 문단을 첫째로 잇는 것 가운데 앞의 것. To-be 대상은 하나로 보여야 한다."""
    best: dict[int, int] = {}
    for rank_of_first in (True, False):
        for index in sorted(links):
            for paragraph_id in links[index][:1] if rank_of_first else links[index]:
                best.setdefault(paragraph_id, index)
    return best


def list_linked(links: Mapping[int, Iterable[int]], paragraph_id: int) -> list[int]:
    """그 옛 문단을 잇는 새 문단들(차례)."""
    return [index for index in sorted(links) if paragraph_id in links[index]]
