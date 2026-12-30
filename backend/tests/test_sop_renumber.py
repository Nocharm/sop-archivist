"""캡션 머리 정규식(renumber) — 번호까지 읽고, 본문 속 참조는 캡션으로 보지 않는다."""

import re

import pytest

from app.sop.renumber import FIGURE_CAPTION_RE, TABLE_CAPTION_RE


@pytest.mark.parametrize(
    ("pattern", "text", "number"),
    [
        (FIGURE_CAPTION_RE, "Fig.6 Lid lock", "6"),
        (FIGURE_CAPTION_RE, "그림 2", "2"),
        (FIGURE_CAPTION_RE, "[그림 2] 배관도 (표 5 참조)", "2"),
        (FIGURE_CAPTION_RE, "표 3. 운전", None),
        (TABLE_CAPTION_RE, "표 12. 운전 조건", "12"),
        (TABLE_CAPTION_RE, "Table 3: Speeds", "3"),
        (TABLE_CAPTION_RE, "<표 3> 운전 조건", "3"),  # 괄호 꼴도 캡션 머리다(B10)
        (TABLE_CAPTION_RE, "표-1", "1"),
        (TABLE_CAPTION_RE, "표 1에 따라", None),  # 숫자 바로 뒤 조사
        (TABLE_CAPTION_RE, "본문 표 1", None),
    ],
)
def test_caption_head(pattern: re.Pattern[str], text: str, number: str | None) -> None:
    found = pattern.match(text)
    assert (found and found.group(1)) == number
