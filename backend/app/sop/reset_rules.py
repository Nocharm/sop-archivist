"""Bundle 초기화의 순수 계산(사용자 결정 2026-12-29) — 처음 읽은 모습(저장된 추출을 다시 파싱한 것)과 지금 구조를 견준다. DB를 모른다.

문단 손질까지 되돌리는 단계는 사람이 숨기거나 다시 보이게 한 줄을 지킨다. 같은 파일이라 원문 자리(블록 · 글자 범위)가 그대로여서, 나누거나 붙인 줄도
그 자리로 옮긴다. 제목 대체가 숨긴 옛 제목(as_read)은 숨김이 아니라 문단 손질이라 처음대로 돌아온다.
"""

from collections import defaultdict
from collections.abc import Collection, Sequence
from dataclasses import dataclass, replace

from app.sop.carry_rules import StoredLine, match_structure
from app.sop.paragraphs import ParsedDocument, ParsedLine


@dataclass(frozen=True)
class DocumentReset:
    fresh: ParsedDocument  # 처음 읽은 그대로
    with_hidden: ParsedDocument  # 처음 문단 + 사람이 정한 숨김
    edited: int  # 처음과 다른 문단 수(나누기 · 붙이기 · 새 문단 · 표 읽기 · 오브젝트 · 이름)
    hidden: int  # 숨김이 처음과 다른 줄 수(숨긴 것과 다시 보이게 한 것)


def carry_hidden(stored: Sequence[StoredLine], fresh: ParsedDocument, as_read: Collection[int] = ()) -> ParsedDocument:
    """처음 줄마다 그 자리에 있는 지금 줄의 숨김을 옮긴다. 한 줄이 여러 조각으로 나뉘어 일부만 숨었으면 보인다 — 숨기지 않은 글이 Excel에서 빠지지 않게."""
    by_block: dict[int, list[tuple[int, int, bool]]] = defaultdict(list)
    bare: dict[tuple[int, str], list[bool]] = defaultdict(list)  # 글자 범위가 없는 줄(표 자리 · 그림)
    for line in stored:
        if line.id in as_read:
            continue
        for seq, start, end in line.spans:
            by_block[seq].append((start, end, line.hidden))
        if not line.spans:
            bare[line.block_seq, line.kind].append(line.hidden)

    def read_hidden(line: ParsedLine) -> bool:
        found = [
            hidden for seq, start, end in line.spans for low, high, hidden in by_block.get(seq, ())
            if (low < end and start < high) or (low, high) == (start, end)
        ] if line.spans else bare.get((line.block_seq, line.kind), [])
        return all(found) if found else line.hidden

    return ParsedDocument(
        lines=[replace(line, hidden=read_hidden(line)) for line in fresh.lines], paragraphs=fresh.paragraphs, tables=fresh.tables,
    )


def plan_document_reset(
    stored: Sequence[StoredLine], named: Collection[int], fresh: ParsedDocument, as_read: Collection[int] = ()
) -> DocumentReset:
    """named는 사람이 이름을 붙인 문단 id — 줄이 같아도 이름은 지워진다."""
    with_hidden = carry_hidden(stored, fresh, as_read)
    same = set(match_structure(stored, with_hidden).paragraph_ids.values())
    return DocumentReset(
        fresh=fresh, with_hidden=with_hidden, edited=len(
            ({line.paragraph_id for line in stored} - same) | set(named)
            | {line.paragraph_id for line in stored if line.id in as_read and line.hidden}
        ),
        hidden=sum(before.hidden != after.hidden for before, after in zip(fresh.lines, with_hidden.lines, strict=True)),
    )

