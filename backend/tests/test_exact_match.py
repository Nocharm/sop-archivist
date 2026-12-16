"""Batch 보내기 — 보내면 바뀌지 않음이 되는 곳이 하나인 문단 판정(match_batch_paragraphs, 넓힘 2026-12-14)과 줄마다 제자리가 하나인 문단의
줄 단위 나누기(2단계), GET · POST /bundles/{id}/exact-matches(사용자 결정 2026-12-06, 한 문단 모델 §7).

합성 As-is(S_AC1)의 문단 7.4.1은 줄 둘, 7.4.1.1은 줄 하나다. To-be WI는 코드로 짓는다 — 1.1 단계의 B 줄을 7.4.1.1과 같게, 한 글자 다르게. 글자 문단
A · B는 단계 아래의 보통 문단이다(To-be도 문단 하나가 한 줄 묶음).
"""

from dataclasses import replace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import ingest, recommend
from app.sop.exact_match import (
    FLAG_CHECK,
    FLAG_SHORT_LINE,
    FLAG_TITLE_CHANGED,
    KIND_SAME,
    KIND_SIMILAR,
    BatchMatch,
    BatchParams,
    ParagraphLines,
    list_body_lines,
    match_batch_paragraphs,
)
from app.sop.mappings import MAX_TARGETS
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import DocLine, DocParagraph
from app.sop.unchanged_rules import make_compare_line
from scripts.synthetic_asis import build_balance_check_sop
from scripts.synthetic_tobe import TOBE_WI_SPEC, WiChapter, WiLine, WiStep, build_tobe_sop, build_tobe_wi, build_wi
from tests.access_helpers import add_grant, run_in_session
from tests.golden.asis_cases import CASES
from tests.sop_helpers import OUTSIDER, OWNER, create_bundle, get_bundle

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
FIRST, SECOND, THIRD = "합성 노즐을 점검한다.", "점검 결과를 기록지에 적는다.", "합성 노즐 마개를 연다."


# --- 판정 (순수) ---


class _L:
    _next = 0

    def __init__(self, kind: str, text: str = "x") -> None:
        _L._next += 1
        self.id, self.kind, self.text, self.hidden, self.lang, self.number_hidden_len = _L._next, kind, text, False, "ko", 0


def _p(paragraph_id: int, *lines: str, lang: str = "ko") -> ParagraphLines:
    return ParagraphLines(paragraph_id, tuple(make_compare_line(None, lang, line) for line in lines))


def _match(asis: list[ParagraphLines], tobe: list[ParagraphLines]) -> tuple[dict[int, int], frozenset[int]]:
    """Same text 문단째 후보만 — (한 곳인 것: As-is → To-be, 두 곳 이상(places, 2026-12-15 전에는 애매)이거나 갈 곳이 너무 많은 As-is)."""
    found = match_batch_paragraphs(asis, tobe)
    same = {key: match for key, match in found.found.items() if match.kind == KIND_SAME and match.split is None}
    return (
        {key: match.targets[0] for key, match in same.items() if len(match.targets) == 1},
        frozenset(key for key, match in same.items() if len(match.targets) > 1) | found.ambiguous,
    )


def _pl(paragraph_id: int, *lines: str, title: str | None = None) -> ParagraphLines:
    """줄 id가 있는 As-is 문단 — 줄 id는 문단 id × 10 + 차례(제목 줄은 × 10 + 0)."""
    return ParagraphLines(
        paragraph_id, tuple(make_compare_line(paragraph_id * 10 + at, "ko", line) for at, line in enumerate(lines, start=1)),
        title=make_compare_line(paragraph_id * 10, "ko", title) if title is not None else None,
    )


def _split(asis: list[ParagraphLines], tobe: list[ParagraphLines]) -> tuple[dict[int, tuple[tuple[int, int | tuple[int, ...]], ...]], frozenset[int]]:
    """줄 단위 후보 — 줄마다 갈 곳(한 곳이면 그 id, 여럿이면 모두의 tuple)과 갈 곳이 너무 많은 As-is."""
    found = match_batch_paragraphs(asis, tobe)
    assert not any(match.split is None and match.kind == KIND_SAME for match in found.found.values())
    return (
        {
            key: tuple((line_id, targets[0] if len(targets) == 1 else targets) for line_id, targets in match.split)
            for key, match in found.found.items() if match.split is not None and match.kind == KIND_SAME
        },
        found.ambiguous,
    )


OTHER = "합성 다른 줄이다."
LONG = "합성 노즐 덮개를 열고 안쪽 고무 패킹의 상태를 점검한다"


def test_one_paragraph_holding_every_line_is_a_candidate() -> None:
    # 번호 · 글머리 · 끝 마침표만 다른 줄은 같은 글이다(normalize_identity)
    assert _match([_p(1, "7.4.1 " + FIRST, "• " + SECOND)], [_p(10, FIRST, SECOND), _p(11, FIRST)]) == ({1: 10}, frozenset())


def test_line_order_extra_tobe_lines_and_a_merged_paragraph_still_count() -> None:
    # 2026-12-14 넓힘 — 바뀌지 않음과 같은 판정이라 줄 차례 · To-be에 더 있는 줄 · 다른 문단과 합쳐진 것은 가리지 않는다
    tobe = [_p(10, FIRST, SECOND, OTHER), _p(20, "합성 앞 문단 줄이다.", THIRD)]

    assert _match([_p(1, SECOND, FIRST), _p(2, THIRD)], tobe) == ({1: 10, 2: 20}, frozenset())


def test_a_long_line_cut_at_other_places_still_counts() -> None:
    # 경계 관대 맞추기(CONTAINED_MIN_CHARS 이상) — To-be가 문장을 이어 붙였어도 낱말 경계로 통째로 들어 있으면 같다
    assert _match([_p(1, LONG)], [_p(10, f"{LONG} 이어서 점검 결과를 기록지에 적는다.")]) == ({1: 10}, frozenset())
    assert _match([_p(1, LONG)], [_p(10, f"{LONG}했다")]) == ({}, frozenset())  # 낱말 가운데서 끊기면 아니다


def test_a_different_letter_is_not_a_candidate() -> None:
    assert _match([_p(1, FIRST, "점검 결과를 기록지에 남긴다.")], [_p(10, FIRST, SECOND)]) == ({}, frozenset())


def test_lines_spread_over_two_paragraphs_are_split_line_by_line() -> None:
    # 줄이 To-be 문단 둘로 갈라졌으면 문단째로는 어디로 보내도 바뀜이라, 줄마다 제자리로 나눠 보낸다(2단계)
    assert _split([_pl(1, FIRST, SECOND)], [_p(10, FIRST), _p(11, SECOND)]) == ({1: ((11, 10), (12, 11))}, frozenset())


