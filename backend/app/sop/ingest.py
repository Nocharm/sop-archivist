"""문서 업로드 — 파일 검사 · 겹침 확인 · 격리 추출 · 누락 대조 뒤 문서 · 원본 · 추출(표 · 블록 · 그림)을 한 쓰기 트랜잭션으로 저장한다.

v1 `ingest.py`(태그 v1-final)의 흐름을 v2 표에 맞춰 옮겼다: 크기 확인 → sha256 겹침 → 자식 프로세스 추출(동시 2) → 언어 배치 ·
파싱(스레드) → 쓰기. 두 쪽 모두 같은 파서(paragraphs.parse_document)로 줄 · 문단 · 표 읽기를 짓고 Ready가 되는 같은 트랜잭션에서
쓴다(설계 2026-12-10 한 문단 모델 §5 — 같은 docx는 어느 쪽에 올려도 같은 줄 · 문단 · 숨김).
받지 않는 파일(형식 · 크기 · 추출 거절)과 추출 실패도 까닭과 함께 문서 행으로 남긴다 — 화면이 까닭을 보인다(N2-R1).
"""

import asyncio
import hashlib
import logging
import re
import unicodedata
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from sqlalchemy import insert, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.settings import settings
from app.sop.constants import DOC_KINDS, MEMBER_ROLES, OUTPUT_LANGS, OUTSIDE_FLOW_PARTS, TOBE_SIDE
from app.sop.doc_meta import HeaderFields, detect_header_fields, detect_language_layout
from app.sop.errors import raise_rule
from app.sop.events import record_event
from app.sop.extract.aux_compare import MAX_MISSING_ITEMS, MissingText, find_missing_text
from app.sop.extract.docx_reader import SIGNAL_SIZE, WARNING_TRACKED_CHANGES_ACCEPTED
from app.sop.extract.types import (
    DRAWING_IMAGE_PART,
    EXTRACTOR_VERSION,
    ExtractedBlock,
    ExtractedTable,
    ExtractLimits,
    ExtractResult,
)
from app.sop.extract.worker import WorkerResult, extract_in_subprocess, run_template_extraction
from app.sop.filename import parse_file_name
from app.sop.icon_dictionary import load_dictionary_md5s
from app.sop.membership import ensure_active_account, resolve_bundle_role
from app.sop.models import Block, Bundle, DocImage, DocTable, Document, DocumentFile, Extraction
from app.sop.paragraph_store import write_parsed
from app.sop.paragraphs import ParsedDocument, parse_document
from app.sop.segment import RULE_PARAGRAPH, has_unstorable_char
from app.sop.axis import apply_auto_axis
from app.sop.template_rules import ActiveTemplate, guess_doc_kind, pick_sop_styles, score_template
from app.sop.templates import load_active_templates

logger = logging.getLogger(__name__)

MIB = 1024 * 1024
# 업무 상수 — ZIP 안전 검사 기준. 정상 DOCX는 항목 수십 개, 압축 비율 한두 자리라 여유가 크다
MAX_ZIP_ENTRIES = 2000
MAX_COMPRESSION_RATIO = 200
MAX_FILE_NAME_CHARS = 255  # documents.file_name 길이 — 넘는 이름이 Postgres에서 500이 되지 않게
# 동시에 도는 격리 추출 수(업무 상수) — RLIMIT_AS는 자식 하나씩만 막으므로 합계는 여기서 막는다.
# 자식 최대 RSS 657MiB × 2 + backend ≈ 1.4GiB < compose backend 2G (docs/qa/2026-11-sop-parse-dependencies.md)
MAX_PARALLEL_PARSES = 2
# 업로드 하나의 메인 · 보조 자식이 한 자리를 함께 쓴다. 자리를 기다리는 동안 DB 연결은 이미 놓은 상태다
_parse_slots = asyncio.Semaphore(MAX_PARALLEL_PARSES)
DOCX_EXTENSION = ".docx"  # docx만 받는다(D8) — 그 밖의 확장자는 unsupported_file_type
_STATUS_BY_OUTCOME = {"ok": "ready", "rejected": "rejected", "failed": "failed"}
# 쪼개기 규칙 2(문단마다, 한 문단 안에서는 언어마다)로 언어 배치를 잰다 — As-is 줄과 같은 규칙
LAYOUT_RULE = RULE_PARAGRAPH
# 파일 이름의 종류 표시 — "WI-…" · "SOP-…"(앞이 글자 · 숫자가 아니어야 한다: "SYNTHETIC_WI-QA-0201"의 WI는 잡는다)
_KIND_RE = re.compile(r"(?<![A-Za-z0-9])(SOP|WI)-", re.IGNORECASE)

