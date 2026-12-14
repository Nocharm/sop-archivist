"""Batch 보내기(사용자 결정 2026-12-06, 넓힘 2026-12-14) — 아직 보내지 않은 As-is 문단 가운데 보내면 "바뀌지 않음"이 되는 To-be 문단이 딱 하나인
것을 찾고(읽기), 사람이 고른 것을 한 번의 저장으로 보낸다(쓰기). 이 판정은 여기 `match_batch_paragraphs` 하나다(G15) — 화면은 서버가 보낸 목록을
그린다.

맞는다는 것: As-is 문단의 견줄 줄을 To-be 문단 하나의 견줄 줄과 바뀌지 않음 판정(`unchanged_rules.judge_unchanged` — 둘째 판정을 두지 않는다)으로
견줘 same이다. 그래서 줄마다 같은 글(`normalize_identity`, 아이콘은 이름째)이 그 문단 안에 있으면 되고, 줄 차례 · To-be에 더 있는 줄 · 앞뒤 문단과
합쳐진 것은 가리지 않는다(사용자 요청 2026-12-14 "To-be에 그대로 있는데 왜 못 잡냐" — 전에는 문단 글 전체가 글자까지 같아야 했다). 줄 하나라도
To-be 문단 하나 안에 없으면(갈라져 여러 문단으로 간 것) 문단째로는 후보가 아니다.
- 줄 단위(2단계, 사용자 결정 2026-12-14): 문단째로 맞는 곳이 없으면 줄마다 본다 — 약하지 않은 줄마다 그 줄 하나를 보내면 바뀌지 않음이 되는
  To-be 문단(제자리)이 묶음 전체에서 딱 하나이고, 제자리가 둘 이상으로 갈리면 줄 단위로 나눠 보낼 후보다(보내면 Split, Excel 행은 To-be 문단마다).
  제자리가 없는 줄이 하나라도 있으면 후보가 아니고, 제자리가 둘 이상인 줄이 있으면 애매다. 뺀 제목 줄은 고른 제자리 가운데 바뀌지 않음이
  되는 곳이 하나면 거기로, 아니면 앞 줄을 따르고, 약한 줄은 늘 앞 줄을 따른다(맨 앞이면 둘 다 제자리를 가진 첫 줄의 곳으로) — 문단의 보이는
  내용 줄이 모두 가야 Partial이 되지 않는다.
- 견줄 줄: As-is는 문단의 보이는 내용 줄(`paragraphs.is_content_line` — 숨은 줄 · 그림 · 캡션 · 표 자리 줄 제외) 가운데, 대표 줄
  (`paragraphs.pick_head_line`)이 제목이면(`paragraphs.is_title_head` — 조항 · Chapter · 단계 · 부록 · 앞쪽 부분 문단이고 번호 뒤 글이 제목 꼴)
  그 줄 하나를 뺀 것이다(1차 I — 재구성으로 제목이 바뀌기 쉽다. 제목이 바뀐 문단도 후보이고, 보내면 바뀌지 않음은 제목 차이를 잡는다). 대표 줄을
  빼면 줄이 남지 않는 문단(제목뿐인 문단)은 제목(번호를 뗀 대표 줄 글)이 견줄 줄이다. To-be는 바뀌지 않음이 견주는 줄 그대로 — 문단의 보이는
  내용 줄 전부(대표 줄은 번호를 뗀 제목). 줄의 견줄 꼴은 두 쪽 모두 `unchanged_rules.make_stored_compare_line`이다.
- 후보: 자기 행도 물려받은 행도 없는 As-is 문단(`mapping_rules.resolve_targets` — 문단 머리 · 문서가 비고 그 안 줄 자신의 행도 없다), 약하지 않은
  줄(`unchanged_rules.is_weak_line` — "N/A" 하나뿐인 문단이 어디에나 맞지 않게)이 하나라도 있고, same인 To-be 문단이 묶음 전체에서 정확히 하나일
  때만 후보이고, 둘 이상이면 애매(ambiguous)로 수만 센다. 줄이 모두 숨은 To-be 문단은 견줄 줄이 없어 후보가 아니다.
원문 글은 로그에 남기지 않는다.
"""