def test_a_line_without_a_home_stops_the_split() -> None:
    assert _split([_pl(1, FIRST, SECOND, "합성 어디에도 없는 줄이다.")], [_p(10, FIRST), _p(11, SECOND)]) == ({}, frozenset())


def test_a_line_with_two_homes_goes_to_both() -> None:
    # 2026-12-15 Q2 — 두 곳에 있는 줄은 애매로 빼지 않고 두 곳 모두로 간다(처음 체크는 해제)
    tobe = [_p(10, FIRST), _p(11, SECOND), _p(12, OTHER, SECOND)]

    assert _split([_pl(1, FIRST, SECOND)], tobe) == ({1: ((11, 10), (12, (11, 12)))}, frozenset())
    assert not match_batch_paragraphs([_pl(1, FIRST, SECOND)], tobe).found[1].is_preselected


def test_lines_with_one_home_that_is_not_unchanged_as_a_whole_are_not_split() -> None:
    # 같은 줄 둘이 한 To-be 줄로 줄었다 — 줄마다는 그 문단이 제자리지만 한 곳뿐이라 나눌 까닭이 없고, 문단째로 보내면 바뀜이다
    assert _split([_pl(1, LONG, LONG)], [_p(10, LONG), _p(11, OTHER)]) == ({}, frozenset())


def test_lines_gathered_in_one_section_must_stay_unchanged_together() -> None:
    # 같은 긴 줄 둘이 한 섹션의 한 줄로 줄었다 — 줄마다는 제자리가 있어도 그 섹션으로 모인 행은 바뀜이라 나누지 않는다
    assert _split([_pl(1, LONG, SECOND, LONG)], [_p(10, LONG), _p(11, SECOND)]) == ({}, frozenset())
    assert _split([_pl(1, LONG, SECOND, LONG)], [_p(10, LONG, OTHER, LONG), _p(11, SECOND)])[0] == {1: ((11, 10), (12, 11), (13, 10))}


def test_weak_lines_follow_the_line_before_or_the_first_line() -> None:
    tobe = [_p(10, FIRST), _p(11, SECOND)]

    assert _split([_pl(1, FIRST, "N/A", SECOND)], tobe)[0] == {1: ((11, 10), (12, 10), (13, 11))}
    assert _split([_pl(1, "N/A", FIRST, SECOND)], tobe)[0] == {1: ((11, 10), (12, 10), (13, 11))}


def test_the_title_line_goes_where_it_is_unchanged_or_with_the_first_line() -> None:
    # As-is가 견줄 줄에서 뺀 제목 줄도 보낸다(보이는 내용 줄이라 남기면 Partial) — 고른 제자리 가운데 바뀌지 않음이 되는 곳이 하나면 거기
    title = "합성 세척 준비"

    assert _split([_pl(1, FIRST, SECOND, title=title)], [_p(10, FIRST), _p(11, title, SECOND)])[0] == {1: ((10, 11), (11, 10), (12, 11))}
    assert _split([_pl(1, FIRST, SECOND, title=title)], [_p(10, FIRST), _p(11, SECOND)])[0] == {1: ((10, 10), (11, 10), (12, 11))}


def test_two_paragraphs_holding_every_line_are_ambiguous() -> None:
    assert _match([_p(1, FIRST, SECOND)], [_p(10, FIRST, SECOND), _p(20, OTHER, SECOND, FIRST)]) == ({}, frozenset({1}))


def test_the_language_tag_is_not_compared() -> None:
    assert _match([_p(1, FIRST, SECOND, lang="en")], [_p(10, FIRST, SECOND)]) == ({1: 10}, frozenset())


def test_weak_lines_alone_are_neither_a_candidate_nor_ambiguous() -> None:
    assert _match([_p(1, "N/A")], [_p(10, "N/A"), _p(11, "N/A")]) == ({}, frozenset())


def test_a_title_paragraph_drops_only_its_title_head_line() -> None:
    # 제목다운 대표 줄 하나만 뺀다 — 줄 종류(heading)로 가르지 않아 두 쪽이 같다(To-be 조항 제목 칸 · As-is 제목 줄)
    head, second, body = _L("heading", "7.4 합성 세척"), _L("heading", "합성 세척 준비"), _L("sentence", "본문")

    assert list_body_lines([head, second, body], head, "7.4", "clause") == [second, body]
    assert list_body_lines([head], head, "7.4", "clause") == [head]  # 제목뿐이면 제목이 견줄 글


def test_a_sentence_head_line_is_content() -> None:
    # 번호 문장("7.4.1 합성 노즐을 점검한다.")은 제목이 아니라 내용이다 — 조항 문단이어도 남긴다
    head, body = _L("sentence", "7.4.1 합성 노즐을 점검한다."), _L("sentence", "점검 결과를 기록지에 적는다.")

    assert list_body_lines([head, body], head, "7.4.1", "clause") == [head, body]


def test_the_title_cell_of_a_wi_chapter_or_step_is_the_head() -> None:
    cells = [_L("cell", "1.1. 합성 세척 준비"), _L("cell", "본문")]

    assert list_body_lines(cells, cells[0], "1.1", "step") == [cells[1]]
    assert list_body_lines(cells[:1], cells[0], "Chapter 1", "chapter") == [cells[0]]


def test_a_content_paragraph_keeps_its_head_line() -> None:
    # 글자 · 줄 앞 번호 · 번호 없는 문단의 대표 줄은 내용이다
    lines = [_L("cell", "A"), _L("sentence", "본문")]

    for kind in ("letter", "front_number", "none"):
        assert list_body_lines(lines, lines[0], "A", kind) == lines
    picture = _L("figure", "")
    assert list_body_lines(lines, picture, "7.4", "clause") == lines  # 대표 줄이 내용 줄이 아니면 뺄 것이 없다


def test_title_only_paragraphs_follow_the_same_unique_and_ambiguous_rules() -> None:
    title = "합성 세척 준비"

    assert _match([_p(1, title)], [_p(10, title)]) == ({1: 10}, frozenset())
    assert _match([_p(1, title)], [_p(10, title), _p(11, title)]) == ({}, frozenset({1}))


# --- 넓힘 2026-12-15 (d1 ~ d3 · Q1 ~ Q5) ---


def _one(asis: ParagraphLines, tobe: list[ParagraphLines], **params: object) -> BatchMatch | None:
    return match_batch_paragraphs([asis], tobe, BatchParams(**params)).found.get(asis.paragraph_id)  # type: ignore[arg-type]