WARNING_NO_OUTPUT_LANGUAGE_LINES = "no_output_language_lines"
WARNING_MISSING_TEXT = "missing_text"
# 누락 의심이 상한(MAX_MISSING_ITEMS)에서 멈췄다 — 더 있을 수 있음을 알릴 뿐이다
WARNING_MISSING_TEXT_TRUNCATED = "missing_text_truncated"
# 한쪽 언어만 있는 배치 → 그 언어 — 묶음 출력 언어와 다르면 그 문서에는 출력 언어 줄이 하나도 없다
_ONLY_LANGUAGE = {"en_only": "en", "ko_only": "ko"}


def get_max_file_bytes() -> int:
    return settings.sop_max_file_mb * MIB


def build_limits() -> ExtractLimits:
    """Settings의 거절 기준을 추출기 입력으로 — 요청마다 읽어 env를 바꾼 뒤 재기동만으로 반영된다."""
    return ExtractLimits(
        max_unzipped_bytes=settings.sop_max_docx_unzipped_mb * MIB,
        max_zip_entries=MAX_ZIP_ENTRIES,
        max_compression_ratio=MAX_COMPRESSION_RATIO,
        max_chars=settings.sop_max_doc_chars,
    )


def read_kind_from_file_name(file_name: str) -> str:
    """As-is 문서 종류의 첫 값 — 파일 이름의 첫 `WI-` · `SOP-`, 없으면 other. To-be는 템플릿 점수로 짐작한다(template_rules.guess_doc_kind)."""
    match = _KIND_RE.search(unicodedata.normalize("NFC", file_name))
    if match is None:
        return "other"
    kind = match.group(1).upper()
    return kind if kind in DOC_KINDS else "other"


def find_output_language_warning(
    lang_layout: str | None, output_lang: str, parsed: ParsedDocument | None = None
) -> dict[str, object] | None:
    """문서에 묶음 출력 언어의 줄이 하나도 없으면 경고 — 그 문서는 다른 언어 줄이 보임으로 시작한다(N2-R8, 파서 §5.2 숨김 처음 값).

    파싱한 문서는 본문 흐름 안 줄(목차 · 1장 앞 · 개정 이력 · 머리말 · 꼬리말 · 각주 밖)의 언어로 본다. 파싱하지 못한 문서는 언어
    배치로 본다(한쪽 언어뿐인 배치가 출력 언어와 다를 때).
    """
    if parsed is not None:
        langs = {line.lang for line in parsed.lines if line.noise_kind is None and line.part not in OUTSIDE_FLOW_PARTS}
        other = next(lang for lang in OUTPUT_LANGS if lang != output_lang)
        shown = other if output_lang not in langs and other in langs else None
    else:
        only = _ONLY_LANGUAGE.get(lang_layout or "")
        shown = only if only != output_lang else None
    if shown is None:
        return None
    return {"kind": WARNING_NO_OUTPUT_LANGUAGE_LINES, "detail": {"output_lang": output_lang, "shown_lang": shown}}


@dataclass(frozen=True)
class Analysis:
    """추출 뒤 쓰기 전에 셈한 것 — 언어 배치와 파서 결과(읽지 못한 문서는 둘 다 None)."""

    lang_layout: str | None
    parsed: ParsedDocument | None


@dataclass(frozen=True)
class IngestResult:
    document: Document
    bundle_revision: int  # 이 업로드가 올린 묶음 revision — 화면이 다음 쓰기에 싣는다


