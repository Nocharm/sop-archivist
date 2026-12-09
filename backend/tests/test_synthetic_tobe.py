"""합성 To-be 생성기(N4-R10 · T5) — 만든 DOCX를 추출기가 읽고, 나무가 수용 기준대로 생기고(AC1 · AC2), 템플릿 구조 항목이 다 있다.

구조 항목은 템플릿 점수(템플릿 점수 모듈의 check_template)가 볼 것들이다 — 그 모듈이 들어오면 이 두 문서의 점수 100을 그쪽 시험이 본다.
"""

import re
import zipfile
from io import BytesIO
from xml.etree import ElementTree

import pytest

from app.sop.doc_meta import detect_header_fields, detect_language_layout
from app.sop.extract.docx_reader import read_docx
from app.sop.extract.types import ExtractedBlock, ExtractResult
from app.sop.extract.template_read import read_template_facts
from app.sop.template_rules import guess_doc_kind
from app.sop.segment import RULE_PARAGRAPH
from app.sop.tobe_tree import CLAUSE_READER, WI_READER, TreeDraft, build_tobe_tree, find_section_node
from scripts import synthetic_docx, synthetic_tobe
from scripts.synthetic_worst_tobe import WORST_TOBE_DOCS, WORST_TOBE_SECTIONS, build_worst_tobe_documents
from tests.test_sop_docx_reader import LIMITS

WI_PATHS = [
    "part:docinfo", "part:flow",
    "ch1", "ch1/1.1", "ch1/1.1/A", "ch1/1.1/A/A-1", "ch1/1.1/B", "ch1/1.2", "ch1/1.2/A", "ch1/1.2/B",
    "ch2", "ch2/2.1", "ch2/2.1/A",
    "ch3", "ch3/1", "ch3/A", "ch3/B",
    "part:app1", "part:rel",
]
SOP_PATHS = ["1", "2", "3", "4", "5", "6", "6.1", "6.1.1", "6.2", "7", "7.1", "7.2", "7.3", "8", "9", "part:app1", "part:app1/1", "part:app1/2"]
SOP_SECTION_PATHS = SOP_PATHS[:-2]  # 부록 본문의 번호 목록(`1.` · `2.`)은 부록 안의 묶음이다(G3)
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
SOP_SECTION_NAMES = [
    "Purpose", "Scope", "Definitions", "Responsibilities", "General Requirements", "Procedures", "Document Relationships",
    "Attachments", "Appendices",
]


def _read(data: bytes) -> tuple[ExtractResult, TreeDraft]:
    result = read_docx(data, LIMITS)
    layout = detect_language_layout(
        result.blocks, has_language_halves=result.has_language_halves, rule=RULE_PARAGRAPH, split_lines=True
    )
    return result, build_tobe_tree(result, layout)


@pytest.fixture(scope="module")
def wi() -> tuple[ExtractResult, TreeDraft]:
    return _read(synthetic_tobe.build_tobe_wi())


@pytest.fixture(scope="module")
def sop() -> tuple[ExtractResult, TreeDraft]:
    return _read(synthetic_tobe.build_tobe_sop())


def _table_texts(result: ExtractResult) -> list[str]:
    """바깥 표마다 칸 글을 ` | `로 이은 것(소문자) — 칸 안 표는 바깥 표에 붙인다."""
    parents = {table.index: table.parent_index for table in result.tables}
    texts: dict[int, list[str]] = {}
    for block in result.blocks:
        if block.kind == "table_cell" and block.table_index is not None:
            root = block.table_index
            while parents.get(root) is not None:
                root = parents[root]  # type: ignore[assignment]
            texts.setdefault(root, []).append(block.text.strip().lower())
    return [" | ".join(cells) for _, cells in sorted(texts.items())]


def _first_cells(result: ExtractResult) -> dict[int, list[ExtractedBlock]]:
    """표 → 행마다의 첫 칸 블록."""
    rows: dict[int, dict[int, ExtractedBlock]] = {}
    for block in result.blocks:
        if block.kind == "table_cell" and block.table_index is not None and block.row_index is not None:
            rows.setdefault(block.table_index, {}).setdefault(block.row_index, block)
    return {table: [cells[row] for row in sorted(cells)] for table, cells in rows.items()}


# --- 생성기 자체 (N4-T5) ---


