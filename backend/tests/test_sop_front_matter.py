"""본문 앞부분(front) · 개정 이력(history) — 저절로 삭제된 줄을 찾는 규칙, 잠금, 사유, 여기부터 본문, 결과물(쪼개기 먼저 설계 §7 R3)."""

import time
from dataclasses import replace
from collections.abc import Sequence
from typing import Any, NamedTuple

import httpx2
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.accept_suggestions import _is_open_unit, _Loaded
from app.sop.models import TargetSentence, Unit, UnitDecision
from app.sop.noise import (
    NOISE_FRONT,
    NOISE_HISTORY,
    NOISE_KINDS,
    NOISE_TOC,
    NoiseLine,
    find_body_starts,
    find_noise_lines,
    find_second_half,
    is_history_heading,
)
from tests.access_helpers import run_in_session, update_row
from tests.docx_factory import (
    TINY_PNG,
    build_docx,
    make_band_table,
    make_drawing_run,
    make_grid_table,
    make_row,
    make_style,
    p,
    tbl,
)
from tests.sop_helpers import (
    AUTHOR,
    create_bundle,
    find_unit,
    get_bundle,
    get_group_by_unit,
    get_view,
    save_group,
    upload,
)
from tests.split_golden.builder import CASES, build_new_bytes, cell
from tests.test_sop_decision_undo import _redo, _undo
from tests.test_sop_new_edit_undo import _push_ids

pytestmark = pytest.mark.usefixtures("clean_sop")

KO, EN, BOTH, NEUTRAL = frozenset({"ko"}), frozenset({"en"}), frozenset({"ko", "en"}), frozenset()


# --- 판정 규칙(순수) ---


def _line(kind: str, text: str, langs: frozenset[str] = KO, **fields) -> NoiseLine:
    return NoiseLine(
        kind=kind, text=text, langs=langs, number=fields.get("number"), level=fields.get("level"),
        is_body=fields.get("is_body", True), is_flow=fields.get("is_flow", True), noise=fields.get("noise"),
    )


def _p(text: str, langs: frozenset[str] = KO, **fields) -> NoiseLine:
    return _line("sentence", text, langs, **fields)


def _h(text: str, langs: frozenset[str] = KO, *, level: int = 1, number: str | None = None, **fields) -> NoiseLine:
    return _line("heading", text, langs, level=level, number=number, **fields)


def _toc(text: str, langs: frozenset[str] = KO) -> NoiseLine:
    return _p(text, langs, noise=NOISE_TOC)


def _table(*cells: str, langs: frozenset[str] = KO) -> list[NoiseLine]:
    return [
        _line("table", "", langs, is_flow=False), *(_line("cell_sentence", cell, langs, is_flow=False) for cell in cells),
    ]


def _find(lines: list[NoiseLine], *, separate: bool = False) -> list[str | None]:
    found = find_noise_lines(lines, separate=separate)
    return [found.get(index) for index in range(len(lines))]


BODY = [_h("1. 목적", number="1."), _p("탱크 세척 방법을 정한다."), _h("2. 범위", number="2."), _p("합성 공정에 적용한다.")]
EN_BODY = [
    _h("1. Purpose", EN, number="1."), _p("This procedure defines how to clean the tank.", EN),
    _h("2. Scope", EN, number="2."), _p("It applies to the synthetic process.", EN),
]


def test_everything_before_chapter_one_is_front_and_contents_stay_contents() -> None:
    front = [
        _p("합성 표준 절차서"), *_table("문서 번호", "SOP-QC-0001", langs=BOTH), *_table("작성", "검토", "승인"),
        _h("Summary of Changes", EN), *_table("개정", "1. 처음 만듦"), _p("목차"),
    ]
    contents = [_toc("1. 목적 ........ 3"), _toc("2. 범위 ........ 3")]

    assert _find([*front, *contents, *BODY]) == [NOISE_FRONT] * len(front) + [None] * (len(contents) + len(BODY))


def test_each_half_of_a_separate_document_drops_its_own_front() -> None:
    korean = [_p("합성 표준 절차서"), *_table("승인", "홍보팀"), _toc("1. 목적 ........ 3")]
    tail = [_p("첨부 1 기록지"), *_table("항목", "온도")]
    english = [_p("Synthetic Standard Procedure", EN), *_table("Approved", langs=EN), _toc("1. Purpose ........ 3", EN)]
    lines = [*korean, *BODY, *tail, *english, *EN_BODY]

    assert _find(lines, separate=True) == [
        *[NOISE_FRONT] * 4, None, *[None] * (len(BODY) + len(tail)), *[NOISE_FRONT] * 3, None, *[None] * len(EN_BODY)
    ]
    assert find_body_starts(lines, separate=True) == [5, 5 + len(BODY) + len(tail) + len(english)]


def test_a_korean_attachment_table_is_not_taken_by_the_second_half() -> None:
    korean = [_p("합성 표준 절차서"), *_table("승인")]
    bilingual = _table("항목 Item", "온도", langs=BOTH)
    english = [_p("Synthetic Standard Procedure", EN), *_table("Approved", langs=EN)]

    found = _find([*korean, *BODY, *bilingual, *english, *EN_BODY], separate=True)

    assert found == [NOISE_FRONT] * 3 + [None] * (len(BODY) + len(bilingual)) + [NOISE_FRONT] * 3 + [None] * len(EN_BODY)


def test_a_leading_figure_of_the_second_run_is_left_alone() -> None:
    # 첫 반쪽 끝의 그림은 어느 쪽인지 알 수 없다 — 사이에 낀 그림은 앞부분이다
    figure = _line("figure", "", NEUTRAL, is_flow=False)
    korean = [_p("합성 표준 절차서"), figure, _p("합성 팀 발행")]
    english = [_p("Synthetic Standard Procedure", EN), figure, _p("Issued by the synthetic team", EN)]

    found = _find([*korean, *BODY, figure, *english, *EN_BODY], separate=True)

    assert found == [NOISE_FRONT] * 3 + [None] * (len(BODY) + 1) + [NOISE_FRONT] * 3 + [None] * len(EN_BODY)


def test_the_second_front_must_have_the_shape_of_the_first() -> None:
    # 첫 반쪽 끝에 이어진 영어 줄과 가를 수 없으면 표시하지 않는다 — 첫 반쪽의 앞부분과 같은 꼴만
    korean = [_p("합성 표준 절차서"), *_table("승인")]
    abbreviations = [_p("QA: Quality Assurance", EN), _p("HEPA: High Efficiency Particulate Air", EN)]
    record = _table("Item", "Value", langs=EN)
    english = [_p("Synthetic Standard Procedure", EN), *_table("Approved", langs=EN)]
    head = [NOISE_FRONT] * 3 + [None] * len(BODY)

    tail = [None] * len(EN_BODY)
    assert _find([*korean, *BODY, *abbreviations, *english, *EN_BODY], separate=True) == [*head, None, None, *[NOISE_FRONT] * 3, *tail]
    assert _find([*korean, *BODY, *record, *english, *EN_BODY], separate=True) == [*head, *[None] * 3, *[NOISE_FRONT] * 3, *tail]
    for run in (abbreviations, record, [*abbreviations, *record, *abbreviations], english[:1]):
        assert _find([*korean, *BODY, *run, *EN_BODY], separate=True) == [*head, *[None] * len(run), *tail]
    # 글뿐인 앞부분은 다른 글과 가를 수 없다
    assert _find([_p("합성 표준 절차서"), *BODY, abbreviations[0], *EN_BODY], separate=True) == [NOISE_FRONT, *[None] * (len(BODY) + 1), *tail]


def test_interleaved_documents_have_one_start() -> None:
    lines = [_p("합성 표준 절차서"), *BODY, _p("Synthetic note", EN), *EN_BODY]

    assert find_body_starts(lines, separate=False) == [1]
    assert _find(lines) == [NOISE_FRONT] + [None] * (len(lines) - 1)


def test_a_one_inside_a_table_is_not_a_start() -> None:
    cells = [_line("table", "", KO, is_flow=False), _line("cell_sentence", "1. 처음 만듦", KO, is_flow=False, number="1.")]

    assert _find([_p("표지"), *cells]) == [None] * 3
    assert _find([_p("표지"), *cells, *BODY]) == [NOISE_FRONT] * 3 + [None] * len(BODY)


