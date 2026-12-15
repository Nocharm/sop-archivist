"""로컬 시연 시드 — 배치(Batch) · 찾기 · 깊은 문단 수준을 한 묶음에서 확인하는 국문 묶음 하나(As-is 다섯 · To-be 넷,
문서는 scripts/showcase_docs.py)와 사람이 미리 저장한 매핑 몇 개(같은 글 · 바뀐 글 · Deleted · 두 곳으로). 로컬 전용(AUTH_MODE=dev),
서버 실행 금지.

`scripts.reset_db` 뒤에 돌린다(dev 디렉터리가 있어야 한다). `scripts.seed_v2_demo`와 함께 돌려도 되고(화면 스모크는 데모 묶음 둘을
전제한다) 이것만 돌려도 된다 — owner qa.member에게 `bundle.create`를 부여하고, 합성 공식 템플릿이 없으면 올린다. 다시 돌리면 같은 제목의
묶음 · 같은 이름의 문서 · 매핑을 또 만들지 않는다(멱등). 문서는 앱의 업로드 흐름(`ingest.ingest_upload` — 자식 프로세스 추출)으로 올리고
매핑은 문단 id로 쓴다. 문단 조작 장면(d)은 `paragraph_edit.apply_edit`으로 To-be WI-QA-2103과 As-is SOP-QA-1004에 새 문단 · 위로 붙이기 ·
아래로 보내기 · 숨기기를 한 번씩 적용해 두 쪽의 되돌리기 기록이 보이게 한다(옛 "To-be 구조 고침" 장면을 대신한다).

끝에 장면마다 확인할 숫자를 찍는다(묶음 id · 문서 번호 · 문단 번호 글) — 판정은 앱 함수 그대로(Batch는
`exact_match.find_bundle_exact_matches`, 진행 · 바뀌지 않음은 `mappings.load_bundle_mappings`).

실행 (backend/ 에서):
    bash:       .venv/bin/python -m scripts.seed_v2_showcase
    PowerShell: .venv\\Scripts\\python -m scripts.seed_v2_showcase
"""

import asyncio
import sys
from collections import Counter
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import SessionLocal, engine
from app.models import AccessGrant, Employee
from app.settings import settings
from app.sop.bundles import create_bundle, put_member
from app.sop.constants import EDITOR_ROLE
from app.sop.exact_match import KIND_SAME, find_bundle_exact_matches
from app.sop.mappings import MappingSaveIn, load_bundle_mappings, save_mappings
from app.sop.models import Bundle, DocLine, DocParagraph, Document, Mapping, StructureEdit
from app.sop.paragraph_edit import EditRequest, apply_edit
from app.sop.paragraph_store import DocumentParagraphs, ParagraphView, load_side
from scripts.seed_v2_demo import SEED_EDITOR, SEED_OWNER, SEED_PERMISSION, DemoBundle, seed_demo_documents, seed_templates
from scripts.showcase_docs import (
    ASIS_BALANCE_FILE,
    ASIS_CALIBRATION_FILE,
    ASIS_EQUIPMENT_FILE,
    ASIS_PH_FILE,
    ASIS_STORAGE_FILE,
    SEARCH_WORDS,
    SHOWCASE_DOCUMENTS,
)

SHOWCASE_BUNDLE = DemoBundle(
    "SYNTHETIC 시연 — 배치 · 찾기 · 문단 수준", "ko", "합성: 장비별 옛 SOP 다섯을 공통 SOP 하나와 WI 셋으로 다시 묶는다.",
)
FIX_DOC_NO = "SOP-QA-2001"  # 번호 서식이 어긋난 곳이 든 To-be 문서 — 문단 매핑 한 곳이 이 문서의 문단을 쓴다
NEAR_MISS_PARAGRAPHS: tuple[tuple[str, str], ...] = (  # 한 글자만 달라 Batch 후보가 아닌 As-is 문단(파일, 번호 글)
    (ASIS_BALANCE_FILE, "7.5"), (ASIS_PH_FILE, "7.4"), (ASIS_STORAGE_FILE, "3.3"),
)