async def ingest_upload(
    session: AsyncSession, *, bundle: Bundle, side: str, file_name: str, data: bytes, actor: str
) -> IngestResult:
    """올린 파일 하나를 문서로 만든다. data는 상한보다 1바이트 더 읽은 바이트까지다(넘으면 too_large).

    받지 않는 파일과 추출 실패도 문서 행으로 남기고(status rejected · failed, reject_code), 원본 바이트 · 추출은 ready만 저장한다.
    같은 묶음의 같은 쪽에 같은 내용이면 409 duplicate_document(행 없음). 업로드는 묶음 쓰기라 revision을 하나 올리지만 요청의
    revision은 받지 않는다 — 더하기만 하는 쓰기라 덮어쓸 것이 없고, 여러 파일을 차례로 보내는 화면이 매번 다시 읽지 않게 한다.
    파싱은 수십 초 걸릴 수 있어 그동안 DB 연결을 놓고, 쓰기 직전에 묶음을 잠근 뒤 검사(활성 계정 · owner · editor 역할 · 겹침)를
    다시 한다 — 파싱 중에 구성원에서 빠진 사람의 문서는 저장하지 않는다(라우터와 같은 404 · 403).
    """
    if len(file_name) > MAX_FILE_NAME_CHARS:
        raise_rule(422, "file_name_too_long", max_chars=MAX_FILE_NAME_CHARS)
    if has_unstorable_char(file_name):  # 긴 이름처럼 DB에 담지 못해 거절 행으로도 남길 수 없다
        raise_rule(422, "invalid_file_name")
    bundle_id, output_lang = bundle.id, bundle.output_lang  # rollback 뒤에는 만료된 속성을 읽을 수 없다
    sha256 = hashlib.sha256(data).hexdigest()
    await ensure_new_file(session, bundle_id, side, sha256)
    await session.rollback()  # 파싱하는 동안 DB 연결을 붙잡지 않는다

    read = await read_upload(data, file_name, output_lang)
    outcome, analysis = read.outcome, read.analysis

    # --- 쓰기 트랜잭션: 파싱하는 동안 바뀌었을 수 있어 묶음을 잠그고 다시 검사한다 ---
    locked = await session.get(Bundle, bundle_id, with_for_update=True, populate_existing=True)
    if locked is None:  # 파싱하는 동안 묶음이 지워졌다
        raise_rule(404, "bundle_not_found")
    # 파싱하는 동안 구성원에서 빠졌거나 퇴직했을 수 있다 — 라우터가 처음에 본 판정(활성 계정 · owner · editor)을 같은 함수로 다시 본다
    await ensure_active_account(session, actor)
    await resolve_bundle_role(session, bundle_id, actor, MEMBER_ROLES)
    await ensure_new_file(session, bundle_id, side, sha256)
    document = _build_document(
        outcome, analysis, bundle_id=bundle_id, output_lang=output_lang, side=side, file_name=file_name, data=data,
        sha256=sha256, actor=actor, templates=await load_active_templates(session),
        icon_dictionary=await load_dictionary_md5s(session),
    )
    session.add(document)
    try:
        await session.flush()
    except IntegrityError:  # 잠금이 없는 sqlite에서 같은 파일 두 요청이 함께 검사를 통과한 경우
        await session.rollback()
        raise_rule(409, "duplicate_document")
    block_count = 0
    if outcome.result is not None:
        session.add(DocumentFile(document_id=document.id, content=data))
        block_count = await write_extraction(session, document.id, outcome.result, outcome.aux_error, read.missing)
        await apply_auto_axis(session, document)  # 공장 · 기기 — To-be는 표 + 제목, As-is는 제목 짐작(N7-R3 · R4)
    if analysis.parsed is not None:  # 두 쪽 모두 Ready가 되는 이 트랜잭션에서 줄 · 문단이 생긴다
        await write_parsed(session, document.id, analysis.parsed)
    locked.revision += 1
    record_event(
        session, bundle_id=bundle_id, actor=actor, kind="document.upload",
        payload={"document_id": document.id, "side": side, "status": document.status},
    )
    await session.commit()
    logger.info(
        "document upload: bundle=%d document=%d side=%s status=%s reason=%s blocks=%d lines=%d aux=%s error=%s",
        bundle_id, document.id, side, document.status, document.reject_code or "-", block_count,
        len(analysis.parsed.lines) if analysis.parsed is not None else 0, outcome.aux_error or "-", outcome.error_class or "-",
    )
    return IngestResult(document=document, bundle_revision=locked.revision)