def test_a_band_heading_is_a_start() -> None:
    body = [_h("1 목적", number="1"), _p("탱크 세척 방법을 정한다."), _h("2 범위", number="2")]

    assert _find([_p("표지"), *body]) == [NOISE_FRONT, None, None, None]


def test_header_and_footer_lines_are_never_marked() -> None:
    header = _p("합성 머리말", is_body=False)

    history = [_h("개정 이력", number="9."), *_table("개정", "내용")]

    assert _find([header, _p("표지"), *BODY, *history, header]) == [
        None, NOISE_FRONT, *[None] * len(BODY), *[NOISE_HISTORY] * 4, None
    ]


def test_history_before_chapter_one_is_front() -> None:
    assert _find([_h("Revision History", EN), _p("처음 만들었다."), *BODY]) == [NOISE_FRONT] * 2 + [None] * len(BODY)


def test_history_ends_at_a_heading_of_the_same_or_higher_level() -> None:
    history = [
        _h("9. Document Change History", EN, number="9."), _p("개정 내용을 적는다."), _h("9.1 개정 1", level=2, number="9.1"),
        *_table("Rev", "Change", langs=EN),
    ]
    after = [_h("10. 첨부", number="10."), _p("기록지를 붙인다.")]

    assert _find([*BODY, *history, *after]) == [None] * len(BODY) + [NOISE_HISTORY] * len(history) + [None] * 2
    nested = [_h("9. 기록", number="9."), _h("9.1 개정 이력", level=2, number="9.1"), _p("처음 만들었다."), *_table("개정"), *after]
    assert _find([*BODY, *nested]) == [None] * (len(BODY) + 1) + [NOISE_HISTORY] * 4 + [None] * 2


def test_history_is_its_heading_and_one_history_table() -> None:
    # 조금이라도 다른 꼴이면 표시하지 않는다 — 이력 표가 없거나, 다른 표이거나, 사이에 글이 많거나, 다른 절이 시작했거나
    heading, table, after = _h("2. 개정 이력", number="2."), _table("Rev", "Change", langs=EN), _p("기록지를 붙인다.")
    body = [_h("1. 목적", number="1."), _p("탱크 세척 방법을 정한다."), _p("탱크를 비운다."), _h("3. 첨부", number="3.")]
    marked = [NOISE_HISTORY] * 4

    assert _find([*body, heading, *table, after, *_table("항목")]) == [None] * 4 + marked + [None] * 3
    for between in (
        [_p("3. 절차", number="3.")], [_p("부록 A 기록지")], [_p("첨부 1")], [_p("제3장 절차")], [_h("절차")], [_p("가다."), _p("나다."), _p("다다.")],
        [_line("figure", "", NEUTRAL, is_flow=False)],
    ):
        assert _find([*body, heading, *between, *table]) == [None] * (4 + 1 + len(between) + 3)
    assert _find([*body, heading, *_table("항목", "값")]) == [None] * 8
    assert _find([*body, heading, after]) == [None] * 6
    # 이력 절 안의 하위 번호는 끝이 아니다
    assert _find([*body, heading, _p("2.1 처음 만들었다.", number="2.1"), *table]) == [None] * 4 + [NOISE_HISTORY] * 5
    # 한/영 따로 문서에서 다른 언어의 글이 나오면 다른 반쪽이다
    other = [heading, _p("Synthetic Standard Procedure", EN), *_table("Date", langs=EN)]
    assert _find([*body, *other], separate=True) == [None] * 8


def test_no_chapter_one_marks_nothing() -> None:
    lines = [_p("합성 안내문"), *_table("작성"), _h("2. 범위", number="2."), _h("개정 이력"), _p("처음 만들었다.")]

    assert _find(lines) == [None] * len(lines)
    assert find_body_starts(lines, separate=False) == []


def test_a_list_one_inside_a_body_that_starts_elsewhere_marks_nothing() -> None:
    # 5장에서 시작하는 문서의 단계 "1." — 앞의 장을 앞부분으로 지우지 않는다(Review Focus 4)
    numbered = [_h("5. 절차", number="5."), _p("탱크를 비운다."), _p("1. 전원을 켠다.", number="1.")]
    clauses = [_p("5.1 탱크를 비운다.", number="5.1"), _p("1. 전원을 켠다.", number="1.")]
    # 번호 없는 장 제목 아래의 단계도 본문 시작이 아니다
    unnumbered = [_h("목적"), _p("탱크 세척 방법을 정한다."), _h("절차"), _p("1. 전원을 켠다.", number="1.")]
    deeper = [_h("절차"), _h("1. 준비", level=2, number="1."), _p("탱크를 비운다.")]

    for lines in (numbered, clauses, unnumbered, deeper):
        assert _find(lines) == [None] * len(lines)
        assert find_body_starts(lines, separate=False) == []


def test_front_titles_and_dates_do_not_hide_chapter_one() -> None:
    front = [_h("승인"), _p("2026.01.02 작성", number="2026.01.02"), _p("01 개정", number="01"), _h("개정 이력")]

    assert _find([*front, *BODY]) == [NOISE_FRONT] * 4 + [None] * len(BODY)
    # 장 번호를 글로만 쓴 문서 — 제목이 없으면 번호 문단이 본문 시작이다
    typed = [_p("1. 목적", number="1."), _p("글이다."), _p("2. 범위", number="2.")]
    assert _find([_p("표지"), *typed]) == [NOISE_FRONT, None, None, None]
    # 단계 목록("1." 바로 뒤 "2.", 마침표로 끝난 글, 앞에 문장)은 장이 아니다
    assert _find([_p("표지"), _p("1. 전원 켜기", number="1."), _p("2. 압력 확인", number="2.")]) == [None] * 3
    assert _find([_p("표지"), _p("1. 전원을 켠다.", number="1."), _p("글이다."), _p("2. 범위", number="2.")]) == [None] * 4
    assert _find([_p("표지"), _p("탱크를 비운다."), *typed]) == [None] * 5
    # 마침표 없이 끝난 한글 문장과 긴 글도 문장이다
    assert _find([_p("표지"), _p("1. 전원을 켠다", number="1."), _p("글"), _p("2. 압력을 확인한다", number="2.")]) == [None] * 4
    for text in ("탱크를 비운다", "물을 채울 것", "긴 글 " * 40):
        assert _find([_p("표지"), _p(text), *typed]) == [None] * 5


def test_more_front_than_body_marks_nothing() -> None:
    front = [_p(f"표지 글 {n}") for n in "가나다라마"]

    assert _find([*front, *BODY]) == [None] * 9
    assert _find([*front[:4], *BODY]) == [NOISE_FRONT] * 4 + [None] * 4
    # 문장은 둘까지 — 개정 요약 아래의 문장은 세지 않는다
    prose = [_p(f"합성 안내 {n}이다.") for n in "가나다"]
    assert _find([*prose, *BODY]) == [None] * 7
    assert _find([*prose[:2], *BODY]) == [NOISE_FRONT] * 2 + [None] * 4
    assert _find([_h("Summary of Changes", EN), *prose, *BODY]) == [NOISE_FRONT] * 4 + [None] * 4



@pytest.mark.parametrize(
    "text",
    ["Summary of Change", "SUMMARY OF CHANGES", "Revision History", "Document Change History", "개정 이력", "변경이력",
     "9. Document Change History", "변경 이력 (Revision History)", "개정 이력 / Revision History:"],
)
def test_history_headings(text: str) -> None:
    assert is_history_heading(text)


@pytest.mark.parametrize(
    "text",
    ["변경 관리", "Change Control", "개정 이력 관리 절차", "Revision", "", "개정 이력 " * 60, "6. 변경 관리 (변경 이력)", "변경 이력 / 승인 기록"],
)
def test_other_headings_are_not_history(text: str) -> None:
    assert not is_history_heading(text)


def test_noise_kinds_fit_the_column() -> None:
    assert NOISE_KINDS == (NOISE_TOC, NOISE_FRONT, NOISE_HISTORY) == ("toc", "front", "history")
    assert max(map(len, NOISE_KINDS)) <= 8


# --- 올린 문서 (통합) ---

