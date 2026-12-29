"""고친 파일로 바꾸기의 짝짓기(replace_rules) — 확실한 것만 잇는다: 같은 글이 여럿이면 이웃으로만, 지운 번호를 물려받은 문단에는 잇지 않고, 손질이
없으면 새 파싱 그대로다. 표 · 그림 오브젝트와 표 읽기는 통째로 그대로일 때만 옮긴다."""

from dataclasses import replace

import pytest

from app.sop import rechecks, replace_rules

from app.sop.doc_meta import detect_language_layout
from app.sop.extract.types import ExtractResult
from app.sop.extract.worker import run_extraction
from app.sop.ingest import LAYOUT_RULE, build_limits, map_figure_md5s, parse_extract_result
from app.sop.paragraphs import ParsedDocument, ParsedParagraph
from app.sop.replace_rules import BlockFacts, ReplacePlan, StoredStructure, align_keys, plan_replacement
from scripts.synthetic_asis import build_step_table_sop
from scripts.synthetic_tobe import build_tobe_sop, build_tobe_wi
from tests.docx_factory import build_docx, p, tbl


def _read(data: bytes) -> tuple[ExtractResult, ParsedDocument]:
    result = run_extraction(data, "docx", build_limits()).result
    assert result is not None
    layout = detect_language_layout(result.blocks, has_language_halves=result.has_language_halves, rule=LAYOUT_RULE, split_lines=True)
    return result, parse_extract_result(result, layout, "en")


def _store(parsed: ParsedDocument, **edits: dict) -> StoredStructure:
    return StoredStructure(
        parsed=parsed, line_ids=[1000 + at for at in range(len(parsed.lines))], paragraph_ids=[100 + at for at in range(len(parsed.paragraphs))],
        names=edits.get("names", {}), edited_from=edits.get("edited_from", {}), read_as=edits.get("read_as", {}),
    )


def _facts(result: ExtractResult) -> dict[int, BlockFacts]:
    images = map_figure_md5s(result)
    return {
        block.seq: BlockFacts(block.text, block.xml_path, block.table_index, block.row_index, block.col_index, images.get(block.seq, ""))
        for block in result.blocks
    }


def _plan(old: bytes, new: bytes, stored: StoredStructure | None = None) -> tuple[ParsedDocument, ParsedDocument, ReplacePlan]:
    old_result, old_parsed = _read(old)
    new_result, new_parsed = _read(new)
    plan = plan_replacement(
        old_parsed, stored or _store(old_parsed), new_parsed, old_blocks=_facts(old_result), new_blocks=_facts(new_result),
    )
    return old_parsed, new_parsed, plan


def _docx(*texts: str) -> bytes:
    return build_docx("".join(p(text) for text in texts))


def _kept_labels(old: ParsedDocument, plan: ReplacePlan) -> dict[str, str]:
    return {old.paragraphs[paragraph_id - 100].label: plan.parsed.paragraphs[index].label for index, paragraph_id in plan.carry.paragraph_ids.items()}


@pytest.mark.parametrize("build", [build_tobe_wi, build_tobe_sop, build_step_table_sop])
def test_without_hand_edits_the_new_reading_is_used_as_it_is(build) -> None:  # noqa: ANN001 -- 합성 문서 함수
    _, new_parsed, plan = _plan(_docx("7.1 Other", "Nothing here is the same."), build())
    assert plan.parsed == new_parsed and plan.carry.paragraph_ids == {}

    old_parsed, new_parsed, plan = _plan(build(), build())
    assert plan.parsed == new_parsed
    assert plan.carry.paragraph_ids == {at: 100 + at for at in range(len(old_parsed.paragraphs))}
    assert len(plan.carry.line_ids) == len(old_parsed.lines) and not plan.links and not plan.renumbered


def test_the_next_paragraph_does_not_take_the_number_of_a_deleted_twin() -> None:
    # 7.2와 7.3의 글이 같다 — 7.2를 지우면 7.3이 7.2가 되는데, 어느 것이 남았는지는 글로 알 수 없다
    same = "Record the result in the log."
    old, _, plan = _plan(
        _docx("7.1 First", "One.", "7.2 Record", same, "7.3 Record", same, "7.4 Last", "Four."),
        _docx("7.1 First", "One.", "7.2 Record", same, "7.3 Last", "Four."),
    )
    kept = _kept_labels(old, plan)
    assert kept["7.1"] == "7.1" and kept["7.4"] == "7.3" and "7.2" not in kept and "7.3" not in kept