@dataclass(frozen=True)
class UploadRead:
    """파일 하나를 읽은 결과 — 쓰기 전에 셈한 것 전부."""

    outcome: WorkerResult
    missing: list[MissingText]
    analysis: Analysis


async def read_upload(data: bytes, file_name: str, output_lang: str) -> UploadRead:
    """추출 · 누락 대조 · 파싱 — 업로드와 고친 파일로 바꾸기(document_replace)가 같은 길로 읽는다. DB 연결을 쥐지 않고 부른다."""
    outcome = await _extract(data, file_name)
    return UploadRead(outcome=outcome, missing=await _find_missing(outcome), analysis=await _analyze(outcome, output_lang))


async def _analyze(outcome: WorkerResult, output_lang: str) -> Analysis:
    """언어 배치와 파서 결과를 이벤트 루프 밖에서 셈한다 — 규칙 2 쪼개기는 200만 자 문서에 수 초가 든다. DB 연결을 잡기 전이다.
    쪽을 받지 않는다 — 두 쪽이 같은 결과를 낸다."""
    result = outcome.result
    if result is None:
        return Analysis(lang_layout=None, parsed=None)
    lang_layout = await asyncio.to_thread(
        detect_language_layout, result.blocks, has_language_halves=result.has_language_halves, rule=LAYOUT_RULE,
        split_lines=True,
    )
    parsed = await asyncio.to_thread(parse_extract_result, result, lang_layout, output_lang)
    return Analysis(lang_layout=lang_layout, parsed=parsed)


def parse_extract_result(
    result: ExtractResult, lang_layout: str, output_lang: str, *, read_as: Mapping[int, str] | None = None,
) -> ParsedDocument:
    """추출 결과 → 파서 결과 — 업로드 · 다시 읽기(documents.reread_document) · 표 읽기(paragraph_edit)가 같은 입력을 짓는 한 자리.
    read_as는 표마다 사람이 고른 읽는 방식(없으면 자동)."""
    return parse_document(result.blocks, result.tables, lang_layout, map_figure_md5s(result), output_lang, read_as=read_as)


def map_figure_md5s(result: ExtractResult) -> dict[int, str]:
    """그림 블록 seq → 그림 파일 MD5 — 그림 행(doc_images)이 생기는 그림만(도형 그림 · 파일에 없는 그림은 없다)."""
    md5s = {image.part: image.md5 for image in result.images}
    return {
        block.seq: md5s[block.image_part]
        for block in result.blocks
        if block.kind == "figure" and block.image_part != DRAWING_IMAGE_PART and block.image_part in md5s
    }


def build_document_warnings(result: ExtractResult, analysis: Analysis, output_lang: str) -> list[dict[str, object]]:
    """화면에 칩으로 보이는 문서 경고 — 변경 내용 추적을 받아들임 · 출력 언어 줄 없음."""
    warnings: list[dict[str, object]] = [
        {"kind": warning.kind, "detail": dict(warning.detail)}
        for warning in result.warnings
        if warning.kind == WARNING_TRACKED_CHANGES_ACCEPTED
    ]
    language_warning = find_output_language_warning(analysis.lang_layout, output_lang, analysis.parsed)
    if language_warning is not None:
        warnings.append(language_warning)
    return warnings