@pytest.mark.parametrize(
    ("build", "name", "kind", "doc_no", "version"),
    [
        (synthetic_tobe.build_tobe_wi, synthetic_tobe.TOBE_WI_FILE_NAME, "WI", "WI-QA-0201", "1.0"),
        (synthetic_tobe.build_tobe_sop, synthetic_tobe.TOBE_SOP_FILE_NAME, "SOP", "SOP-QA-0101", "2.0"),
    ],
)
def test_synthetic_tobe_is_repeatable_and_carries_its_number_and_version(
    build: object, name: str, kind: str, doc_no: str, version: str
) -> None:
    data = build()  # type: ignore[operator]

    result = read_docx(data, LIMITS)

    assert data == build()  # type: ignore[operator]  # 같은 입력이면 같은 바이트
    assert name.startswith(synthetic_docx.FILE_PREFIX) and name.endswith(".docx")
    assert guess_doc_kind(name, read_template_facts(data, result)) == kind  # To-be 종류는 이름 · 템플릿 점수로 짐작한다(N5-R5)
    # 번호 · 판은 변경 요약 표의 라벨 칸 아래에서 읽힌다(파일 이름에 판이 없다)
    header = detect_header_fields(result.blocks)
    assert (header.doc_code, header.version) == (doc_no, version)
    assert [warning.kind for warning in result.warnings if warning.kind != "merged_cell"] == []


def test_synthetic_tobe_has_no_company_text_and_only_synthetic_style_names() -> None:
    for build in (synthetic_tobe.build_tobe_wi, synthetic_tobe.build_tobe_sop):
        data = build()
        with zipfile.ZipFile(BytesIO(data)) as archive:
            styles = archive.read("word/styles.xml").decode("utf-8")
            everything = " ".join(archive.read(name).decode("utf-8", "ignore") for name in archive.namelist() if name.endswith(".xml"))
        # 문단 스타일만 본다 — python-docx 기본 양식의 글자 스타일(… Char)도 customStyle이다
        custom = [
            style.find(f"{W}name").get(f"{W}val")  # type: ignore[union-attr]
            for style in ElementTree.fromstring(styles).iter(f"{W}style")
            if style.get(f"{W}customStyle") == "1" and style.get(f"{W}type") == "paragraph"
        ]

        assert custom and all(str(name).startswith("SYN_") or name in synthetic_tobe.TOC_STYLES for name in custom), custom
        assert "CONFIDENTIAL" not in everything.upper()
        assert [block.text for block in read_docx(data, LIMITS).blocks if block.part == "footer"] == []


# --- WI: 나무(N4-AC1)와 템플릿 구조 ---


def test_synthetic_wi_builds_the_tree_of_the_acceptance_criteria(wi: tuple[ExtractResult, TreeDraft]) -> None:
    _, tree = wi
    nodes = {node.path: node for node in tree.nodes}

    assert tree.reader == WI_READER and tree.warnings == ()
    assert [node.path for node in tree.nodes] == WI_PATHS
    assert (nodes["ch3"].is_section, nodes["ch1"].is_section, nodes["ch2"].is_section) == (True, False, False)
    # 줄 마디(A · B)는 제목이 없다 — 행 글은 그 마디의 줄로 한 번만(원칙 1, 1차 T2)
    titled = [node for node in tree.nodes if node.level != "line"]
    assert all(node.title_ko and node.title_en for node in titled), [n.path for n in titled if not (n.title_ko and n.title_en)]
    assert all(not node.title_ko and not node.title_en for node in tree.nodes if node.level == "line")
    # 머리 칸에 제목이 없는 Chapter 3은 목차 표에서, 나머지는 머리 칸에서
    assert [(nodes[path].title_ko, nodes[path].title_en) for path in ("ch1", "ch3", "ch1/1.1", "part:app1")] == [
        ("준비", "Preparation"), ("정리", "Cleanup"), ("저울 수평 확인", "Check the balance level"), ("점검표", "Checklist"),
    ]
    sections = [node.path for node in tree.nodes if node.is_section]
    assert sections == ["part:docinfo", "part:flow", "ch1/1.1", "ch1/1.2", "ch2/2.1", "ch3", "part:app1", "part:rel"]