def test_the_title_line_is_compared_and_a_changed_title_lists_as_similar() -> None:
    # d3 — 제목도 견준다: 제목까지 같으면 Same text, 제목만 다르면 Similar · title_changed(본문이 Same text라 적중률과 상관없이 뜬다)
    same = _one(_pl(1, FIRST, title="합성 노즐 점검"), [_p(10, "합성 노즐 점검", FIRST)])
    changed = _one(_pl(1, FIRST, title="합성 옛 제목"), [_p(10, "합성 새 이름", FIRST)], hit=100)

    assert same is not None and (same.kind, same.is_preselected) == (KIND_SAME, True)
    assert changed is not None and (changed.kind, changed.flags, changed.targets) == (KIND_SIMILAR, frozenset({FLAG_TITLE_CHANGED}), (10,))
    assert not changed.is_preselected


def test_a_lower_char_minimum_takes_short_contained_lines_and_tags_them() -> None:
    # Q1 — 15자보다 짧은 줄은 같은 줄이 있어야 하지만, 하한을 낮추면 이은 글 안에 든 것도 맞고 short line 꼬리표가 붙는다
    tobe = [_p(10, "합성 노즐을 연 뒤 점검한다.")]
    asis = _pl(1, "합성 노즐을 연 뒤")

    default = _one(asis, tobe)
    lowered = _one(asis, tobe, min_chars=5)

    assert default is None or default.kind != KIND_SAME
    assert lowered is not None and (lowered.kind, lowered.flags) == (KIND_SAME, frozenset({FLAG_SHORT_LINE}))


def test_a_similar_paragraph_needs_the_hit_rate_and_ties_are_all_places() -> None:
    asis = _pl(1, "Open the nozzle cover and check the rubber packing")
    near = _p(10, "Open the nozzle cover and check the rubber gasket")
    far = _p(11, "Close the valve after use")

    found = _one(asis, [near, far], hit=80)
    tie = _one(asis, [near, _p(12, "Open the nozzle cover and check the rubber gasket today")], hit=80)

    assert found is not None and (found.kind, found.targets, found.score) == (KIND_SIMILAR, (10,), 87)
    assert _one(asis, [near, far], hit=90) is None
    assert tie is not None and tie.targets == (10, 12)


def test_a_paragraph_one_piece_short_of_the_hit_rate_is_never_similar() -> None:
    # 기준에 조각 하나 모자란 문단 — 빠진 낱말이 다른 문단에 흔하면 드문 조각으로 후보에 걸리지만 비슷함이 아니다. 전에는 시작값(need − 1)과
    # 같은 수를 "같으면 모두"로 받아, 조각의 해시 차례에 따라 목록에 떴다 안 떴다 했다(서버를 다시 띄우면 달라졌다)
    words = "alpha bravo charlie delta echo foxtrot golf hotel india juliet".split()
    asis = _pl(1, " ".join(words))
    short = _p(10, " ".join(words[:7]) + " kilo lima mike")  # 10 가운데 7 — hit 80은 8이 든 곳부터
    common = [_p(20 + at, f"hotel india juliet november oscar papa {at}") for at in range(5)]
    enough = _p(11, " ".join(words[:8]) + " kilo lima")

    below = _one(asis, [short, *common], hit=80)
    found = _one(asis, [short, enough, *common], hit=80)
    lowered = _one(asis, [short, *common], hit=70)

    assert below is None
    assert found is not None and (found.kind, found.score, found.targets) == (KIND_SIMILAR, 80, (11,))
    assert lowered is not None and (lowered.score, lowered.targets) == (70, (10,))


def test_case_does_not_matter_for_the_hit_rate() -> None:
    found = _one(_pl(1, "OPEN THE NOZZLE COVER SLOWLY"), [_p(10, "Open the nozzle cover slowly now")], hit=100)

    assert found is not None and (found.kind, found.score) == (KIND_SIMILAR, 100)


def test_korean_words_count_in_letter_pairs() -> None:
    # 어미가 달라도 글자 2-gram이 거의 겹친다(점검한다 · 점검하고)
    found = _one(_pl(1, "합성 노즐 덮개를 열고 점검한다"), [_p(10, "합성 노즐 덮개를 열고 점검하고 기록한다")], hit=80)

    assert found is not None and found.kind == KIND_SIMILAR


def test_a_negation_or_a_different_number_adds_the_check_tag() -> None:
    # d2 — 반대 뜻은 임베딩이 못 가른다: 짝 줄에 더한 부정어 · 다른 숫자는 check
    negated = _one(_pl(1, "Open the nozzle cover slowly"), [_p(10, "Do not open the nozzle cover slowly")])
    number = _one(_pl(1, "Wait 10 minutes before opening the cover"), [_p(10, "Wait 20 minutes before opening the cover")], hit=80)
    korean = _one(_pl(1, "합성 노즐 덮개를 연다"), [_p(10, "합성 노즐 덮개를 열지 않는다")], hit=50)

    assert negated is not None and (FLAG_CHECK in negated.flags, negated.is_preselected) == (True, False)
    assert number is not None and FLAG_CHECK in number.flags
    assert korean is not None and FLAG_CHECK in korean.flags
    assert FLAG_CHECK not in (_one(_pl(1, FIRST), [_p(10, FIRST)]) or BatchMatch(KIND_SAME, 100, ())).flags


def test_the_meaning_check_drops_far_similar_places_but_not_same_text() -> None:
    # 뜻 거름은 비슷함 갈래에만 — Same text는 거르지 않는다
    asis = [_pl(1, "Open the nozzle cover and check the rubber packing"), _pl(2, FIRST)]
    tobe = [_p(10, "Open the nozzle cover and check the rubber gasket"), _p(11, FIRST)]

    found = match_batch_paragraphs(asis, tobe, BatchParams(), lambda queries, target: False)

    assert list(found.found) == [2]


def _pt(paragraph_id: int, head: str, *body: str, is_object: bool = False) -> ParagraphLines:
    """줄 id가 있는 To-be 문단 — 첫 줄이 대표 줄, 줄 id는 문단 id × 10 + 차례(대표 줄 0)."""
    lines = (head, *body)
    return ParagraphLines(paragraph_id, tuple(make_compare_line(paragraph_id * 10 + at, "ko", line) for at, line in enumerate(lines)), is_object=is_object)


BODY = ("합성 첫째 본문 줄이다.", "합성 둘째 본문 줄이다.", FIRST, SECOND, "합성 다섯째 본문 줄이다.")