def _build_document(
    outcome: WorkerResult, analysis: Analysis, *, bundle_id: int, output_lang: str, side: str, file_name: str,
    data: bytes, sha256: str, actor: str, templates: Sequence[ActiveTemplate], icon_dictionary: frozenset[str],
) -> Document:
    """문서 행 — 번호 · 판 · 제목은 파일 이름이 먼저, 비면 본문 첫 장(머리글 · 표지)에서. 문서 경고도 여기서 정한다.

    종류는 To-be면 템플릿 점수로 짐작하고(N5-R5) As-is면 파일 이름에서 읽는다. 점수는 두 쪽 모두 매겨 둔다(화면은 To-be에만 보인다).
    """
    parsed = parse_file_name(file_name)
    result = outcome.result
    facts = result.template_facts if result is not None else None
    if side == TOBE_SIDE:
        kind = guess_doc_kind(file_name, facts, sop_styles=pick_sop_styles(templates))
    else:
        kind = read_kind_from_file_name(file_name)
    header = detect_header_fields(result.blocks) if result is not None else HeaderFields(None, None)
    warnings = build_document_warnings(result, analysis, output_lang) if result is not None else []
    return Document(
        bundle_id=bundle_id, side=side, kind=kind, kind_source="guess", template_facts=facts,
        template_score=score_template(facts, kind, templates, icon_dictionary) if facts is not None else None,
        doc_no=parsed.doc_code or header.doc_code or "", version=parsed.version or header.version or "",
        title=parsed.title, file_name=file_name, size_bytes=len(data), sha256=sha256,
        status=_STATUS_BY_OUTCOME[outcome.outcome], reject_code=outcome.code or None, warnings=warnings,
        lang_layout=analysis.lang_layout, uploaded_by=actor,
    )


async def ensure_new_file(session: AsyncSession, bundle_id: int, side: str, sha256: str) -> None:
    """같은 묶음 같은 쪽에 같은 내용의 파일이 있으면 409 duplicate_document — 거절 · 실패로 남은 행도 같은 파일로 본다.
    다른 쪽(As-is ↔ To-be)의 같은 파일은 받는다(드물지만 막을 까닭이 없다)."""
    taken = await session.scalar(
        select(Document.id).where(Document.bundle_id == bundle_id, Document.side == side, Document.sha256 == sha256)
    )
    if taken is not None:
        raise_rule(409, "duplicate_document", document_id=taken)


async def _extract(data: bytes, file_name: str) -> WorkerResult:
    """크기 · 형식 거절은 자식을 띄우지 않고 정하고, 나머지는 동시 실행 자리를 얻은 뒤 격리 추출에 맡긴다."""
    if len(data) > get_max_file_bytes():
        return WorkerResult("rejected", "too_large", None, None, None)
    if not file_name.lower().endswith(DOCX_EXTENSION):
        return WorkerResult("rejected", "unsupported_file_type", None, None, None)
    async with _parse_slots:
        return await extract_in_subprocess(
            data, "docx", build_limits(),
            timeout_s=settings.sop_parse_timeout_seconds, memory_mb=settings.sop_parse_memory_mb,
        )


async def extract_template_file(data: bytes, file_name: str) -> WorkerResult:
    """관리자가 올린 공식 템플릿을 같은 격리 추출 자식 · 같은 동시 실행 자리로 읽는다(N5-R2) — 누락 대조(보조 변환)는 하지 않는다."""
    if len(data) > get_max_file_bytes():
        return WorkerResult("rejected", "too_large", None, None, None)
    if not file_name.lower().endswith(DOCX_EXTENSION):
        return WorkerResult("rejected", "unsupported_file_type", None, None, None)
    async with _parse_slots:
        return await extract_in_subprocess(
            data, "docx", build_limits(), target=run_template_extraction, with_aux=False,
            timeout_s=settings.sop_parse_timeout_seconds, memory_mb=settings.sop_parse_memory_mb,
        )


async def _find_missing(outcome: WorkerResult) -> list[MissingText]:
    """보조 변환이 있으면 메인 블록 글과 대조한다 — 200만 자까지 훑으므로 이벤트 루프 밖에서."""
    if outcome.result is None or outcome.aux_markdown is None:
        return []
    texts = [block.text for block in outcome.result.blocks]
    return await asyncio.to_thread(find_missing_text, texts, outcome.aux_markdown)


