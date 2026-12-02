"""Write frontend/src/lib/rule-cases.json — inputs and backend answers for the rules the frontend copies.

The frontend keeps copies of a few backend rules to preview before the save answer arrives (caption candidate order, line numbers,
number follow, constants). `tests/test_rule_cases.py` fails when this file is stale and `rule-cases.test.ts` fails when a
frontend copy answers differently, so a rule change on either side breaks CI until both agree.

Run from backend/: `.venv/bin/python -m scripts.dump_rule_cases`
"""

import json
from pathlib import Path
from types import SimpleNamespace
from typing import Any

from app.sop import constants
from app.sop.caption_slot import PlaceBlock, build_block_places
from app.sop.hidden_sections import find_reopened_unit_ids
from app.sop.identity_text import normalize_identity
from app.sop.numbering import MAX_NUMBER_CHARS, MAX_ROW_LEVEL, FlowLine, LevelRow, build_row_levels, plan_continue, plan_follow
from app.sop.outputs import get_bullet_depths, number_lines, read_unit_change_type
from app.sop.pair_link import PairLinkNew, PairLinkOld, count_change_sources, plan_pair_link
from app.sop.renumber import FIGURE_CAPTION_RE, TABLE_CAPTION_RE
from app.sop.segment import RULE_HEADING_TARGET
from app.sop.status import EXCLUDED_STATUS, is_title_excluded, pick_row_status
from app.sop.table_link import TableCell, TableSide, plan_table_link
from app.sop.unwrap_order import order_unwrapped, order_unwrapped_lines

OUT = Path(__file__).resolve().parents[2] / "frontend" / "src" / "lib" / "rule-cases.json"

# Caption heads (renumber.TABLE_CAPTION_RE · FIGURE_CAPTION_RE) — the frontend reads the same head to judge a caption's shape.
CAPTION_HEAD_SAMPLES = [
    "표 1. 조제 탱크", "Table 3: Limits", "표 1에 따라", "<표 1> 운전 조건", "[Table 3] Limits", "(표 2) 조건", "표-1 조건",
    "Table-1 Limits", "[표 4]", "<그림 2> 펌프", "Fig.6 Lid", "Figure-7", "그림 3 펌프", "표 3-1 목록", "도표 3", "(표 2 참조",
]