EDIT_DOC_NO = "WI-QA-2103"  # 문단 조작 장면의 To-be 문서 — 매핑 · Batch · 찾기 낱말 장면이 쓰지 않는 문단만 고른다
EDIT_ASIS_DOC_NO = "SOP-QA-1004"  # As-is 쪽 한 문서 — 숨기기 하나만


@dataclass(frozen=True)
class _MapOp:
    """미리 저장할 매핑 하나 — As-is 문단 하나(파일, 번호 글) → To-be 문단들(문서 번호, 번호 글), 비면 Deleted."""

    asis_file: str
    label: str
    targets: tuple[tuple[str, str], ...]


SHOWCASE_MAPPINGS: tuple[_MapOp, ...] = (
    # 같은 글(바뀌지 않음) — To-be 문단에 줄이 더 있다(보내지 않았으면 Batch 후보). 대표 줄은 두 쪽 모두 번호를 뗀 제목으로 견준다
    _MapOp(ASIS_EQUIPMENT_FILE, "6.1.2", ((FIX_DOC_NO, "6.1.2"),)),
    _MapOp(ASIS_EQUIPMENT_FILE, "6.3.2", ((FIX_DOC_NO, "6.3.2"),)),
    _MapOp(ASIS_BALANCE_FILE, "7.7", (("WI-QA-2101", "3.3"),)),  # 바뀐 글
    _MapOp(ASIS_PH_FILE, "7.5", (("WI-QA-2102", "2.3"),)),  # 바뀐 글
    _MapOp(ASIS_EQUIPMENT_FILE, "6.2", ((FIX_DOC_NO, "6.2"),)),  # 바뀐 글(열 줄 가운데 한 줄)
    _MapOp(ASIS_CALIBRATION_FILE, "7.2", ((FIX_DOC_NO, "5"), ("WI-QA-2102", "2.3"))),  # 두 곳으로
    _MapOp(ASIS_CALIBRATION_FILE, "7.4", ()),  # Deleted
)


# --- 시드 ---


async def ensure_showcase_bundle(session: AsyncSession) -> int:
    """owner의 `bundle.create` 부여와 시연 묶음(owner qa.member · editor qa.lead)을 없을 때만 넣고 커밋한다. 묶음 id."""
    for login_id in (SEED_OWNER, SEED_EDITOR):
        if await session.get(Employee, login_id) is None:
            raise RuntimeError(f"dev user {login_id} is missing - run scripts.reset_db first")
    grant_filter = AccessGrant.build_identity_filter("user", SEED_OWNER, None, SEED_PERMISSION)
    if await session.scalar(select(AccessGrant.id).where(grant_filter).limit(1)) is None:
        session.add(AccessGrant(subject_type="user", subject_id=SEED_OWNER, permission=SEED_PERMISSION, created_by="seed"))
    bundle = await session.scalar(select(Bundle).where(Bundle.title == SHOWCASE_BUNDLE.title).limit(1))
    if bundle is None:
        bundle = await create_bundle(
            session, title=SHOWCASE_BUNDLE.title, output_lang=SHOWCASE_BUNDLE.output_lang,
            default_justification=SHOWCASE_BUNDLE.default_justification, actor=SEED_OWNER,
        )
        await put_member(session, bundle, revision=bundle.revision, login_id=SEED_EDITOR, role=EDITOR_ROLE, actor=SEED_OWNER)
    bundle_id = bundle.id
    await session.commit()
    return bundle_id


async def _find_paragraph(
    session: AsyncSession, bundle: Bundle, side: str, label: str, *, file_name: str | None = None, doc_no: str | None = None
) -> int:
    """문서의 문단 id — 번호 글(label)로 찾고, 같은 글이 또 나오면 문서에서 먼저 나온 것. 국문 · 영문 두 세트가 따로 선 문서는 출력
    언어 줄이 보이는 문단만 본다."""
    shown_in_lang = select(DocLine.paragraph_id).where(DocLine.lang == bundle.output_lang, DocLine.hidden.is_(False))
    query = (
        select(DocParagraph.id).join(Document, Document.id == DocParagraph.document_id)
        .where(Document.bundle_id == bundle.id, Document.side == side, DocParagraph.label == label, DocParagraph.id.in_(shown_in_lang))
        .order_by(DocParagraph.order_index).limit(1)
    )
    query = query.where(Document.file_name == file_name) if file_name is not None else query.where(Document.doc_no == doc_no)
    paragraph_id = await session.scalar(query)
    if paragraph_id is None:
        raise RuntimeError(f"showcase {side} paragraph {file_name or doc_no} {label!r} is missing - seed the documents first")
    return paragraph_id