from bisect import bisect_right
from collections.abc import Sequence
from dataclasses import dataclass, field, replace
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.constants import ASIS_SIDE, SOURCE_LINE, SOURCE_PARAGRAPH, TOBE_SIDE
from app.sop.errors import check_revision
from app.sop.export_rows import StepParagraph, format_step_no
from app.sop.icon_dictionary import load_icon_names
from app.sop.mapping_rules import SourceRef, index_rows, resolve_targets
from app.sop.mappings import (
    MAX_SOURCES,
    MappingId,
    MappingWriteOut,
    Revision,
    SetOp,
    SourceIn,
    TargetIn,
    apply_mapping_ops,
)
from app.sop.membership import lock_bundle
from app.sop.models import Bundle, DocLine, DocParagraph, Document, Mapping
from app.sop.paragraphs import build_paragraph_title, is_content_line, is_object_kind, is_title_head, pick_head_line
from app.sop.tobe_marks import is_asis_row
from app.sop.segment import NEUTRAL
from app.sop.unchanged_rules import (
    CONTAINED_MIN_CHARS,
    STATE_SAME,
    CompareLine,
    TobeIndex,
    is_weak_line,
    judge_unchanged,
    make_stored_compare_line,
)

READY_STATUS = "ready"
MAX_SPLIT_TARGETS = 500  # 줄 단위 후보 하나가 나눠 갈 To-be 문단 수의 상한 — 문단 하나의 줄 수보다 넉넉하다(넘는 후보는 목록에 싣지 않는다)


# --- 판정 (순수) ---


@dataclass(frozen=True)
class ParagraphLines:
    """견줄 문단 하나 — As-is는 머리를 뺀 견줄 줄(list_body_lines), To-be는 바뀌지 않음이 견주는 보이는 내용 줄 전부. title은 As-is가 뺀
    제목 대표 줄(줄 단위로 나눠 보낼 때 함께 보낸다 — 보이는 내용 줄이라 남기면 문단이 Partial이다)."""

    paragraph_id: int
    lines: tuple[CompareLine, ...]
    title: CompareLine | None = None


LineSplit = tuple[tuple[int, int], ...]  # (As-is 줄 id, To-be 문단 id) — 문단의 보이는 내용 줄 차례


@dataclass(frozen=True)
class BatchMatches:
    matches: dict[int, int]  # As-is 문단 id → 바뀌지 않음이 되는 To-be 문단 하나(문단 id), 문서 차례 → 문단 차례
    ambiguous: frozenset[int]  # 바뀌지 않음이 되는 To-be 문단(줄 단위면 어느 줄의 제자리)이 둘 이상인 As-is 문단
    splits: dict[int, LineSplit] = field(default_factory=dict)  # 줄 단위로 나눠 보낼 As-is 문단 → 줄마다 갈 곳(2단계)


