"""다시 읽기에서 남는 것 — 저장된 줄 · 문단과 새로 파싱한 줄 · 문단을 견줘 똑같이 나온 것을 가리고, 그 위의 매핑이 남는지 정한다(순수,
사용자 결정 2026-12-23). 확인 창의 수와 실제 쓰기가 이 판정 하나를 쓴다.

같은 추출을 다시 파싱하므로 줄의 자리(블록 범위 spans)와 글이 그대로면 같은 줄이다. 비슷한 줄 · 문단으로 짐작해 옮기지 않는다 — 나뉘거나
합쳐진 문단의 매핑은 사람이 다시 보낸다.
"""

from collections import defaultdict
from collections.abc import Hashable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from app.sop.constants import ASIS_SIDE, ASIS_SOURCE_KINDS, SOURCE_DOCUMENT, SOURCE_LINE, SOURCE_PARAGRAPH, TARGET_LINE, TARGET_PARAGRAPH
from app.sop.paragraphs import ParsedDocument, ParsedLine, is_content_line, is_object_kind


@dataclass(frozen=True)
class StoredLine:
    """저장된 줄 하나(문서 차례로 준다) — 견주는 칸만."""

    id: int
    paragraph_id: int
    object_paragraph: bool  # 그 줄이 든 문단이 표 · 그림 오브젝트인가
    kind: str
    text: str
    hidden: bool
    block_seq: int
    xml_path: str
    row_index: int | None
    col_index: int | None
    spans: list[list[int]]


@dataclass(frozen=True)
class Carry:
    """옛 id를 그대로 갖는 줄 · 문단. *_ids는 새 파싱의 차례(목록 자리) → 옛 id, mappable_*은 그 가운데 매핑도 남는 id."""

    line_ids: dict[int, int] = field(default_factory=dict)
    paragraph_ids: dict[int, int] = field(default_factory=dict)
    mappable_lines: frozenset[int] = frozenset()
    mappable_paragraphs: frozenset[int] = frozenset()


@dataclass(frozen=True)
class CarriedRow:
    """문서를 가리키는 매핑 행 하나 — 남는지 정하는 데 드는 칸만."""

    id: int
    source_kind: str
    source_id: int
    target_kind: str
    target_paragraph_id: int | None
    target_line_id: int | None
    # 출발이 물려받는 윗 대상 — 줄이면 그 문단 · 문서, 문단이면 그 문서(표시 · 문서째면 None)
    source_paragraph_id: int | None = None
    source_document_id: int | None = None


def _build_line_key(line: StoredLine | ParsedLine) -> Hashable:
    """줄의 자리와 글 — 같은 추출이면 자리가 같고, 글까지 같아야 같은 줄이다."""
    spans = tuple(tuple(span) for span in line.spans)
    return spans, line.text, line.block_seq, line.xml_path, line.row_index, line.col_index


def _match_lines(stored: Sequence[StoredLine], parsed: Sequence[ParsedLine]) -> dict[int, int]:
    """새 줄의 차례 → 같은 옛 줄의 id. 열쇠가 겹치는 줄(같은 자리 · 같은 글)은 양쪽 수가 같을 때만 차례대로 짝짓는다."""
    old_of: dict[Hashable, list[int]] = defaultdict(list)
    new_of: dict[Hashable, list[int]] = defaultdict(list)
    for line in stored:
        old_of[_build_line_key(line)].append(line.id)
    for index, line in enumerate(parsed):
        new_of[_build_line_key(line)].append(index)
    return {
        index: line_id
        for key, indexes in new_of.items() if len(old_of.get(key, ())) == len(indexes)
        for index, line_id in zip(indexes, old_of[key], strict=True)
    }


def match_structure(stored: Sequence[StoredLine], parsed: ParsedDocument) -> Carry:
    """다시 읽기의 판정 — 자리와 글이 같은 줄을 잇고(_match_lines), 나머지는 build_carry가 정한다."""
    return build_carry(stored, parsed, _match_lines(stored, parsed.lines))