def test_twins_are_told_apart_by_their_neighbours() -> None:
    same = "Record the result in the log."
    old, _, plan = _plan(
        _docx("7.1 First", "One.", "7.2 Record", same, "7.3 Middle", "Three.", "7.4 Record", same),
        _docx("7.1 Middle", "Three.", "7.2 Record", same, "7.3 First", "One.", "7.4 Record", same),
    )
    assert _kept_labels(old, plan) == {"7.1": "7.3", "7.2": "7.4", "7.3": "7.1", "7.4": "7.2"}


def test_split_or_merged_text_is_only_linked_never_carried() -> None:
    first, second = "Turn the feet until the bubble is centered in the ring.", "Mark the balance as out of use when the bubble is not centered."
    old, _, plan = _plan(_docx("7.1 Leveling", first, second), _docx("7.1 Leveling", first, "7.2 Out of use", second))
    assert plan.carry.paragraph_ids == {} and plan.links == {0: [100], 1: [100]}
    assert len(old.paragraphs) == 1


def test_align_keys_leaves_a_contested_place_open() -> None:
    # 새 쪽의 "x" 하나를 옛 "x" 둘이 다툰다 — 어느 쪽도 잇지 않는다
    assert align_keys(["a", "x", "x", "b"], ["a", "x", "b"], {}) == {0: 0, 3: 2}
    assert align_keys(["x", "x"], ["x", "x"], {}) == {0: 0, 1: 1}
    assert align_keys([None, "x"], ["x", None], {}) == {1: 0}


def test_long_lines_stop_the_comparing_not_the_mapping(monkeypatch: pytest.MonkeyPatch) -> None:
    # 상한을 넘기면 바뀐 줄의 제안만 줄고, 글이 같은 문단은 그대로 이어진다
    old = _docx("7.1 First", "Same line.", "7.2 Long", "word " * 40, "7.3 Next", "other " * 40)
    new = _docx("7.1 First", "Same line.", "7.2 Long", "word " * 39 + "edited", "7.3 Next", "other " * 39 + "edited")
    _, _, full = _plan(old, new)
    monkeypatch.setattr(replace_rules, "MAX_LIKENESS_COST", 1)
    _, _, capped = _plan(old, new)
    assert len(capped.line_links) < len(full.line_links)
    assert capped.carry.paragraph_ids == full.carry.paragraph_ids


def test_shown_changes_stop_at_the_line_limit_and_do_not_word_diff_huge_lines() -> None:
    huge = "word " * 1_000
    assert [item.kind for item in rechecks.build_recheck_segments(["same", huge], ["same", huge + "x"])] == ["del", "add"]
    shown = rechecks.build_recheck_segments([], [f"line {at}" for at in range(5_000)])
    assert "".join(item.text for item in shown).count("line") == rechecks.MAX_SHOWN_LINES and shown[-1].text.endswith("…")
    assert rechecks.build_recheck_segments(["a", "b"], ["a", "b"]) == []


def test_a_table_object_moves_only_when_no_row_changed() -> None:
    rows = [["Reagent", "Lot"], ["Buffer", "A-1"], ["Acid", "B-2"]]

    def build(table: list[list[str]], *before: str) -> bytes:
        return build_docx("".join(p(text) for text in (*before, "7.1 Reagents", "Use only these reagents.")) + tbl(table) + p("7.2 Storage") + p("Keep them cold."))

    _, parsed = _read(build(rows))
    in_table = [at for at, line in enumerate(parsed.lines) if line.table_index == 0]
    # 저장된 구조 — 표를 "Table 1" 오브젝트로 떼어 7.1 뒤에 세운다
    assert in_table and parsed.lines[in_table[0]].paragraph_index == 0
    lines = [
        replace(line, paragraph_index=1 if at in in_table else line.paragraph_index + (line.paragraph_index > 0)) for at, line in enumerate(parsed.lines)
    ]
    first, *rest = parsed.paragraphs
    paragraphs = [first, ParsedParagraph(order_index=1, level=2, label="", label_kind="table"), *(replace(item, order_index=item.order_index + 1) for item in rest)]
    stored = _store(ParsedDocument(lines=lines, paragraphs=paragraphs, tables=parsed.tables), names={101: "Table 1"})

    _, _, moved = _plan(build(rows), build(rows, "6.1 New", "Something new."), stored)
    assert [item.label_kind for item in moved.parsed.paragraphs].count("table") == 1 and moved.names == {101: "Table 1"}
    assert {100, 101, 102} == set(moved.carry.paragraph_ids.values())

    _, _, released = _plan(build(rows), build([*rows, ["Salt", "C-3"]]), stored)
    assert "table" not in [item.label_kind for item in released.parsed.paragraphs] and released.names == {}
    assert 102 in released.carry.paragraph_ids.values()
