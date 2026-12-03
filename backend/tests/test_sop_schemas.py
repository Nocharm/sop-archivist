"""SOP 입력 글자 칸 — Postgres text가 담지 못하는 NUL·짝 없는 서로게이트의 판정(segment.has_unstorable_char)."""

import pytest

from app.sop.segment import has_unstorable_char


@pytest.mark.parametrize("text", ["\x00", "\ud800", "\udbff", "\udc00", "\udfff", "a\ud83dz"])
def test_has_unstorable_char_flags_nul_and_surrogates(text: str) -> None:
    assert has_unstorable_char(text)


@pytest.mark.parametrize("text", ["", "합성 text", "\U0001f600", "\ud7ff\ue000"])
def test_has_unstorable_char_accepts_storable_text(text: str) -> None:
    """서로게이트 범위 바로 바깥 글자와 짝을 이룬 문자(이모지)는 받는다."""
    assert not has_unstorable_char(text)