class _TobeSearch:
    """To-be 문단들의 견줄 줄을 한 번 짜 둔 것 — 후보 문단 좁히기(find_paragraphs)와 문단마다의 TobeIndex(판정 재료, As-is 문단마다 다시 짜지
    않는다). 좁히기는 판정보다 넓기만 하면 된다 — 맞는지는 judge_unchanged가 정한다."""

    def __init__(self, tobe: Sequence[ParagraphLines]) -> None:
        self.indexes: dict[int, TobeIndex] = {}
        self._by_key: dict[str, list[int]] = {}
        self._found: dict[str, list[int]] = {}  # 줄 글 → find_paragraphs(문단째 · 줄 단위가 같은 줄을 다시 찾지 않게)
        self._homes: dict[tuple[str, str], tuple[int, ...]] = {}  # (언어, 줄 글) → find_homes
        langs: dict[str, None] = {NEUTRAL: None}
        for paragraph in tobe:
            if not paragraph.lines:
                continue
            self.indexes[paragraph.paragraph_id] = TobeIndex(paragraph.lines)
            for line in paragraph.lines:
                langs[line.lang] = None
            for key in dict.fromkeys(line.key for line in paragraph.lines if line.key):
                self._by_key.setdefault(key, []).append(paragraph.paragraph_id)
        # 언어마다 문단의 이은 글(TobeIndex.get_joined — 경계 관대 맞추기가 찾는 글)을 다시 이은 것. 판정은 As-is 줄의 언어(neutral이면 이웃 줄의
        # 언어)로 이은 글을 보니, 언어마다 다 찾아야 판정보다 좁아지지 않는다. NEUTRAL은 모든 줄이다.
        self._texts = [self._join(lang) for lang in langs]

    def _join(self, lang: str) -> tuple[str, list[int], list[int]]:
        pieces: list[str] = []
        starts: list[int] = []
        ids: list[int] = []
        cursor = 0
        for paragraph_id, index in self.indexes.items():
            text = index.get_joined(lang)[0]
            if not text:
                continue
            starts.append(cursor)
            ids.append(paragraph_id)
            pieces.append(text)
            cursor += len(text) + 1
        return "\n".join(pieces), starts, ids  # 정규화 글에는 줄바꿈이 없다(fold_blanks) — 문단 사이를 넘는 자리는 판정이 버린다

    def count_exact(self, line: CompareLine) -> int:
        return len(self._by_key.get(line.key, ()))

    def find_paragraphs(self, line: CompareLine) -> list[int]:
        """그 As-is 줄을 맺을 수 있는 To-be 문단 — 짧은 줄은 같은 글 줄이 있는 문단만, 경계 관대 맞추기를 쓰는 긴 줄(CONTAINED_MIN_CHARS 이상)은
        어느 언어로 이은 글에든 그 글이 든 문단(같은 글 줄도 이은 글에 든다)."""
        if len(line.key) < CONTAINED_MIN_CHARS:
            return list(self._by_key.get(line.key, ()))
        cached = self._found.get(line.key)
        if cached is not None:
            return cached
        found: dict[int, None] = {}
        for text, starts, ids in self._texts:
            start = text.find(line.key)
            while start >= 0:
                found[ids[bisect_right(starts, start) - 1]] = None
                start = text.find(line.key, start + 1)
        result = self._found[line.key] = list(found)
        return result

    def find_homes(self, line: CompareLine) -> tuple[int, ...]:
        """그 줄 하나를 보내면 바뀌지 않음(judge_unchanged가 same)이 되는 To-be 문단 — 줄 단위 나누기의 제자리. 보낸 뒤 줄 행이 받는 판정과
        같다(줄 하나만 견준다)."""
        key = (line.lang, line.key)
        found = self._homes.get(key)
        if found is None:
            found = self._homes[key] = tuple(
                target for target in self.find_paragraphs(line) if judge_unchanged((line,), self.indexes[target]).state == STATE_SAME
            )
        return found

    def is_same(self, line: CompareLine, target: int) -> bool:
        return judge_unchanged((line,), self.indexes[target]).state == STATE_SAME


_AMBIGUOUS = "ambiguous"


def _split_paragraph(paragraph: ParagraphLines, search: _TobeSearch) -> LineSplit | str | None:
    """줄 단위 나누기(2단계) — 약하지 않은 줄마다 제자리(find_homes)가 하나이고 제자리가 둘 이상이면 줄마다 갈 곳, 제자리가 둘 이상인 줄이
    있으면 _AMBIGUOUS, 제자리가 없는 줄이 있거나 제자리가 한 곳뿐이면 None(한 곳이면 문단째 판정이 이미 아니라고 했다)."""
    content = ((paragraph.title,) if paragraph.title is not None else ()) + paragraph.lines
    strong = [at for at, line in enumerate(content) if line is not paragraph.title and not is_weak_line(line)]
    # 같은 글 줄이 적은 짧은 줄부터 — 제자리 없는 줄을 일찍 만나면 긴 줄의 글 찾기를 건너뛴다(최악 묶음에서 겹치는 글이 거의 없다)
    strong.sort(key=lambda at: (len(content[at].key) >= CONTAINED_MIN_CHARS, search.count_exact(content[at])))
    places: dict[int, int] = {}
    is_ambiguous = False
    for at in strong:
        homes = search.find_homes(content[at])
        if not homes:
            return None
        if len(homes) > 1:
            is_ambiguous = True
            continue
        places[at] = homes[0]
    if is_ambiguous:
        return _AMBIGUOUS
    chosen = list(dict.fromkeys(places[at] for at in sorted(places)))
    if not 2 <= len(chosen) <= MAX_SPLIT_TARGETS:
        return None
    # 한 곳으로 모인 줄끼리도 바뀌지 않음이어야 한다 — 같은 줄 둘이 To-be 줄 하나로 줄었으면 줄마다는 맞아도 Excel 행(모인 줄)은 바뀜이다
    for target in chosen:
        group = tuple(content[at] for at in sorted(places) if places[at] == target)
        if len(group) > 1 and judge_unchanged(group, search.indexes[target]).state != STATE_SAME:
            return None
    for at, line in enumerate(content):
        if at in places or is_weak_line(line):
            continue
        fits = [target for target in chosen if search.is_same(line, target)]
        if len(fits) == 1:
            places[at] = fits[0]
    first = places[min(places)]
    previous: int | None = None
    split: list[tuple[int, int]] = []
    for at, line in enumerate(content):
        target = places.get(at, previous if previous is not None else first)
        previous = target
        split.append((line.id or 0, target))
    return tuple(split)