async def seed_showcase_mappings(session: AsyncSession, bundle_id: int) -> int:
    """매핑이 하나도 없을 때만 SHOWCASE_MAPPINGS를 앱의 저장 흐름(`mappings.save_mappings`) 한 번으로 넣는다. 만든 행 수."""
    if await session.scalar(select(Mapping.id).where(Mapping.bundle_id == bundle_id).limit(1)) is not None:
        return 0
    bundle = await session.get(Bundle, bundle_id, populate_existing=True)
    if bundle is None:
        raise RuntimeError(f"bundle {bundle_id} is missing")
    ops = []
    for item in SHOWCASE_MAPPINGS:
        targets = [
            {"kind": "paragraph", "id": await _find_paragraph(session, bundle, "tobe", label, doc_no=doc_no)}
            for doc_no, label in item.targets
        ] or [{"kind": "deleted"}]
        source = {"kind": "paragraph", "id": await _find_paragraph(session, bundle, "asis", item.label, file_name=item.asis_file)}
        ops.append({"op": "set", "sources": [source], "targets": targets})
    out = await save_mappings(session, bundle, MappingSaveIn.model_validate({"revision": bundle.revision, "ops": ops}), actor=SEED_OWNER)
    await session.commit()
    return len(out.rows_changed)


async def _find_line(session: AsyncSession, bundle: Bundle, doc_no: str, paragraph_label: str, text_head: str) -> tuple[int, int]:
    """(문서 id, 줄 id) — 번호 글로 문단을 찾고 그 문단에서 글이 text_head로 시작하는 출력 언어 줄."""
    document_id = await session.scalar(select(Document.id).where(Document.bundle_id == bundle.id, Document.doc_no == doc_no))
    row = (await session.execute(
        select(DocLine.id).join(DocParagraph, DocParagraph.id == DocLine.paragraph_id)
        .where(
            DocParagraph.document_id == document_id, DocParagraph.label == paragraph_label,
            DocLine.lang == bundle.output_lang, DocLine.text.startswith(text_head),
        ).order_by(DocLine.id).limit(1)
    )).first()
    if document_id is None or row is None:
        raise RuntimeError(f"showcase line {doc_no} {paragraph_label!r} {text_head!r} is missing - seed the documents first")
    return document_id, row.id


# (op, 문서 번호, 문단 번호 글, 줄 글 머리) — 조작마다 서로 다른 문단 · 줄이라 앞 조작이 뒤 조작의 줄을 바꾸지 않는다
SHOWCASE_EDITS: tuple[tuple[str, str, str, str], ...] = (
    ("new_paragraph", EDIT_DOC_NO, "2.3", "시료를 꺼낼 때"),
    ("attach_up", EDIT_DOC_NO, "A", "장갑이 찢어지면"),
    ("send_down", EDIT_DOC_NO, "1.3", "보호 장갑과 보안경"),
    ("hide", EDIT_DOC_NO, "Chapter 1", "라벨이 없는 시료는"),
    ("hide", EDIT_ASIS_DOC_NO, "3.5", "꺼낸 시료는 되도록"),
)