NUMBER_LINES_INPUTS: list[tuple[str, list[int | None]]] = [
    ("5", [0, 0, 1, 1, 2, 0]),
    ("5", [None, 0, 1, None, 1]),
    ("5", [2, 0]),  # first numbered line deeper than 0 reads as 0
    ("5", [0, 3, 3]),  # a jump of more than one level reads as one level
    ("3.2", [0, 1, 2, 1, 0, 1]),
    ("1", []),
    ("1", [None, None]),
    ("7", [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
]

PLAN_FOLLOW_INPUTS: list[tuple[list[str | None], int, str]] = [
    (["1", "2", "3"], 0, "4"),
    (["1", "2", "3"], 1, "7"),
    (["1.1", "1.2", "1.3"], 0, "2.1"),
    (["1", "1.1", "1.2", "2"], 1, "1.5"),
    ([None, "2", "3"], 1, "5"),
    (["a)", "b)", "c)"], 0, "d)"),
    (["(1)", "(2)", "(3)"], 0, "(4)"),
    (["A.", "B.", "C."], 1, "F."),
    (["1", "2", "3"], 2, "9"),
    (["1", "2"], 0, "x"),
    (["5.1", "5.2", "5.4"], 1, "5.2"),  # D1 answer table: 5.2 + 5.3 merged, the rest is pulled
]

# Unwrapped table numbering (numbering.plan_continue, 11-23 spec D1): (number, lang, kind, table_id, is_cell) per line; table 9 is unwrapped.
_H, _B, _C = "heading", "sentence", "cell_sentence"
PLAN_CONTINUE_INPUTS: list[list[tuple[str | None, str, str, int | None, bool]]] = [
    [("5", "ko", _H, None, False), ("1", "ko", _C, 9, True), ("2", "ko", _C, 9, True), ("3", "ko", _C, 9, True)],
    [("5", "ko", _H, None, False), ("5.1", "ko", _C, 8, False), ("5.2", "ko", _C, 8, False), ("5.3", "ko", _C, 8, False),
     ("1", "ko", _C, 9, True), ("2", "ko", _C, 9, True)],  # second table under the same heading goes on
    [("5", "ko", _H, None, False), ("5.1", "ko", _B, None, False), ("1", "ko", _C, 9, True), ("2", "ko", _C, 9, True)],
    [("5.2", "ko", _B, None, False), ("1", "ko", _C, 9, True), ("2", "ko", _C, 9, True)],  # no 5 above: under 5.2
    [("5", "ko", _H, None, False), ("1)", "ko", _B, None, False), ("1", "ko", _C, 9, True), ("2", "ko", _C, 9, True)],
    [("5", "ko", _H, None, False), ("•", "ko", _B, None, False), ("1", "ko", _C, 9, True), ("2", "ko", _C, 9, True)],
    [("1", "ko", _C, 9, True), ("2", "ko", _C, 9, True), ("3", "ko", _C, 9, True)],  # no number above: as is
    [("5", "ko", _H, None, False), ("5.1", "ko", _B, None, False), ("5", "en", _H, None, False), ("1", "en", _C, 9, True),
     ("2", "en", _C, 9, True)],  # the English half counts on its own
    [("5", "ko", _H, None, False), ("5", "en", _H, None, False), ("1", "ko", _C, 9, True), ("1", "en", _C, 9, True),
     ("2", "ko", _C, 9, True), ("2", "en", _C, 9, True)],  # alternating languages share the numbers
    [("5", "ko", _H, None, False), ("7", "ko", _C, 9, False), ("1", "ko", _C, 9, True)],  # a number a person fixed stays
    [("5.", "ko", _H, None, False), ("1.", "ko", _C, 9, True), ("1.1", "ko", _C, 9, True), ("2", "ko", _C, 9, True),
     ("•", "ko", _C, 9, False), ("A-1", "ko", _C, 9, True)],  # trailing dot, deeper cell, other kinds
]

# (number_style, indent_level) per line of one section; bullet lines count apart from numbered ones.
BULLET_INPUTS: list[list[tuple[str, int]]] = [
    [("bullet", 0), ("bullet", 1), ("bullet", 2), ("bullet", 3)],
    [("bullet", 2), ("bullet", 2)],  # first bullet line reads as 0
    [("bullet", 0), ("numbered", 3), ("bullet", 1), ("omitted", 0), ("bullet", 2)],
    [("numbered", 0), ("note", 1), ("bullet", 1)],
]

# (unit id, unwrap_seq, source position) per line of one unwrapped table block, given out of source order on purpose.
UNWRAP_ORDER_INPUTS: list[list[tuple[int, int | None, int]]] = [
    [(1, None, 0), (2, None, 1), (3, None, 2)],  # never reordered: source order
    [(1, 2, 0), (2, 0, 1), (3, 1, 2)],  # reordered
    [(1, 1, 0), (4, None, 1), (5, None, 2), (3, 0, 3)],  # lines still without a value borrow the line before them
    [(4, None, 0), (2, 0, 1), (3, 1, 2)],  # nothing to borrow at the top: before every set line
    [(3, 0, 2), (1, None, 0), (2, 1, 1)],  # positions decide the borrowing, not list order
    [(1, 1, 0), (2, 2, 1), (6, 0, 2), (7, 0, 3)],  # split pieces inherit the moved line's value: they stay on top in source order
    [(1, 2, 0), (7, 0, 1), (5, 1, 3)],  # a join keeps the first joined line's value
    [(1, 0, 0), (2, 0, 1), (3, None, 2)],  # stale equal values keep source order
]

# Items in the order on screen: (id, line unit or None, block of that line or None); lines' seqs. Items of one line move together.
UNWRAP_LINES_INPUTS: list[tuple[list[tuple[int, int | None, int | None]], dict[int, int]]] = [
    (
        [(10, None, None), (20, 20, 7), (21, 21, 7), (30, 30, 7), (31, 30, 7), (32, 30, 7), (22, 22, 7), (50, 50, 7),
         (40, 40, 7), (41, 41, 7)],
        {40: 0, 20: 1, 21: 2, 30: 3, 22: 4, 50: 5, 41: 6},
    ),
    (
        [(20, 20, 7), (21, 21, 7), (31, 31, 8), (32, 32, 8), (22, 22, 7)],  # an inner unwrapped table keeps its slots
        {22: 0, 20: 1, 21: 2, 32: 0},
    ),
]

# Paper rows in order: (number label, indent_shift, has a number cell, index of the pair card's first row or None).
ROW_LEVEL_INPUTS: list[list[tuple[str, int, bool, int | None]]] = [
    [("5", 0, True, None), ("5.1", 0, True, None), ("•", 0, True, None), ("", 0, True, None), ("", -1, True, None)],
    [("", 0, True, None), ("○", 0, True, None), ("▪", 2, True, None), ("", 1, True, None), ("", 0, False, None)],
    [("3", 0, True, None), ("가.", 0, True, None), ("", 2, True, None), ("4", 0, True, None), ("", 0, True, 3), ("•", 9, True, None)],
    [("1.2.3.4.5.6.7.8.9", 0, True, None), ("•", 0, True, None), ("", -9, True, None), ("2", 5, True, None)],
]

# Change-type source count (pair_link.count_change_sources, F1): (source unit ids, unit → pair id, unit → lang or None).
# A pair counts once; given languages, units of one language inside a pair count apart (a paragraph pair's two KO sentences merge).
PAIR_LINK_INPUTS: list[tuple[list[int], dict[int, int], dict[int, str] | None]] = [
    ([10], {}, None),
    ([10, 20], {10: 7, 20: 7}, None),  # a KO/EN pair on one New sentence
    ([10, 20], {10: 7, 20: 7}, {10: "ko", 20: "en"}),
    ([10, 20], {}, None),  # two unpaired sources merge
    ([10, 20, 11], {10: 7, 20: 7, 11: 8}, {10: "ko", 20: "en", 11: "ko"}),  # a pair and a sentence of another pair
    ([10, 11, 20], {10: 7, 11: 7, 20: 7}, None),
    ([10, 11, 20], {10: 7, 11: 7, 20: 7}, {10: "ko", 11: "ko", 20: "en"}),  # two KO sentences of one paragraph pair
    ([10, 20, 30], {10: 7}, {10: "ko", 20: "en", 30: "ko"}),
    ([10, 10], {}, None),
    ([], {}, None),
]

# Pair link plan (pair_link.plan_pair_link = frontend planPairLink, F1): olds, pool, news, current links per unit.
# Old pair 7 = KO 10 · EN 20; New pair KO 30 · EN 31, KO-only 50, EN 70, neutral 60.
_KO, _EN = PairLinkOld(10, "ko", 7), PairLinkOld(20, "en", 7)
_C3_KO, _C3_EN, _C5 = PairLinkNew(30, "ko", 31), PairLinkNew(31, "en", 30), PairLinkNew(50, "ko")
PAIR_PLAN_INPUTS: list[tuple[list[PairLinkOld], list[PairLinkOld], list[PairLinkNew], dict[int, list[int]]]] = [
    ([_KO, _EN], [], [_C5], {}),  # one-language New: both, a translation link
    ([_KO, _EN], [], [_C3_KO, _C3_EN], {}),  # New pair: language to language
    ([_KO, _EN], [], [_C3_KO], {}),  # the New partner comes along
    ([_EN], [_KO, _EN, PairLinkOld(11, "ko", 8)], [_C5], {}),  # the Old partner comes from the pool
    ([_KO, _EN], [], [PairLinkNew(30, "ko")], {20: [70]}),  # the partner's link moves
    ([_KO, _EN], [], [_C3_KO, _C3_EN], {20: [31], 10: [30]}),
    ([_KO, PairLinkOld(20, "en", 7, "delete")], [], [_C5], {}),  # a deleted partner stays deleted
    ([PairLinkOld(10, "ko", 7, "delete"), PairLinkOld(20, "en", 7, "delete")], [], [_C5], {}),  # a deleted pair is re-decided
    ([PairLinkOld(12, "ko", None)], [], [_C3_KO, _C3_EN], {}),  # an unpaired row: the other language is a translation
    ([PairLinkOld(13, "neutral", None)], [], [PairLinkNew(60, "neutral")], {}),
]


# Old lines linked only to hidden New sentences count as to-do again (hidden_sections.find_reopened_unit_ids = frontend
# findReopenedUnitIds, F9 · D10): units as (unit id, group unit id, cover status, own disposition, linked target ids), hidden targets.
# Table 20 holds cells 21 · 22; a cell's links count for its table and its own decision row stays unassigned.
_HiddenUnit = tuple[int, int | None, str, str, list[int]]
_TABLE_ROWS: list[_HiddenUnit] = [
    (20, None, "confirmed", "assigned", [300]), (21, 20, "confirmed", "unassigned", [301]),
    (22, 20, "confirmed", "unassigned", [302]),
]
HIDDEN_LINK_INPUTS: list[tuple[list[_HiddenUnit], list[int]]] = [
    ([(10, None, "confirmed", "assigned", [100])], [100]),  # only a hidden sentence: to-do again
    ([(10, None, "confirmed", "assigned", [100, 200])], [100]),  # a visible sentence too: stays decided
    ([(10, None, "on_hold", "assigned", [100])], [100]),  # on hold is already to-do
    ([(10, None, "confirmed", "delete", [])], [100]),  # a deleted line has no links
    ([(10, None, "confirmed", "assigned", [100])], []),  # nothing hidden
    (_TABLE_ROWS, [300, 301, 302]),  # the whole New table is hidden
    (_TABLE_ROWS, [300, 301]),  # one cell goes to a visible sentence
    ([(10, None, "confirmed", "assigned", [100]), (11, None, "confirmed", "assigned", [100, 101])], [100, 101]),
]


# Excluded headings (status.is_title_excluded · pick_row_status, F8-R3 · D11): one row's units as (is a level-1 heading, stored
# decision status) → each unit's flag and the row status. A row is excluded only when every unit in it is.
TITLE_EXCLUDED_INPUTS: list[list[tuple[bool, str]]] = [
    [(True, "unassigned")],  # an untouched level-1 heading: excluded
    [(True, "unassigned"), (True, "unassigned")],  # a ko/en pair of them: one excluded row
    [(True, "unassigned"), (False, "unassigned")],  # paired with a plain line: the row is still to-do
    [(True, "unassigned"), (True, "confirmed")],  # one side linked: the row reads as the decided side
    [(True, "unassigned"), (False, "on_hold")],
    [(True, "on_hold")],  # a person held it: their decision wins
    [(True, "confirmed")],
    [(False, "unassigned")],  # a lower heading or a sentence stays to-do
    [(True, "ai_suggested")],
]


def _title_excluded_case(units: list[tuple[bool, str]]) -> dict[str, Any]:
    flags = [is_title_excluded(is_top, status) for is_top, status in units]
    return {
        "units": [{"is_top_heading": is_top, "status": status} for is_top, status in units],
        "excluded": flags,
        "row_status": pick_row_status(
            EXCLUDED_STATUS if flag else status for flag, (_, status) in zip(flags, units, strict=True)
        ),
    }


def _hidden_link_case(units: list[_HiddenUnit], hidden: list[int]) -> dict[str, Any]:
    links = [(group_id or unit_id, target_id) for unit_id, group_id, _, _, target_ids in units for target_id in target_ids]
    decided = {
        unit_id for unit_id, group_id, status, disposition, _ in units
        if group_id is None and status == "confirmed" and disposition == "assigned"
    }
    return {
        "units": [
            {"unit_id": unit_id, "group_unit_id": group_id, "status": status, "disposition": disposition, "target_ids": target_ids}
            for unit_id, group_id, status, disposition, target_ids in units
        ],
        "hidden": hidden,
        "reopened": sorted(find_reopened_unit_ids(links, hidden_target_ids=hidden, decided_unit_ids=decided)),
    }


def _old_case(unit: PairLinkOld) -> dict[str, Any]:
    return {"id": unit.id, "lang": unit.lang, "pair_id": unit.pair_id, "disposition": unit.disposition}


def _pair_plan_case(olds: list[PairLinkOld], pool: list[PairLinkOld], news: list[PairLinkNew], links: dict[int, list[int]]) -> dict[str, Any]:
    plan = plan_pair_link(olds, news, pool, links)
    return {
        "olds": [_old_case(unit) for unit in olds],
        "pool": [_old_case(unit) for unit in pool],
        "news": [{"key": item.key, "lang": item.lang, "partner_target_id": item.partner_target_id} for item in news],
        "links": {str(unit_id): keys for unit_id, keys in sorted(links.items())},
        "sources_by_target": {str(key): ids for key, ids in plan.sources_by_target.items()},
        "translation_targets": sorted(plan.translation_targets),
        "moved": [{"unit_id": move.unit_id, "from": move.from_key, "to": move.to_key} for move in plan.moved],
    }


# What an Old row reads as the change type of its New sentence (outputs.read_unit_change_type, F1-R3): (stored type, sentence lang, unit lang).
UNIT_CHANGE_TYPE_INPUTS: list[tuple[str | None, str, str]] = [
    ("as_is", "ko", "en"), ("rewritten", "en", "ko"), ("as_is", "ko", "ko"), ("merged", "ko", "en"), ("translated", "ko", "en"),
    ("as_is", "ko", "ref"), ("as_is", "neutral", "en"), (None, "ko", "en"), ("split", "en", "ko"),
]

# Blank-text judgment must match segment.is_blank_char: Python str.isspace() plus INVISIBLE_CHARS.
BLANK_SAMPLES = ["", " ", "\t\n", "　", " ", "​", "﻿", "⁠", "\x1c", "\x85", "᠎", "a", " ​가"]

# Same-text normalization (identity_text.normalize_identity, F6-R1): numbers, bullets, blanks, quote and dash shapes, one closing period.
IDENTITY_SAMPLES = [
    "1.1 Record the log.", "7.1.3 Record the log.", "Record the log", "Record the log..", "record the log", "1. Record", "12.5 %",
    "\u2022 기록한다.", "- 기록한다", "\u00b7 기록한다", "\u25a0 기록한다", "*주의", "-5 \u00b0C or lower", "- ", "-",
    "C-1 Check", "C-1. Check", "QA-12-3 Check", "pH-7 buffer", "a) Check", "(1) Check", "(a)Check", "가) 점검한다", "a. Check",
    "\u2460 Check", "\u2460Check", "\u2460", "1.2", "6.1.", "3 times a day", "\uff11.\uff11 전각 번호",
    "Record   the\tlog", "  Record the log  ", "Record\u3000the log", "Record\u00a0the log", "Rec\u200bord the log",
    "Record\x1cthe\x85log", "\ufeffRecord the log", "\u201cReady\u201d is shown", "the operator\u2019s log",
    "2\u20138 \u00b0C", "2\u20148 \u00b0C", "2\u22128", "\u2013 기록한다", "\u2022 1.1 a) \u2460 Record the log.", ".", "", " ",
]


# Whole-table link (table_link.plan_table_link = frontend planTableLink, F4-R3): (Old rows, cols, cells), (New rows, cols, cells).
# A cell is (id, row, col, lang, text[, content_start]); one cell may hold more than one sentence per language (numbered in the given order).
# content_start is where the text starts after a number moved to the number cell ("가." · "A." that the shape patterns keep).
_OLD_2X2 = (2, 2, [(1, 0, 0, "ko", "합성 항목"), (2, 0, 1, "ko", "합성 값"), (3, 1, 0, "ko", "합성 압력"), (4, 1, 1, "ko", "합성 결과")])
TABLE_LINK_INPUTS: list[tuple[tuple[int, int, list[tuple[Any, ...]]], ...]] = [
    (_OLD_2X2, (2, 2, [(11, 0, 0, "ko", "합성 항목"), (12, 0, 1, "ko", "합성 값"), (13, 1, 0, "ko", "합성 압력"), (14, 1, 1, "ko", "합성 결과")])),
    (_OLD_2X2, (2, 2, [(11, 0, 0, "ko", "1.1 합성 항목"), (12, 0, 1, "ko", "합성 값."), (13, 1, 0, "ko", "• 합성 압력"), (14, 1, 1, "ko", "합성  결과")])),
    (_OLD_2X2, (2, 2, [(11, 0, 0, "ko", "합성 항목"), (12, 0, 1, "ko", "합성 값 20"), (13, 1, 0, "ko", "합성 압력"), (14, 1, 1, "ko", "합성 결과 범위")])),
    (_OLD_2X2, (3, 2, [(11, 0, 0, "ko", "합성 항목")])),
    (_OLD_2X2, (2, 2, [(11, 0, 0, "ko", "합성 항목"), (12, 0, 1, "ko", "합성 값"), (13, 1, 0, "ko", "합성 압력")])),
    (_OLD_2X2, (2, 2, [(11, 0, 0, "ko", "합성 항목"), (12, 0, 1, "ko", "합성 값"), (13, 1, 0, "ko", "합성 압력"), (14, 1, 1, "ko", "합성 결과"), (15, 1, 1, "ko", "덧붙인 문장")])),
    (
        (1, 2, [(1, 0, 0, "ko", "합성 항목"), (2, 0, 0, "en", "Item"), (3, 0, 1, "ko", "값 하나"), (4, 0, 1, "ko", "값 둘")]),
        (1, 2, [(11, 0, 0, "en", "Item"), (12, 0, 0, "ko", "합성 항목"), (13, 0, 1, "ko", "값 하나"), (14, 0, 1, "ko", "값 셋")]),
    ),
    ((0, 0, []), (0, 0, [])),
    ((1, 2, [(1, 0, 0, "ko", "가. 합성 항목", 3), (2, 0, 1, "ko", "나. 합성 값", 3)]), (1, 2, [(11, 0, 0, "ko", "가. 합성 항목"), (12, 0, 1, "ko", "합성 값")])),
    ((1, 2, [(1, 0, 0, "ko", "가. 합성 항목", 3), (2, 0, 1, "ko", "A. 합성 값", 3)]), (1, 2, [(11, 0, 0, "ko", "나. 합성 항목", 3), (12, 0, 1, "ko", "B. 합성 값")])),
]


def _table_side(side: tuple[int, int, list[tuple[Any, ...]]]) -> TableSide:
    rows, cols, cells = side
    return TableSide(rows, cols, [TableCell(*cell) for cell in cells])


def _table_side_case(side: tuple[int, int, list[tuple[Any, ...]]]) -> dict[str, Any]:
    rows, cols, _ = side
    cells = [
        {"id": cell.id, "row": cell.row, "col": cell.col, "lang": cell.lang, "text": cell.text, "content_start": cell.content_start}
        for cell in _table_side(side).cells
    ]
    return {"rows": rows, "cols": cols, "cells": cells}


def _table_link_case(old: tuple[int, int, list[tuple[Any, ...]]], new: tuple[int, int, list[tuple[Any, ...]]]) -> dict[str, Any]:
    plan = plan_table_link(_table_side(old), _table_side(new))
    return {
        "old": _table_side_case(old),
        "new": _table_side_case(new),
        "change_type": plan.change_type,
        "cell_links": [list(link) for link in plan.cell_links],
        "changed_cells": list(plan.changed_cells),
        "grid_change": None if plan.grid_change is None else [list(grid) for grid in plan.grid_change],
    }


def _place_case(blocks: list[dict[str, Any]], tables: list[dict[str, Any]]) -> dict[str, Any]:
    parent_of = {table["id"]: table["parent_table_id"] for table in tables}
    places = build_block_places([PlaceBlock(**block) for block in blocks], parent_of)
    return {"blocks": blocks, "tables": tables, "places": {str(k): v for k, v in sorted(places.items())}}


def _build_place_cases() -> list[dict[str, Any]]:
    blank_blocks = [
        {"id": i + 1, "seq": i, "kind": "paragraph", "text": text, "table_id": None} for i, text in enumerate(BLANK_SAMPLES)
    ]
    nested = [
        {"id": 1, "seq": 0, "kind": "paragraph", "text": "Intro", "table_id": None},
        {"id": 2, "seq": 1, "kind": "table_cell", "text": "a", "table_id": 10},
        {"id": 3, "seq": 2, "kind": "table_cell", "text": "", "table_id": 11},
        {"id": 4, "seq": 3, "kind": "table_cell", "text": "b", "table_id": 10},
        {"id": 5, "seq": 4, "kind": "table_cell", "text": "c", "table_id": 12},
        {"id": 6, "seq": 5, "kind": "figure", "text": "", "table_id": None},
        {"id": 7, "seq": 6, "kind": "paragraph", "text": " ", "table_id": None},
        {"id": 8, "seq": 7, "kind": "paragraph", "text": "Table 1. Caption", "table_id": None},
    ]
    nested_tables = [
        {"id": 10, "parent_table_id": None},
        {"id": 11, "parent_table_id": 10},
        {"id": 12, "parent_table_id": None},
    ]
    shuffled = [dict(block, seq=100 - block["seq"]) for block in nested]  # places follow seq, not list order
    return [_place_case(blank_blocks, []), _place_case(nested, nested_tables), _place_case(shuffled, nested_tables)]


def build_rule_cases() -> dict[str, Any]:
    return {
        "_comment": "Generated by backend/scripts/dump_rule_cases.py — do not edit by hand.",
        "constants": {
            "MAX_INDENT_LEVEL": constants.MAX_INDENT_LEVEL,
            "MAX_BULLET_LEVEL": constants.MAX_BULLET_LEVEL,
            "BULLET_SYMBOLS": list(constants.BULLET_SYMBOLS),
            "NUMBER_STYLES": list(constants.NUMBER_STYLES),
            "MAX_NUMBER_CHARS": MAX_NUMBER_CHARS,
            "MAX_ROW_LEVEL": MAX_ROW_LEVEL,
            "RULE_HEADING_TARGET": RULE_HEADING_TARGET,
            "TEXT_TARGET_KINDS": list(constants.TEXT_TARGET_KINDS),
        },
        "number_lines": [
            {"base": base, "depths": depths, "numbers": number_lines(base, depths)} for base, depths in NUMBER_LINES_INPUTS
        ],
        "plan_follow": [
            {
                "numbers": numbers,
                "index": index,
                "next": new,
                "follow": {str(k): v for k, v in sorted(plan_follow(numbers, index, new).items())},
            }
            for numbers, index, new in PLAN_FOLLOW_INPUTS
        ],
        "plan_continue": [
            {
                "lines": [
                    {"number": number, "lang": lang, "kind": kind, "table_id": table_id, "is_cell": is_cell}
                    for number, lang, kind, table_id, is_cell in lines
                ],
                "table_id": 9,
                "changes": {
                    str(k): v for k, v in sorted(plan_continue([FlowLine(*line) for line in lines], 9).items())
                },
            }
            for lines in PLAN_CONTINUE_INPUTS
        ],
        "block_places": _build_place_cases(),
        "caption_heads": [
            {
                "text": text,
                "table": (match.group(1) if (match := TABLE_CAPTION_RE.match(text)) else None),
                "figure": (match.group(1) if (match := FIGURE_CAPTION_RE.match(text)) else None),
            }
            for text in CAPTION_HEAD_SAMPLES
        ],
        "bullet_depths": [
            {
                "items": [{"number_style": style, "indent_level": level} for style, level in items],
                "depths": get_bullet_depths([SimpleNamespace(number_style=style, indent_level=level) for style, level in items]),
            }
            for items in BULLET_INPUTS
        ],
        "row_levels": [
            {
                "rows": [{"label": label, "shift": shift, "has_cell": has_cell, "pair_top": top} for label, shift, has_cell, top in rows],
                "levels": build_row_levels([LevelRow(*row) for row in rows]),
            }
            for rows in ROW_LEVEL_INPUTS
        ],
        "unwrap_order": [
            {
                "lines": [{"id": unit_id, "seq": seq, "pos": pos} for unit_id, seq, pos in lines],
                "order": [line[0] for line in order_unwrapped(lines, lambda line: line[1], lambda line: (line[2],))],
            }
            for lines in UNWRAP_ORDER_INPUTS
        ],
        "pair_link": [
            {
                "sources": sources,
                "pair_of": {str(unit_id): pair_id for unit_id, pair_id in sorted(pair_of.items())},
                "lang_of": None if lang_of is None else {str(unit_id): lang for unit_id, lang in sorted(lang_of.items())},
                "count": count_change_sources(sources, pair_of, lang_of),
            }
            for sources, pair_of, lang_of in PAIR_LINK_INPUTS
        ],
        "unit_change_type": [
            {
                "change_type": change_type, "lang": lang, "unit_lang": unit_lang,
                "read": read_unit_change_type(SimpleNamespace(change_type=change_type, lang=lang), unit_lang) or None,
            }
            for change_type, lang, unit_lang in UNIT_CHANGE_TYPE_INPUTS
        ],
        "pair_plan": [_pair_plan_case(*case) for case in PAIR_PLAN_INPUTS],
        "hidden_links": [_hidden_link_case(*case) for case in HIDDEN_LINK_INPUTS],
        "title_excluded": [_title_excluded_case(case) for case in TITLE_EXCLUDED_INPUTS],
        "identity_text": [{"text": text, "normalized": normalize_identity(text)} for text in IDENTITY_SAMPLES],
        "table_link": [_table_link_case(old, new) for old, new in TABLE_LINK_INPUTS],
        "unwrap_lines": [
            {
                "items": [{"id": item_id, "line": line, "block": block} for item_id, line, block in items],
                "seqs": {str(line): seq for line, seq in sorted(seqs.items())},
                "order": [
                    item[0]
                    for item in order_unwrapped_lines(
                        items, lambda item: item[1], {item[1]: item[2] for item in items}.get, seqs.get
                    )
                ],
            }
            for items, seqs in UNWRAP_LINES_INPUTS
        ],
    }


def render_rule_cases() -> str:
    return json.dumps(build_rule_cases(), ensure_ascii=False, indent=2) + "\n"


def main() -> None:
    OUT.write_text(render_rule_cases(), encoding="utf-8")
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