def build_carry(stored: Sequence[StoredLine], parsed: ParsedDocument, line_ids: dict[int, int]) -> Carry:
    """이은 줄(새 줄의 차례 → 옛 id)에서 똑같이 나온 문단과 매핑이 남는 것을 정한다 — 다시 읽기와 고친 파일로 바꾸기(replace_rules)가 함께 쓴다.

    똑같이 나온 줄과 문단 — 문단은 든 줄이 차례까지 모두 같을 때만(숨김은 견주지 않는다 — 사람의 Hide는 다시 읽기가 푼다).

    매핑은 줄 · 문단이 같아도 새로 숨으면 남지 않는다(숨기기가 매핑을 지우는 것과 같다 — paragraph_edit._apply_visibility). 처음부터
    모두 숨어 있던 문단은 그대로라 남는다. 사람이 만든 오브젝트는 다시 읽기가 풀므로 그 문단의 매핑과, 더는 내용이 아닌 줄(캡션 · 표
    자리)의 매핑도 남지 않는다.
    """
    by_id = {line.id: line for line in stored}
    old_members: dict[int, list[StoredLine]] = defaultdict(list)
    for line in stored:
        old_members[line.paragraph_id].append(line)
    new_members: dict[int, list[int]] = defaultdict(list)
    for index, line in enumerate(parsed.lines):
        new_members[line.paragraph_index].append(index)

    paragraph_ids: dict[int, int] = {}
    mappable_paragraphs: set[int] = set()
    for paragraph_index, indexes in new_members.items():
        first = line_ids.get(indexes[0])
        if first is None:
            continue
        old_id = by_id[first].paragraph_id
        members = old_members[old_id]
        if [line_ids.get(index) for index in indexes] != [line.id for line in members]:
            continue
        paragraph_ids[paragraph_index] = old_id
        still_shown = any(not parsed.lines[index].hidden for index in indexes) or all(line.hidden for line in members)
        if still_shown and members[0].object_paragraph == is_object_kind(parsed.paragraphs[paragraph_index].label_kind):
            mappable_paragraphs.add(old_id)

    mappable_lines: set[int] = set()
    for index, line_id in line_ids.items():
        line, old = parsed.lines[index], by_id[line_id]
        object_paragraph = is_object_kind(parsed.paragraphs[line.paragraph_index].label_kind)
        was_content = is_content_line(old, object_paragraph=old.object_paragraph)
        if not line.hidden and (is_content_line(line, object_paragraph=object_paragraph) or not was_content):
            mappable_lines.add(line_id)
    return Carry(
        line_ids=line_ids, paragraph_ids=paragraph_ids,
        mappable_lines=frozenset(mappable_lines), mappable_paragraphs=frozenset(mappable_paragraphs),
    )


def is_row_carried(row: CarriedRow, side: str, carry: Carry) -> bool:
    """다시 읽은 문서(side)를 가리키는 매핑 행이 그 행만 볼 때 남는가(다른 행 때문에 지우는 것은 split_rows). As-is 문서면 출발만, To-be 문서면 대상만 본다 — 문서째 보낸 As-is 행은 남고, To-be
    표시(added · no_row)는 As-is 행처럼 지금 걸린 대상으로 정한다(source_id는 되돌리기의 열쇠일 뿐이다, tobe_marks)."""
    if side == ASIS_SIDE:
        if row.source_kind == SOURCE_PARAGRAPH:
            return row.source_id in carry.mappable_paragraphs
        return row.source_kind != SOURCE_LINE or row.source_id in carry.mappable_lines
    if row.target_kind == TARGET_PARAGRAPH:
        return row.target_paragraph_id in carry.mappable_paragraphs
    return row.target_kind != TARGET_LINE or row.target_line_id in carry.mappable_lines


def list_covering_keys(row: CarriedRow) -> set[tuple[str, int]]:
    """그 행을 잃으면 그 자리를 조용히 채우는 출발들 — 같은 출발(나란히 보낸 다른 곳)과 물려주는 윗 출발(문단 · 문서)."""
    keys = {(row.source_kind, row.source_id)}
    if row.source_paragraph_id is not None:
        keys.add((SOURCE_PARAGRAPH, row.source_paragraph_id))
    if row.source_document_id is not None:
        keys.add((SOURCE_DOCUMENT, row.source_document_id))
    return keys