def test_same_text_in_a_long_tobe_section_goes_to_the_matched_lines() -> None:
    # 줄 추천 Q7 A — 본문 다섯 줄 가운데 둘과 맞으면 문단이 아니라 그 줄(103 · 104)로 간다. 판정은 줄 칸과 같은 can_send_reason_lines
    [match] = match_batch_paragraphs([_p(1, FIRST, SECOND)], [_pt(10, "합성 긴 절 제목", *BODY)]).found.values()

    assert (match.kind, match.targets, match.line_targets, match.list_line_target_ids()) == (KIND_SAME, (10,), ((10, (103, 104)),), [103, 104])


@pytest.mark.parametrize(
    ("asis", "tobe"),
    [
        ((FIRST, SECOND), _pt(10, "합성 제목", "합성 다른 줄이다.", FIRST, SECOND)),  # 본문 세 줄 — 짧다
        ((FIRST, SECOND, THIRD), _pt(10, "합성 제목", "합성 다른 줄이다.", FIRST, SECOND, THIRD)),  # 본문 넷 가운데 셋 — 반을 넘는다
        ((FIRST, SECOND), _pt(10, FIRST, SECOND, *BODY[:2], BODY[4])),  # 대표 줄과 맺었다 — 절 자신이다
        ((FIRST, SECOND), _pt(10, "합성 표 제목", *BODY, is_object=True)),  # 표 · 그림 문단
    ],
)
def test_short_mostly_matched_head_matched_or_object_sections_stay_whole(asis: tuple[str, ...], tobe: ParagraphLines) -> None:
    [match] = match_batch_paragraphs([_p(1, *asis)], [tobe]).found.values()

    assert (match.kind, match.targets, match.line_targets) == (KIND_SAME, (10,), ())


def test_similar_stays_whole_even_in_a_long_section() -> None:
    # Q8 A — Similar는 줄 경계를 앱이 짐작하게 되니 문단째로만(목록은 근거 줄만 보인다)
    [match] = match_batch_paragraphs([_p(1, FIRST, "점검 결과를 기록지에 남긴다.")], [_pt(10, "합성 긴 절 제목", *BODY)]).found.values()

    assert (match.kind, match.line_targets) == (KIND_SIMILAR, ())


def test_a_split_narrows_only_its_long_home() -> None:
    # 줄 단위 후보도 갈 곳마다 — 짧은 10은 문단째, 긴 11은 SECOND와 맞은 줄 하나(113)로
    tobe = [_p(10, FIRST), _pt(11, "합성 긴 절 제목", "합성 다른 줄이다.", "합성 또 다른 줄이다.", SECOND, "합성 끝 줄이다.")]

    [match] = match_batch_paragraphs([_pl(1, FIRST, SECOND)], tobe).found.values()

    assert (match.split, match.line_targets, match.list_line_target_ids()) == (((11, (10,)), (12, (11,))), ((11, (113,)),), [113])


def test_too_many_places_are_only_counted() -> None:
    tobe = [_p(10 + at, FIRST) for at in range(MAX_TARGETS + 1)]

    assert match_batch_paragraphs([_pl(1, FIRST)], tobe).ambiguous == frozenset({1})


# --- API ---


@pytest.fixture(autouse=True)
def permissions(clean_bundles: None, clean_directory: None, enforce: None, demo_access: None) -> None:
    add_grant("user", "qa.member", permission="bundle.create")


@pytest.fixture(autouse=True)
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


@pytest.fixture(autouse=True)
def fresh_cache() -> None:
    recommend.clear_index_cache()  # sqlite가 묶음 id를 다시 쓴다 — 지난 시험의 색인을 집지 않게


def _build_wi(doc_no: str, lines: tuple[str, str, str], step_name: str = "합성 새 단계 이름", chapter_title: str = "합성 첫 장") -> bytes:
    """1.1 단계의 줄이 lines(설명 행 · A · B)인 WI — 단계 · 장 이름은 기본으로 As-is에 없는 글이다(As-is 제목뿐인 문단 7.4 · 7.5와 맞지 않게)."""
    note, a, b = lines
    step = WiStep(step_name, "Synthetic new step", note, "Check the synthetic nozzle.", (WiLine("A", a, "Write the result."), WiLine("B", b, "Open the cap.")))
    chapter = WiChapter(
        number=1, title_ko=chapter_title, title_en="Synthetic cleaning preparation", key_point_ko="합성 핵심이다.",
        key_point_en="Synthetic key point.", steps=(step,),
    )
    other = WiChapter(
        number=2, title_ko="합성 둘째 장", title_en="Synthetic finish", key_point_ko="합성 마무리 핵심.", key_point_en="Finish.",
        lines=(WiLine("A", "합성 다른 줄이다.", "Another line."),),
    )
    return build_wi(replace(TOBE_WI_SPEC, doc_no=doc_no, chapters=(chapter, other), has_icons=False))


SAME = (FIRST, SECOND, f"9.9 {THIRD}")  # 번호만 다른 줄은 같은 글이다
ONE_LETTER = (FIRST, SECOND, "합성 노즐 마개를 열었다.")


def _list_paths(document: dict) -> dict[str, int]:
    """보이는 문단마다 윗 문단 label을 이은 경로 → id(처음 나온 것) — WI는 "Chapter 1/1.1/B"."""
    paths: dict[str, int] = {}
    stack: list[tuple[int, str]] = []
    for paragraph in document["paragraphs"]:
        if paragraph["hidden"]:
            continue
        while stack and stack[-1][0] >= paragraph["level"]:
            stack.pop()
        stack.append((paragraph["level"], paragraph["label"]))
        paths.setdefault("/".join(label for _, label in stack), paragraph["id"])
    return paths


