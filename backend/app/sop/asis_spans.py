"""줄 범위 계산 — As-is 줄 나누기 · 붙이기(N16-R5)가 범위(spans)를 자르고 잇는 순수 함수(DB를 모른다).

v1 `spans.py`(태그 v1-final)의 규칙을 그대로 옮겼다: 줄 글은 범위 글을 띄어쓰기 하나로 이은 것이라(segment.build_unit_text) 글 안
자리는 범위마다 글자 길이 + 1씩 건너뛴다. 자른 두 조각은 앞뒤 빈 글자를 다듬고, 붙일 때 같은 블록의 이웃 범위 사이가 빈 글자뿐이면
한 범위로 잇는다 — 나눈 줄을 다시 붙이면 처음 범위로 돌아간다. 글 속 그림 토큰(icon_tokens.at)은 블록 안 자리로 바꿔 옮긴다.
"""

from collections.abc import Mapping, Sequence

from app.sop.segment import has_visible_char, split_sentences, trim_blank_range

Span = tuple[int, int, int]  # (블록 seq, 시작, 끝) — 끝은 포함하지 않는다


def to_spans(raw: Sequence[Sequence[int]]) -> list[Span]:
    """asis_lines.spans(JSON 목록) → 튜플 목록."""
    return [(seq, start, end) for seq, start, end in raw]


def trim_span(span: Span, block_texts: Mapping[int, str]) -> Span | None:
    """앞뒤 빈 글자를 뺀 범위 — 빈 글자뿐이면 None."""
    seq, start, end = span
    trimmed = trim_blank_range(block_texts[seq], start, end)
    return None if trimmed is None else (seq, *trimmed)


def locate_text_offset(spans: Sequence[Span], at: int) -> tuple[int, int] | None:
    """줄 글 안 자리 at → (범위 번호, 블록 안 자리). at이 범위 사이 이음 글자거나 글 밖이면 None."""
    offset = 0
    for index, (_, start, end) in enumerate(spans):
        if offset <= at < offset + end - start:
            return index, start + at - offset
        offset += end - start + 1
    return None


def find_sentence_cuts(spans: Sequence[Span], block_texts: Mapping[int, str]) -> list[int]:
    """문장마다 나누기(C5)의 자리 — 줄 글에서 둘째 문장부터의 시작 자리(오름차순). 문장 경계는 segment.split_sentences 하나가 정하고,
    줄바꿈은 As-is 줄을 만들 때처럼 경계로 본다(split_lines=True — DOCX의 Shift+Enter · 칸 안 문단). 줄 글(build_unit_text)은
    줄바꿈을 띄어쓰기로 편 글이라 줄바꿈을 살린 같은 길이의 글로 셈한다 — 자리는 줄 글 자리 그대로다. 범위 안 자리만 둔다."""
    raw = " ".join(block_texts[seq][start:end] for seq, start, end in spans)
    return [
        start for start, _ in split_sentences(raw, split_lines=True)[1:]
        if locate_text_offset(spans, start) is not None
    ]


def cut_spans(
    spans: Sequence[Span], index: int, position: int, block_texts: Mapping[int, str]
) -> tuple[list[Span], list[Span]]:
    """index번 범위의 블록 자리 position에서 둘로 — 잘린 두 조각만 다듬고, 빈 조각은 버린다."""
    seq, start, end = spans[index]
    left = [*spans[:index], *_keep_trimmed([(seq, start, position)], block_texts)]
    right = [*_keep_trimmed([(seq, position, end)], block_texts), *spans[index + 1:]]
    return left, right


def join_close_spans(spans: Sequence[Span], block_texts: Mapping[int, str]) -> list[Span]:
    """자리 차례 범위에서 같은 블록의 이웃 범위 사이가 빈 글자뿐이면 한 범위로 잇는다(붙이기)."""
    joined: list[Span] = []
    for seq, start, end in spans:
        if joined:
            last_seq, last_start, last_end = joined[-1]
            if last_seq == seq and last_end <= start and not has_visible_char(block_texts[seq][last_end:start]):
                joined[-1] = (seq, last_start, end)
                continue
        joined.append((seq, start, end))
    return joined


def _keep_trimmed(spans: Sequence[Span], block_texts: Mapping[int, str]) -> list[Span]:
    return [trimmed for span in spans if (trimmed := trim_span(span, block_texts)) is not None]


def locate_token(spans: Sequence[Span], at: int) -> tuple[int, int] | None:
    """글 속 그림 토큰의 줄 글 안 자리 at → (블록 seq, 블록 안 자리). 범위 끝(마지막 글자 뒤)도 그 범위의 자리다."""
    offset = 0
    for seq, start, end in spans:
        if offset <= at <= offset + end - start:
            return seq, start + at - offset
        offset += end - start + 1
    return None


def place_tokens(tokens: Sequence[Mapping[str, object]], old_spans: Sequence[Span], new_spans: Sequence[Span]) -> list[dict[str, object]]:
    """옛 범위의 줄에 있던 토큰 가운데 새 범위에 드는 것 — at을 새 줄 글 안 자리로 고친다. 새 범위 밖의 토큰은 버린다(다른 조각의 것).

    한 블록 자리가 두 조각의 경계(앞 조각의 끝 = 뒤 조각 다듬기 전의 시작)에 놓이면 앞 조각이 갖는다 — 새 범위에서 그 자리를 덮는 첫
    범위를 고른다.
    """
    placed: list[dict[str, object]] = []
    for token in tokens:
        found = locate_token(old_spans, int(str(token["at"])))
        if found is None:
            continue
        seq, position = found
        offset = 0
        for new_seq, start, end in new_spans:
            if new_seq == seq and start <= position <= end:
                placed.append({**token, "at": offset + position - start})
                break
            offset += end - start + 1
    return placed