def match_batch_paragraphs(asis: Sequence[ParagraphLines], tobe: Sequence[ParagraphLines]) -> BatchMatches:
    """As-is 문단마다 보내면 바뀌지 않음(judge_unchanged가 same)이 되는 To-be 문단 — 이 판정은 이 함수 하나다(G15).

    약한 줄뿐인 문단은 후보도 애매도 아니다. same인 To-be 문단이 하나면 후보, 둘 이상이면 애매, 없으면 줄 단위로 본다(_split_paragraph).
    same인 문단은 As-is의 약하지 않은 줄을 모두 품으니, 그 가운데 한 줄(같은 글 줄이 가장 적은 짧은 줄, 없으면 첫 줄)을 맺을 수 있는 문단만
    견준다 — 문단마다 To-be 전부를 훑지 않는다."""
    search = _TobeSearch(tobe)
    matches: dict[int, int] = {}
    splits: dict[int, LineSplit] = {}
    ambiguous: set[int] = set()
    for paragraph in asis:
        strong = [line for line in paragraph.lines if not is_weak_line(line)]
        if not strong:
            continue
        short = [line for line in strong if len(line.key) < CONTAINED_MIN_CHARS]
        probe = min(short, key=search.count_exact) if short else strong[0]
        same = [
            target for target in search.find_paragraphs(probe)
            if judge_unchanged(paragraph.lines, search.indexes[target]).state == STATE_SAME
        ]
        if len(same) == 1:
            matches[paragraph.paragraph_id] = same[0]
            continue
        if len(same) > 1:
            ambiguous.add(paragraph.paragraph_id)
            continue
        split = _split_paragraph(paragraph, search)
        if split == _AMBIGUOUS:
            ambiguous.add(paragraph.paragraph_id)
        elif isinstance(split, tuple):
            splits[paragraph.paragraph_id] = split
    return BatchMatches(matches=matches, ambiguous=frozenset(ambiguous), splits=splits)


def list_body_lines(content: Sequence[Any], head: Any, label: str, label_kind: str) -> list[Any]:
    """문단의 견줄 줄 — 대표 줄(head)이 제목이면(paragraphs.is_title_head) 보이는 내용 줄에서 그 줄 하나를 뺀 것, 아니면 내용 줄 전부. 빼면 비는
    문단(제목뿐인 문단)은 대표 줄이 견줄 줄이다(1차 I — 견줄 글은 번호를 뗀 제목)."""
    if head is None or not is_title_head(head, label, label_kind):
        return list(content)
    body = [line for line in content if line.id != head.id]
    return body or [line for line in content if line.id == head.id]


# --- 응답 · 요청 ---


class ExactSplitOut(BaseModel):
    target_paragraph_id: int
    target_document_id: int
    target_label: str  # To-be Step No.(format_step_no)
    target_title: str
    n_lines: int  # 그 To-be 문단으로 가는 As-is 줄 수