def test_synthetic_wi_line_nodes_find_their_section(wi: tuple[ExtractResult, TreeDraft]) -> None:
    # N4-AC4 — 줄 마디의 섹션은 위로 가장 가까운 섹션: A-1은 단계 1.1, 단계 없는 Chapter 3의 B는 Chapter 3
    by_path = {node.path: node for node in wi[1].nodes}

    found = [
        find_section_node(by_path[path], lambda node: by_path.get(node.parent_path or ""))
        for path in ("ch1/1.1/A/A-1", "ch3/B", "ch1")
    ]

    assert [node.path if node is not None else None for node in found] == ["ch1/1.1", "ch3", None]


def test_synthetic_wi_lines_sit_in_both_language_sets(wi: tuple[ExtractResult, TreeDraft]) -> None:
    result, tree = wi

    def texts(path: str, lang: str) -> list[tuple[str, str]]:
        return [(line.kind, line.text) for line in tree.lines if line.path == path and line.lang == lang]

    assert texts("ch1/1.1/A", "ko") == [("cell", "수평 나사를 돌려 기포를 가운데에 맞춘다.")]
    assert texts("ch1/1.1/A", "en") == [("cell", "Turn the leveling feet until the bubble is centered.")]
    assert texts("ch1", "ko") == [("key_point", "보호구를 착용하고 저울 주변을 정리한다.")]
    # Chapter 3의 번호 목록(한 마디 자동 번호)은 단계가 아니라 단계 없는 Chapter(섹션) 안의 묶음이다(G3) — 두 세트가 같은 경로로 합친다
    assert texts("ch3", "en") == [("key_point", "Use dry wipes only.")]
    assert texts("ch3/1", "en") == [("key_point", "1. No sample may remain on the pan.")]
    assert texts("ch3/1", "ko") == [("key_point", "1. 저울판에 남은 시료가 없어야 한다.")]
    assert [kind for kind, _ in texts("part:flow", "ko")] == ["figure"] == [kind for kind, _ in texts("part:flow", "en")]
    # 문서 정보의 Key Symbol 세 칸은 작은 그림(0.6cm)이 글 앞에 든 줄이다 — 그림마다 MD5가 다르다
    symbols = [line for line in tree.lines if line.path == "part:docinfo" and line.icon_tokens]
    assert [line.text for line in symbols] == [": Quality/Process Precautions", ": Safety", ": Why"]
    assert len({line.icon_tokens[0]["md5"] for line in symbols}) == 3 and all(line.icon_tokens[0]["at"] == 0 for line in symbols)
    sizes = [block.signals["size"] for block in result.blocks if block.kind == "figure" and block.signals["size"]["cx"] < 360_000]
    assert sizes == [{"cx": 216_000, "cy": 216_000}] * 3
    assert result.has_language_halves  # 단계 칸 스타일 [Kor] · [Eng]


def test_synthetic_wi_has_every_template_structure_item(wi: tuple[ExtractResult, TreeDraft]) -> None:
    result, _ = wi
    tables = _table_texts(result)

    assert any("summary of changes" in text and "section no" in text for text in tables[:3])
    assert any(all(word in text for word in ("governing sop", "applicability", "key symbol")) for text in tables)
    assert any("language" in text and "chapter" in text and "description" in text for text in tables)
    assert any("associated documents" in text for text in tables) and "document relationships" in tables
    assert tables.count("instruction") == 2 and sum(text.startswith("process flow") for text in tables) == 2
    # Chapter 표: Chapter 번호마다 두 세트, 표마다 번호가 걸린 첫 칸(단계 n.m 또는 번호 목록)과 줄 글자 행이 있다
    chapter_tables = {
        table: rows for table, rows in _first_cells(result).items() if re.match(r"Chapter\s*\d+", rows[0].text)
    }
    numbers = [re.match(r"Chapter\s*(\d+)", rows[0].text).group(1) for rows in chapter_tables.values()]  # type: ignore[union-attr]
    assert sorted(numbers) == ["1", "1", "2", "2", "3", "3"]
    for rows in chapter_tables.values():
        assert any(row.signals.get("numbers", [[0, 0, ""]])[0][2] == "auto" for row in rows[1:]), rows[0].text
        assert any(re.fullmatch(r"[A-Z](-\d+)?", row.text) for row in rows[1:]), rows[0].text
    steps = [row.text for rows in chapter_tables.values() for row in rows if re.match(r"\d+\.\d+\.", row.text)]
    assert [text.split()[0] for text in steps] == ["1.1.", "1.2.", "2.1."] * 2
    assert [block.text for block in result.blocks if block.part == "header"] == ["Work Instruction"]