class Desk:
    def __init__(self, client: TestClient, output_lang: str = "ko") -> None:
        self.client = client
        self.bundle_id = create_bundle(client, output_lang=output_lang)["id"]
        self.upload(CASES["S_AC1"](), "SYNTHETIC_SOP-QA-0101 AC1.docx", "asis")
        asis = self.read_side("asis")[0]
        self.asis_id = asis["id"]
        self.paragraphs = {paragraph["label"]: paragraph for paragraph in asis["paragraphs"] if paragraph["label"]}
        self.lines = {
            label: [line for line in asis["lines"] if line["paragraph_id"] == paragraph["id"] and not line["hidden"]]
            for label, paragraph in self.paragraphs.items()
        }

    def read_side(self, side: str) -> list[dict]:
        response = self.client.get(f"/api/bundles/{self.bundle_id}/paragraphs", params={"side": side}, headers=OWNER)
        assert response.status_code == 200, response.text
        return response.json()["documents"]

    def upload(self, data: bytes, name: str, side: str) -> dict:
        response = self.client.post(
            f"/api/bundles/{self.bundle_id}/documents", data={"side": side}, files={"file": (name, data, DOCX_TYPE)}, headers=OWNER,
        )
        assert response.status_code == 201, response.text
        return response.json()["document"]

    def add_wi(self, doc_no: str, lines: tuple[str, str, str], **names: str) -> dict[str, int]:
        document = self.upload(_build_wi(doc_no, lines, **names), f"SYNTHETIC_{doc_no}.docx", "tobe")
        tobe = next(item for item in self.read_side("tobe") if item["id"] == document["id"])
        return {"document_id": document["id"], **_list_paths(tobe)}

    def matches(self, headers: dict[str, str] = OWNER):  # noqa: ANN201 -- httpx 응답
        return self.client.get(f"/api/bundles/{self.bundle_id}/exact-matches", headers=headers)

    def revision(self) -> int:
        return get_bundle(self.client, self.bundle_id)["revision"]

    def save(self, *ops: dict) -> dict:
        response = self.client.post(f"/api/bundles/{self.bundle_id}/mappings/save", headers=OWNER, json={"revision": self.revision(), "ops": list(ops)})
        assert response.status_code == 200, response.text
        return response.json()

    def send(self, items: list[dict], revision: int | None = None):  # noqa: ANN201 -- httpx 응답
        return self.client.post(
            f"/api/bundles/{self.bundle_id}/exact-matches/send", headers=OWNER,
            json={"revision": revision or self.revision(), "items": items},
        )

    def listed(self, label: str | None = None) -> list[dict]:
        """목록의 보내기 항목(화면이 보내는 꼴) — label을 주면 그 As-is 문단만."""
        wanted = None if label is None else self.paragraphs[label]["id"]
        return [
            {
                "paragraph_id": item["paragraph_id"], "target_paragraph_id": item["target_paragraph_id"],
                "split_target_ids": [split["target_paragraph_id"] for split in item["split"]],
                "place_ids": [place["target_paragraph_id"] for place in item["places"]],
                "line_target_ids": [line_id for destination in item["split"] or item["places"] for line_id in destination["line_ids"]],
            }
            for item in self.matches().json()["items"] if wanted is None or item["paragraph_id"] == wanted
        ]

    def rows(self) -> list[dict]:
        return self.client.get(f"/api/bundles/{self.bundle_id}/mappings", headers=OWNER).json()["rows"]


def test_exact_match_paragraph_to_paragraph(client: TestClient) -> None:
    # 7.4.1의 두 줄(WI 1.1 설명 행 · A)은 두 WI에 다 있어 줄마다 두 곳으로 간다(2026-12-15 Q2 — 전에는 애매), 7.4.1.1은 한 글자 다른 둘째 WI를
    # 빼고 한 곳이라 처음부터 체크
    desk = Desk(client)
    wi = desk.add_wi("WI-QA-0301", SAME)
    desk.add_wi("WI-QA-0302", ONE_LETTER)

    out = desk.matches().json()

    paragraph = desk.paragraphs["7.4.1.1"]
    by_id = {item["paragraph_id"]: item for item in out["items"]}
    target = {
        "target_paragraph_id": wi["Chapter 1/1.1/B"], "target_document_id": wi["document_id"], "target_label": "B (Chapter 1, 1.1)",
        "target_title": by_id[paragraph["id"]]["target_title"], "n_lines": 1, "line_ids": [], "reason_line_ids": [],
    }
    destination = {key: value for key, value in target.items() if key not in ("line_ids", "reason_line_ids")}
    assert by_id[paragraph["id"]] == {
        "paragraph_id": paragraph["id"], "kind": "same", "score": 100, "flags": [], "n_places": 1, "is_preselected": True, "places": [target],
        "label": "7.4.1.1", "title": paragraph["title"], "document_id": desk.asis_id, **destination, "split": [],
    }
    split = by_id[desk.paragraphs["7.4.1"]["id"]]
    assert (split["kind"], split["is_preselected"], len(split["split"])) == ("same", False, 4)
    assert [item["kind"] for item in out["items"]][:2] == ["same", "same"]  # Same text(100%)가 Similar보다 앞
    assert out["counts"] == {"candidates": len(out["items"]), "ambiguous": 0}
    assert (out["revision"], out["meaning"]) == (desk.revision(), "off")


def test_a_title_head_line_is_dropped_before_comparing(client: TestClient) -> None:
    # 단계 이름(제목 칸)만 바뀐 단계는 같은 글이다 — 두 쪽 모두 제목다운 대표 줄을 빼고 견준다
    desk = Desk(client)
    old = desk.upload(_build_wi("WI-QA-0300", SAME, step_name="합성 옛 단계 이름"), "SYNTHETIC_WI-QA-0300.docx", "asis")
    old_paths = _list_paths(next(item for item in desk.read_side("asis") if item["id"] == old["id"]))
    wi = desk.add_wi("WI-QA-0301", SAME)

    pairs = {(item["paragraph_id"], item["target_paragraph_id"]) for item in desk.matches().json()["items"]}

    assert (old_paths["Chapter 1/1.1"], wi["Chapter 1/1.1"]) in pairs


def test_a_sentence_head_line_stays_in_the_compare_text(client: TestClient) -> None:
    # 7.4.1의 대표 줄은 번호 문장(FIRST)이라 내용이다 — 둘째 줄(SECOND)만 같은 WI A 줄과 문단째로 맞지 않고, 대표 줄은 제자리(1.1 설명 행)로
    # 나눠 간다
    desk = Desk(client)
    wi = desk.add_wi("WI-QA-0301", (FIRST, SECOND, "합성 다른 줄이다."))

    out = desk.matches().json()

    [item] = [item for item in out["items"] if item["kind"] == "same"]
    assert item["paragraph_id"] == desk.paragraphs["7.4.1"]["id"]
    assert [(split["target_paragraph_id"], split["n_lines"]) for split in item["split"]] == [(wi["Chapter 1/1.1"], 1), (wi["Chapter 1/1.1/A"], 1)]
    assert (item["target_paragraph_id"], item["target_label"], item["n_lines"]) == (wi["Chapter 1/1.1"], "Chapter 1, 1.1", 2)
    assert out["counts"]["ambiguous"] == 0


def test_one_letter_off_is_listed_as_similar_and_left_unchecked(client: TestClient) -> None:
    # 2026-12-15 d1 — 한 글자 다른 문단은 Same text가 아니라 낱말 적중률로 Similar(처음 체크 해제)
    desk = Desk(client)
    desk.add_wi("WI-QA-0301", ONE_LETTER)

    [item] = [item for item in desk.matches().json()["items"] if item["paragraph_id"] == desk.paragraphs["7.4.1.1"]["id"]]
    assert (item["kind"], item["is_preselected"]) == ("similar", False)
    assert 80 <= item["score"] < 100
    assert desk.matches().json()["counts"]["ambiguous"] == 0