class ExactMatchOut(BaseModel):
    paragraph_id: int  # As-is 문단
    label: str  # As-is 문단 번호 글(빈 글은 번호 없는 문단)
    title: str  # 대표 줄 글에서 번호를 뺀 것
    document_id: int  # As-is 문서
    target_paragraph_id: int  # 보내면 바뀌지 않음이 되는 To-be 문단 하나
    target_document_id: int
    target_label: str  # To-be Step No.(export_rows.format_step_no — Excel과 같은 꼴)
    target_title: str
    n_lines: int  # 견준 As-is 줄 수(머리 줄 뺌) — 줄 단위면 보낼 줄 수(머리 줄 포함, split의 n_lines 합)
    # 줄 단위로 나눠 보낼 곳(2단계) — 줄이 처음 가는 차례, 맨 앞이 target_*. 문단째로 보내면 빈 목록
    split: list[ExactSplitOut] = Field(default_factory=list)


class ExactMatchCountsOut(BaseModel):
    candidates: int
    ambiguous: int  # 바뀌지 않음이 되는 To-be 문단이 둘 이상이라 목록에 싣지 않은 As-is 문단


class ExactMatchesOut(BaseModel):
    revision: int
    items: list[ExactMatchOut]  # As-is 문서 차례 → 문단 차례
    counts: ExactMatchCountsOut


class _StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ExactSendItemIn(_StrictModel):
    paragraph_id: MappingId
    target_paragraph_id: MappingId
    # 줄 단위 후보면 목록의 split 차례 그대로의 To-be 문단들(맨 앞이 target_paragraph_id) — 다시 판정한 갈 곳과 다르면 건너뛴다. 문단째면 빈 목록
    split_target_ids: Annotated[list[MappingId], Field(max_length=MAX_SPLIT_TARGETS)] = []


class ExactSendIn(_StrictModel):
    revision: Revision
    items: Annotated[list[ExactSendItemIn], Field(min_length=1, max_length=MAX_SOURCES)]


class ExactSendOut(MappingWriteOut):
    """저장 응답(MappingWriteOut)에 보낸 수와 건너뛴 수 — 건너뜀은 보내는 순간 다시 판정해 더는 후보가 아니거나(그새 배정 · 글이 바뀜) To-be 문단이
    달라진 문단이다."""

    sent: int
    skipped: int


# --- 읽기 ---


@dataclass(frozen=True)
class _Paragraph:
    id: int
    document_id: int
    label: str
    label_kind: str
    level: int
    title: str
    n_lines: int  # 견준 줄 수(머리 줄 뺌)


@dataclass(frozen=True)
class _Side:
    """한 쪽의 읽은 문서 문단들 — paragraphs는 견줄 줄이 있는 문단(문서 차례 → 문단 차례), steps는 문서마다 문단 차례의 Step No. 재료."""

    paragraphs: list[ParagraphLines]
    info: dict[int, _Paragraph]
    steps: dict[int, list[StepParagraph]]
    at: dict[int, int]