async def seed_showcase_edits(session: AsyncSession, bundle_id: int) -> int:
    """문단 조작 기록이 하나도 없을 때만 SHOWCASE_EDITS를 앱의 조작 함수(`paragraph_edit.apply_edit`)로 하나씩 적용한다(조작마다 revision이
    하나 오른다). 남은 기록 수(제목 바로 아래의 새 문단은 나누기 · 제목 대체 둘). 매핑이 지워지는 조작은 쓰지 않는다 — 시연 매핑이 그대로여야 한다."""
    exists = select(StructureEdit.id).join(Document, Document.id == StructureEdit.document_id).where(Document.bundle_id == bundle_id)
    if await session.scalar(exists.limit(1)) is not None:
        return 0
    count = 0
    for op, doc_no, label, text_head in SHOWCASE_EDITS:
        bundle = await session.get(Bundle, bundle_id, populate_existing=True)
        if bundle is None:
            raise RuntimeError(f"bundle {bundle_id} is missing")
        document_id, line_id = await _find_line(session, bundle, doc_no, label, text_head)
        request = EditRequest(op=op, document_id=document_id, line_ids=[line_id], base_revision=bundle.revision, confirm=False)
        result = await apply_edit(session, bundle_id, SEED_OWNER, request)
        if not result.applied:
            raise RuntimeError(f"showcase edit {op} {doc_no} {label!r} would remove {result.mappings_removed} mappings")
        await session.commit()
        count += result.edits
    return count


@dataclass(frozen=True)
class SeedOutcome:
    bundle_id: int
    templates: int
    documents: int
    mappings: int
    edits: int


async def seed_showcase(session: AsyncSession) -> SeedOutcome:
    """묶음 · 템플릿 · 문서 · 매핑을 없을 때만 넣는다(멱등)."""
    bundle_id = await ensure_showcase_bundle(session)
    templates = await seed_templates(session)
    documents = await seed_demo_documents(session, [bundle_id], SHOWCASE_DOCUMENTS)
    mappings = await seed_showcase_mappings(session, bundle_id)
    edits = await seed_showcase_edits(session, bundle_id)
    return SeedOutcome(bundle_id=bundle_id, templates=templates, documents=documents, mappings=mappings, edits=edits)


# --- 확인 숫자 ---


@dataclass(frozen=True)
class WordHits:
    word: str
    asis_line_hits: int
    asis_paragraphs: int
    tobe_line_hits: int
    tobe_paragraphs: int
    heading_hits: int  # 문단 제목(대표 줄에서 번호를 뺀 글)에 든 수 — 0이어야 한다


@dataclass
class ShowcaseReport:
    bundle_id: int
    bundle_code: str
    n_asis: int
    n_tobe: int
    candidates: list[tuple[str, str]] = field(default_factory=list)  # (As-is 문서 번호, 번호 글)
    splits: list[tuple[str, str]] = field(default_factory=list)  # 줄 단위로 나눠 보낼 후보(2단계)
    ambiguous: list[tuple[str, str]] = field(default_factory=list)  # Same text가 두 곳 이상(places, 2026-12-15 전에는 애매)이거나 갈 곳이 너무 많은 것
    similar: list[tuple[str, str]] = field(default_factory=list)  # Similar 갈래(제목만 다름 · 낱말 적중률, 2026-12-15)
    near_miss: list[tuple[str, str]] = field(default_factory=list)  # Same text가 아닌 것만(Similar로는 뜰 수 있다)
    words: list[WordHits] = field(default_factory=list)
    tobe_depth: dict[str, tuple[int, str]] = field(default_factory=dict)  # 문서 종류 → (문단 수준, "문서 번호 글")
    asis_depth: tuple[int, str] = (0, "")
    longest_paragraph: tuple[int, str] = (0, "")  # To-be, 출력 언어로 보이는 줄 수
    longest_asis: tuple[int, str] = (0, "")  # As-is
    progress: dict[str, int] = field(default_factory=dict)
    unchanged: dict[str, int] = field(default_factory=dict)  # same · changed 행 수
    deleted_rows: int = 0
    mapping_rows: int = 0
    structure_edits: dict[str, int] = field(default_factory=dict)  # 문단 조작 op → 묶음 문서들의 기록 수