STYLES = make_style("Heading1", "heading 1", outline=0) + make_style("TOC1", "toc 1")
PICTURE, SECOND_PICTURE = (f"<w:p>{make_drawing_run(name)}</w:p>" for name in ("image1.png", "image2.png"))
TITLE, EN_TITLE = "합성 표준 절차서", "Synthetic Standard Procedure"
CAPTION = "그림 1. 합성 로고"
PURPOSE, SCOPE = "탱크 세척 방법을 정한다.", "합성 공정에 적용한다."
FRONT_BODY = (
    p(TITLE) + p(EN_TITLE) + tbl([["문서 번호", "제목"], ["SOP-QC-0001", "합성 세척 절차"]])
    + PICTURE + p(CAPTION, "Caption") + SECOND_PICTURE
    + p("Summary of Changes", "Heading1") + p("1. 목적 ........ 3", "TOC1") + p("2. 범위 ........ 3", "TOC1")
)
MAIN_BODY = (
    p("1. 목적", "Heading1") + p(PURPOSE) + tbl([["항목", "값"], ["온도", "측정"]]) + PICTURE
    + p("2. 범위", "Heading1") + p(SCOPE)
)
HISTORY_BODY = p("9. 개정 이력", "Heading1") + p("처음 만들었다.") + tbl([["개정", "내용"], ["01", "제정"]])
FULL_BODY = FRONT_BODY + MAIN_BODY + HISTORY_BODY
FRONT_TEXTS = [TITLE, EN_TITLE, "문서 번호", "제목", "SOP-QC-0001", "합성 세척 절차", CAPTION, "Summary of Changes"]
HISTORY_TEXTS = ["9. 개정 이력", "처음 만들었다.", "개정", "내용", "01", "제정"]
TOC_TEXTS = ["1. 목적 ........ 3", "2. 범위 ........ 3"]


class Fixture(NamedTuple):
    bundle_id: int
    doc_id: int
    view: dict


def _setup(client: TestClient, body: str = FULL_BODY, side: str = "old", **parts) -> Fixture:
    bundle_id = create_bundle(client, is_synthetic=True)["id"]
    data = build_docx(body, styles=STYLES, media={"image1.png": TINY_PNG, "image2.png": TINY_PNG}, **parts)
    response = upload(client, bundle_id, data, "SYNTHETIC_SOP-FM_Front.docx", side=side, doc_type="sop" if side == "new" else None)
    assert response.status_code == 201 and response.json()["status"] == "ready", response.text
    doc_id = response.json()["id"]
    return Fixture(bundle_id, doc_id, get_view(client, bundle_id, doc_id))


def _view(client: TestClient, fx: Fixture) -> dict:
    return get_view(client, fx.bundle_id, fx.doc_id)


def _edit(client: TestClient, fx: Fixture, op: dict) -> httpx2.Response:
    return client.post(
        f"/api/bundles/{fx.bundle_id}/documents/{fx.doc_id}/edits",
        json={"revision": _view(client, fx)["document"]["revision"], "op": op}, headers=AUTHOR,
    )


def _step(client: TestClient, fx: Fixture, action: str) -> dict:
    response = client.post(
        f"/api/bundles/{fx.bundle_id}/documents/{fx.doc_id}/edits/{action}",
        json={"revision": _view(client, fx)["document"]["revision"]}, headers=AUTHOR,
    )
    assert response.status_code == 200, response.text
    return response.json()


def _code(response: httpx2.Response) -> tuple[int, str]:
    return response.status_code, response.json()["detail"]["code"]


def _noise(view: dict) -> dict[int, str]:
    """표시가 붙은 단위 → 종류."""
    return {unit["id"]: unit["noise_kind"] for unit in view["units"] if unit["noise_kind"] is not None}


def _texts(view: dict, kind: str) -> list[str]:
    """그 종류 표시가 붙은 글 단위의 글(원문 순)."""
    return [unit["text"] for unit in view["units"] if unit["noise_kind"] == kind and unit["text"]]


def _load_written_units() -> list[int]:
    async def _load(session: AsyncSession) -> list[int]:
        return list(await session.scalars(select(TargetSentence.new_unit_id).where(TargetSentence.new_unit_id.is_not(None))))

    return run_in_session(_load)


def test_front_lines_leave_the_rows_and_make_no_new_sentences(client: TestClient) -> None:
    fx = _setup(client)
    assert (_texts(fx.view, NOISE_FRONT), _texts(fx.view, NOISE_HISTORY)) == (FRONT_TEXTS, HISTORY_TEXTS)
    assert _texts(fx.view, NOISE_TOC) == TOC_TEXTS
    # 판단 줄은 본문의 제목 둘 · 문장 둘 · 표 하나 · 그림 하나뿐이다(진행은 그림을 따로 센다).
    # 아무도 정하지 않은 1수준 제목 둘은 제외(제목)이라 진행 숫자에 들지 않는다(v1.6.50 F8-R3 · D11)
    progress = get_bundle(client, fx.bundle_id)["progress"]
    assert (progress["total"], progress["figures_total"]) == (3, 1)
    title = find_unit(fx.view, TITLE)
    body = {"action": "delete", "reason": "합성", "units": [{"unit_id": title["id"], "revision": 1}]}
    refused = client.post(f"/api/bundles/{fx.bundle_id}/decisions/bulk", json=body, headers=AUTHOR)
    assert _code(refused) == (422, "noise_unit")

    written = _setup(client, side="new")
    noise = _noise(written.view)
    assert _texts(written.view, NOISE_FRONT) == FRONT_TEXTS and _texts(written.view, NOISE_HISTORY) == HISTORY_TEXTS
    # 새로 올린 문서는 본문의 제목도 새 문장을 갖는다(v1.6.50 F8-R1) — 저절로 삭제된 줄만 만들지 않는다
    assert sorted(_load_written_units()) == sorted(unit["id"] for unit in written.view["units"] if unit["id"] not in noise)
    assert {unit["kind"] for unit in written.view["units"] if unit["id"] not in noise} >= {"heading"}


def test_header_and_footer_are_never_front(client: TestClient) -> None:
    fx = _setup(client, headers=[p("합성 머리말") + tbl([["합성 머리 칸", "1"]])], footers=[p("합성 꼬리말")])

    for text in ("합성 머리말", "합성 머리 칸", "합성 꼬리말"):
        assert find_unit(fx.view, text)["noise_kind"] is None
    assert _texts(fx.view, NOISE_FRONT) == FRONT_TEXTS


def test_a_table_carries_its_mark_to_cells_and_captions(client: TestClient) -> None:
    fx = _setup(client)
    noise = _noise(fx.view)
    by_id = {unit["id"]: unit for unit in fx.view["units"]}

    bundles = [unit for unit in fx.view["units"] if unit["kind"] in ("table", "figure")]
    assert [unit["noise_kind"] for unit in bundles] == ["front", "front", "front", None, None, "history"]
    grouped = [unit for unit in fx.view["units"] if unit["group_unit_id"] is not None]
    assert {unit["kind"] for unit in grouped} == {"cell_sentence", "caption"}
    assert all(noise.get(unit["id"]) == by_id[unit["group_unit_id"]]["noise_kind"] for unit in grouped)


def test_front_lines_never_pair(client: TestClient) -> None:
    body = (
        p(TITLE) + p(EN_TITLE)
        + "".join(p(text, "Heading1" if text[0] == "1" else None) for text in (
            "1. 목적", "1. Purpose", "탱크를 비운다.", "Drain the tank.", "밸브를 닫는다.", "Close the valve.",
        ))
        + p("2. 범위", "Heading1") + p("2. Scope", "Heading1")
    )
    fx = _setup(client, body)
    pairs = {unit["text"]: unit["pair_id"] for unit in fx.view["units"]}

    assert _texts(fx.view, NOISE_FRONT) == [TITLE, EN_TITLE]
    assert (pairs[TITLE], pairs[EN_TITLE]) == (None, None)
    assert pairs["탱크를 비운다."] == pairs["Drain the tank."] is not None
    ids = [find_unit(fx.view, text)["id"] for text in (TITLE, EN_TITLE)]
    response = client.post(
        f"/api/bundles/{fx.bundle_id}/documents/{fx.doc_id}/pairs",
        json={"revision": fx.view["document"]["revision"], "unit_ids": ids}, headers=AUTHOR,
    )
    assert _code(response) == (422, "toc_line_locked")


def test_numbers_return_with_a_restored_line(client: TestClient) -> None:
    fx = _setup(client)
    heading = find_unit(fx.view, "9. 개정 이력")
    assert heading["number"] is None

    assert _edit(client, fx, {"type": "clear_noise", "unit_ids": [heading["id"]]}).status_code == 200

    assert find_unit(_view(client, fx), "9. 개정 이력")["number"]["value"] == "9."