async def _read_side(
    session: AsyncSession, bundle: Bundle, side: str, names: dict[str, str], *, is_open: Any = None, drop_title: bool
) -> _Side:
    """한 쪽의 견줄 문단 — 보이는 내용 줄을 문서 차례 → 문단 차례로. drop_title이면(As-is) 제목인 대표 줄을 뺀다(list_body_lines, 1차 I), 아니면
    (To-be) 바뀌지 않음이 견주는 줄 그대로다. is_open(문단 id, 문서 id, 줄들)이 거짓인 문단은 뺀다(As-is가 미배정만 거르려고). 두 쪽이 이 한 함수를
    쓴다 — 줄의 견줄 꼴이 갈리지 않게."""
    paragraphs = (await session.execute(
        select(
            DocParagraph.id, DocParagraph.document_id, DocParagraph.label, DocParagraph.label_kind, DocParagraph.level, DocParagraph.name,
        )
        .join(Document, Document.id == DocParagraph.document_id)
        .where(Document.bundle_id == bundle.id, Document.side == side, Document.status == READY_STATUS)
        .order_by(DocParagraph.document_id, DocParagraph.order_index, DocParagraph.id)
    )).all()
    lines_of: dict[int, list[Any]] = {}
    for line in await session.execute(
        select(
            DocLine.id, DocLine.paragraph_id, DocLine.kind, DocLine.lang, DocLine.text, DocLine.hidden, DocLine.number_hidden_len,
            DocLine.icon_tokens,
        )
        .join(Document, Document.id == DocLine.document_id)
        .where(Document.bundle_id == bundle.id, Document.side == side, Document.status == READY_STATUS, DocLine.hidden.is_(False))
        .order_by(DocLine.document_id, DocLine.order_index, DocLine.id)
    ):
        lines_of.setdefault(line.paragraph_id, []).append(line)
    result = _Side(paragraphs=[], info={}, steps={}, at={})
    for paragraph in paragraphs:
        document_steps = result.steps.setdefault(paragraph.document_id, [])
        result.at[paragraph.id] = len(document_steps)
        document_steps.append(StepParagraph(
            label=paragraph.label, label_kind=paragraph.label_kind, level=paragraph.level, name=paragraph.name,
        ))
        lines = lines_of.get(paragraph.id, [])
        if not lines or (is_open is not None and not is_open(paragraph.id, paragraph.document_id, lines)):
            continue
        head = pick_head_line(lines)  # 숨은 줄을 거른 줄이라 보이는 첫 줄 — 바뀌지 않음과 같은 대표 줄
        in_object = is_object_kind(paragraph.label_kind)
        content = [line for line in lines if is_content_line(line, object_paragraph=in_object)]
        body = list_body_lines(content, head, paragraph.label, paragraph.label_kind) if drop_title else content
        if not body:
            continue
        title_of = (paragraph.label, paragraph.label_kind)
        kept = {line.id for line in body}
        dropped = [line for line in content if line.id not in kept]  # 뺀 제목 대표 줄(있으면 하나)
        result.paragraphs.append(ParagraphLines(
            paragraph_id=paragraph.id,
            lines=tuple(
                make_stored_compare_line(line, title_of=title_of if head is not None and line.id == head.id else None, names=names)
                for line in body
            ),
            title=make_stored_compare_line(dropped[0], title_of=title_of, names=names) if dropped else None,
        ))
        result.info[paragraph.id] = _Paragraph(
            id=paragraph.id, document_id=paragraph.document_id, label=paragraph.label, label_kind=paragraph.label_kind,
            level=paragraph.level, title=build_paragraph_title(head, paragraph.label) if head is not None else "", n_lines=len(body),
        )
    return result


async def find_bundle_exact_matches(
    session: AsyncSession, bundle: Bundle
) -> tuple[BatchMatches, dict[int, _Paragraph], _Side]:
    """묶음의 Batch 후보 — 판정은 match_batch_paragraphs 하나. 읽기와 보내기(다시 판정)가 이 길을 함께 쓴다. (판정, As-is 문단 정보, To-be 쪽)."""
    names = await load_icon_names(session, bundle.id)  # 견줄 글의 아이콘 이름(N6-R8) — N10과 같다
    by_source = index_rows(await session.scalars(select(Mapping).where(Mapping.bundle_id == bundle.id, is_asis_row())))

    def is_open(paragraph_id: int, document_id: int, lines: Sequence[Any]) -> bool:
        """자기 행도 물려받은 행도 없고(문단 머리 · 문서), 줄 자신의 행도 없다 — 줄 자신의 행이 있으면 보낸 문단이다(Split · Partial)."""
        if resolve_targets(SourceRef(line_id=None, paragraph_id=paragraph_id, document_id=document_id), by_source):
            return False
        return not any(by_source.get((SOURCE_LINE, line.id)) for line in lines)

    asis = await _read_side(session, bundle, ASIS_SIDE, names, is_open=is_open, drop_title=True)
    if not asis.paragraphs:
        return BatchMatches(matches={}, ambiguous=frozenset()), asis.info, _Side(paragraphs=[], info={}, steps={}, at={})
    tobe = await _read_side(session, bundle, TOBE_SIDE, names, drop_title=False)
    return match_batch_paragraphs(asis.paragraphs, tobe.paragraphs), asis.info, tobe


def _read_target_label(tobe: _Side, paragraph: _Paragraph) -> str:
    """To-be 문단의 Step No. — 문서의 앞 문단들로 format_step_no 하나가 짓는다(Excel과 같은 꼴)."""
    steps = tobe.steps[paragraph.document_id]
    at = tobe.at[paragraph.id]
    return format_step_no(replace(steps[at], title=paragraph.title), steps[:at])


def list_split_targets(split: LineSplit) -> list[int]:
    """줄 단위 후보가 갈 To-be 문단 — 줄이 처음 가는 차례(목록의 split · 보내기 대조가 함께 쓴다)."""
    return list(dict.fromkeys(target for _, target in split))