def _count_words(asis: list[DocumentParagraphs], tobe: list[DocumentParagraphs]) -> list[WordHits]:
    hits = []
    for word in SEARCH_WORDS:
        found = {
            side_name: [(view, line) for view in views for line in view.lines if word in line.text]
            for side_name, views in (("asis", asis), ("tobe", tobe))
        }
        titles = sum(
            1 for views in (asis, tobe) for view in views for paragraph in view.paragraphs if word in paragraph.title
        )
        hits.append(WordHits(
            word=word, asis_line_hits=len(found["asis"]), asis_paragraphs=len({line.paragraph_id for _, line in found["asis"]}),
            tobe_line_hits=len(found["tobe"]), tobe_paragraphs=len({line.paragraph_id for _, line in found["tobe"]}),
            heading_hits=titles,
        ))
    return hits


def _find_longest(views: list[DocumentParagraphs], doc_nos: dict[int, str], lang: str) -> tuple[int, str]:
    """출력 언어로 보이는 줄이 가장 많은 문단 — (줄 수, "문서 번호 번호 글"). 문서 정보 · 관계 문서 같은 제목 문단은 뺀다."""
    best = (0, "")
    for view in views:
        counts = Counter(line.paragraph_id for line in view.lines if not line.hidden and line.lang == lang)
        for paragraph in view.paragraphs:
            if paragraph.label_kind != "title" and counts[paragraph.id] > best[0]:
                best = (counts[paragraph.id], f"{doc_nos[view.document_id]} {paragraph.label}")
    return best


def _find_deepest(paragraphs: list[tuple[str, ParagraphView]]) -> tuple[int, str]:
    best = (0, "")
    for doc_no, paragraph in paragraphs:
        if paragraph.level > best[0]:
            best = (paragraph.level, f"{doc_no} {paragraph.label}")
    return best


async def collect_showcase_report(session: AsyncSession, bundle_id: int) -> ShowcaseReport:
    """장면마다 확인할 숫자 — 앱의 판정 함수를 그대로 부른다."""
    bundle = await session.get(Bundle, bundle_id, populate_existing=True)
    if bundle is None:
        raise RuntimeError(f"bundle {bundle_id} is missing")
    documents = (await session.execute(
        select(Document.id, Document.side, Document.file_name, Document.doc_no, Document.kind)
        .where(Document.bundle_id == bundle_id, Document.status == "ready")
    )).all()
    doc_no_of = {row.file_name: row.doc_no for row in documents}
    doc_nos = {row.id: row.doc_no for row in documents}
    kinds = {row.id: row.kind for row in documents}
    report = ShowcaseReport(
        bundle_id=bundle_id, bundle_code=bundle.code, n_asis=sum(row.side == "asis" for row in documents),
        n_tobe=sum(row.side == "tobe" for row in documents),
    )
    bundle_found = await find_bundle_exact_matches(session, bundle)
    info, matches = bundle_found.info, bundle_found.found.found

    def name(paragraph_id: int) -> tuple[str, str]:
        return doc_nos[info[paragraph_id].document_id], info[paragraph_id].label

    same = {paragraph_id: match for paragraph_id, match in matches.items() if match.kind == KIND_SAME}
    report.candidates = [name(paragraph_id) for paragraph_id, match in same.items() if match.split is None and match.n_places == 1]
    report.splits = [name(paragraph_id) for paragraph_id, match in same.items() if match.split is not None]
    report.ambiguous = sorted(
        [name(paragraph_id) for paragraph_id, match in same.items() if match.split is None and match.n_places > 1]
        + [name(paragraph_id) for paragraph_id in bundle_found.found.ambiguous]
    )
    report.similar = [name(paragraph_id) for paragraph_id, match in matches.items() if match.kind != KIND_SAME]
    for file_name, label in NEAR_MISS_PARAGRAPHS:
        paragraph_id = await _find_paragraph(session, bundle, "asis", label, file_name=file_name)
        if paragraph_id not in same and paragraph_id not in bundle_found.found.ambiguous:
            report.near_miss.append((doc_no_of[file_name], label))
    asis, tobe = await load_side(session, bundle_id, "asis"), await load_side(session, bundle_id, "tobe")
    report.words = _count_words(asis, tobe)
    for view in tobe:
        deepest = _find_deepest([(doc_nos[view.document_id], paragraph) for paragraph in view.paragraphs])
        if deepest[0] > report.tobe_depth.get(kinds[view.document_id], (0, ""))[0]:
            report.tobe_depth[kinds[view.document_id]] = deepest
    report.asis_depth = _find_deepest([(doc_nos[view.document_id], paragraph) for view in asis for paragraph in view.paragraphs])
    report.longest_paragraph = _find_longest(tobe, doc_nos, bundle.output_lang)
    report.longest_asis = _find_longest(asis, doc_nos, bundle.output_lang)
    mapped = await load_bundle_mappings(session, bundle)
    report.progress = mapped.progress.model_dump()
    report.unchanged = dict(Counter(row.unchanged.state for row in mapped.rows if row.unchanged is not None))
    report.deleted_rows = sum(row.target_kind == "deleted" for row in mapped.rows)
    report.mapping_rows = len(mapped.rows)
    edit_ops = await session.scalars(
        select(StructureEdit.op).join(Document, Document.id == StructureEdit.document_id).where(Document.bundle_id == bundle_id)
    )
    report.structure_edits = dict(Counter(edit_ops))
    return report