@pytest.mark.usefixtures("legacy_split_rule")
def test_documents_of_rule_1_get_no_front_marks(client: TestClient) -> None:
    fx = _setup(client)

    assert _texts(fx.view, NOISE_TOC) == TOC_TEXTS and set(_noise(fx.view).values()) == {NOISE_TOC}


def _kinds(view: dict, kind: str) -> list[dict]:
    return [unit for unit in view["units"] if unit["kind"] == kind]


def _build_locked_ops(view: dict) -> dict[str, dict]:
    title, en_title, caption = (find_unit(view, text) for text in (TITLE, EN_TITLE, CAPTION))
    front_table, front_figure, second_figure = [unit for unit in view["units"] if unit["kind"] in ("table", "figure")][:3]
    body_figure = _kinds(view, "figure")[2]
    return {
        "split": {"type": "split", "unit_id": title["id"], "at": 3},
        "merge": {"type": "merge", "unit_ids": [title["id"], find_unit(view, PURPOSE)["id"]]},
        "carve": {"type": "carve", "block_id": title["spans"][0][0], "start": 0, "end": 2},
        "move_boundary": {"type": "move_boundary", "left_unit_id": title["id"], "right_unit_id": en_title["id"], "at": 3},
        "set_layout_table": {"type": "set_layout_table", "table_id": front_table["table_id"], "is_layout": True},
        "attach_caption": {"type": "attach_caption", "unit_id": en_title["id"], "bundle_unit_id": body_figure["id"]},
        "attach_to_front": {
            "type": "attach_caption", "unit_id": find_unit(view, PURPOSE)["id"], "bundle_unit_id": second_figure["id"],
        },
        "detach_caption": {"type": "detach_caption", "unit_id": caption["id"]},
        "set_first_row_caption": {"type": "set_first_row_caption", "table_unit_id": front_table["id"], "caption": True},
        "group_figures": {"type": "group_figures", "unit_ids": [front_figure["id"], body_figure["id"]]},
        "ungroup_figures": {"type": "ungroup_figures", "unit_id": front_figure["id"]},
        "switch_language": {"type": "switch_language", "unit_id": title["id"], "lang": "en"},
        "unmerge": {"type": "unmerge", "unit_id": title["id"]},
        "set_heading": {"type": "set_heading", "unit_ids": [title["id"]], "heading": True},
        "set_indents": {"type": "set_indents", "units": [{"unit_id": title["id"], "indent_shift": 1}]},
        "set_number": {"type": "set_number", "unit_id": title["id"], "number": "1"},
    }


# 이미 다른 코드로 막던 편집은 그 코드 그대로다
LOCK_CODES = {"set_heading": "heading_shift_kind", "set_indents": "invalid_unit_kind", "set_number": "invalid_unit_kind"}
LOCKED = (
    "split", "merge", "carve", "move_boundary", "set_layout_table", "attach_caption", "attach_to_front", "detach_caption",
    "set_first_row_caption", "group_figures", "ungroup_figures", "switch_language", "unmerge", "set_heading", "set_indents",
    "set_number",
)


@pytest.mark.parametrize("side", ["old", "new"])
@pytest.mark.parametrize("name", LOCKED)
def test_deleted_lines_are_locked(client: TestClient, name: str, side: str) -> None:
    fx = _setup(client, side=side)
    op = _build_locked_ops(fx.view)[name]

    response = _edit(client, fx, op)

    assert _code(response) == (422, LOCK_CODES.get(name, "toc_line_locked")), response.text
    assert _view(client, fx)["units"] == fx.view["units"]


def test_a_deleted_line_locks_its_unwrapped_table(client: TestClient) -> None:
    fx = _setup(client)
    table_id = next(unit["table_id"] for unit in _kinds(fx.view, "table") if unit["noise_kind"] is None)
    assert _edit(client, fx, {"type": "set_layout_table", "table_id": table_id, "is_layout": True}).status_code == 200
    cells = [unit["id"] for unit in _view(client, fx)["units"] if unit["table_id"] == table_id]
    update_row(Unit, cells[0], noise_kind=NOISE_FRONT)

    for op in (
        {"type": "reorder_unwrapped", "table_id": table_id, "unit_ids": cells[::-1]},
        {"type": "set_layout_table", "table_id": table_id, "is_layout": False},
    ):
        assert _code(_edit(client, fx, op)) == (422, "toc_line_locked")


def test_a_band_heading_of_the_history_stays_a_heading(client: TestClient) -> None:
    body = make_band_table("1", "목적") + p(PURPOSE) + p(SCOPE) + make_band_table("9", "개정 이력") + p("처음 만들었다.") + tbl([["개정"], ["01"]])
    fx = _setup(client, body)
    band = find_unit(fx.view, "9 개정 이력")
    assert (band["noise_kind"], _texts(fx.view, NOISE_HISTORY)) == (NOISE_HISTORY, ["9 개정 이력", "처음 만들었다.", "개정", "01"])

    response = _edit(client, fx, {"type": "set_layout_table", "table_id": band["table_id"], "is_layout": False})

    assert _code(response) == (422, "toc_line_locked")


def test_a_band_inside_a_table_locks_the_unwrapping(client: TestClient) -> None:
    inner = make_band_table("1", "합성 안쪽")
    table = make_grid_table(2, make_row(["조제", cell(p("앞 글이다."), inner, p("뒤 글이다."))]))
    fx = _setup(client, p("1. 목적", "Heading1") + table)
    outer = next(unit for unit in _kinds(fx.view, "table") if unit["pos_seq"] == min(u["pos_seq"] for u in _kinds(fx.view, "table")))
    band = next(unit for unit in fx.view["units"] if unit["kind"] == "table" and unit["id"] != outer["id"])
    update_row(Unit, band["id"], noise_kind=NOISE_FRONT)

    response = _edit(client, fx, {"type": "set_layout_table", "table_id": outer["table_id"], "is_layout": True})

    assert _code(response) == (422, "toc_line_locked")


def test_the_reference_lines_of_the_korean_half_are_not_front(client: TestClient) -> None:
    body = (
        p(TITLE) + tbl([["승인"]]) + p("1. 목적", "Heading1") + p(PURPOSE) + p(SCOPE) + p("2. Reference", "Heading1")
        + p("SOP-QC-0012 Cleaning of tanks") + p(EN_TITLE) + tbl([["Approved by the synthetic team"]])
        + p("1. Purpose", "Heading1") + p("This procedure defines how to clean the tank.") + p("2. Reference", "Heading1")
        + p("It applies to the synthetic process.")
    )
    fx = _setup(client, body)
    assert fx.view["document"]["language_layout"] == "ko_en_separate"

    assert _texts(fx.view, NOISE_FRONT) == [TITLE, "승인", EN_TITLE, "Approved by the synthetic team"]
    assert find_unit(fx.view, "SOP-QC-0012 Cleaning of tanks")["lang"] == "ref"
    assert {find_unit(fx.view, text)["lang"] for text in (EN_TITLE, "Approved by the synthetic team")} == {"en"}


