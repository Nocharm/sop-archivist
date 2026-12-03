"""줄 범위 계산(N16-T4의 순수 부분) — 자리 찾기 · 자르기 · 잇기 · 글 속 그림 토큰 옮기기. v1 spans.py의 규칙을 옮긴 것이다."""

from app.sop.asis_spans import cut_spans, join_close_spans, locate_text_offset, place_tokens, to_spans, trim_span
from app.sop.segment import build_unit_text

TEXTS = {1: "1.3.1 합성 필터를 교체한다.", 2: "합성  번호를 기록한다."}


def test_text_offsets_map_to_block_positions_and_skip_the_joiner() -> None:
    spans = to_spans([[1, 0, 18], [2, 0, 13]])

    assert locate_text_offset(spans, 0) == (0, 0)
    assert locate_text_offset(spans, 17) == (0, 17)
    assert locate_text_offset(spans, 18) is None  # 범위 사이 이음 글자
    assert locate_text_offset(spans, 19) == (1, 0)
    assert locate_text_offset(spans, 99) is None


def test_cut_trims_both_pieces_and_join_restores_the_span() -> None:
    spans = to_spans([[1, 0, 18]])

    left, right = cut_spans(spans, 0, len("1.3.1 합성 "), TEXTS)

    assert (left, right) == ([(1, 0, 8)], [(1, 9, 18)])
    assert (build_unit_text(left, TEXTS), build_unit_text(right, TEXTS)) == ("1.3.1 합성", "필터를 교체한다.")
    assert join_close_spans([*left, *right], TEXTS) == spans


def test_cut_at_an_edge_leaves_an_empty_piece() -> None:
    left, right = cut_spans(to_spans([[1, 0, 18]]), 0, 0, TEXTS)

    assert (left, right) == ([], [(1, 0, 18)])
    assert trim_span((2, 2, 4), TEXTS) is None  # 빈 글자뿐인 범위


def test_join_keeps_spans_of_other_blocks_or_with_text_between_apart() -> None:
    assert join_close_spans([(1, 0, 5), (2, 0, 2)], TEXTS) == [(1, 0, 5), (2, 0, 2)]
    assert join_close_spans([(1, 0, 5), (1, 9, 18)], TEXTS) == [(1, 0, 5), (1, 9, 18)]  # 사이에 "합성"이 있다
    assert join_close_spans([(2, 0, 2), (2, 4, 13)], TEXTS) == [(2, 0, 13)]  # 사이가 빈 글자 둘


def test_tokens_follow_their_piece() -> None:
    old = to_spans([[1, 0, 18]])
    tokens = [{"at": 3, "md5": "a"}, {"at": 12, "md5": "b"}, {"at": 18, "md5": "c"}]
    left, right = cut_spans(old, 0, 9, TEXTS)

    assert place_tokens(tokens, old, left) == [{"at": 3, "md5": "a"}]
    assert place_tokens(tokens, old, right) == [{"at": 3, "md5": "b"}, {"at": 9, "md5": "c"}]
    # 붙이면 제자리로
    merged = join_close_spans([*left, *right], TEXTS)
    back = [*place_tokens(place_tokens(tokens, old, left), left, merged), *place_tokens(place_tokens(tokens, old, right), right, merged)]
    assert back == tokens
