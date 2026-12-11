"""제목 ↔ 문장 — 조항형 옛 SOP의 "제목 N수준" 조항을 문장으로 바꾸기, 조항마다 한/영 1:1 짝, 번호 물려받기(순수 함수)."""

import pytest

from app.sop.numbering import ClauseLine, find_inherited_numbers
from app.sop.segment import BlockView, build_unit_drafts, is_heading_like


TITLE_EN, TITLE_KO = "5.2 Pre-cleaning", "5.2 사전 세척"
CLOSE_EN, CONFIRM_EN = "5.2.1 Close all drain valves.", "Confirm that the line pressure is released."
CLOSE_KO, CONFIRM_KO = "모든 배수 밸브를 닫는다.", "배관 압력이 빠졌는지 확인한다."
# 문장 하나지만 라벨 뒤 글이 길고 마침표로 끝난다 — 한글 번역은 짧아 혼자서는 제목답지만 앞 조항을 따라 바뀐다
FILL_EN = "5.2.2 Fill the tank with purified water and record the start time of the rinse cycle."
FILL_KO = "탱크에 정제수를 채우고 헹굼 시작 시각을 기록한다."


# 규칙 2 — 조항마다 같은 언어 문장이 한 박스라 조항마다 문장 하나, 짝은 1:1이다
CLAUSE_EN, CLAUSE_KO = f"{CLOSE_EN} {CONFIRM_EN}", f"{CLOSE_KO} {CONFIRM_KO}"


# --- 순수 규칙 ---


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("5.2 Pre-cleaning", True),
        ("1. Purpose", True),
        ("Chapter 1. Filter setup", True),
        ("Note.", True),
        ("5.2.1 Close all drain valves. Confirm that the line pressure is released.", False),  # 문장 끝 둘
        ("모든 배수 밸브를 닫는다. 배관 압력이 빠졌는지 확인한다.", False),
        (FILL_EN, False),  # 라벨 뒤 글이 60자를 넘고 마침표로 끝난다
        ("5.2.2 Fill the tank with purified water and record the start time of the rinse cycle", True),  # 마침표 없음
        (FILL_KO, True),  # 짧은 한 문장
    ],
)
def test_is_heading_like(text: str, expected: bool) -> None:
    assert is_heading_like(text) is expected


def _block(block_id: int, text: str, heading_level: int | None = 3) -> BlockView:
    return BlockView(block_id, block_id, "paragraph", "body", text, heading_level, (), None, None)


def test_drafts_shift_only_when_asked() -> None:
    """옛 문서만 바꾼다(shift_headings) — 끄면 지금처럼 블록 전체가 제목 하나다."""
    blocks = [_block(1, f"{CLOSE_EN} {CONFIRM_EN}"), _block(2, f"{CLOSE_KO} {CONFIRM_KO}"), _block(3, TITLE_EN)]

    shifted = build_unit_drafts(blocks, [], "ko_en_interleaved")
    kept = build_unit_drafts(blocks, [], "ko_en_interleaved", shift_headings=False)

    assert [(draft.kind, draft.from_heading) for draft in shifted] == [("sentence", True)] * 4 + [("heading", False)]
    assert [draft.kind for draft in kept] == ["heading"] * 3


def test_inherited_numbers_follow_the_previous_clause() -> None:
    lines = [
        ClauseLine(1, "en", "sentence", True, "5.2.1"), ClauseLine(1, "en", "sentence", True, None),
        ClauseLine(2, "ko", "sentence", True, None), ClauseLine(2, "ko", "sentence", True, None),
        ClauseLine(3, "ko", "sentence", True, "5.2.3"),  # 제 번호가 있다
        ClauseLine(4, "ko", "sentence", True, None),  # 앞 조항이 같은 언어 — 물려받지 않는다
        ClauseLine(6, "en", "sentence", True, None),  # 바로 앞 블록(5)이 없다
    ]

    assert find_inherited_numbers(lines) == {2: "5.2.1"}