def test_a_higher_hit_rate_drops_the_similar_rows(client: TestClient) -> None:
    desk = Desk(client)
    desk.add_wi("WI-QA-0301", ONE_LETTER)

    items = desk.client.get(f"/api/bundles/{desk.bundle_id}/exact-matches", params={"hit": 100}, headers=OWNER).json()["items"]

    assert all(item["kind"] == "same" or item["score"] == 100 for item in items)
    bad = desk.client.get(f"/api/bundles/{desk.bundle_id}/exact-matches", params={"hit": 40}, headers=OWNER)
    assert bad.status_code == 422


def test_two_paragraphs_with_the_same_text_are_listed_with_both_places(client: TestClient) -> None:
    # 2026-12-15 Q2 — 애매로 빼지 않고 두 곳을 싣는다(처음 체크 해제), 보내면 두 곳 모두로
    desk = Desk(client)
    first = desk.add_wi("WI-QA-0301", SAME)
    second = desk.add_wi("WI-QA-0302", SAME)

    out = desk.matches().json()

    [item] = [item for item in out["items"] if item["paragraph_id"] == desk.paragraphs["7.4.1.1"]["id"]]
    assert [place["target_paragraph_id"] for place in item["places"]] == [first["Chapter 1/1.1/B"], second["Chapter 1/1.1/B"]]
    assert (item["kind"], item["is_preselected"], out["counts"]["ambiguous"]) == ("same", False, 0)

    response = desk.send(desk.listed("7.4.1.1"))

    assert response.json()["sent"] == 1
    assert sorted(row["target_paragraph_id"] for row in desk.rows()) == sorted([first["Chapter 1/1.1/B"], second["Chapter 1/1.1/B"]])


def test_a_sent_or_inherited_paragraph_is_not_listed(client: TestClient) -> None:
    desk = Desk(client)
    wi = desk.add_wi("WI-QA-0301", SAME)
    paragraph = desk.paragraphs["7.4.1.1"]

    desk.save({"op": "set", "sources": [{"kind": "document", "id": desk.asis_id}], "targets": [{"kind": "paragraph", "id": wi["Chapter 2"]}]})
    assert desk.listed() == []  # 문서째 보낸 대상을 물려받는다
    desk.save({"op": "clear", "sources": [{"kind": "document", "id": desk.asis_id}]})
    assert [item["paragraph_id"] for item in desk.listed("7.4.1.1")] == [paragraph["id"]]

    desk.save({"op": "set", "sources": [{"kind": "line", "id": desk.lines["7.4.1.1"][0]["id"]}], "targets": [{"kind": "deleted"}]})
    assert desk.listed("7.4.1.1") == []  # 줄 하나를 보냈으면 보낸 문단이다(Partial)


def test_hidden_paragraph_not_a_candidate(client: TestClient) -> None:
    # 영어 묶음 — As-is는 한글뿐이라 모든 줄이 보이고, To-be WI의 한글 줄은 숨어 있다(출력 언어 밖). 숨은 줄뿐인 To-be 문단은 후보가 아니고,
    # 보이는 영어 줄과 견주는 As-is 한글 문단은 언어가 달라 짝이 없다
    desk = Desk(client, output_lang="en")
    desk.add_wi("WI-QA-0301", SAME)

    assert desk.listed() == []


def test_the_hidden_state_of_the_tobe_lines_is_what_is_compared(client: TestClient) -> None:
    # 한글 묶음에서 To-be WI B 문단은 보이고(한글 줄), 사람이 그 줄을 숨기면(구조 조작이 아직 없어 줄 행을 바로 고친다) 후보에서 빠진다
    desk = Desk(client)
    wi = desk.add_wi("WI-QA-0301", SAME)
    assert [item["target_paragraph_id"] for item in desk.listed("7.4.1.1")] == [wi["Chapter 1/1.1/B"]]

    async def hide(session: AsyncSession) -> None:
        await session.execute(update(DocLine).where(DocLine.paragraph_id == wi["Chapter 1/1.1/B"]).values(hidden=True))
        await session.commit()

    run_in_session(hide)

    assert desk.listed("7.4.1.1") == []


def test_send_saves_them_in_one_write_that_one_undo_takes_back(client: TestClient) -> None:
    desk = Desk(client)
    wi = desk.add_wi("WI-QA-0301", SAME)
    before = desk.revision()
    items = desk.listed("7.4.1.1")

    response = desk.send(items)

    assert response.status_code == 200, response.text
    out = response.json()
    assert (out["sent"], out["skipped"], out["changed"], out["revision"]) == (1, 0, True, before + 1)
    [row] = desk.rows()
    assert (row["source_kind"], row["target_paragraph_id"], row["origin"]) == ("paragraph", wi["Chapter 1/1.1/B"], "human")
    assert row["unchanged"]["state"] == "same"  # 같은 글(N10)
    assert desk.listed("7.4.1.1") == []

    undone = client.post(f"/api/bundles/{desk.bundle_id}/mappings/undo", headers=OWNER, json={"revision": desk.revision()})
    assert undone.status_code == 200, undone.text
    assert desk.rows() == [] and len(desk.listed("7.4.1.1")) == 1


def test_send_skips_a_paragraph_sent_in_between(client: TestClient) -> None:
    desk = Desk(client)
    wi = desk.add_wi("WI-QA-0301", SAME)
    items = desk.listed("7.4.1.1")
    desk.save({"op": "set", "sources": [{"kind": "paragraph", "id": desk.paragraphs["7.4.1.1"]["id"]}], "targets": [{"kind": "paragraph", "id": wi["Chapter 2"]}]})
    revision = desk.revision()

    out = desk.send(items).json()

    assert (out["sent"], out["skipped"], out["changed"], out["revision"]) == (0, 1, False, revision)
    assert [row["target_paragraph_id"] for row in desk.rows()] == [wi["Chapter 2"]]


def test_send_checks_the_revision(client: TestClient) -> None:
    desk = Desk(client)
    desk.add_wi("WI-QA-0301", SAME)
    items = desk.listed()

    response = desk.send(items, revision=desk.revision() + 5)

    assert response.status_code == 409 and response.json()["detail"]["code"] == "revision_conflict"