def split_rows(rows: Sequence[CarriedRow], side: str, carry: Carry) -> tuple[list[CarriedRow], list[CarriedRow]]:
    """(남는 행, 지워지는 행).

    행 하나를 잃은 As-is는 할 일로 돌아와야 한다 — 물려받기(줄 > 문단 > 문서)나 나란히 보낸 다른 곳이 그 자리를 채우면 사람이 정한 적 없는 곳으로
    보낸 것이 되고, 표시도 없이 Excel에 나간다(예: 문서째 Deleted의 예외 문단). 그래서 잃은 행을 덮을 이 문서의 행도 함께 지운다. 다른 문서로
    보낸 행은 여기 없다 — 그 문서를 지울 때와 같다.
    """
    lost_ids = {row.id for row in rows if not is_row_carried(row, side, carry)}
    covering: set[tuple[str, int]] = set()
    for row in rows:
        if row.id in lost_ids:
            covering |= list_covering_keys(row)
    lost_ids |= {row.id for row in rows if (row.source_kind, row.source_id) in covering and row.source_kind in ASIS_SOURCE_KINDS}
    return [row for row in rows if row.id not in lost_ids], [row for row in rows if row.id in lost_ids]


@dataclass(frozen=True)
class DocumentLoss:
    """문서를 다시 읽거나 지우거나 쪽을 바꿔 잃은 것 — 되돌릴 수 없게 된 저장을 가린다."""

    keys: frozenset[tuple[str, int]]  # 매핑 행을 잃은 출발과 지운 문서 자신
    paragraph_ids: frozenset[int]  # 없어졌거나 매핑이 남지 않는 옛 문단
    line_ids: frozenset[int]


def is_save_broken(payload: Mapping[str, Any], loss: DocumentLoss) -> bool:
    """저장 기록(mappings.save) 하나를 더는 되돌릴 수 없는가 — 건드린 출발이 행을 잃었거나 없어졌거나, 되살릴 행이 없어진 곳을 가리킨다."""
    for kind, source_id in payload["sources"]:
        if (kind, source_id) in loss.keys:
            return True
        if kind == SOURCE_PARAGRAPH and source_id in loss.paragraph_ids or kind == SOURCE_LINE and source_id in loss.line_ids:
            return True
    return any(
        row["target_paragraph_id"] in loss.paragraph_ids or row.get("target_line_id") in loss.line_ids for row in payload["before"]
    )


def find_broken_undo(
    saves: Mapping[int, Mapping[str, Any]], sends: Mapping[int, Mapping[str, Any]], document_id: int, loss: DocumentLoss
) -> set[int]:
    """되돌리기 차례에서 뺄 기록 id — 되돌릴 수 없는 저장과 표 · 그림 보내기(objects.send). saves · sends는 아직 되돌리지 않은 기록만.

    보내기는 그 문서의 조작 기록이 지워졌거나 안의 저장이 되돌릴 수 없으면 통째로 빠진다(보내기는 통째로만 되돌린다). 저장이 하나 빠지면 같은
    출발을 그 앞에서 건드린 저장도 빠진다 — 뒤의 저장이 되돌려지지 않으니 지금 행이 그 저장이 남긴 값과 늘 다르다. 그래서 최근 것부터 본다."""
    broken = {event_id for event_id, payload in sends.items() if any(item["document_id"] == document_id for item in payload["edits"])}
    broken_saves = {sends[event_id]["save_event_id"] for event_id in broken}
    blocked: set[tuple[str, int]] = set()
    for event_id in sorted(saves, reverse=True):
        payload = saves[event_id]
        keys = {(kind, source_id) for kind, source_id in payload["sources"]}
        if event_id in broken_saves or keys & blocked or is_save_broken(payload, loss):
            broken.add(event_id)
            blocked |= keys
    return broken | {event_id for event_id, payload in sends.items() if payload["save_event_id"] in broken}