async def write_extraction(
    session: AsyncSession, document_id: int, result: ExtractResult, aux_error: str | None,
    missing: Sequence[MissingText],
) -> int:
    """추출 한 회차와 표 · 블록 · 그림 행을 쓴다. 추출기 경고는 추출 행에 [{kind, block_seq, detail}]로 남긴다. 블록 수를 돌려준다."""
    warnings: list[dict[str, object]] = [
        {"kind": warning.kind, "block_seq": warning.block_seq, "detail": dict(warning.detail)}
        for warning in result.warnings
    ]
    for item in missing:
        # after_block_index는 대조에 넘긴 블록 목록의 번호다 — 그 블록의 seq로 바꿔 둔다
        seq = result.blocks[item.after_block_index].seq if item.after_block_index is not None else None
        warnings.append({"kind": WARNING_MISSING_TEXT, "block_seq": seq, "detail": {"snippet": item.snippet}})
    if len(missing) >= MAX_MISSING_ITEMS:
        warnings.append({"kind": WARNING_MISSING_TEXT_TRUNCATED, "block_seq": None, "detail": {}})
    extraction = Extraction(
        document_id=document_id, extractor_version=EXTRACTOR_VERSION,
        aux_status="ok" if aux_error is None else "failed", aux_detail=aux_error or "", warnings=warnings,
    )
    session.add(extraction)
    await session.flush()
    table_ids = await _insert_tables(session, extraction.id, result.tables)
    await _insert_blocks(session, extraction.id, result.blocks, table_ids)
    await _insert_images(session, document_id, result)
    return len(result.blocks)


async def _insert_tables(session: AsyncSession, extraction_id: int, tables: Sequence[ExtractedTable]) -> dict[int, int]:
    """표를 한 번에 넣고 {표 순번: id}. 안쪽 표의 부모는 모든 표의 id가 정해진 뒤 채운다(읽은 순서와 무관하게)."""
    if not tables:
        return {}
    ids = await session.scalars(
        insert(DocTable).returning(DocTable.id, sort_by_parameter_order=True),
        [
            {
                "extraction_id": extraction_id, "table_index": table.index, "part": table.part,
                "xml_path": table.xml_path, "n_rows": table.n_rows, "n_cols": table.n_cols,
                "signals": table.signals or None,
            }
            for table in tables
        ],
    )
    id_by_index = dict(zip((table.index for table in tables), ids, strict=True))
    nested = [
        {"id": id_by_index[table.index], "parent_table_id": id_by_index[table.parent_index]}
        for table in tables
        if table.parent_index is not None
    ]
    if nested:
        await session.execute(update(DocTable), nested)
    return id_by_index


async def _insert_blocks(
    session: AsyncSession, extraction_id: int, blocks: Sequence[ExtractedBlock], table_ids: dict[int, int]
) -> None:
    """블록을 묶음 INSERT 한 번으로 — 10만 블록 문서도 객체 단위 flush 없이 쓴다."""
    if not blocks:
        return
    await session.execute(
        insert(Block),
        [
            {
                "extraction_id": extraction_id, "seq": block.seq, "part": block.part, "kind": block.kind,
                "text": block.text, "xml_path": block.xml_path, "page": block.page, "page_basis": block.page_basis,
                "section_label": block.section_label, "heading_level": block.heading_level,
                "table_id": table_ids[block.table_index] if block.table_index is not None else None,
                "row_index": block.row_index, "col_index": block.col_index, "grid_span": block.grid_span,
                "row_span": block.row_span, "image_part": block.image_part, "flags": list(block.flags),
                "signals": block.signals or None,
            }
            for block in blocks
        ],
    )


async def _insert_images(session: AsyncSession, document_id: int, result: ExtractResult) -> None:
    """그림 블록마다 그림 행 하나(날값: 크기 EMU · 그림 바이트 MD5). 도형 그림과 파일 안에 없는 그림은 행이 없다(N2-R5)."""
    images = {image.part: image for image in result.images}
    rows = []
    for block in result.blocks:
        image = images.get(block.image_part or "") if block.image_part != DRAWING_IMAGE_PART else None
        if block.kind != "figure" or image is None:
            continue
        size = block.signals.get(SIGNAL_SIZE)
        cx, cy = (size.get("cx"), size.get("cy")) if isinstance(size, dict) else (None, None)
        rows.append({
            "document_id": document_id, "block_seq": block.seq, "image_part": image.part, "md5": image.md5,
            "cx": cx, "cy": cy, "content_type": image.content_type,
        })
    if rows:
        await session.execute(insert(DocImage), rows)