def test_a_split_sends_each_line_to_its_home_in_the_same_one_write(client: TestClient) -> None:
    # 7.4.1(FIRST · SECOND)은 WI 1.1 설명 행 · A로 갈라졌다 — 줄 행 둘, 문단은 Split, 행마다 바뀌지 않음, 되돌리기 한 번(2단계)
    desk = Desk(client)
    wi = desk.add_wi("WI-QA-0301", (FIRST, SECOND, "합성 다른 줄이다."))
    items = desk.listed("7.4.1")
    before = desk.revision()

    out = desk.send(items).json()

    assert (out["sent"], out["skipped"], out["changed"], out["revision"]) == (1, 0, True, before + 1)
    lines = [line["id"] for line in desk.lines["7.4.1"]]
    rows = sorted(desk.rows(), key=lambda row: row["source_id"])
    assert [(row["source_kind"], row["source_id"], row["target_paragraph_id"], row["origin"]) for row in rows] == [
        ("line", lines[0], wi["Chapter 1/1.1"], "human"), ("line", lines[1], wi["Chapter 1/1.1/A"], "human"),
    ]
    assert all(row["unchanged"]["state"] == "same" for row in rows)
    paragraphs = client.get(f"/api/bundles/{desk.bundle_id}/mappings", headers=OWNER).json()["paragraphs"]
    state = next(item for item in paragraphs if item["id"] == desk.paragraphs["7.4.1"]["id"])
    assert (state["state"], len(state["cards"])) == ("split", 2)  # Excel 행은 To-be 문단마다
    assert desk.listed("7.4.1") == []

    undone = client.post(f"/api/bundles/{desk.bundle_id}/mappings/undo", headers=OWNER, json={"revision": desk.revision()})
    assert undone.status_code == 200, undone.text
    assert desk.rows() == [] and desk.listed("7.4.1") == items


def test_send_skips_a_split_whose_homes_changed(client: TestClient) -> None:
    # 목록을 본 뒤 갈 곳이 달라졌거나(그새 같은 글의 WI가 더 올라와 애매) 화면이 보낸 갈 곳이 다르면 건너뛴다
    desk = Desk(client)
    wi = desk.add_wi("WI-QA-0301", (FIRST, SECOND, "합성 다른 줄이다."))
    [item] = desk.listed("7.4.1")

    stale = desk.send([{**item, "split_target_ids": item["split_target_ids"][::-1]}]).json()
    whole = desk.send([{**item, "split_target_ids": []}]).json()

    assert (stale["sent"], stale["skipped"], whole["sent"], whole["skipped"]) == (0, 1, 0, 1)
    assert item["split_target_ids"] == [wi["Chapter 1/1.1"], wi["Chapter 1/1.1/A"]]
    desk.add_wi("WI-QA-0302", (FIRST, SECOND, "합성 다른 줄이다."))
    assert (desk.send([item]).json()["skipped"], desk.rows()) == (1, [])


def _make_long_section(wi: dict[str, int]) -> int:
    """WI 1.1 단계 · A · B의 줄을 Chapter 2 문단에 모아 긴 To-be 문단 하나를 짓는다(본문 넷 넘게) — 그 문단 id."""
    long_id = wi["Chapter 2"]

    async def gather(session: AsyncSession) -> None:
        moved = [wi["Chapter 1/1.1"], wi["Chapter 1/1.1/A"], wi["Chapter 1/1.1/B"]]
        await session.execute(update(DocLine).where(DocLine.paragraph_id.in_(moved)).values(paragraph_id=long_id))
        await session.execute(delete(DocParagraph).where(DocParagraph.id.in_(moved[1:])))
        await session.commit()

    run_in_session(gather)
    return long_id


def test_a_long_tobe_section_takes_same_text_on_its_matched_lines(client: TestClient) -> None:
    # 줄 추천 Q7 A — 7.4.1.1(THIRD)이 든 To-be 문단이 길면 목록은 맞은 줄을 싣고, 보내면 그 줄이 대상이다(줄 대상 행, 바뀌지 않음 그대로)
    desk = Desk(client)
    wi = desk.add_wi("WI-QA-0301", SAME)
    long_id = _make_long_section(wi)
    tobe_lines = {line["id"]: line for document in desk.read_side("tobe") for line in document["lines"] if line["paragraph_id"] == long_id}
    [item] = desk.listed("7.4.1.1")
    [place] = next(found for found in desk.matches().json()["items"] if found["paragraph_id"] == item["paragraph_id"])["places"]

    assert (item["target_paragraph_id"], len(item["line_target_ids"])) == (long_id, 1)
    assert place["line_ids"] == item["line_target_ids"] and THIRD in tobe_lines[place["line_ids"][0]]["text"]

    out = desk.send([item]).json()

    assert (out["sent"], out["skipped"]) == (1, 0)
    [row] = desk.rows()
    assert (row["source_kind"], row["target_kind"], row["target_line_id"]) == ("paragraph", "line", item["line_target_ids"][0])
    assert row["unchanged"]["state"] == "same"


def test_a_similar_row_shows_its_reason_line_but_goes_whole(client: TestClient) -> None:
    # 줄 추천 Q8 A — 한 글자 다른 7.4.1.1은 Similar, 목록은 추천 카드와 같은 근거 줄(THIRD 꼴 줄)을 싣고 줄로 좁히지는 않는다
    desk = Desk(client)
    wi = desk.add_wi("WI-QA-0301", ONE_LETTER)
    long_id = _make_long_section(wi)
    tobe_lines = {line["id"]: line for document in desk.read_side("tobe") for line in document["lines"] if line["paragraph_id"] == long_id}
    found = next(found for found in desk.matches().json()["items"] if found["paragraph_id"] == desk.paragraphs["7.4.1.1"]["id"])

    [place] = found["places"]

    assert (found["kind"], place["target_paragraph_id"], place["line_ids"]) == ("similar", long_id, [])
    assert [tobe_lines[line_id]["text"] for line_id in place["reason_line_ids"]] == [ONE_LETTER[2]]


def _suggest(desk: Desk, label: str) -> list[dict]:
    response = desk.client.post(f"/api/bundles/{desk.bundle_id}/recommendations", json={"paragraph_ids": [desk.paragraphs[label]["id"]]}, headers=OWNER)
    assert response.status_code == 200, response.text
    return response.json()["items"][0]["candidates"]