def format_report(outcome: SeedOutcome, report: ShowcaseReport) -> list[str]:
    def join(items: list[tuple[str, str]]) -> str:
        return ", ".join(f"{doc_no} {label}" for doc_no, label in items)

    lines = [
        f"seeded  bundle={report.bundle_id} code={report.bundle_code} title={SHOWCASE_BUNDLE.title!r} owner={SEED_OWNER} "
        f"editor={SEED_EDITOR} new: templates={outcome.templates} documents={outcome.documents} mappings={outcome.mappings} edits={outcome.edits}",
        f"docs    asis={report.n_asis} tobe={report.n_tobe}",
        f"a batch candidates={len(report.candidates)} splits={len(report.splits)} places={len(report.ambiguous)} similar={len(report.similar)} near_miss={len(report.near_miss)}",
        f"        candidates: {join(report.candidates)}",
        f"        splits (line by line): {join(report.splits)}",
        f"        places: {join(report.ambiguous)} | similar: {join(report.similar)} | near-miss (one char off): {join(report.near_miss)}",
    ]
    lines += [
        f"b find  {hit.word!r}: asis_line_hits={hit.asis_line_hits} (paragraphs {hit.asis_paragraphs}) tobe_line_hits={hit.tobe_line_hits} "
        f"(paragraphs {hit.tobe_paragraphs}) in_titles={hit.heading_hits}"
        for hit in report.words
    ]
    depth = " ".join(f"{kind}={value[0]} ({value[1]})" for kind, value in sorted(report.tobe_depth.items()))
    lines += [
        f"c depth tobe level {depth} | asis level={report.asis_depth[0]} ({report.asis_depth[1]})",
        f"        longest to-be paragraph={report.longest_paragraph[0]} lines ({report.longest_paragraph[1]}) | "
        f"longest as-is paragraph={report.longest_asis[0]} lines ({report.longest_asis[1]})",
        f"d edit  structure_edits={report.structure_edits}",
        f"e map   rows={report.mapping_rows} unchanged={report.unchanged} deleted={report.deleted_rows} progress={report.progress}",
    ]
    return lines


async def main(argv: list[str]) -> int:
    try:
        if settings.resolved_auth_mode() != "dev":
            print("refusing to seed: the showcase bundle is for a local dev database (AUTH_MODE=dev)", file=sys.stderr)
            return 1
        if argv:
            print("usage: python -m scripts.seed_v2_showcase", file=sys.stderr)
            return 2
        async with SessionLocal() as session:
            outcome = await seed_showcase(session)
            report = await collect_showcase_report(session, outcome.bundle_id)
        for line in format_report(outcome, report):
            print(line)
        return 0
    finally:
        await engine.dispose()


if __name__ == "__main__":  # 업로드 추출은 자식 프로세스가 이 파일을 다시 들인다 — 시드는 부모에서만 돈다
    sys.exit(asyncio.run(main(sys.argv[1:])))
