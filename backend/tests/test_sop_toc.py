"""목차 줄 — 잡음 표시("toc")를 붙이는 규칙(순수 함수)."""

from types import SimpleNamespace


from app.sop.extract.docx_reader import SIGNAL_TOC, TOC_FIELD, TOC_LEADER, TOC_SDT, TOC_STYLE
from app.sop.noise import MIN_LEADER_PAGE_LINES, NOISE_TOC, TOC_LEADER_REASON, TOC_SIGNAL, TOC_STRUCTURE_REASONS, find_toc_block_ids
from app.sop.segment import BlockView, build_unit_drafts, build_unit_text


# --- 판정 규칙(순수) ---


def _block(block_id: int, reasons: list[str] | None, text: str = "합성 줄", kind: str = "paragraph") -> SimpleNamespace:
    signals = {TOC_SIGNAL: reasons} if reasons else None
    return SimpleNamespace(id=block_id, kind=kind, part="body", text=text, signals=signals)


def test_noise_rule_reads_the_extractor_toc_values() -> None:
    # 추출기 값을 옮겨 적었다 — 한쪽만 바뀌면 목차가 조용히 사라진다
    assert TOC_SIGNAL == SIGNAL_TOC
    assert TOC_STRUCTURE_REASONS == {TOC_STYLE, TOC_FIELD, TOC_SDT}
    assert TOC_LEADER_REASON == TOC_LEADER


def test_a_structural_toc_line_marks_its_whole_run_including_leader_neighbours() -> None:
    blocks = [
        _block(1, None, "머리 문장"), _block(2, ["style"]), _block(3, ["style", "leader"]), _block(4, ["leader"], "서식 ... 별첨"),
        _block(5, None, "본문"), _block(6, ["leader"], "다른 줄 .... 9"),
    ]

    assert find_toc_block_ids(blocks) == {2, 3, 4}


def test_a_leader_only_run_needs_enough_page_number_lines() -> None:
    typed = [_block(n, ["leader"], f"{n}. 절 ........ {n + 2}") for n in range(1, MIN_LEADER_PAGE_LINES + 1)]
    short = [_block(10 + n, ["leader"], f"{n}. 절 ........ {n}") for n in range(1, MIN_LEADER_PAGE_LINES)]

    assert find_toc_block_ids(typed) == {block.id for block in typed}
    # 하나 모자라면 앱은 하지 않는다(확실할 때만)
    assert find_toc_block_ids(short) == set()


def test_a_table_cell_or_old_extraction_never_marks() -> None:
    cell = _block(1, ["style"], kind="table_cell")
    old = SimpleNamespace(id=2, kind="paragraph", part="body", text="1. 목적 ...... 3", signals=None)

    assert find_toc_block_ids([cell, old]) == set()


def test_a_toc_block_becomes_one_marked_sentence_draft() -> None:
    text = "1. 목적 ........ 3"
    blocks = [
        BlockView(1, 0, "paragraph", "body", text, None, (), None, None, {TOC_SIGNAL: ["style", "leader"]}),
        BlockView(2, 1, "paragraph", "body", "본문이다. 둘째 문장이다.", None, (), None, None),
    ]

    drafts = build_unit_drafts(blocks, [], "ko_only", split_lines=True)

    assert [(draft.kind, build_unit_text(draft.spans, {1: text, 2: blocks[1].text}), draft.noise_kind) for draft in drafts] == [
        ("sentence", text, NOISE_TOC),
        ("sentence", "본문이다.", None),
        ("sentence", "둘째 문장이다.", None),
    ]