@pytest.mark.parametrize("lines", [SAME, ONE_LETTER], ids=["same", "similar"])
def test_suggestions_start_with_the_place_batch_found_and_its_lines(client: TestClient, lines: tuple[str, str, str]) -> None:
    # 사용자 요청 2026-12-16 — 추천의 첫 카드는 Batch가 찾은 곳이고, 근거 줄도 Batch가 좁힌 줄(Same) · 근거 줄(Similar)과 같다. 이미 보낸 문단도 같다
    desk = Desk(client)
    wi = desk.add_wi("WI-QA-0301", lines)
    long_id = _make_long_section(wi)
    recommend.clear_index_cache()  # 시험이 줄을 직접 옮겼다 — 구조 조작 기록이 없어 색인이 스스로 알 수 없다
    [place] = next(found for found in desk.matches().json()["items"] if found["paragraph_id"] == desk.paragraphs["7.4.1.1"]["id"])["places"]

    first = _suggest(desk, "7.4.1.1")[0]
    desk.save({"op": "set", "sources": [{"kind": "paragraph", "id": desk.paragraphs["7.4.1.1"]["id"]}], "targets": [{"kind": "paragraph", "id": long_id}]})
    after_sent = _suggest(desk, "7.4.1.1")[0]

    assert (first["paragraph_id"], first["reason_line_ids"]) == (long_id, place["line_ids"] or place["reason_line_ids"])
    assert first["reason_line_ids"] and first["can_send_lines"]
    assert after_sent == first


def test_send_skips_when_the_matched_lines_differ(client: TestClient) -> None:
    # 화면이 보낸 줄이 다시 판정한 줄과 다르면(그새 To-be가 바뀜 · 옛 목록) 건너뛴다
    desk = Desk(client)
    wi = desk.add_wi("WI-QA-0301", SAME)
    _make_long_section(wi)
    [item] = desk.listed("7.4.1.1")

    out = desk.send([{**item, "line_target_ids": []}]).json()

    assert (out["sent"], out["skipped"], desk.rows()) == (0, 1, [])


def test_only_members_read_the_list(client: TestClient) -> None:
    desk = Desk(client)

    assert desk.matches(OUTSIDER).status_code == 404


def test_the_balance_check_demo_has_7_3_same_as_wi_2_1_once_the_letter_row_joins_its_step(client: TestClient) -> None:
    """스모크(assign.mjs "Batch")가 기대는 자료 — 합성 저울 점검 As-is의 7.3은 WI-QA-0201 2.1과 영어 글이 같다(7.1 · 7.2 · 7.4는 다르다). 한 문단 모델에서는
    WI 글자 행 A가 보통 문단이라 따로 서 있는 동안 짝이 없고, A를 2.1에 붙이면(위에 붙이기 — 스텝 4의 조작이 하는 일을 줄 · 문단 행으로 흉내)
    7.3 ↔ 2.1이 된다."""
    bundle_id = create_bundle(client, output_lang="en")["id"]
    for data, name, side in (
        (build_balance_check_sop(), "SYNTHETIC_asis_balance_check.docx", "asis"),
        (build_tobe_wi(), "SYNTHETIC_tobe_WI-QA-0201.docx", "tobe"),
        (build_tobe_sop(), "SYNTHETIC_tobe_SOP-QA-0101.docx", "tobe"),
    ):
        response = client.post(f"/api/bundles/{bundle_id}/documents", data={"side": side}, files={"file": (name, data, DOCX_TYPE)}, headers=OWNER)
        assert response.status_code == 201, response.text
    documents = client.get(f"/api/bundles/{bundle_id}/paragraphs", params={"side": "tobe"}, headers=OWNER).json()["documents"]
    wi = _list_paths(next(item for item in documents if item["doc_no"] == "WI-QA-0201"))
    url = f"/api/bundles/{bundle_id}/exact-matches"
    before = client.get(url, headers=OWNER).json()["items"]
    # 붙이기 전에도 줄 단위로 나온다(2단계) — 7.1은 1.1 · A, 7.3은 2.1 · A
    assert [(item["label"], [split["target_paragraph_id"] for split in item["split"]]) for item in before] == [
        ("7.1", [wi["Chapter 1/1.1"], wi["Chapter 1/1.1/A"]]), ("7.3", [wi["Chapter 2/2.1"], wi["Chapter 2/2.1/A"]]),
    ]

    async def attach_up(session: AsyncSession) -> None:
        await session.execute(update(DocLine).where(DocLine.paragraph_id == wi["Chapter 2/2.1/A"]).values(paragraph_id=wi["Chapter 2/2.1"]))
        await session.execute(delete(DocParagraph).where(DocParagraph.id == wi["Chapter 2/2.1/A"]))
        await session.commit()

    run_in_session(attach_up)

    out = client.get(url, headers=OWNER).json()
    assert [(item["label"], item["target_paragraph_id"], len(item["split"])) for item in out["items"]] == [
        ("7.1", wi["Chapter 1/1.1"], 2), ("7.3", wi["Chapter 2/2.1"], 0),
    ]


# --- 제목으로 견주기 (1차 I, Q08-4 (c)) ---


def _build_title_only_wi() -> bytes:
    step = WiStep("합성 세척 준비", "Synthetic cleaning preparation", "", "")  # 줄이 없는 단계 — 제목만 있는 문단
    chapter = WiChapter(
        number=1, title_ko="합성 첫 장", title_en="Synthetic first chapter", key_point_ko="합성 핵심이다.", key_point_en="Synthetic key point.",
        steps=(step,),
    )
    return build_wi(replace(TOBE_WI_SPEC, doc_no="WI-QA-0311", chapters=(chapter,), has_icons=False))


def test_a_heading_only_paragraph_lists_against_a_title_only_paragraph(client: TestClient) -> None:
    desk = Desk(client)
    document = desk.upload(_build_title_only_wi(), "SYNTHETIC_WI-QA-0311.docx", "tobe")
    wi = _list_paths(next(item for item in desk.read_side("tobe") if item["id"] == document["id"]))

    assert desk.listed() == [{
        "paragraph_id": desk.paragraphs["7.4"]["id"], "target_paragraph_id": wi["Chapter 1/1.1"], "split_target_ids": [], "place_ids": [wi["Chapter 1/1.1"]],
        "line_target_ids": [],
    }]


def test_a_heading_only_paragraph_lists_against_a_paragraph_with_the_same_title_and_lines(client: TestClient) -> None:
    # 넓힘 2026-12-14 — 제목 아래 줄이 있는 To-be 문단으로 보내도 바뀌지 않음이라 후보다(전에는 제목만 있는 문단끼리만)
    desk = Desk(client)
    wi = desk.add_wi("WI-QA-0301", SAME, chapter_title="합성 세척 준비")  # As-is 7.4의 제목, Chapter 1에는 핵심 줄이 있다

    assert {
        "paragraph_id": desk.paragraphs["7.4"]["id"], "target_paragraph_id": wi["Chapter 1"], "split_target_ids": [], "place_ids": [wi["Chapter 1"]],
        "line_target_ids": [],
    } in desk.listed()
