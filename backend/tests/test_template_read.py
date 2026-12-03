"""템플릿 사실 읽기(N5-T2) — 합성 docx에서 사용자 정의 스타일 · 문단 · 바깥 표 칸(칸 안 표 · 번호 칸) · 작은 그림."""

from app.sop.extract.docx_reader import read_docx
from app.sop.extract.template_read import (
    ICON_MAX_EMU,
    MAX_TEXT_CHARS,
    is_icon_size,
    read_template_facts,
)
from app.sop.extract.types import ExtractLimits
from app.sop.extract.worker import run_extraction
from scripts import synthetic_docx, synthetic_tobe
from tests.docx_factory import (
    TINY_PNG,
    build_docx,
    deleted,
    make_drawing_run,
    make_grid_table,
    make_list,
    make_row,
    numbered,
    p,
    tracked_paragraph,
)

LIMITS = ExtractLimits(max_unzipped_bytes=50_000_000, max_zip_entries=2000, max_compression_ratio=200, max_chars=2_000_000)
OTHER_PNG = synthetic_docx.draw_icon("safety")


def _style(style_id: str, name: str, *, custom: bool) -> str:
    flag = ' w:customStyle="1"' if custom else ""
    return f'<w:style w:type="paragraph" w:styleId="{style_id}"{flag}><w:name w:val="{name}"/></w:style>'


def _read(data: bytes) -> dict:
    return dict(read_template_facts(data, read_docx(data, LIMITS)))


def _build_sample() -> bytes:
    styles = "".join([
        _style("SynBody", "SYN_Text contents", custom=True),
        _style("SynStep", "SYN_Process Step [Eng]", custom=True),
        _style("SynUnused", "SYN_Unused", custom=True),
        _style("Normal", "Normal", custom=False),
    ])
    inner = make_grid_table(1, make_row(["inner note"]))
    step_list = make_list(1, [("decimal", "1.%1.")], [1])
    body = "".join([
        p("Intro", "SynBody"),
        tracked_paragraph(deleted("gone")),  # 지운 글만 든 문단 — 수락하면 사라진다
        make_grid_table(2, "".join([
            make_row(["Chapter 1. Preparation"], spans=[2]),
            make_row([numbered("Check the level", 1, style="SynStep")], spans=[2]),
            make_row(["A", p("Wipe the pan") + inner]),
            make_row([f"<w:p><w:r><w:t>Key</w:t></w:r>{make_drawing_run('icon.png', cx=216_000, cy=216_000)}</w:p>", p("x" * 300)]),
        ])),
        f"<w:p>{make_drawing_run('big.png', cx=ICON_MAX_EMU, cy=100_000)}{make_drawing_run('icon2.png', cx=100, cy=100)}</w:p>",
    ])
    return build_docx(body, styles=styles, numbering=step_list, media={"icon.png": TINY_PNG, "big.png": OTHER_PNG, "icon2.png": TINY_PNG})


def test_custom_styles_paragraphs_and_outer_table_cells() -> None:
    facts = _read(_build_sample())

    assert facts["styles"] == ["SYN_Text contents", "SYN_Process Step [Eng]", "SYN_Unused"]  # customStyle="1"만
    paras = [tuple(row) for row in facts["paras"]]
    assert paras[0] == ("SYN_Text contents", "Intro", False, False)
    assert ("SYN_Process Step [Eng]", "Check the level", True, True) in paras  # 번호는 글에 붙이지 않는다
    assert ("", "inner note", False, True) in paras  # 칸 안 표의 문단도 표 안 문단이다
    assert all("gone" not in row[1] for row in paras)
    [table] = facts["tables"]  # 안쪽 표는 따로 세지 않는다
    assert [len(row) for row in table] == [1, 1, 2, 2]
    assert table[0][0] == {"text": "Chapter 1. Preparation", "has_num": False, "styles": []}
    assert table[1][0] == {"text": "1.1. Check the level", "has_num": True, "styles": ["SYN_Process Step [Eng]"]}
    assert table[2][1]["text"] == "Wipe the pan\ninner note"  # 칸 안 표의 글을 바깥 칸에 이어 붙인다
    assert len(table[3][1]["text"]) == MAX_TEXT_CHARS


def test_small_images_are_the_icon_sized_pictures_once_each() -> None:
    facts = _read(_build_sample())

    # icon.png와 icon2.png는 같은 바이트(같은 MD5) — 한 번만. big.png는 한 변이 1cm라 아이콘이 아니다
    assert len(facts["small_images"]) == 1
    assert is_icon_size(ICON_MAX_EMU - 1, 10) and not is_icon_size(ICON_MAX_EMU, 10) and not is_icon_size(None, 10)


def test_the_worker_carries_the_facts_in_the_result() -> None:
    data = synthetic_tobe.build_tobe_wi()

    outcome = run_extraction(data, "docx", LIMITS)

    assert outcome.outcome == "ok" and outcome.result is not None
    facts = outcome.result.template_facts
    assert facts is not None
    assert len(facts["small_images"]) == 3  # Key Symbol 칸의 합성 아이콘 셋
    assert "SYN_Process Step [Kor]" in facts["styles"]


def test_a_failing_facts_read_keeps_the_upload_ready(monkeypatch) -> None:  # noqa: ANN001 -- pytest 픽스처
    # 템플릿 사실은 참고 값의 재료일 뿐 — 읽기가 깨져도 문서는 ready, 사실 없음(점수 없음), 예외는 클래스 이름만 넘긴다
    def broken(*_: object) -> None:
        raise ValueError("SYNTHETIC text that must not travel")

    monkeypatch.setattr("app.sop.extract.worker.read_template_facts", broken)

    outcome = run_extraction(synthetic_tobe.build_tobe_wi(), "docx", LIMITS)

    assert (outcome.outcome, outcome.error_class) == ("ok", "ValueError")
    assert outcome.result is not None and outcome.result.template_facts is None and outcome.result.blocks