H1 = "Heading1"
STEPS = p("1. 전원을 켠다.") + p("2. 압력을 확인한다.")
KO_CHAPTERS = p("1. 목적", H1) + p(PURPOSE) + p("2. 범위", H1) + p(SCOPE)
EN_HALF = (
    p(EN_TITLE) + p("1. Purpose", H1) + p("This procedure defines how to clean the tank.") + p("2. Scope", H1)
    + p("It applies to the synthetic process.")
)
# 검토에서 잘못 지운 꼴 — 번호 1이 장이 아닌 문서, 한글 반쪽에 "1."이 없는 문서, 개정 이력이 뒤 절을 먹던 문서. 아무것도 표시하지 않는다
DOUBTFUL = {
    "chapters 1.0": p("표지") + "".join(p(text, H1) for text in ("1.0 PURPOSE", "2.0 SCOPE", "3.0 PROCEDURE")) + STEPS,
    "typed chapters 1.0": p("Cover") + p("1.0 PURPOSE") + p("Clean it.") + p("2.0 PROCEDURE") + p("1. Open the valve.") + p("2. Close it."),
    "chapters by name": p("표지") + p("목적") + p(PURPOSE) + p("절차") + p("1. 전원 켜기") + p("켠다") + p("2. 압력 확인"),
    "chapters 제N장": p("표지") + p("제1장 목적") + p(PURPOSE) + p("제2장 절차") + STEPS,
    "articles 제N조": p("표지") + p("제1조(목적) 이 절차는 정한다.") + p("제2조(절차)") + STEPS,
    "roman": p("표지") + p("I. 목적") + p(PURPOSE) + p("II. 절차") + STEPS,
    "unicode roman": p("표지") + p("Ⅰ. 목적") + p("Ⅱ. 절차") + STEPS,
    "letters": p("표지") + p("A. 목적") + p("B. 절차") + STEPS,
    "parentheses": p("표지") + p("1) 목적") + p("2) 절차") + STEPS,
    "no dot": p("표지") + p("1 목적", H1) + p(PURPOSE) + p("2 범위", H1) + STEPS,
    "no dot typed": p("표지") + p("1 목적") + p("2 범위") + STEPS,
    "dashes": p("표지") + p("1-1 목적") + p("2-1 절차") + STEPS,
    "chapter zero": p("표지") + p("0. 일반 사항", H1) + p("모두에 적용한다.") + KO_CHAPTERS,
    "attachment 1 after unnumbered headings": p("목적", H1) + p(PURPOSE) + p("첨부", H1) + p("1. 기록지", H1) + p("기록") + p("2. 점검표", H1),
    "attachment 1 after 5": p("5 절차") + p(PURPOSE) + p("1. 기록지", H1) + p("기록") + p("2. 점검표", H1),
    "body in a table": tbl([["목적", PURPOSE], ["범위", SCOPE]]) + p("1. 첨부 목록", H1) + p("기록") + p("2. 점검표", H1),
    "cover with numbered notes": p("주의 사항") + p("1. 이 문서는 대외비이다.") + p("2. 복사하지 않는다.") + KO_CHAPTERS,
    "separate, unnumbered Korean half": p(TITLE) + p("목적", H1) + p(PURPOSE) + p("절차", H1) + p(SCOPE) + EN_HALF,
    "separate, Korean half by name": p(TITLE) + p("세척 개요") + p(PURPOSE) + p("세척 순서") + p(SCOPE) + EN_HALF,
    "separate, Korean half 제N장": p(TITLE) + p("제1장 목적", H1) + p(PURPOSE) + p("제2장 절차", H1) + p(SCOPE) + EN_HALF,
    "separate, Korean half 1.0": p(TITLE) + p("1.0 목적") + p(PURPOSE) + p("2.0 절차") + p(SCOPE) + EN_HALF,
    "history before typed chapters": p("1. 목적", H1) + p(PURPOSE) + p("2. 개정 이력", H1) + p("3. 절차") + p("3.1 탱크를 비운다.") + p("4. 첨부") + p("기록한다."),
    "history before an appendix": p("1. 목적", H1) + p(PURPOSE) + p("2. 개정 이력", H1) + p("부록 A 기록지") + tbl([["변경", "값"]]),
    "history of a policy": p("1. 목적", H1) + p(PURPOSE) + p("5. 변경 이력", H1) + p("변경 이력은 QA가 관리한다."),
    "history in parentheses": p("1. 목적", H1) + p(PURPOSE) + p("6. 변경 관리 (변경 이력)", H1) + p("QA가 승인한다.") + tbl([["변경", "일자"]]),
    "history before a typed English half": KO_CHAPTERS + p("3. 개정 이력", H1) + EN_HALF.replace('<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>', ""),
}


@pytest.mark.parametrize("name", DOUBTFUL)
def test_doubtful_documents_are_left_alone(client: TestClient, name: str) -> None:
    fx = _setup(client, DOUBTFUL[name])

    assert _noise(fx.view) == {}


# --- 사유 (set_noise_reason · clear_noise) ---

REASON = "합성 사유 — 새 문서에는 표지가 없다."


def _reasons(view: dict) -> dict[str, str]:
    """사유가 적힌 단위의 글(글이 없으면 종류) → 사유."""
    return {unit["text"] or unit["kind"]: unit["noise_reason"] for unit in view["units"] if unit["noise_reason"]}


def _write_reason(client: TestClient, fx: Fixture, *unit_ids: int, reason: str = REASON) -> httpx2.Response:
    return _edit(client, fx, {"type": "set_noise_reason", "unit_ids": list(unit_ids), "reason": reason})


def test_reason_is_one_edit_and_undoes(client: TestClient) -> None:
    fx = _setup(client)
    ids = [find_unit(fx.view, text)["id"] for text in (TITLE, EN_TITLE)]
    assert _reasons(fx.view) == {}

    response = _write_reason(client, fx, *ids, reason=f"  {REASON} ")

    assert response.status_code == 200, response.text
    written = {TITLE: REASON, EN_TITLE: REASON}
    assert _reasons(_view(client, fx)) == written
    assert _step(client, fx, "undo")["op"] == "set_noise_reason"
    assert _reasons(_view(client, fx)) == {}
    _step(client, fx, "redo")
    assert _reasons(_view(client, fx)) == written
    # 같은 글은 바뀐 것이 없고, 빈 글은 정한 문구로 돌린다
    revision = _view(client, fx)["document"]["revision"]
    assert _write_reason(client, fx, *ids).json()["document_revision"] == revision
    assert _write_reason(client, fx, ids[0], reason=" ").status_code == 200
    assert _reasons(_view(client, fx)) == {EN_TITLE: REASON}
    assert _noise(_view(client, fx)) == _noise(fx.view)


def test_a_bundle_takes_its_members_along(client: TestClient) -> None:
    fx = _setup(client)
    table = next(unit for unit in _kinds(fx.view, "table") if unit["noise_kind"] == NOISE_FRONT)
    figure = next(unit for unit in _kinds(fx.view, "figure") if unit["noise_kind"] == NOISE_FRONT)
    cells = ["문서 번호", "제목", "SOP-QC-0001", "합성 세척 절차"]

    assert _write_reason(client, fx, table["id"]).status_code == 200
    assert _reasons(_view(client, fx)) == dict.fromkeys(["table", *cells], REASON)
    # 칸 하나만 골라도 표와 함께다
    assert _edit(client, fx, {"type": "clear_noise", "unit_ids": [find_unit(fx.view, "제목")["id"]]}).status_code == 200
    view = _view(client, fx)
    assert _reasons(view) == {} and not {table["id"], *(find_unit(view, text)["id"] for text in cells)} & set(_noise(view))
    assert _edit(client, fx, {"type": "clear_noise", "unit_ids": [figure["id"]]}).status_code == 200
    assert find_unit(_view(client, fx), CAPTION)["noise_kind"] is None
    for _ in range(3):
        _step(client, fx, "undo")
    assert _view(client, fx)["units"] == fx.view["units"]


def test_reason_needs_a_noise_line(client: TestClient) -> None:
    fx = _setup(client)
    ids = [find_unit(fx.view, text)["id"] for text in (TITLE, PURPOSE)]

    response = _write_reason(client, fx, *ids)

    assert (_code(response), response.json()["detail"]["unit_ids"]) == ((422, "not_a_noise_line"), ids[1:])
    assert _reasons(_view(client, fx)) == {}
    assert _write_reason(client, fx, ids[0], reason="가" * 2001).status_code == 422
    assert _write_reason(client, fx, ids[0], reason="가\x00").status_code == 422


def test_clear_noise_empties_the_reason_and_undo_brings_it_back(client: TestClient) -> None:
    fx = _setup(client)
    title = find_unit(fx.view, TITLE)["id"]
    assert _write_reason(client, fx, title).status_code == 200

    assert _edit(client, fx, {"type": "clear_noise", "unit_ids": [title]}).status_code == 200
    assert _reasons(_view(client, fx)) == {} and title not in _noise(_view(client, fx))

    _step(client, fx, "undo")
    view = _view(client, fx)
    assert _reasons(view) == {TITLE: REASON} and _noise(view)[title] == NOISE_FRONT
    _step(client, fx, "redo")
    assert _reasons(_view(client, fx)) == {}


def test_noise_reasons_are_not_recent_remarks(client: TestClient) -> None:
    fx = _setup(client)
    assert _write_reason(client, fx, find_unit(fx.view, TITLE)["id"]).status_code == 200

    response = client.get("/api/sop/remarks/recent", headers=AUTHOR)

    assert response.status_code == 200, response.text
    assert REASON not in {remark["text"] for remark in response.json()}


# --- 여기부터 본문 (start_body) ---


