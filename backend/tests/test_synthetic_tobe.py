"""합성 To-be 생성기(N4-R10 · T5) — 만든 DOCX가 같은 바이트로 다시 만들어지고, 번호 · 판을 싣고, 회사 글이 없다. 문단으로 읽은 결과는 test_paragraphs가 본다."""

import zipfile
from io import BytesIO
from xml.etree import ElementTree

import pytest

from app.sop.doc_meta import detect_header_fields
from app.sop.extract.docx_reader import read_docx
from app.sop.extract.template_read import read_template_facts
from app.sop.template_rules import guess_doc_kind
from scripts import synthetic_docx, synthetic_tobe
from scripts.synthetic_worst_tobe import WORST_TOBE_DOCS, build_worst_tobe_documents
from tests.test_sop_docx_reader import LIMITS

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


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


# --- 최악 규모 자료의 꼴 ---


def test_worst_tobe_bundle_has_forty_distinct_documents() -> None:
    documents = build_worst_tobe_documents()

    assert len(documents) == WORST_TOBE_DOCS == 40
    assert all(name.startswith(synthetic_docx.FILE_PREFIX) for name, _ in documents)
    assert len({name for name, _ in documents}) == 40 and len({data for _, data in documents}) == 40
