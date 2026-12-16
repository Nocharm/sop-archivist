"""Batch 보내기(사용자 결정 2026-12-06, 넓힘 2026-12-14 · 2026-12-15) — 아직 보내지 않은 As-is 문단 가운데 보내면 "바뀌지 않음"이 되는 To-be
문단이 있는 것(Same text)과 낱말이 거의 다 든 To-be 문단이 있는 것(Similar)을 찾고(읽기), 사람이 고른 것을 한 번의 저장으로 보낸다(쓰기). 이 판정은
여기 `match_batch_paragraphs` 하나다(G15) — 화면은 서버가 보낸 목록(적중률 높은 차례)을 그린다.

2026-12-15 넓힘(사용자 결정 d1 ~ d3 · Q1 ~ Q5, 제품 명세 §2.3 "Batch 넓히기"): 조절값 셋(BatchParams) — 글자 하한(min_chars, 경계 관대 맞추기의
하한을 Batch에서만 바꾼다), 낱말 적중률(hit, 비슷함 갈래), 뜻(meaning, 비슷함 갈래를 임베딩으로 거른다). 제목 줄도 견준다(제목만 다르면 Similar ·
title_changed). Same text가 되는 곳이 둘 이상이면 애매로 빼지 않고 모든 곳을 싣는다(places — 기본 체크 해제, 보내면 모든 곳으로). 반대 뜻은
임베딩이 못 가르니 부정어 · 숫자가 다르면 check 꼬리표(batch_rules.needs_check). 아래 설명의 "딱 하나" · "애매"는 이 넓힘 앞의 것이고, 지금 애매는
갈 곳이 MAX_TARGETS를 넘는 것뿐이다.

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

import asyncio
from bisect import bisect_right
from collections import OrderedDict
from collections.abc import Callable, Collection, Sequence
from dataclasses import dataclass, field, replace
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select, true
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.batch_rules import count_needed, gather_grams, needs_check, to_percent
from app.sop.constants import ASIS_SIDE, SOURCE_LINE, SOURCE_PARAGRAPH, TOBE_SIDE
from app.sop.errors import check_revision
from app.sop.export_rows import StepParagraph, format_step_no
from app.sop.icon_dictionary import load_icon_names
from app.sop.mapping_rules import SourceRef, index_rows, resolve_targets
from app.sop.mappings import (
    MAX_SOURCES,
    MAX_TARGETS,
    MappingId,
    MappingWriteOut,
    Revision,
    SetOp,
    SourceIn,
    TargetIn,
    apply_mapping_ops,
)
from app.sop.meaning import is_meaning_on, load_paragraph_closeness
from app.sop.meaning_rules import MeaningLevel
from app.sop.membership import lock_bundle
from app.sop.models import Bundle, DocLine, DocParagraph, Document, Mapping
from app.sop.paragraphs import build_paragraph_title, is_content_line, is_object_kind, is_title_head, pick_head_line
from app.sop.recommend import pick_batch_reason_lines
from app.sop.section_rank import can_send_reason_lines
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
HIT_DEFAULT, HIT_LOW, HIT_HIGH = 80, 50, 100  # 낱말 적중률 조절(%) — 내리면 낱말이 더 빠진 문단도 Similar로 뜬다(사용자 결정 2026-12-15 d1)
MIN_CHARS_LOW, MIN_CHARS_HIGH = 5, 40  # 글자 하한 조절(글자) — 기본은 바뀌지 않음과 같은 CONTAINED_MIN_CHARS(Q1)

KIND_SAME, KIND_SIMILAR = "same", "similar"
FLAG_TITLE_CHANGED, FLAG_SHORT_LINE, FLAG_CHECK = "title_changed", "short_line", "check"
BatchKind = Literal["same", "similar"]
BatchFlag = Literal["title_changed", "short_line", "check"]
MeaningChoice = Literal["off", "wide", "normal", "narrow"]


# --- 판정 (순수) ---


@dataclass(frozen=True)
class BatchParams:
    """Batch 조절값 셋(사용자 결정 2026-12-15) — 읽기와 보내기(다시 판정)가 같은 값을 받는다."""

    hit: int = HIT_DEFAULT  # 낱말 적중률(%) — 비슷함 갈래
    min_chars: int = CONTAINED_MIN_CHARS  # 경계 관대 맞추기의 글자 하한 — Same text 갈래(Batch만, 카드 · Excel은 기본값)
    meaning: MeaningChoice = "normal"  # 비슷함 갈래의 뜻 거름 수준(off면 거르지 않는다)


DEFAULT_PARAMS = BatchParams()


@dataclass(frozen=True)
class ParagraphLines:
    """견줄 문단 하나 — As-is는 머리를 뺀 견줄 줄(list_body_lines), To-be는 바뀌지 않음이 견주는 보이는 내용 줄 전부. title은 As-is가 뺀
    제목 대표 줄(2026-12-15부터 판정에도 넣는다 — 제목만 다른 문단을 가르려고 떼어 둔다). meaning은 뜻 거름이 저장된 벡터의 해시를 찾는 재료다."""

    paragraph_id: int
    lines: tuple[CompareLine, ...]
    title: CompareLine | None = None
    meaning: tuple[tuple[int, str, int], ...] = ()  # 내용 줄마다(줄 id, 글, 저장된 번호 길이)
    is_object: bool = False  # 표 · 그림 문단 — To-be 줄로 좁혀 보내지 않는다(줄 칸과 같다)

    def read_meaning(self, line_ids: set[int] | None = None) -> list[tuple[str, int]]:
        """뜻 거름에 물을 줄 — line_ids를 주면 그 줄만(줄 단위 비슷함)."""
        return [(text, number_len) for line_id, text, number_len in self.meaning if line_ids is None or line_id in line_ids]

    @property
    def every(self) -> tuple[CompareLine, ...]:
        """제목 줄까지 견줄 줄 전부 — 제목은 대표 줄이라 맨 앞이다."""
        return ((self.title,) if self.title is not None else ()) + self.lines


LineSplit = tuple[tuple[int, tuple[int, ...]], ...]  # (As-is 줄 id, 갈 To-be 문단들) — 문단의 보이는 내용 줄 차례, 둘 이상이면 모든 곳으로(Q2)
MeaningCheck = Callable[[Sequence[tuple[str, int]], int], bool]  # (As-is 줄들(글, 번호 길이), To-be 문단) → 뜻이 고른 수준 이상으로 가까운가(잴 수 없으면 참)


@dataclass(frozen=True)
class BatchMatch:
    kind: str  # KIND_SAME | KIND_SIMILAR
    score: int  # 낱말 적중률(%) — Same text는 100
    targets: tuple[int, ...]  # 문단째면 보낼 To-be 문단 모두(places), 줄 단위면 줄이 처음 가는 차례
    split: LineSplit | None = None
    flags: frozenset[str] = frozenset()
    # 줄로 좁혀 보낼 갈 곳(사용자 결정 2026-12-15 줄 추천 Q7 A) — (To-be 문단, 맞은 To-be 줄들). 없는 갈 곳은 문단째로 간다
    line_targets: tuple[tuple[int, tuple[int, ...]], ...] = ()

    def list_line_target_ids(self) -> list[int]:
        """줄로 좁힌 To-be 줄 모두 — 갈 곳 차례(목록의 places · split 차례), 보내기 대조가 쓴다."""
        lines_of = dict(self.line_targets)
        order = self.targets if self.split is None else list_split_targets(self.split)
        return [line_id for target in order for line_id in lines_of.get(target, ())]

    @property
    def n_places(self) -> int:
        """같은 것이 가는 곳의 수 — 문단째는 갈 곳 수, 줄 단위는 한 줄이 가는 곳 수의 가장 큰 것."""
        return len(self.targets) if self.split is None else max(len(targets) for _, targets in self.split)

    @property
    def is_preselected(self) -> bool:
        """처음 체크해 둘 것(d1 가정) — Same text이고 한 곳이며 꼬리표가 없다. 나머지는 사람이 보고 고른다."""
        return self.kind == KIND_SAME and self.n_places == 1 and not self.flags


@dataclass(frozen=True)
class BatchMatches:
    found: dict[int, BatchMatch]  # As-is 문단 id → 후보(As-is 문서 차례 → 문단 차례)
    ambiguous: frozenset[int]  # 갈 곳이 너무 많아(MAX_TARGETS 넘음) 싣지 않은 As-is 문단


class _TobeSearch:
    """To-be 문단들의 견줄 줄을 한 번 짜 둔 것 — 후보 문단 좁히기(find_paragraphs · find_similar)와 문단마다의 TobeIndex(판정 재료, As-is 문단마다
    다시 짜지 않는다). 좁히기는 판정보다 넓기만 하면 된다 — 맞는지는 judge_unchanged가 정한다."""

    def __init__(self, tobe: Sequence[ParagraphLines], min_chars: int) -> None:
        self.min_chars = min_chars
        self.indexes: dict[int, TobeIndex] = {}
        self.lines: dict[int, tuple[CompareLine, ...]] = {}
        self._order: dict[int, int] = {}
        self._by_key: dict[str, list[int]] = {}
        self._found: dict[str, list[int]] = {}  # 줄 글 → find_paragraphs(문단째 · 줄 단위가 같은 줄을 다시 찾지 않게)
        self._homes: dict[str, tuple[int, ...]] = {}  # 줄 글 → find_homes
        self._grams: dict[int, frozenset[str]] | None = None  # To-be 문단 → 낱말 조각(비슷함 갈래를 처음 볼 때 짠다)
        self._postings: dict[str, list[int]] = {}
        self.objects: set[int] = set()
        for paragraph in tobe:
            if not paragraph.lines:
                continue
            if paragraph.is_object:
                self.objects.add(paragraph.paragraph_id)
            self._order[paragraph.paragraph_id] = len(self._order)
            self.lines[paragraph.paragraph_id] = paragraph.lines
            self.indexes[paragraph.paragraph_id] = TobeIndex(paragraph.lines)
            for key in dict.fromkeys(line.key for line in paragraph.lines if line.key):
                self._by_key.setdefault(key, []).append(paragraph.paragraph_id)
        # 문단의 이은 글(TobeIndex.get_joined — 경계 관대 맞추기가 찾는 글, 판정은 언어를 보지 않아 모든 줄)을 다시 이은 것
        self._text, self._starts, self._ids = self._join()

    def _join(self) -> tuple[str, list[int], list[int]]:
        pieces: list[str] = []
        starts: list[int] = []
        ids: list[int] = []
        cursor = 0
        for paragraph_id, index in self.indexes.items():
            text = index.get_joined(NEUTRAL)[0]
            if not text:
                continue
            starts.append(cursor)
            ids.append(paragraph_id)
            pieces.append(text)
            cursor += len(text) + 1
        return "\n".join(pieces), starts, ids  # 정규화 글에는 줄바꿈이 없다(fold_blanks) — 문단 사이를 넘는 자리는 판정이 버린다

    def count_exact(self, line: CompareLine) -> int:
        return len(self._by_key.get(line.key, ()))

    def judge(self, lines: Sequence[CompareLine], target: int, *, min_chars: int | None = None) -> bool:
        return judge_unchanged(lines, self.indexes[target], min_chars=self.min_chars if min_chars is None else min_chars).state == STATE_SAME

    def find_paragraphs(self, line: CompareLine) -> list[int]:
        """그 As-is 줄을 맺을 수 있는 To-be 문단 — 짧은 줄은 같은 글 줄이 있는 문단만, 경계 관대 맞추기를 쓰는 긴 줄(글자 하한 이상)은
        이은 글에 그 글이 든 문단(같은 글 줄도 이은 글에 든다)."""
        if len(line.key) < self.min_chars:
            return list(self._by_key.get(line.key, ()))
        cached = self._found.get(line.key)
        if cached is not None:
            return cached
        found: dict[int, None] = {}
        start = self._text.find(line.key)
        while start >= 0:
            found[self._ids[bisect_right(self._starts, start) - 1]] = None
            start = self._text.find(line.key, start + 1)
        result = self._found[line.key] = list(found)
        return result

    def find_same(self, lines: Sequence[CompareLine]) -> list[int]:
        """그 줄들을 보내면 바뀌지 않음이 되는 To-be 문단(To-be 차례) — same인 문단은 약하지 않은 줄을 모두 품으니, 그 가운데 한 줄(같은 글 줄이
        가장 적은 짧은 줄, 없으면 첫 줄)을 맺을 수 있는 문단만 견준다(문단마다 To-be 전부를 훑지 않는다)."""
        strong = [line for line in lines if not is_weak_line(line)]
        if not strong:
            return []
        short = [line for line in strong if len(line.key) < self.min_chars]
        probe = min(short, key=self.count_exact) if short else strong[0]
        return [target for target in self.find_paragraphs(probe) if self.judge(lines, target)]

    def find_homes(self, line: CompareLine) -> tuple[int, ...]:
        """그 줄 하나를 보내면 바뀌지 않음(judge_unchanged가 same)이 되는 To-be 문단 — 줄 단위 나누기의 제자리. 보낸 뒤 줄 행이 받는 판정과
        같다(줄 하나만 견준다)."""
        found = self._homes.get(line.key)
        if found is None:
            found = self._homes[line.key] = tuple(target for target in self.find_paragraphs(line) if self.judge((line,), target))
        return found

    def pick_line_targets(self, group: Sequence[CompareLine], target: int) -> tuple[int, ...]:
        """그 As-is 줄들을 To-be 문단 안 맞은 줄로만 보낼 때의 줄(사용자 결정 2026-12-15 줄 추천 Q7 A) — 긴 글 문단에서 맞은 줄이 적을 때만.
        맞은 줄은 바뀌지 않음 판정이 맺은 줄(같은 글 짝 · 경계 관대 맞추기가 걸친 줄)이고, 긴 문단 판정은 줄 칸과 같은
        section_rank.can_send_reason_lines(본문 = 대표 줄인 첫 내용 줄을 뺀 수). 대표 줄과 맺었거나 표 · 그림 문단이면 문단째(빈 튜플).
        좁힌 줄만으로 다시 판정해 바뀌지 않음이 아니면(이음매가 빠진 경계 관대 맞추기) 문단째다 — 보낸 행이 Same text 그대로여야 한다."""
        if target in self.objects:
            return ()
        lines = self.lines[target]
        judgement = judge_unchanged(group, self.indexes[target], min_chars=self.min_chars)
        if judgement.state != STATE_SAME:
            return ()
        positions = sorted({at for at in judgement.partners if at is not None} | {at for covered in judgement.covers for at in covered})
        if not positions or positions[0] == 0 or not can_send_reason_lines(len(lines) - 1, len(positions)):
            return ()
        chosen = [lines[at] for at in positions]
        if any(line.id is None for line in chosen) or judge_unchanged(group, chosen, min_chars=self.min_chars).state != STATE_SAME:
            return ()
        return tuple(line.id for line in chosen if line.id is not None)

    def _build_grams(self) -> dict[int, frozenset[str]]:
        grams: dict[int, frozenset[str]] = {}
        for paragraph_id, lines in self.lines.items():
            grams[paragraph_id] = gather_grams(lines)
            for gram in grams[paragraph_id]:
                self._postings.setdefault(gram, []).append(paragraph_id)
        return grams

    def read_grams(self, target: int) -> frozenset[str]:
        if self._grams is None:
            self._grams = self._build_grams()
        return self._grams[target]

    def read_score(self, grams: frozenset[str], target: int) -> int:
        return to_percent(len(grams & self.read_grams(target)), len(grams))

    def find_similar(self, grams: frozenset[str], hit: int) -> tuple[int, tuple[int, ...]] | None:
        """As-is 낱말 조각(grams)이 가장 많이 든 To-be 문단들(같은 수면 모두, To-be 차례)과 적중률 — hit(%)에 못 미치면 None. hit을 넘는 문단은
        조각을 need개 넘게 품으니 가장 드문 조각 (n − need + 1)개 가운데 하나는 꼭 품는다(비둘기집) — 그 조각이 든 문단만 센다."""
        if self._grams is None:
            self._grams = self._build_grams()
        need = count_needed(len(grams), hit)
        if need <= 0:
            return None
        rare = sorted(grams, key=lambda gram: len(self._postings.get(gram, ())))[: len(grams) - need + 1]
        candidates = sorted({target for gram in rare for target in self._postings.get(gram, ())}, key=self._order.__getitem__)
        best, places = need - 1, []
        for target in candidates:
            shared = len(grams & self._grams[target])
            if shared > best:
                best, places = shared, [target]
            elif shared == best and places:  # 시작값(need − 1)과 같은 것은 기준 미만 — 드문 조각에 걸렸는지에 따라 떴다 안 떴다 한다
                places.append(target)
        return (to_percent(best, len(grams)), tuple(places)) if places else None


_AMBIGUOUS = "ambiguous"


def _split_paragraph(paragraph: ParagraphLines, search: _TobeSearch) -> LineSplit | str | None:
    """줄 단위 나누기(2단계) — 약하지 않은 줄마다 제자리(find_homes)가 있고 갈 곳이 둘 이상이면 줄마다 갈 곳. 제자리가 둘 이상인 줄은 모든
    제자리로 간다(Q2 — 전에는 애매), 그 수가 MAX_TARGETS를 넘으면 _AMBIGUOUS. 제자리가 없는 줄이 있거나 갈 곳이 한 곳뿐이면 None(한 곳이면 문단째
    판정이 이미 아니라고 했다)."""
    content = paragraph.every
    strong = [at for at, line in enumerate(content) if line is not paragraph.title and not is_weak_line(line)]
    # 같은 글 줄이 적은 짧은 줄부터 — 제자리 없는 줄을 일찍 만나면 긴 줄의 글 찾기를 건너뛴다(최악 묶음에서 겹치는 글이 거의 없다)
    strong.sort(key=lambda at: (len(content[at].key) >= search.min_chars, search.count_exact(content[at])))
    places: dict[int, tuple[int, ...]] = {}
    for at in strong:
        homes = search.find_homes(content[at])
        if not homes:
            return None
        if len(homes) > MAX_TARGETS:
            return _AMBIGUOUS
        places[at] = homes
    chosen = list(dict.fromkeys(target for at in sorted(places) for target in places[at]))
    if not 2 <= len(chosen) <= MAX_SPLIT_TARGETS:
        return None
    # 한 곳으로 모인 줄끼리도 바뀌지 않음이어야 한다 — 같은 줄 둘이 To-be 줄 하나로 줄었으면 줄마다는 맞아도 Excel 행(모인 줄)은 바뀜이다
    for target in chosen:
        group = tuple(content[at] for at in sorted(places) if target in places[at])
        if len(group) > 1 and not search.judge(group, target):
            return None
    for at, line in enumerate(content):
        if at in places or is_weak_line(line):
            continue
        fits = [target for target in chosen if search.judge((line,), target)]
        if len(fits) == 1:
            places[at] = (fits[0],)
    return _build_split(content, places)


def _build_split(content: Sequence[CompareLine], places: dict[int, tuple[int, ...]]) -> LineSplit:
    """줄마다 갈 곳 — 자리를 정하지 못한 줄(약한 줄 · 제목 줄)은 앞 줄을 따르고, 맨 앞이면 자리를 가진 첫 줄을 따른다(문단의 보이는 내용 줄이
    모두 가야 Partial이 되지 않는다)."""
    first = places[min(places)]
    previous: tuple[int, ...] | None = None
    split: list[tuple[int, tuple[int, ...]]] = []
    for at, line in enumerate(content):
        targets = places.get(at, previous if previous is not None else first)
        previous = targets
        split.append((line.id or 0, targets))
    return tuple(split)


def _split_similar(
    paragraph: ParagraphLines, search: _TobeSearch, params: BatchParams, is_close: MeaningCheck | None,
) -> tuple[int, LineSplit] | str | None:
    """줄 단위 비슷함 — 약하지 않은 줄(제목 줄 빼고)마다 낱말 조각이 params.hit% 이상 든 To-be 문단 가운데 가장 많이 든 곳(같으면 모두, 뜻 거름을
    거친 것)이 있고 갈 곳이 둘 이상이면 (적중률, 줄마다 갈 곳). 갈래가 갈라진 문단(SOP 조항 → WI 단계 + A · B)이 한 글자만 달라도 뜨게 한다."""
    content = paragraph.every
    strong = [at for at, line in enumerate(content) if line is not paragraph.title and not is_weak_line(line)]
    places: dict[int, tuple[int, ...]] = {}
    shared = total = 0
    for at in strong:
        line = content[at]
        grams = gather_grams((line,))
        if not grams:
            continue
        found = search.find_similar(grams, params.hit)
        if found is None:
            return None
        homes = found[1]
        if is_close is not None:
            queries = paragraph.read_meaning({line.id} if line.id is not None else set())
            homes = tuple(target for target in homes if is_close(queries, target))
        if not homes:
            return None
        if len(homes) > MAX_TARGETS:
            return _AMBIGUOUS
        places[at] = homes
        total += len(grams)
        shared += len(grams & search.read_grams(homes[0]))
    chosen = list(dict.fromkeys(target for at in sorted(places) for target in places[at]))
    if not 2 <= len(chosen) <= MAX_SPLIT_TARGETS:
        return None
    return to_percent(shared, total), _build_split(content, places)


def _narrow_to_lines(paragraph: ParagraphLines, match: BatchMatch, search: _TobeSearch) -> BatchMatch:
    """Same text 후보의 갈 곳 가운데 긴 문단은 맞은 줄로 좁힌다(Q7 A — Similar는 문단 그대로, Q8 A). 문단째 후보는 문단의 견줄 줄 전부,
    줄 단위 후보는 그 갈 곳으로 가는 As-is 줄들로 견준다. 좁힌 뒤 op 하나의 대상이 MAX_TARGETS를 넘으면 좁히지 않는다."""
    if match.kind != KIND_SAME:
        return match
    every = paragraph.every
    groups: dict[int, list[CompareLine]] = {}
    if match.split is None:
        groups = {target: list(every) for target in match.targets}
    else:
        by_id = {line.id: line for line in every}
        for line_id, targets in match.split:
            for target in targets:
                if line_id in by_id:
                    groups.setdefault(target, []).append(by_id[line_id])
    narrowed = {target: ids for target, group in groups.items() if (ids := search.pick_line_targets(group, target))}
    if not narrowed:
        return match
    sets = [match.targets] if match.split is None else [targets for _, targets in match.split]
    if any(sum(len(narrowed.get(target, (target,))) for target in targets) > MAX_TARGETS for targets in sets):
        return match
    order = match.targets if match.split is None else tuple(list_split_targets(match.split))
    return replace(match, line_targets=tuple((target, narrowed[target]) for target in order if target in narrowed))


def _is_short_only(paragraph: ParagraphLines, search: _TobeSearch, lines: Sequence[CompareLine], targets: Sequence[int]) -> bool:
    """글자 하한을 기본보다 낮춰서야 맞은 것인가(short line 꼬리표, Q1) — 기본 하한으로는 바뀌지 않음이 아닌 갈 곳이 있다."""
    if search.min_chars >= CONTAINED_MIN_CHARS:
        return False
    return any(not search.judge(lines, target, min_chars=CONTAINED_MIN_CHARS) for target in targets)


def _check_lines(search: _TobeSearch, targets: Sequence[int]) -> tuple[CompareLine, ...]:
    return tuple(line for target in targets for line in search.lines[target])


def _match_paragraph(
    paragraph: ParagraphLines, search: _TobeSearch, params: BatchParams, is_close: MeaningCheck | None,
) -> BatchMatch | str | None:
    every = paragraph.every
    strong = [line for line in every if not is_weak_line(line)]
    if not strong:
        return None
    grams = gather_grams(strong)
    same = search.find_same(every)
    if same:
        if len(same) > MAX_TARGETS:
            return _AMBIGUOUS
        flags = {FLAG_SHORT_LINE} if _is_short_only(paragraph, search, every, same) else set()
        if needs_check(strong, _check_lines(search, same)):
            flags.add(FLAG_CHECK)
        return BatchMatch(kind=KIND_SAME, score=100, targets=tuple(same), flags=frozenset(flags))
    if paragraph.title is not None:
        # 제목만 다르다(d3) — 본문은 Same text라 낱말 적중률 · 뜻으로 거르지 않는다. 보내면 Changed라 사람이 Change summary로 제목을 적는다
        body = search.find_same(paragraph.lines)
        if body:
            if len(body) > MAX_TARGETS:
                return _AMBIGUOUS
            flags = {FLAG_TITLE_CHANGED}
            if _is_short_only(paragraph, search, paragraph.lines, body):
                flags.add(FLAG_SHORT_LINE)
            if needs_check(strong, _check_lines(search, body)):
                flags.add(FLAG_CHECK)
            return BatchMatch(kind=KIND_SIMILAR, score=search.read_score(grams, body[0]), targets=tuple(body), flags=frozenset(flags))
    split = _split_paragraph(paragraph, search)
    if split == _AMBIGUOUS:
        return _AMBIGUOUS
    if isinstance(split, tuple):
        targets = tuple(dict.fromkeys(target for _, line_targets in split for target in line_targets))
        flags = set()
        by_id = {line.id: line for line in every}
        if search.min_chars < CONTAINED_MIN_CHARS and any(
            not search.judge((by_id[line_id],), target, min_chars=CONTAINED_MIN_CHARS)
            for line_id, line_targets in split if line_id in by_id and not is_weak_line(by_id[line_id]) and by_id[line_id] is not paragraph.title
            for target in line_targets
        ):
            flags.add(FLAG_SHORT_LINE)
        if needs_check(strong, _check_lines(search, targets)):
            flags.add(FLAG_CHECK)
        return BatchMatch(kind=KIND_SAME, score=100, targets=targets, split=split, flags=frozenset(flags))
    if not grams:
        return None
    whole = _find_whole_similar(paragraph, grams, search, params, is_close)
    by_line = _split_similar(paragraph, search, params, is_close)
    if isinstance(by_line, tuple) and (not isinstance(whole, tuple) or by_line[0] > whole[0]):
        score, line_split = by_line
        targets = tuple(dict.fromkeys(target for _, line_targets in line_split for target in line_targets))
        flags = {FLAG_CHECK} if needs_check(strong, _check_lines(search, targets)) else set()
        return BatchMatch(kind=KIND_SIMILAR, score=score, targets=targets, split=line_split, flags=frozenset(flags))
    if not isinstance(whole, tuple):
        return whole if whole == _AMBIGUOUS else by_line if by_line == _AMBIGUOUS else None
    score, places = whole
    flags = {FLAG_CHECK} if needs_check(strong, _check_lines(search, places)) else set()
    return BatchMatch(kind=KIND_SIMILAR, score=score, targets=places, flags=frozenset(flags))


def _find_whole_similar(
    paragraph: ParagraphLines, grams: frozenset[str], search: _TobeSearch, params: BatchParams, is_close: MeaningCheck | None,
) -> tuple[int, tuple[int, ...]] | str | None:
    """문단째 비슷함 — As-is 낱말 조각이 params.hit% 이상 든 To-be 문단 가운데 가장 많이 든 곳(같으면 모두), 뜻이 먼 곳은 뺀다."""
    similar = search.find_similar(grams, params.hit)
    if similar is None:
        return None
    score, places = similar
    if is_close is not None:
        queries = paragraph.read_meaning()
        places = tuple(target for target in places if is_close(queries, target))
    if not places:
        return None
    return _AMBIGUOUS if len(places) > MAX_TARGETS else (score, places)


def match_batch_paragraphs(
    asis: Sequence[ParagraphLines], tobe: Sequence[ParagraphLines], params: BatchParams = DEFAULT_PARAMS,
    is_close: MeaningCheck | None = None,
) -> BatchMatches:
    """As-is 문단마다 Batch 후보 — 이 판정은 이 함수 하나다(G15). 갈래는 차례대로 본다:
    1. Same text — 제목 줄까지 보내면 바뀌지 않음(judge_unchanged가 same, 글자 하한은 params.min_chars)이 되는 To-be 문단. 여럿이면 모두(places).
    2. 제목만 다름 — 제목을 뺀 줄은 Same text(Similar · title_changed).
    3. 줄 단위 — 줄마다 제자리가 있고 갈 곳이 둘 이상(_split_paragraph, Same text).
    4. 비슷함 — As-is 낱말 조각이 params.hit% 이상 든 To-be 문단 가운데 가장 많이 든 것(같으면 모두), 줄마다 그런 곳이 있고 갈 곳이 둘 이상이면
       줄 단위로(적중률이 더 높은 쪽). is_close가 있으면 뜻이 먼 곳을 뺀다.
    Same text(1 · 3)는 갈 곳이 긴 문단이면 맞은 To-be 줄로 좁힌다(_narrow_to_lines, 사용자 결정 2026-12-15 줄 추천 Q7 A).
    약한 줄뿐인 문단은 후보가 아니고, 갈 곳이 MAX_TARGETS를 넘으면 애매로 수만 센다."""
    search = _TobeSearch(tobe, params.min_chars)
    found: dict[int, BatchMatch] = {}
    ambiguous: set[int] = set()
    for paragraph in asis:
        result = _match_paragraph(paragraph, search, params, is_close)
        if result == _AMBIGUOUS:
            ambiguous.add(paragraph.paragraph_id)
        elif isinstance(result, BatchMatch):
            found[paragraph.paragraph_id] = _narrow_to_lines(paragraph, result, search)
    return BatchMatches(found=found, ambiguous=frozenset(ambiguous))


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
    # 줄로 좁혀 보낼 To-be 줄(Same text의 긴 문단, 사용자 결정 2026-12-15 줄 추천 Q7 A, 문서 차례) — 비면 문단째로 간다
    line_ids: list[int] = Field(default_factory=list)
    # 근거 줄(Similar, Q8 A — 추천 카드와 같은 pick_reason_lines, 보여 주기만 하고 보내는 곳은 문단 그대로)
    reason_line_ids: list[int] = Field(default_factory=list)


class ExactMatchOut(BaseModel):
    paragraph_id: int  # As-is 문단
    kind: BatchKind  # same — 보내면 바뀌지 않음(Same text), similar — 제목만 다르거나 낱말이 hit% 이상 든 곳
    score: int  # 낱말 적중률(%, Same text는 100) — 목록 차례(높은 것부터)와 화면의 숫자
    flags: list[BatchFlag]  # title_changed · short_line(글자 하한을 기본보다 낮춰 맞음) · check(부정어 · 숫자가 다름)
    n_places: int  # 같은 것이 가는 곳의 수(줄 단위는 한 줄이 가는 곳 수의 가장 큰 것) — 둘 이상이면 모든 곳으로
    is_preselected: bool  # 처음 체크해 둘 것 — 한 곳인 Same text이고 꼬리표가 없다(서버가 정한다)
    # 문단째로 보낼 곳 모두(Q2 — 둘 이상이면 모든 곳으로, 맨 앞이 target_*). 줄 단위면 빈 목록(split을 본다)
    places: list[ExactSplitOut] = Field(default_factory=list)
    label: str  # As-is 문단 번호 글(빈 글은 번호 없는 문단)
    title: str  # 대표 줄 글에서 번호를 뺀 것
    document_id: int  # As-is 문서
    target_paragraph_id: int  # 보내면 바뀌지 않음이 되는 To-be 문단 하나
    target_document_id: int
    target_label: str  # To-be Step No.(export_rows.format_step_no — Excel과 같은 꼴)
    target_title: str
    n_lines: int  # 견준 As-is 줄 수(제목 줄 포함) — 줄 단위면 보낼 줄 수(split의 n_lines 합)
    # 줄 단위로 나눠 보낼 곳(2단계) — 줄이 처음 가는 차례, 맨 앞이 target_*. 문단째로 보내면 빈 목록
    split: list[ExactSplitOut] = Field(default_factory=list)


class ExactMatchCountsOut(BaseModel):
    candidates: int
    ambiguous: int  # 갈 곳이 MAX_TARGETS를 넘어 목록에 싣지 않은 As-is 문단


class ExactMatchesOut(BaseModel):
    revision: int
    items: list[ExactMatchOut]  # 적중률 높은 차례(같으면 Same text 먼저 → As-is 문서 차례 → 문단 차례, d1)
    counts: ExactMatchCountsOut
    meaning: Literal["on", "off"]  # off — 임베딩을 쓸 수 없어 뜻으로 거르지 못한다(설정이 없거나 벡터가 없다). 화면은 뜻 조절을 흐리게 둔다


class _StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ExactSendItemIn(_StrictModel):
    paragraph_id: MappingId
    target_paragraph_id: MappingId
    # 줄 단위 후보면 목록의 split 차례 그대로의 To-be 문단들(맨 앞이 target_paragraph_id) — 다시 판정한 갈 곳과 다르면 건너뛴다. 문단째면 빈 목록
    split_target_ids: Annotated[list[MappingId], Field(max_length=MAX_SPLIT_TARGETS)] = []
    # 문단째 후보의 갈 곳 모두(places 차례, 맨 앞이 target_paragraph_id) — 비면 target_paragraph_id 하나
    place_ids: Annotated[list[MappingId], Field(max_length=MAX_TARGETS)] = []
    # 줄로 좁힌 To-be 줄 모두(목록 갈 곳 차례의 line_ids를 이은 것) — 다시 판정한 줄과 다르면 건너뛴다. 문단째로만 가면 빈 목록
    line_target_ids: Annotated[list[MappingId], Field(max_length=MAX_SPLIT_TARGETS)] = []


class ExactSendIn(_StrictModel):
    revision: Revision
    items: Annotated[list[ExactSendItemIn], Field(min_length=1, max_length=MAX_SOURCES)]
    # 목록을 받을 때의 조절값 — 보내는 순간 같은 값으로 다시 판정한다
    hit: Annotated[int, Field(ge=HIT_LOW, le=HIT_HIGH)] = HIT_DEFAULT
    min_chars: Annotated[int, Field(ge=MIN_CHARS_LOW, le=MIN_CHARS_HIGH)] = CONTAINED_MIN_CHARS
    meaning: MeaningChoice = "normal"

    @property
    def params(self) -> BatchParams:
        return BatchParams(hit=self.hit, min_chars=self.min_chars, meaning=self.meaning)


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
    n_lines: int  # 견준 줄 수(제목 줄 포함)


@dataclass(frozen=True)
class _Side:
    """한 쪽의 읽은 문서 문단들 — paragraphs는 견줄 줄이 있는 문단(문서 차례 → 문단 차례), steps는 문서마다 문단 차례의 Step No. 재료."""

    paragraphs: list[ParagraphLines]
    info: dict[int, _Paragraph]
    steps: dict[int, list[StepParagraph]]
    at: dict[int, int]


async def _read_side(
    session: AsyncSession, bundle: Bundle, side: str, names: dict[str, str], *, is_open: Any = None, drop_title: bool,
    only: Collection[int] | None = None,
) -> _Side:
    """한 쪽의 견줄 문단 — 보이는 내용 줄을 문서 차례 → 문단 차례로. drop_title이면(As-is) 제목인 대표 줄을 뺀다(list_body_lines, 1차 I), 아니면
    (To-be) 바뀌지 않음이 견주는 줄 그대로다. is_open(문단 id, 문서 id, 줄들)이 거짓인 문단은 뺀다(As-is가 미배정만 거르려고). 두 쪽이 이 한 함수를
    쓴다 — 줄의 견줄 꼴이 갈리지 않게. only면 그 문단들만 읽는다(추천의 As-is 100개까지 — Step No.는 쓰지 않는다)."""
    is_wanted = DocParagraph.id.in_(list(only)) if only is not None else true()
    paragraphs = (await session.execute(
        select(
            DocParagraph.id, DocParagraph.document_id, DocParagraph.label, DocParagraph.label_kind, DocParagraph.level, DocParagraph.name,
        )
        .join(Document, Document.id == DocParagraph.document_id)
        .where(Document.bundle_id == bundle.id, Document.side == side, Document.status == READY_STATUS, is_wanted)
        .order_by(DocParagraph.document_id, DocParagraph.order_index, DocParagraph.id)
    )).all()
    lines_of: dict[int, list[Any]] = {}
    for line in await session.execute(
        select(
            DocLine.id, DocLine.paragraph_id, DocLine.kind, DocLine.lang, DocLine.text, DocLine.hidden, DocLine.number_hidden_len,
            DocLine.icon_tokens,
        )
        .join(Document, Document.id == DocLine.document_id)
        .where(
            Document.bundle_id == bundle.id, Document.side == side, Document.status == READY_STATUS, DocLine.hidden.is_(False),
            DocLine.paragraph_id.in_(list(only)) if only is not None else true(),
        )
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
            meaning=tuple((line.id, line.text, line.number_hidden_len) for line in content),
            is_object=in_object,
        ))
        result.info[paragraph.id] = _Paragraph(
            id=paragraph.id, document_id=paragraph.document_id, label=paragraph.label, label_kind=paragraph.label_kind,
            level=paragraph.level, title=build_paragraph_title(head, paragraph.label) if head is not None else "", n_lines=len(content),
        )
    return result


# --- 추천에 주는 Batch 판정 (사용자 요청 2026-12-16) ---


@dataclass(frozen=True)
class BatchHint:
    """추천 대상 하나에 Batch가 찾은 곳 — 추천(recommend)이 후보 맨 앞에 세우고 AI에도 알린다."""

    kind: str  # KIND_SAME | KIND_SIMILAR
    targets: tuple[int, ...]  # 갈 To-be 문단 — 가는 As-is 줄이 많은 차례
    is_sure: bool  # Batch가 처음 체크해 두는 것(is_preselected)이고 갈 곳이 하나 — AI 순위와 상관없이 1번이다
    asis_lines: dict[int, tuple[int, ...]]  # To-be 문단 → 그리로 가는 As-is 줄(제목 줄 뺌) — 근거 줄의 질문 글
    tobe_lines: dict[int, tuple[int, ...]]  # To-be 문단 → 글이 같아 줄로 좁힌 To-be 줄(_narrow_to_lines)


HINT_PARAMS = BatchParams(meaning="off")  # 기본 조절값, 뜻 거름 없이 — 벡터가 새로 생겼다고 AI 입력(해시)이 바뀌지 않게
HINT_CACHE_SIZE = 2  # To-be 글 찾기 재료를 남기는 묶음 수 — 늘리면 묶음 사이를 오갈 때 빠르고 메모리를 더 쓴다
_HINT_SEARCHES: OrderedDict[int, tuple[object, _TobeSearch]] = OrderedDict()


def clear_hint_cache() -> None:
    """남긴 To-be 글 찾기 재료를 버린다 — 추천 색인과 함께(recommend.clear_index_cache)."""
    _HINT_SEARCHES.clear()


def _build_hint(paragraph: ParagraphLines, search: _TobeSearch) -> BatchHint | None:
    result = _match_paragraph(paragraph, search, HINT_PARAMS, None)
    if not isinstance(result, BatchMatch):
        return None
    match = _narrow_to_lines(paragraph, result, search)
    going = _group_going_lines(paragraph, match)
    targets = tuple(sorted(match.targets, key=lambda target: -len(going.get(target, ()))))  # 안정 정렬 — 같으면 원래 차례
    return BatchHint(
        kind=match.kind, targets=targets, is_sure=match.is_preselected and len(targets) == 1, asis_lines=going, tobe_lines=dict(match.line_targets),
    )


async def find_batch_hints(
    session: AsyncSession, bundle: Bundle, asks: Sequence[tuple[int, tuple[int, ...] | None]], tobe_hash: str,
) -> list[BatchHint | None]:
    """(As-is 문단, 고른 줄 — 문단 전체면 None)마다 Batch가 찾은 곳 — 판정은 Batch 목록과 같은 _match_paragraph 하나(G15). 이미 보낸 문단도 본다.
    tobe_hash는 To-be 쪽의 해시(recommend._read_side_hash) — 같으면 글 찾기 재료를 다시 짜지 않는다."""
    if not asks:
        return []
    names = await load_icon_names(session, bundle.id)
    key = (tobe_hash, tuple(sorted(names.items())))
    cached = _HINT_SEARCHES.get(bundle.id)
    if cached is not None and cached[0] == key:
        search = cached[1]
    else:
        tobe = await _read_side(session, bundle, TOBE_SIDE, names, drop_title=False)
        search = await asyncio.to_thread(_TobeSearch, tobe.paragraphs, HINT_PARAMS.min_chars)
        _HINT_SEARCHES[bundle.id] = (key, search)
    _HINT_SEARCHES.move_to_end(bundle.id)
    while len(_HINT_SEARCHES) > HINT_CACHE_SIZE:
        _HINT_SEARCHES.popitem(last=False)
    asis = await _read_side(session, bundle, ASIS_SIDE, names, drop_title=True, only={paragraph_id for paragraph_id, _ in asks})
    by_id = {paragraph.paragraph_id: paragraph for paragraph in asis.paragraphs}

    def compute() -> list[BatchHint | None]:
        out: list[BatchHint | None] = []
        for paragraph_id, line_ids in asks:
            paragraph = by_id.get(paragraph_id)
            if paragraph is not None and line_ids is not None:
                paragraph = replace(paragraph, lines=tuple(line for line in paragraph.every if line.id in line_ids), title=None)
            out.append(_build_hint(paragraph, search) if paragraph is not None else None)
        return out

    return await asyncio.to_thread(compute)


@dataclass(frozen=True)
class BundleMatches:
    found: BatchMatches
    info: dict[int, _Paragraph]  # As-is 문단 정보
    tobe: _Side
    is_meaning_on: bool  # 뜻으로 거를 수 있나 — 고른 수준이 off면 설정만 본다(벡터를 읽지 않는다)
    asis: dict[int, ParagraphLines] = field(default_factory=dict)  # 견준 As-is 문단 — Similar 근거 줄의 질문 줄


async def find_bundle_exact_matches(session: AsyncSession, bundle: Bundle, params: BatchParams = DEFAULT_PARAMS) -> BundleMatches:
    """묶음의 Batch 후보 — 판정은 match_batch_paragraphs 하나. 읽기와 보내기(다시 판정)가 이 길을 함께 쓴다. 뜻 거름은 저장된 벡터만 쓴다
    (임베딩 서버를 부르지 않는다 — 벡터 만들기는 뜻으로 찾기가 한다)."""
    names = await load_icon_names(session, bundle.id)  # 견줄 글의 아이콘 이름(N6-R8) — N10과 같다
    by_source = index_rows(await session.scalars(select(Mapping).where(Mapping.bundle_id == bundle.id, is_asis_row())))

    def is_open(paragraph_id: int, document_id: int, lines: Sequence[Any]) -> bool:
        """자기 행도 물려받은 행도 없고(문단 머리 · 문서), 줄 자신의 행도 없다 — 줄 자신의 행이 있으면 보낸 문단이다(Split · Partial)."""
        if resolve_targets(SourceRef(line_id=None, paragraph_id=paragraph_id, document_id=document_id), by_source):
            return False
        return not any(by_source.get((SOURCE_LINE, line.id)) for line in lines)

    asis = await _read_side(session, bundle, ASIS_SIDE, names, is_open=is_open, drop_title=True)
    empty = _Side(paragraphs=[], info={}, steps={}, at={})
    if not asis.paragraphs:
        return BundleMatches(BatchMatches(found={}, ambiguous=frozenset()), asis.info, empty, is_meaning_on=False)
    tobe = await _read_side(session, bundle, TOBE_SIDE, names, drop_title=False)
    is_close: MeaningCheck | None = None
    can_filter = params.meaning == "off" and is_meaning_on()
    if params.meaning != "off":
        closeness = await load_paragraph_closeness(
            session, bundle.id, [(paragraph.paragraph_id, text, number_len) for paragraph in tobe.paragraphs for _, text, number_len in paragraph.meaning],
        )
        if closeness is not None:
            level: MeaningLevel = params.meaning

            def is_close(queries: Sequence[tuple[str, int]], target: int) -> bool:
                return closeness.is_close(queries, target, level)

    found = match_batch_paragraphs(asis.paragraphs, tobe.paragraphs, params, is_close)
    return BundleMatches(
        found, asis.info, tobe, is_meaning_on=can_filter or is_close is not None, asis={paragraph.paragraph_id: paragraph for paragraph in asis.paragraphs},
    )


def _group_going_lines(paragraph: ParagraphLines, match: BatchMatch) -> dict[int, tuple[int, ...]]:
    """갈 곳마다 그리로 가는 As-is 줄(제목 줄 뺌) — 문단째면 견준 본문 줄 모두, 줄 단위면 그 갈 곳의 줄."""
    if match.split is None:
        body = tuple(line.id for line in paragraph.lines if line.id is not None)
        return dict.fromkeys(match.targets, body)
    title_id = paragraph.title.id if paragraph.title is not None else None
    going: dict[int, list[int]] = {}
    for line_id, targets in match.split:
        for target in targets:
            if line_id != title_id:
                going.setdefault(target, []).append(line_id)
    return {target: tuple(line_ids) for target, line_ids in going.items()}


async def _load_similar_reasons(session: AsyncSession, bundle: Bundle, bundle_found: BundleMatches) -> dict[tuple[int, int], tuple[int, ...]]:
    """Similar 후보의 갈 곳마다 근거 줄(Q8 A) — (As-is 문단, To-be 문단) → 줄 id들. 질문 줄은 문단째면 견준 본문 줄(제목 줄 뺌), 줄 단위면 그 갈 곳으로
    가는 줄. 근거 줄 판정은 추천 카드와 같은 recommend.pick_batch_reason_lines 하나다."""
    asks: list[tuple[int, tuple[int, ...], int]] = []
    for paragraph_id, match in bundle_found.found.found.items():
        paragraph = bundle_found.asis.get(paragraph_id)
        if match.kind != KIND_SIMILAR or paragraph is None:
            continue
        asks.extend((paragraph_id, line_ids, target) for target, line_ids in _group_going_lines(paragraph, match).items())
    found = await pick_batch_reason_lines(session, bundle.id, asks)
    return {(paragraph_id, target): line_ids for (paragraph_id, _, target), line_ids in zip(asks, found, strict=True) if line_ids}


def _read_target_label(tobe: _Side, paragraph: _Paragraph) -> str:
    """To-be 문단의 Step No. — 문서의 앞 문단들로 format_step_no 하나가 짓는다(Excel과 같은 꼴)."""
    steps = tobe.steps[paragraph.document_id]
    at = tobe.at[paragraph.id]
    return format_step_no(replace(steps[at], title=paragraph.title), steps[:at])


def list_split_targets(split: LineSplit) -> list[int]:
    """줄 단위 후보가 갈 To-be 문단 — 줄이 처음 가는 차례(목록의 split · 보내기 대조가 함께 쓴다)."""
    return list(dict.fromkeys(target for _, targets in split for target in targets))


def _build_destination(tobe: _Side, target_id: int, n_lines: int) -> ExactSplitOut:
    target = tobe.info[target_id]
    return ExactSplitOut(
        target_paragraph_id=target_id, target_document_id=target.document_id, target_label=_read_target_label(tobe, target),
        target_title=target.title, n_lines=n_lines,
    )


async def load_exact_matches(session: AsyncSession, bundle: Bundle, params: BatchParams = DEFAULT_PARAMS) -> ExactMatchesOut:
    """Batch 탭의 목록(GET /bundles/{id}/exact-matches) — 적중률 높은 차례, 같으면 Same text 먼저, 그다음 As-is 문서 → 문단 차례(d1)."""
    bundle_found = await find_bundle_exact_matches(session, bundle, params)
    tobe = bundle_found.tobe
    reasons = await _load_similar_reasons(session, bundle, bundle_found)
    items = []
    for paragraph_id, paragraph in bundle_found.info.items():
        match = bundle_found.found.found.get(paragraph_id)
        if match is None:
            continue
        destinations: list[ExactSplitOut] = []
        places: list[ExactSplitOut] = []
        if match.split is not None:
            n_lines_of: dict[int, int] = {}
            for _, targets in match.split:
                for target_id in targets:
                    n_lines_of[target_id] = n_lines_of.get(target_id, 0) + 1
            destinations = [_build_destination(tobe, target_id, n_lines_of[target_id]) for target_id in list_split_targets(match.split)]
        else:
            places = [_build_destination(tobe, target_id, paragraph.n_lines) for target_id in match.targets]
        lines_of = dict(match.line_targets)
        for destination in destinations or places:
            destination.line_ids = list(lines_of.get(destination.target_paragraph_id, ()))
            destination.reason_line_ids = list(reasons.get((paragraph_id, destination.target_paragraph_id), ()))
        first = (destinations or places)[0]
        items.append(ExactMatchOut(
            paragraph_id=paragraph_id, kind=match.kind, score=match.score, flags=sorted(match.flags), n_places=match.n_places, is_preselected=match.is_preselected,
            places=places, label=paragraph.label, title=paragraph.title, document_id=paragraph.document_id,
            target_paragraph_id=first.target_paragraph_id, target_document_id=first.target_document_id, target_label=first.target_label,
            target_title=first.target_title, n_lines=paragraph.n_lines if match.split is None else len(match.split), split=destinations,
        ))
    items.sort(key=lambda item: (-item.score, item.kind != KIND_SAME))  # 안정 정렬 — 같은 자리는 As-is 문서 → 문단 차례 그대로
    return ExactMatchesOut(
        revision=bundle.revision, items=items,
        counts=ExactMatchCountsOut(candidates=len(items), ambiguous=len(bundle_found.found.ambiguous)),
        meaning="on" if bundle_found.is_meaning_on else "off",
    )


# --- 보내기 ---


def _to_targets(targets: Sequence[int], lines_of: dict[int, tuple[int, ...]]) -> tuple[tuple[str, int], ...]:
    """갈 To-be 문단들 → 저장 대상(줄로 좁힌 곳은 그 줄들, 나머지는 문단)."""
    out: list[tuple[str, int]] = []
    for target in targets:
        if target in lines_of:
            out.extend(("line", line_id) for line_id in lines_of[target])
        else:
            out.append(("paragraph", target))
    return tuple(out)


async def send_exact_matches(session: AsyncSession, bundle: Bundle, body: ExactSendIn, *, actor: str) -> ExactSendOut:
    """고른 후보를 한 번의 저장으로 보낸다(POST /bundles/{id}/exact-matches/send) — 저장 길 `mappings.apply_mapping_ops` 한 번(둘째 쓰기 길을
    만들지 않는다)이라 revision + 1 · 기록 한 줄 · 되돌리기 한 번이다. 묶음을 잠근 뒤 목록과 같은 조절값으로 다시 판정해 지금도 같은 곳의 후보인
    것만 보낸다(origin human — 사람이 목록을 보고 고른 것). 갈 곳이 둘 이상이면 모든 곳으로(op set의 대상 여럿), 줄 단위 후보는 줄마다 제 To-be
    문단으로 보낸다(줄 대상 행 — 문단은 Split). 긴 문단으로 가는 Same text는 맞은 To-be 줄이 대상이다(Q7 A — 줄로 좁힌 것이 목록과 다르면 건너뛴다).
    보낼 것이 없으면 바뀐 것 없는 저장(revision 그대로)이고 모두 건너뜀이다."""
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, body.revision, bundle.revision)
    found = (await find_bundle_exact_matches(session, bundle, body.params)).found.found
    wanted = {item.paragraph_id: item for item in body.items}
    # 갈 대상들((paragraph | line, id) — 줄로 좁힌 곳은 줄) → 보낼 As-is 대상(문단째는 문단, 줄 단위는 줄) — op set은 대상 목록째 바꾼다
    by_targets: dict[tuple[tuple[str, int], ...], list[SourceIn]] = {}
    sent = 0
    for paragraph_id, item in wanted.items():
        match = found.get(paragraph_id)
        if match is None or item.line_target_ids != match.list_line_target_ids():
            continue
        lines_of = dict(match.line_targets)
        if match.split is None and not item.split_target_ids and match.targets == tuple(item.place_ids or [item.target_paragraph_id]):
            by_targets.setdefault(_to_targets(match.targets, lines_of), []).append(SourceIn(kind=SOURCE_PARAGRAPH, id=paragraph_id))
        elif (
            match.split is not None and item.split_target_ids == list_split_targets(match.split)
            and item.target_paragraph_id == match.split[0][1][0]
        ):
            for line_id, targets in match.split:
                by_targets.setdefault(_to_targets(targets, lines_of), []).append(SourceIn(kind=SOURCE_LINE, id=line_id))
        else:
            continue
        sent += 1
    ops = [
        SetOp(
            op="set", sources=sources[at:at + MAX_SOURCES], targets=[TargetIn(kind=kind, id=target_id) for kind, target_id in targets], origin="human",
        )
        for targets, sources in by_targets.items()
        for at in range(0, len(sources), MAX_SOURCES)
    ]
    write = await apply_mapping_ops(session, bundle, body.revision, ops, actor=actor)
    return ExactSendOut(**dict(write), sent=sent if write.changed else 0, skipped=len(wanted) - (sent if write.changed else 0))