def _setup_case(client: TestClient, key: str, side: str = "old", bundle_id: int | None = None) -> Fixture:
    """정답 문서 하나를 올린다 — 꼴은 split_golden/builder.py."""
    if bundle_id is None:
        bundle_id = create_bundle(client, is_synthetic=True)["id"]
    case = CASES[key]
    data = case.build() if side == "old" else build_new_bytes(case)
    response = upload(client, bundle_id, data, f"SYNTHETIC_{key}_{side}.docx", side=side, doc_type="sop" if side == "new" else None)
    assert response.status_code == 201, response.text
    doc_id = response.json()["id"]
    return Fixture(bundle_id, doc_id, get_view(client, bundle_id, doc_id))


def _start_body(client: TestClient, fx: Fixture, text: str, occurrence: int = 1) -> httpx2.Response:
    return _edit(client, fx, {"type": "start_body", "unit_id": find_unit(_view(client, fx), text, occurrence)["id"]})


def _clear(client: TestClient, fx: Fixture, *texts: str) -> None:
    ids = [find_unit(_view(client, fx), text)["id"] for text in texts]
    response = _edit(client, fx, {"type": "clear_noise", "unit_ids": ids})
    assert response.status_code == 200, response.text


def _marked(view: dict, kind: str) -> list[int]:
    return [unit["id"] for unit in view["units"] if unit["noise_kind"] == kind]


@pytest.mark.parametrize("side", ["old", "new"])
def test_start_body_marks_everything_before_it(client: TestClient, side: str) -> None:
    fx = _setup_case(client, "G17", side)
    assert _noise(fx.view) == {}

    response = _start_body(client, fx, "2. 범위")

    assert response.status_code == 200, response.text
    view = _view(client, fx)
    assert _texts(view, NOISE_FRONT) == ["합성 안내문", "작성", "검토"]
    assert len(_noise(view)) == 4  # 표 단위까지
    if side == "new":
        assert not set(_noise(view)) & set(_load_written_units())


def test_start_body_clears_front_marks_after_it(client: TestClient) -> None:
    fx = _setup_case(client, "G14")
    title = find_unit(fx.view, "합성 표준 절차서")
    assert _write_reason(client, fx, find_unit(fx.view, "Summary of Changes")["id"]).status_code == 200
    _clear(client, fx, "합성 표준 절차서")

    assert _start_body(client, fx, "합성 표준 절차서").status_code == 200

    view = _view(client, fx)
    assert (_texts(view, NOISE_FRONT), _texts(view, NOISE_TOC)) == ([], TOC_TEXTS)
    assert _reasons(view) == {}
    _step(client, fx, "undo")
    assert _reasons(_view(client, fx)) == {"Summary of Changes": REASON}
    # 가운데 줄 — 앞은 앞부분 그대로, 바로 뒤로 이어진 앞부분만 비운다
    _clear(client, fx, "Summary of Changes")
    before = [unit_id for unit_id in _marked(fx.view, NOISE_FRONT) if unit_id != title["id"]]
    heading = find_unit(fx.view, "Summary of Changes")["id"]

    assert _start_body(client, fx, "Summary of Changes").status_code == 200

    marked = _marked(_view(client, fx), NOISE_FRONT)
    assert marked == [title["id"], *before[: before.index(heading)]]


def test_start_body_moves_the_start_later(client: TestClient) -> None:
    fx = _setup_case(client, "G14")

    assert _start_body(client, fx, "2. 범위").status_code == 200

    view = _view(client, fx)
    assert _texts(view, NOISE_FRONT)[-2:] == ["1. 목적", "탱크 세척 방법을 정한다."]
    assert len(_marked(view, NOISE_FRONT)) == len(_marked(fx.view, NOISE_FRONT)) + 2


def test_start_body_in_the_second_half_stays_in_it(client: TestClient) -> None:
    fx = _setup_case(client, "G15")
    english = ["Synthetic Standard Procedure", "Approved", "Synthetic team"]
    korean = [text for text in _texts(fx.view, NOISE_FRONT) if text not in english]
    body = ["1. Purpose", "This procedure defines how to clean the tank."]

    assert _start_body(client, fx, "2. Scope").status_code == 200
    assert _texts(_view(client, fx), NOISE_FRONT) == [*korean, *english, *body]
    # 다시 앞으로 — 앞부분이 된 1장을 삭제 취소하고 그 줄에서 시작한다(둘째 반쪽의 앞부분은 남는다)
    _clear(client, fx, "1. Purpose")
    assert _start_body(client, fx, "1. Purpose").status_code == 200
    assert _texts(_view(client, fx), NOISE_FRONT) == [*korean, *english]
    _clear(client, fx, "Synthetic Standard Procedure")
    assert _start_body(client, fx, "Synthetic Standard Procedure").status_code == 200
    assert _texts(_view(client, fx), NOISE_FRONT) == korean
    assert _texts(_view(client, fx), NOISE_TOC) == _texts(fx.view, NOISE_TOC)


def test_start_body_in_the_first_half_leaves_the_second_alone(client: TestClient) -> None:
    fx = _setup_case(client, "G15")
    english = ["Synthetic Standard Procedure", "Approved", "Synthetic team"]

    # 첫 반쪽의 마지막 글 줄 — 바로 뒤의 앞부분은 둘째 반쪽의 것이다
    response = _start_body(client, fx, "첨부 1 기록지")

    assert response.status_code == 200, response.text
    view = _view(client, fx)
    assert _texts(view, NOISE_FRONT)[-3:] == english
    assert find_unit(view, "합성 공정에 적용한다.")["noise_kind"] == NOISE_FRONT
    assert {find_unit(view, text)["noise_kind"] for text in ("항목", "1. Purpose", "2. Scope")} == {None}


def test_start_body_is_one_undo(client: TestClient) -> None:
    fx = _setup_case(client, "G14")
    assert _start_body(client, fx, "2. 범위").status_code == 200
    after = _view(client, fx)

    assert _step(client, fx, "undo")["op"] == "start_body"
    assert _view(client, fx)["units"] == fx.view["units"]
    _step(client, fx, "redo")
    assert _view(client, fx)["units"] == after["units"]
    # 이미 시작하는 줄이면 바뀐 것이 없다
    revision = after["document"]["revision"] + 2
    assert _start_body(client, fx, "2. 범위").json()["document_revision"] == revision


def test_start_body_and_clear_undo_to_one_new_sentence_each(client: TestClient) -> None:
    # New — 여기부터 본문 · 삭제 취소의 되돌리기(문서 기록 · Assign 단계 모두)가 새 문장을 단위마다 하나로 돌린다
    fx = _setup_case(client, "G14", "new")
    own = {unit["id"] for unit in fx.view["units"]}

    def load_own() -> list[int]:
        return sorted(unit_id for unit_id in _load_written_units() if unit_id in own)

    title = find_unit(fx.view, "합성 표준 절차서")["id"]
    ops = [
        {"type": "start_body", "unit_id": find_unit(fx.view, "2. 범위")["id"]},
        {"type": "clear_noise", "unit_ids": [title]},
        {"type": "start_body", "unit_id": title},
    ]
    states = [load_own()]
    for number, op in enumerate(ops, start=11):
        response = client.post(
            f"/api/bundles/{fx.bundle_id}/documents/{fx.doc_id}/edits", headers=AUTHOR,
            json={"revision": _view(client, fx)["document"]["revision"], "op": op, "undo": {"session": "s1"}},
        )
        assert response.status_code == 200, response.text
        states.append(load_own())
        # sqlite가 지운 id를 다시 쓰면 중복이 가려진다
        _push_ids(client, fx.bundle_id, number)
    assert len({tuple(state) for state in states}) == 4

    for step, names in (("step", ("undo", "redo", "undo")), ("edit", ("redo", "undo"))):
        for name in names:
            order = states[-2::-1] if name == "undo" else states[1:]
            for state in order:
                if step == "edit":
                    _step(client, fx, name)
                else:
                    moved = (_undo if name == "undo" else _redo)(client, fx.bundle_id)
                    assert moved.status_code == 200, moved.text
                assert load_own() == state