# --- SOP: 나무(N4-AC2)와 템플릿 구조 ---


def test_synthetic_sop_builds_the_tree_of_the_acceptance_criteria(sop: tuple[ExtractResult, TreeDraft]) -> None:
    _, tree = sop
    nodes = {node.path: node for node in tree.nodes}

    assert tree.reader == CLAUSE_READER and tree.warnings == ()
    assert [node.path for node in tree.nodes] == SOP_PATHS
    assert [node.path for node in tree.nodes if not node.is_section] == ["part:app1/1", "part:app1/2"]
    # 두 세트가 한 마디로 — 마디마다 두 언어의 제목과 두 언어의 줄이 있다(7은 제목뿐이다)
    assert all(nodes[path].title_ko and nodes[path].title_en for path in SOP_SECTION_PATHS)
    assert [(nodes[path].title_en, nodes[path].title_ko) for path in ("1", "6.1", "6.1.1")] == [
        ("Purpose", "Purpose"), ("Procedure 1", "절차 1"), ("Leveling", "수평 맞추기"),
    ]
    langs = {path: {line.lang for line in tree.lines if line.path == path} for path in SOP_PATHS}
    assert all(langs[path] == {"ko", "en"} for path in SOP_PATHS if path not in ("7", "part:app1")), langs
    assert [(nodes[path].parent_path) for path in ("6.1", "6.1.1", "7.3", "part:app1")] == ["6", "6.1", "7", None]
    # 영문 세트가 먼저다 — 한 마디 안에서 영문 줄이 국문 줄보다 앞에 온다
    assert [line.lang for line in tree.lines if line.path == "1"] == ["en", "ko"]
    # 부록 본문의 번호(1부터 다시)는 조항이 아니라 부록 안의 묶음이고(G3), 9절의 "Appendix 1 …" 문장은 9절의 줄이다
    assert [(line.path, line.text) for line in tree.lines if line.path.startswith("part:app1") and line.lang == "en"] == [
        ("part:app1/1", "1. Check the level bubble."), ("part:app1/2", "2. Check the calibration label."),
    ]
    assert [line.text for line in tree.lines if line.path == "9" and line.lang == "en"] == ["Appendix 1 lists the daily checks."]


def test_synthetic_sop_has_every_template_structure_item(sop: tuple[ExtractResult, TreeDraft]) -> None:
    result, tree = sop
    tables = _table_texts(result)
    headings = [
        block.text for block in result.blocks
        if block.kind == "paragraph" and block.table_index is None and str(block.signals.get("style", "")).startswith("SYN_Text")
    ]
    names = [re.sub(r"^[\d.]+\s*", "", text) for text in headings if re.match(r"\d+\.\s", text)]

    assert any("summary of changes" in text and "section no" in text for text in tables[:3])
    assert names == SOP_SECTION_NAMES * 2  # 9개 절이 차례대로, 두 세트
    assert sum(all(word in text for word in ("site", "building", "functional unit")) for text in tables) == 2
    assert any("term" in text and "definition" in text for text in tables)
    assert any("role" in text and "responsib" in text for text in tables)
    assert any("manufacturer" in text and "model name" in text for text in tables)
    assert any("category" in text and "requirement" in text for text in tables)
    # 두 목차(toc 스타일)는 나무에 없다
    toc = [block.text for block in result.blocks if block.signals.get("toc")]
    assert len(toc) == 2 * 14 and not any(line.text in toc for line in tree.lines)
    assert [block.text for block in result.blocks if block.part == "header"] == ["Standard Operating Procedure"]


# --- 최악 규모 자료의 꼴 ---


def test_worst_tobe_bundle_has_forty_documents_and_fifteen_hundred_sections() -> None:
    documents = build_worst_tobe_documents()

    trees = [_read(data)[1] for _, data in documents]

    assert len(documents) == WORST_TOBE_DOCS == 40
    assert all(name.startswith(synthetic_docx.FILE_PREFIX) for name, _ in documents)
    assert len({name for name, _ in documents}) == 40 and len({data for _, data in documents}) == 40
    assert sum(node.is_section for tree in trees for node in tree.nodes) == WORST_TOBE_SECTIONS == 1500
    assert [tree.reader for tree in trees].count(WI_READER) == 32
    assert all(tree.warnings == () for tree in trees)