async def load_exact_matches(session: AsyncSession, bundle: Bundle) -> ExactMatchesOut:
    """Batch 탭의 목록(GET /bundles/{id}/exact-matches) — As-is 문서 → 문단 차례, 문단째 후보와 줄 단위 후보가 섞인다."""
    found, info, tobe = await find_bundle_exact_matches(session, bundle)
    items = []
    for paragraph_id, paragraph in info.items():
        whole, split = found.matches.get(paragraph_id), found.splits.get(paragraph_id)
        if whole is None and split is None:
            continue
        destinations: list[ExactSplitOut] = []
        if split is not None:
            n_lines_of: dict[int, int] = {}
            for _, target_id in split:
                n_lines_of[target_id] = n_lines_of.get(target_id, 0) + 1
            for target_id in list_split_targets(split):
                target = tobe.info[target_id]
                destinations.append(ExactSplitOut(
                    target_paragraph_id=target_id, target_document_id=target.document_id, target_label=_read_target_label(tobe, target),
                    target_title=target.title, n_lines=n_lines_of[target_id],
                ))
        first_id = whole if whole is not None else destinations[0].target_paragraph_id
        first = tobe.info[first_id]
        items.append(ExactMatchOut(
            paragraph_id=paragraph_id, label=paragraph.label, title=paragraph.title, document_id=paragraph.document_id,
            target_paragraph_id=first_id, target_document_id=first.document_id, target_label=_read_target_label(tobe, first),
            target_title=first.title, n_lines=paragraph.n_lines if split is None else len(split), split=destinations,
        ))
    return ExactMatchesOut(
        revision=bundle.revision, items=items,
        counts=ExactMatchCountsOut(candidates=len(items), ambiguous=len(found.ambiguous)),
    )


# --- 보내기 ---


async def send_exact_matches(session: AsyncSession, bundle: Bundle, body: ExactSendIn, *, actor: str) -> ExactSendOut:
    """고른 후보를 한 번의 저장으로 보낸다(POST /bundles/{id}/exact-matches/send) — 저장 길 `mappings.apply_mapping_ops` 한 번(둘째 쓰기 길을
    만들지 않는다)이라 revision + 1 · 기록 한 줄 · 되돌리기 한 번이다. 묶음을 잠근 뒤 다시 판정해 지금도 그 To-be 문단의 후보인 것만 보낸다(origin
    human — 사람이 목록을 보고 고른 것). 줄 단위 후보는 줄마다 제 To-be 문단으로 보낸다(줄 대상 행 — 문단은 Split). 보낼 것이 없으면 바뀐 것 없는 저장(revision 그대로)이고 모두 건너뜀이다."""
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, body.revision, bundle.revision)
    found, _, _ = await find_bundle_exact_matches(session, bundle)
    wanted = {item.paragraph_id: item for item in body.items}
    by_target: dict[int, list[SourceIn]] = {}  # To-be 문단 → 보낼 As-is 대상(문단째는 문단, 줄 단위는 줄)
    sent = 0
    for paragraph_id, item in wanted.items():
        split = found.splits.get(paragraph_id)
        if not item.split_target_ids and found.matches.get(paragraph_id) == item.target_paragraph_id:
            by_target.setdefault(item.target_paragraph_id, []).append(SourceIn(kind=SOURCE_PARAGRAPH, id=paragraph_id))
        elif split is not None and item.split_target_ids == list_split_targets(split) and item.target_paragraph_id == split[0][1]:
            for line_id, target_id in split:
                by_target.setdefault(target_id, []).append(SourceIn(kind=SOURCE_LINE, id=line_id))
        else:
            continue
        sent += 1
    ops = [
        SetOp(op="set", sources=sources[at:at + MAX_SOURCES], targets=[TargetIn(kind="paragraph", id=target_id)], origin="human")
        for target_id, sources in by_target.items()
        for at in range(0, len(sources), MAX_SOURCES)
    ]
    write = await apply_mapping_ops(session, bundle, body.revision, ops, actor=actor)
    return ExactSendOut(**dict(write), sent=sent if write.changed else 0, skipped=len(wanted) - (sent if write.changed else 0))