def test_start_body_refuses_a_decided_line(client: TestClient) -> None:
    fx = _setup_case(client, "G17")
    notice = find_unit(fx.view, "합성 안내문")
    body = {"action": "delete", "reason": "합성", "units": [{"unit_id": notice["id"], "revision": 1}]}
    assert client.post(f"/api/bundles/{fx.bundle_id}/decisions/bulk", json=body, headers=AUTHOR).status_code == 200

    refused = _start_body(client, fx, "2. 범위")

    assert (_code(refused), refused.json()["detail"]["unit_ids"]) == ((409, "unit_has_decision"), [notice["id"]])
    assert _noise(_view(client, fx)) == {}

    new = _setup_case(client, "G17", "new", create_bundle(client, is_synthetic=True)["id"])
    old = _setup_case(client, "G17", "old", new.bundle_id)
    linked = find_unit(new.view, "합성 안내문")["id"]
    target_id, revision = run_in_session(lambda session: _load_target(session, linked))
    saved = save_group(client, new.bundle_id, {
        "action": "confirm",
        "units": [{"unit_id": find_unit(old.view, "합성 안내문")["id"], "revision": 1, "disposition": "assigned"}],
        "targets": [{
            "key": "t", "id": target_id, "revision": revision, "kind": "sentence",
            "source_unit_ids": [find_unit(old.view, "합성 안내문")["id"]],
        }],
    })
    assert saved.status_code == 200, saved.text

    refused = _start_body(client, new, "2. 범위")

    assert (_code(refused), refused.json()["detail"]["unit_ids"]) == ((409, "unit_has_decision"), [linked])
    assert _noise(_view(client, new)) == {}


async def _load_target(session: AsyncSession, unit_id: int) -> tuple[int, int]:
    row = (
        await session.execute(
            select(TargetSentence.id, TargetSentence.revision).where(TargetSentence.new_unit_id == unit_id)
        )
    ).one()
    return row.id, row.revision


def test_start_body_on_a_noise_line_is_refused(client: TestClient) -> None:
    fx = _setup(client, headers=[p("합성 머리말")])

    for text in (TITLE, TOC_TEXTS[0], "처음 만들었다.", "항목", "합성 머리말"):
        assert _code(_start_body(client, fx, text)) == (422, "invalid_body_start"), text
    assert _code(_edit(client, fx, {"type": "start_body", "unit_id": 999_999})) == (404, "unit_not_found")
    assert _view(client, fx)["units"] == fx.view["units"]


def test_start_body_keeps_history_marks(client: TestClient) -> None:
    fx = _setup(client)

    assert _start_body(client, fx, SCOPE).status_code == 200

    view = _view(client, fx)
    assert _texts(view, NOISE_HISTORY) == HISTORY_TEXTS
    assert _texts(view, NOISE_FRONT)[-1] == "2. 범위"


def test_accepting_suggestions_skips_lines_deleted_later(client: TestClient) -> None:
    # 제안이 붙은 뒤 앞부분이 된 줄은 받을 수 있는 제안이 아니다
    fx = _setup_case(client, "G17")
    unit_id = find_unit(fx.view, "합성 안내문")["id"]
    assert _start_body(client, fx, "2. 범위").status_code == 200

    async def _is_open(session: AsyncSession) -> bool:
        unit = await session.get_one(Unit, unit_id)
        decision = await session.scalar(select(UnitDecision).where(UnitDecision.unit_id == unit_id))
        loaded = _Loaded({unit_id: decision}, {unit_id: unit}, {}, {}, (), {}, {}, {})
        return _is_open_unit(unit_id, loaded)

    assert run_in_session(_is_open) is False


# --- 결과물 ---


def _get(client: TestClient, fx: Fixture, path: str, lang: str = "en") -> Any:
    response = client.get(f"/api/bundles/{fx.bundle_id}/{path}?lang={lang}", headers=AUTHOR)
    assert response.status_code == 200, response.text
    return response.json()


def _list_noise_rows(client: TestClient, fx: Fixture, lang: str, kind: str) -> list[dict]:
    return [row for row in _get(client, fx, "outputs/a", lang) if row["noise_kind"] == kind]


def test_output_a_writes_the_reason_or_the_set_phrase(client: TestClient) -> None:
    fx = _setup(client)
    assert _write_reason(client, fx, find_unit(fx.view, TITLE)["id"], find_unit(fx.view, TOC_TEXTS[0])["id"]).status_code == 200
    phrases = {
        "en": {NOISE_FRONT: "Before chapter 1", NOISE_HISTORY: "Change history",
               NOISE_TOC: "Contents · the app builds the new contents (automatic)"},
        "ko": {NOISE_FRONT: "1장 앞이라 삭제", NOISE_HISTORY: "개정 이력이라 삭제",
               NOISE_TOC: "목차 · 새 문서 목차는 앱이 만든다 (저절로)"},
    }

    for lang, expected in phrases.items():
        remarks = {
            kind: [row["remark"] for row in _list_noise_rows(client, fx, lang, kind)] for kind in expected
        }
        assert remarks == {
            NOISE_FRONT: [REASON, *[expected[NOISE_FRONT]] * 5], NOISE_TOC: [REASON, expected[NOISE_TOC]],
            NOISE_HISTORY: [expected[NOISE_HISTORY]] * 3,
        }
    rows = _get(client, fx, "outputs/a", "ko")
    noise = [row for row in rows if row["noise_kind"]]
    assert {(row["dest_kind"], row["change_type"], row["status"], row["confirmed_by"]) for row in noise} == {
        ("delete", "deleted", "deleted", None)
    }
    # 줄마다 한 묶음이고 원문 순이다 — 앞부분 · 목차 · 본문 · 개정 이력
    assert [row["row_no"] for row in rows] == sorted(row["row_no"] for row in rows)
    kinds = [row["noise_kind"] for row in rows]
    assert kinds[:8] == [NOISE_FRONT] * 6 + [NOISE_TOC] * 2 and kinds[-3:] == [NOISE_HISTORY] * 3


def test_a_table_row_says_its_size(client: TestClient) -> None:
    fx = _setup(client)

    front = _list_noise_rows(client, fx, "ko", NOISE_FRONT)
    history = _list_noise_rows(client, fx, "en", NOISE_HISTORY)

    # 표 · 그림은 한 줄이고 칸 · 캡션은 제 줄이 없다. 언어는 든 글을, 글이 없는 그림은 앞 줄을 따른다
    assert [(row["location"]["place"], row["source_text"]) for row in front] == [
        ("본문 앞부분 · 한글 · 1행", TITLE),
        ("본문 앞부분 · 영어 · 1행", EN_TITLE),
        ("본문 앞부분 · 한글 · 2행", "번호 없는 표 1 (2×2)"),
        ("본문 앞부분 · 한글 · 3행", "[Figure]"),
        ("본문 앞부분 · 한글 · 4행", "[Figure]"),
        ("본문 앞부분 · 영어 · 2행", "Summary of Changes"),
    ]
    assert [(row["location"]["place"], row["source_text"]) for row in history][-1] == (
        "Change history · Korean · line 3", "Unnumbered table 3 (2×2)"
    )


def test_summary_counts_each_kind(client: TestClient) -> None:
    fx = _setup(client)

    summary, graph = _get(client, fx, "summary"), _get(client, fx, "outputs/b")

    counts = {name: summary[name] for name in ("toc_deleted", "front_deleted", "history_deleted", "deleted")}
    assert counts == {"toc_deleted": 2, "front_deleted": 6, "history_deleted": 3, "deleted": 0}
    # 판단 줄 여섯 가운데 아무도 정하지 않은 1수준 제목 둘은 제외(제목)이라 요약에 세지 않는다(v1.6.50 F8-R3 · D11)
    assert (summary["old_rows"], summary["assigned"], summary["no_destination"]) == (4 + 11, 11, 4)
    assert next(node["count"] for node in graph["nodes"] if node["id"] == "delete") == sum(counts.values())
    assert _read_sheet_pairs(client, fx) >= {
        ("Contents · auto-deleted", "2"), ("Front matter · auto-deleted", "6"), ("Change history · auto-deleted", "3"),
    }
    # 그런 줄이 없으면 파일에 없다
    plain = _setup_case(client, "G17")
    assert not {name for name, _ in _read_sheet_pairs(client, plain) if name.endswith("auto-deleted")}
    assert _get(client, plain, "summary")["front_deleted"] == _get(client, plain, "summary")["history_deleted"] == 0


def _read_sheet_pairs(client: TestClient, fx: Fixture) -> set[tuple[str, str]]:
    """Excel B 시트의 앞 두 칸."""
    b_sheet = next(sheet for sheet in _get(client, fx, "export/preview")["sheets"] if sheet["name"] == "B Flow")
    return {(row["cells"][0]["text"], row["cells"][1]["text"]) for row in b_sheet["rows"]}


def test_preview_folds_by_kind(client: TestClient) -> None:
    fx = _setup(client)

    a_sheet, tracking = _get(client, fx, "export/preview")["sheets"][:2]

    marks = [(row["toc"], row["noise"]) for row in a_sheet["rows"] if row["unit_id"] is not None]
    assert marks[:8] == [(True, NOISE_FRONT)] * 6 + [(True, NOISE_TOC)] * 2
    assert set(marks[8:-3]) == {(False, None)} and marks[-3:] == [(True, NOISE_HISTORY)] * 3
    # 첫 시트에는 Status 열이 없다 — 상태는 줄의 화면 정보(meta)에, 칩 색은 같은 줄의 Tracking Status 칸에. 두 시트가 같은 줄을 접는다
    assert {row["meta"]["status"] for row in a_sheet["rows"] if row["noise"]} == {"deleted"}
    assert [(row["toc"], row["noise"]) for row in tracking["rows"]] == [(row["toc"], row["noise"]) for row in a_sheet["rows"]]
    status = tracking["column_keys"].index("status")
    assert {(row["cells"][status]["text"], row["cells"][status]["tone"]) for row in tracking["rows"] if row["noise"]} == {
        ("Deleted", "del")
    }


# --- 되돌리기가 삭제된 줄에 판단을 되살리지 않는다 ---


def _bulk_delete(client: TestClient, fx: Fixture, unit_id: int, revision: int = 1) -> httpx2.Response:
    body = {
        "action": "delete", "reason": "합성", "units": [{"unit_id": unit_id, "revision": revision}], "undo": {"session": "s1"},
    }
    return client.post(f"/api/bundles/{fx.bundle_id}/decisions/bulk", json=body, headers=AUTHOR)


def test_redoing_a_decision_on_a_deleted_line_is_refused(client: TestClient) -> None:
    fx = _setup_case(client, "G17")
    notice = find_unit(fx.view, "합성 안내문")["id"]
    assert _bulk_delete(client, fx, notice).status_code == 200
    assert _undo(client, fx.bundle_id).status_code == 200
    assert _start_body(client, fx, "2. 범위").status_code == 200

    refused = _redo(client, fx.bundle_id)

    assert (_code(refused), refused.json()["detail"]["unit_ids"]) == ((409, "undo_conflict"), [notice])
    assert find_unit(_view(client, fx), "합성 안내문")["status"] == "unassigned"
    # 삭제 취소하면 다시 할 수 있다
    _clear(client, fx, "합성 안내문")
    assert _redo(client, fx.bundle_id).status_code == 200


def test_undoing_a_cleared_decision_on_a_deleted_line_is_refused(client: TestClient) -> None:
    fx = _setup_case(client, "G17")
    notice = find_unit(fx.view, "합성 안내문")["id"]
    assert _bulk_delete(client, fx, notice).status_code == 200
    group = get_group_by_unit(client, fx.bundle_id, notice)
    revision = next(unit for unit in group["units"] if unit["unit_id"] == notice)["decision"]["revision"]
    cleared = client.post(
        f"/api/bundles/{fx.bundle_id}/decisions/clear", headers=AUTHOR,
        json={"unit_id": notice, "revision": revision, "undo": {"session": "s1"}},
    )
    assert cleared.status_code == 200, cleared.text
    assert _start_body(client, fx, "2. 범위").status_code == 200

    refused = _undo(client, fx.bundle_id)

    assert (_code(refused), refused.json()["detail"]["unit_ids"]) == ((409, "undo_conflict"), [notice])


# --- 여기부터 본문 — 반쪽을 모를 때 · 사이에 낀 보통 줄 ---

UNKNOWN_HALVES = (
    p(TITLE) + p("제1장 목적", H1) + p(PURPOSE) + p("제2장 범위", H1) + p(SCOPE)
    + p(EN_TITLE) + p("PURPOSE", H1) + p("This procedure defines how to clean the tank.") + p("SCOPE", H1)
    + p("It applies to the synthetic process.")
)


def test_start_body_stays_in_its_half_when_the_starts_are_unknown(client: TestClient) -> None:
    fx = _setup(client, UNKNOWN_HALVES)
    assert fx.view["document"]["language_layout"] == "ko_en_separate" and _noise(fx.view) == {}

    assert _start_body(client, fx, "SCOPE").status_code == 200
    assert _texts(_view(client, fx), NOISE_FRONT) == [EN_TITLE, "PURPOSE", "This procedure defines how to clean the tank."]
    assert _start_body(client, fx, "제2장 범위").status_code == 200
    assert _texts(_view(client, fx), NOISE_FRONT) == [
        TITLE, "제1장 목적", PURPOSE, EN_TITLE, "PURPOSE", "This procedure defines how to clean the tank.",
    ]


def test_start_body_clears_every_front_line_after_it(client: TestClient) -> None:
    # 사이에 사람이 이미 삭제 취소한 줄이 있어도 뒤의 앞부분을 모두 비운다
    fx = _setup_case(client, "G14")
    _clear(client, fx, "합성 표준 절차서", "문서 번호")

    assert _start_body(client, fx, "합성 표준 절차서").status_code == 200

    view = _view(client, fx)
    assert (_texts(view, NOISE_FRONT), _texts(view, NOISE_TOC)) == ([], TOC_TEXTS)


def test_start_body_leaves_the_tail_of_the_first_half_alone(client: TestClient) -> None:
    # 한글 반쪽 마지막 장의 영어 약어 목록은 둘째 반쪽의 앞부분이 아니다
    fx = _setup_case(client, "G27")
    korean = _texts(fx.view, NOISE_FRONT)

    assert _start_body(client, fx, "2. Scope").status_code == 200

    assert _texts(_view(client, fx), NOISE_FRONT) == [*korean, "1. Purpose", "This procedure defines how to clean the tank."]


# --- 큰 문서 · 이상한 번호 ---


@pytest.mark.parametrize("number", ["²", "２", "²²", "①", "٣"])
def test_odd_digit_numbers_are_not_chapters(number: str) -> None:
    # "²".isdigit()은 참이지만 int()가 던진다 — 올리기가 계속 실패하지 않게
    lines = [_p("표지"), _h("1. 목적", number="1."), _p("글"), _h("다음", number=f"{number}.")]

    assert find_body_starts(lines, separate=False) == []
    typed = [_p("표지"), _p("1. 목적", number="1."), _p("글"), _p("다음", number=f"{number}.")]
    assert find_body_starts(typed, separate=False) == []


def _build_big_lines(size: int) -> list[NoiseLine]:
    """최악 꼴 — 이력 제목과 표, 1장 제목이 되풀이되고 표마다 칸이 묶인다(한/영 반쪽)."""
    lines = [_p("합성 표준 절차서"), *_table("승인"), *BODY]
    while len(lines) < size:
        half = EN if len(lines) > size // 2 else KO
        lines += [_h("1. 목적", half, number="1."), _h("개정 이력", half)]
        at = len(lines)
        lines.append(_line("table", "", half, is_flow=False))
        lines += [replace(_line("cell_sentence", "개정", half, is_flow=False), group=at) for _ in range(3)]
        lines += [_p("글이다.", half), _p("2.1 글", half, number="2.1")]
    return lines


class _CountedLines(list):
    """읽은 줄 수를 센다 — 자리로 읽기는 1, 자르기는 그 길이, 훑기는 줄마다 1. 벽시계 없이 일의 양을 잰다(부하에서 흔들리지 않게)."""

    reads = 0

    def __getitem__(self, key):  # type: ignore[override]
        found = super().__getitem__(key)
        self.reads += len(found) if isinstance(key, slice) else 1
        return found

    def __iter__(self):  # type: ignore[override]
        for line in super().__iter__():
            self.reads += 1
            yield line


def _judge(lines: Sequence[NoiseLine]) -> None:
    find_noise_lines(lines, separate=True)
    find_second_half(lines, find_body_starts(lines, separate=True))


def test_judging_a_big_document_stays_linear() -> None:
    # 줄을 네 배로 늘려도 읽는 줄이 네 배쯤이다 — 표나 제목마다 문서 전체를 훑으면 열여섯 배가 된다
    def count_reads(size: int) -> int:
        lines = _CountedLines(_build_big_lines(size))
        _judge(lines)
        return lines.reads

    small, big = count_reads(12_500), count_reads(50_000)

    assert big < 8 * small, (small, big)
    # 줄 수와 상관없이 오래 걸리지 않는다 — 다른 일에 나눠 쓴 시간을 빼려고 이 프로세스의 CPU 시간으로 잰다
    began = time.process_time()
    _judge(_build_big_lines(50_000))
    assert time.process_time() - began < 5
