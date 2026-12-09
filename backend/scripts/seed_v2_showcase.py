"""로컬 시연 시드 — 배치(Batch) · 찾기 · 트리 깊이 조절 · To-be 구조 바로잡기를 한 묶음에서 확인하는 국문 묶음 하나(As-is 다섯 · To-be 넷,
문서는 scripts/showcase_docs.py)와 사람이 미리 저장한 매핑 몇 개(같은 글 · 바뀐 글 · Deleted · 두 곳으로). 로컬 전용(AUTH_MODE=dev),
서버 실행 금지.

`scripts.reset_db` 뒤에 돌린다(dev 디렉터리가 있어야 한다). `scripts.seed_v2_demo`와 함께 돌려도 되고(화면 스모크는 데모 묶음 둘을
전제한다) 이것만 돌려도 된다 — owner qa.member에게 `bundle.create`를 부여하고, 합성 공식 템플릿이 없으면 올린다. 다시 돌리면 같은 제목의
묶음 · 같은 이름의 문서 · 매핑을 또 만들지 않는다(멱등). 문서는 앱의 업로드 흐름(`ingest.ingest_upload` — 자식 프로세스 추출)으로 올린다.

끝에 장면마다 확인할 숫자를 찍는다(묶음 id · 문서 번호 · 묶음 열쇠 · 마디 id와 경로) — 판정은 앱 함수 그대로(Batch는
`exact_match.find_bundle_exact_matches`, 구조 고침 가능 여부는 `tobe_structure`, 진행 · 바뀌지 않음은 `mappings.load_bundle_mappings`).

실행 (backend/ 에서):
    bash:       .venv/bin/python -m scripts.seed_v2_showcase
    PowerShell: .venv\\Scripts\\python -m scripts.seed_v2_showcase
"""

import asyncio
import sys
from collections import Counter
from dataclasses import dataclass, field

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import SessionLocal, engine
from app.models import AccessGrant, Employee
from app.settings import settings
from app.sop.asis_groups import HEADING_KIND
from app.sop.bundles import create_bundle, put_member
from app.sop.constants import EDITOR_ROLE
from app.sop.exact_match import find_bundle_exact_matches
from app.sop.mappings import MappingSaveIn, load_bundle_mappings, save_mappings
from app.sop.models import AsisGroup, AsisLine, Bundle, Document, Mapping, TobeLine, TobeNode
from app.sop.tobe_live import select_live_nodes
from app.sop.tobe_tree import LEVEL_PART
from app.sop.tobe_structure import EDGE_FIRST, find_line_edges, map_merge_targets, map_node_sections, map_promote_blocks
from scripts.seed_v2_demo import SEED_EDITOR, SEED_OWNER, SEED_PERMISSION, DemoBundle, seed_demo_documents, seed_templates
from scripts.showcase_docs import (
    ASIS_BALANCE_FILE,
    ASIS_CALIBRATION_FILE,
    ASIS_EQUIPMENT_FILE,
    ASIS_PH_FILE,
    ASIS_STORAGE_FILE,
    DISPOSAL_TITLE,
    SEARCH_WORDS,
    SHOWCASE_DOCUMENTS,
    VISUAL_SHIFTED,
)

SHOWCASE_BUNDLE = DemoBundle(
    "SYNTHETIC 시연 — 배치 · 찾기 · 트리 · 구조 고침", "ko", "합성: 장비별 옛 SOP 다섯을 공통 SOP 하나와 WI 셋으로 다시 묶는다.",
)
FIX_DOC_NO = "SOP-QA-2001"  # 구조 바로잡기를 시연하는 To-be 문서
NEAR_MISS_GROUPS: tuple[tuple[str, str], ...] = (  # 한 글자만 달라 Batch 후보가 아닌 묶음(As-is 파일, 열쇠)
    (ASIS_BALANCE_FILE, "7.5"), (ASIS_PH_FILE, "7.4"), (ASIS_STORAGE_FILE, "3.3"),
)


@dataclass(frozen=True)
class _MapOp:
    """미리 저장할 매핑 하나 — As-is 묶음 하나 → To-be 마디들(문서 번호, 경로), 비면 Deleted."""

    asis_file: str
    key: str
    targets: tuple[tuple[str, str], ...]


SHOWCASE_MAPPINGS: tuple[_MapOp, ...] = (
    _MapOp(ASIS_BALANCE_FILE, "7.6", (("WI-QA-2101", "ch3/3.1"),)),  # 같은 글(바뀌지 않음)
    _MapOp(ASIS_BALANCE_FILE, "7.7", (("WI-QA-2101", "ch3/3.3"),)),  # 바뀐 글
    _MapOp(ASIS_PH_FILE, "7.5", (("WI-QA-2102", "ch2/2.3"),)),  # 바뀐 글
    _MapOp(ASIS_PH_FILE, "7.6", (("WI-QA-2102", "ch3"),)),  # 같은 글(단계 없는 Chapter)
    _MapOp(ASIS_EQUIPMENT_FILE, "6.2", ((FIX_DOC_NO, "6.2"),)),  # 바뀐 글(열 줄 가운데 한 줄)
    _MapOp(ASIS_CALIBRATION_FILE, "7.2", ((FIX_DOC_NO, "5"), ("WI-QA-2102", "ch2/2.3"))),  # 두 곳으로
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


async def _find_group(session: AsyncSession, bundle_id: int, file_name: str, key: str) -> int:
    group_id = await session.scalar(
        select(AsisGroup.id).join(Document, Document.id == AsisGroup.document_id)
        .where(Document.bundle_id == bundle_id, Document.side == "asis", Document.file_name == file_name, AsisGroup.key == key)
    )
    if group_id is None:
        raise RuntimeError(f"showcase As-is group {file_name} {key} is missing - seed the documents first")
    return group_id


async def _find_node(session: AsyncSession, bundle_id: int, doc_no: str, path: str) -> int:
    node_id = await session.scalar(
        select_live_nodes(TobeNode.id).join(Document, Document.id == TobeNode.document_id)
        .where(Document.bundle_id == bundle_id, Document.side == "tobe", Document.doc_no == doc_no, TobeNode.path == path)
    )
    if node_id is None:
        raise RuntimeError(f"showcase To-be node {doc_no} {path} is missing - seed the documents first")
    return node_id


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
            {"kind": "node", "node_id": await _find_node(session, bundle_id, doc_no, path)} for doc_no, path in item.targets
        ] or [{"kind": "deleted"}]
        source = {"kind": "group", "id": await _find_group(session, bundle_id, item.asis_file, item.key)}
        ops.append({"op": "set", "sources": [source], "targets": targets})
    out = await save_mappings(session, bundle, MappingSaveIn.model_validate({"revision": bundle.revision, "ops": ops}), actor=SEED_OWNER)
    await session.commit()
    return len(out.rows_changed)


@dataclass(frozen=True)
class SeedOutcome:
    bundle_id: int
    templates: int
    documents: int
    mappings: int


async def seed_showcase(session: AsyncSession) -> SeedOutcome:
    """묶음 · 템플릿 · 문서 · 매핑을 없을 때만 넣는다(멱등)."""
    bundle_id = await ensure_showcase_bundle(session)
    templates = await seed_templates(session)
    documents = await seed_demo_documents(session, [bundle_id], SHOWCASE_DOCUMENTS)
    mappings = await seed_showcase_mappings(session, bundle_id)
    return SeedOutcome(bundle_id=bundle_id, templates=templates, documents=documents, mappings=mappings)


# --- 확인 숫자 ---


@dataclass(frozen=True)
class WordHits:
    word: str
    asis_lines: int
    asis_groups: int
    tobe_lines: int
    tobe_nodes: int
    heading_hits: int  # As-is 제목 줄 · To-be 마디 제목에 든 수 — 0이어야 한다


@dataclass(frozen=True)
class FixSpot:
    """구조 고침 하나의 자리 — op, 대상 마디(id, 경로), 줄 id들, 받는 마디(id, 경로)."""

    op: str
    node_id: int
    node_path: str
    line_ids: tuple[int, ...] = ()
    into_id: int | None = None
    into_path: str = ""
    is_allowed: bool = False  # tobe_structure 판정으로 그 고침을 할 수 있다


@dataclass
class ShowcaseReport:
    bundle_id: int
    bundle_code: str
    n_asis: int
    n_tobe: int
    candidates: list[tuple[str, str]] = field(default_factory=list)  # (As-is 문서 번호, 열쇠)
    ambiguous: list[tuple[str, str]] = field(default_factory=list)
    near_miss: list[tuple[str, str]] = field(default_factory=list)  # 후보도 애매도 아닌 것만
    words: list[WordHits] = field(default_factory=list)
    tobe_depth: dict[str, tuple[int, str]] = field(default_factory=dict)  # 문서 종류 → (깊이, "문서 경로")
    asis_depth: tuple[int, str] = (0, "")
    longest_section: tuple[int, str] = (0, "")  # 출력 언어 줄 수
    longest_group: tuple[int, str] = (0, "")
    fix_document_id: int = 0
    fixes: list[FixSpot] = field(default_factory=list)
    suspicious_paths: list[str] = field(default_factory=list)
    progress: dict[str, int] = field(default_factory=dict)
    unchanged: dict[str, int] = field(default_factory=dict)  # same · changed 행 수
    deleted_rows: int = 0
    mapping_rows: int = 0


async def _count_words(session: AsyncSession, bundle_id: int) -> list[WordHits]:
    hits = []
    for word in SEARCH_WORDS:
        asis = (await session.execute(
            select(AsisLine.group_id, AsisLine.kind).join(Document, Document.id == AsisLine.document_id)
            .where(Document.bundle_id == bundle_id, AsisLine.text.contains(word))
        )).all()
        tobe = (await session.execute(
            select(TobeLine.node_id).join(TobeNode, TobeNode.id == TobeLine.node_id).join(Document, Document.id == TobeNode.document_id)
            .where(Document.bundle_id == bundle_id, TobeNode.retired_edit_id.is_(None), TobeLine.text.contains(word))
        )).scalars().all()
        titles = await session.scalar(
            select_live_nodes(TobeNode.id).join(Document, Document.id == TobeNode.document_id)
            .where(Document.bundle_id == bundle_id, or_(TobeNode.title_ko.contains(word), TobeNode.title_en.contains(word)))
            .limit(1)
        )
        body = [row for row in asis if row.kind != HEADING_KIND]
        hits.append(WordHits(
            word=word, asis_lines=len(body), asis_groups=len({row.group_id for row in body}), tobe_lines=len(tobe),
            tobe_nodes=len(set(tobe)), heading_hits=(len(asis) - len(body)) + (1 if titles is not None else 0),
        ))
    return hits


async def _read_trees(session: AsyncSession, bundle: Bundle, report: ShowcaseReport) -> None:
    """To-be 깊이 · 가장 긴 섹션(출력 언어 줄), As-is 열쇠 깊이 · 가장 긴 묶음."""
    nodes = {row.id: row for row in (await session.execute(
        select_live_nodes(
            TobeNode.id, TobeNode.parent_id, TobeNode.path, TobeNode.is_section, TobeNode.level, TobeNode.order_index,
            Document.doc_no, Document.kind,
        ).join(Document, Document.id == TobeNode.document_id).where(Document.bundle_id == bundle.id)
    )).all()}
    for node in nodes.values():
        depth, current = 1, node
        while current.parent_id is not None and current.parent_id in nodes:
            depth, current = depth + 1, nodes[current.parent_id]
        if depth > report.tobe_depth.get(node.kind, (0, ""))[0]:
            report.tobe_depth[node.kind] = (depth, f"{node.doc_no} {node.path}")
    section_of = map_node_sections(nodes)
    lines = (await session.execute(
        select(TobeLine.node_id).where(TobeLine.node_id.in_(list(nodes)), TobeLine.lang == bundle.output_lang)
    )).scalars().all()
    per_section = Counter(  # 부분(문서 정보 · 관계 문서 표)은 빼고 단계 · 조항 · Chapter만
        section_of[node_id] for node_id in lines
        if section_of.get(node_id) is not None and nodes[section_of[node_id]].level != LEVEL_PART
    )
    if per_section:
        section_id, count = per_section.most_common(1)[0]
        report.longest_section = (count, f"{nodes[section_id].doc_no} {nodes[section_id].path}")
    groups = (await session.execute(
        select(AsisGroup.id, AsisGroup.key, Document.doc_no).join(Document, Document.id == AsisGroup.document_id)
        .where(Document.bundle_id == bundle.id)
    )).all()
    for group in groups:
        depth = group.key.count(".") + 1 if group.key[:1].isdigit() else 0
        if depth > report.asis_depth[0]:
            report.asis_depth = (depth, f"{group.doc_no} {group.key}")
    body = (await session.execute(
        select(AsisLine.group_id).join(Document, Document.id == AsisLine.document_id)
        .where(Document.bundle_id == bundle.id, AsisLine.lang == bundle.output_lang, AsisLine.kind != HEADING_KIND,
               AsisLine.group_id.is_not(None))
    )).scalars().all()
    if body:
        group_id, count = Counter(body).most_common(1)[0]
        group = next(row for row in groups if row.id == group_id)
        report.longest_group = (count, f"{group.doc_no} {group.key}")


async def _read_fix_spots(session: AsyncSession, bundle_id: int, report: ShowcaseReport) -> None:
    """SOP-QA-2001의 잘못 읽힌 세 곳 — 판정은 tobe_structure(화면의 can_promote · edge · can_demote와 같은 함수). 이미 고친 곳은
    줄 · 마디가 그 자리에 없어 is_allowed가 거짓이다."""
    document = await session.scalar(
        select(Document).where(Document.bundle_id == bundle_id, Document.side == "tobe", Document.doc_no == FIX_DOC_NO)
    )
    if document is None:
        raise RuntimeError(f"showcase To-be document {FIX_DOC_NO} is missing")
    report.fix_document_id = document.id
    report.suspicious_paths = [
        path for warning in document.warnings or () if warning.get("kind") == "suspicious_section_number"
        for path in warning.get("detail", {}).get("paths", ())
    ]
    nodes = {node.id: node for node in await session.scalars(select_live_nodes(TobeNode).where(TobeNode.document_id == document.id))}
    by_path = {node.path: node for node in nodes.values()}
    lines = list(await session.scalars(select(TobeLine).where(TobeLine.node_id.in_(list(nodes)))))

    def pick_lines(path: str, texts: tuple[str, str]) -> tuple[int, ...]:
        return tuple(line.id for line in sorted(lines, key=lambda item: item.order_index)
                     if line.node_id == by_path[path].id and line.text in texts)

    blocks = map_promote_blocks(nodes, lines)
    title_lines = pick_lines("6.3.2", DISPOSAL_TITLE)
    report.fixes.append(FixSpot(
        "promote", by_path["6.3.2"].id, "6.3.2", title_lines,
        is_allowed=len(title_lines) == 2 and not any(line_id in blocks for line_id in title_lines),
    ))
    false_clause = by_path.get("0.5")  # 합치기를 이미 했으면 숨긴 마디라 없다
    target = map_merge_targets(nodes).get(false_clause.id) if false_clause is not None else None
    into = target.into_id if target is not None else None
    report.fixes.append(FixSpot(
        "demote", false_clause.id if false_clause is not None else 0, "0.5", into_id=into,
        into_path=nodes[into].path if into is not None else "", is_allowed=into is not None and into == by_path["5"].id,
    ))
    edges = find_line_edges(nodes, lines)
    shifted = pick_lines("6.1.2", VISUAL_SHIFTED)
    report.fixes.append(FixSpot(
        "move_lines", by_path["6.1.2"].id, "6.1.2", shifted, into_id=by_path["6.1.1"].id, into_path="6.1.1",
        is_allowed=len(shifted) == 2 and all(edges.get(line_id) == EDGE_FIRST for line_id in shifted),
    ))


async def collect_showcase_report(session: AsyncSession, bundle_id: int) -> ShowcaseReport:
    """장면마다 확인할 숫자 — 앱의 판정 함수를 그대로 부른다."""
    bundle = await session.get(Bundle, bundle_id, populate_existing=True)
    if bundle is None:
        raise RuntimeError(f"bundle {bundle_id} is missing")
    documents = (await session.execute(
        select(Document.side, Document.file_name, Document.doc_no).where(Document.bundle_id == bundle_id, Document.status == "ready")
    )).all()
    doc_no_of = {row.file_name: row.doc_no for row in documents}
    report = ShowcaseReport(
        bundle_id=bundle_id, bundle_code=bundle.code, n_asis=sum(row.side == "asis" for row in documents),
        n_tobe=sum(row.side == "tobe" for row in documents),
    )
    found, info, _ = await find_bundle_exact_matches(session, bundle)
    doc_no_by_id = dict((await session.execute(select(Document.id, Document.doc_no).where(Document.bundle_id == bundle_id))).tuples().all())
    report.candidates = [(doc_no_by_id[info[group_id].document_id], info[group_id].key) for group_id in found.matches]
    report.ambiguous = sorted((doc_no_by_id[info[group_id].document_id], info[group_id].key) for group_id in found.ambiguous)
    for file_name, key in NEAR_MISS_GROUPS:
        group_id = await _find_group(session, bundle_id, file_name, key)
        if group_id not in found.matches and group_id not in found.ambiguous:
            report.near_miss.append((doc_no_of[file_name], key))
    report.words = await _count_words(session, bundle_id)
    await _read_trees(session, bundle, report)
    await _read_fix_spots(session, bundle_id, report)
    mapped = await load_bundle_mappings(session, bundle)
    report.progress = mapped.progress.model_dump()
    report.unchanged = dict(Counter(row.unchanged.state for row in mapped.rows if row.unchanged is not None))
    report.deleted_rows = sum(row.target_kind == "deleted" for row in mapped.rows)
    report.mapping_rows = len(mapped.rows)
    return report


def format_report(outcome: SeedOutcome, report: ShowcaseReport) -> list[str]:
    def join(items: list[tuple[str, str]]) -> str:
        return ", ".join(f"{doc_no} {key}" for doc_no, key in items)

    lines = [
        f"seeded  bundle={report.bundle_id} code={report.bundle_code} title={SHOWCASE_BUNDLE.title!r} owner={SEED_OWNER} "
        f"editor={SEED_EDITOR} new: templates={outcome.templates} documents={outcome.documents} mappings={outcome.mappings}",
        f"docs    asis={report.n_asis} tobe={report.n_tobe}",
        f"a batch candidates={len(report.candidates)} ambiguous={len(report.ambiguous)} near_miss={len(report.near_miss)}",
        f"        candidates: {join(report.candidates)}",
        f"        ambiguous: {join(report.ambiguous)} | near-miss (one char off): {join(report.near_miss)}",
    ]
    lines += [
        f"b find  {hit.word!r}: asis_lines={hit.asis_lines} (groups {hit.asis_groups}) tobe_lines={hit.tobe_lines} "
        f"(nodes {hit.tobe_nodes}) in_headings={hit.heading_hits}"
        for hit in report.words
    ]
    depth = " ".join(f"{kind}={value[0]} ({value[1]})" for kind, value in sorted(report.tobe_depth.items()))
    lines += [
        f"c tree  tobe depth {depth} | asis key depth={report.asis_depth[0]} ({report.asis_depth[1]})",
        f"        longest section={report.longest_section[0]} lines ({report.longest_section[1]}) | "
        f"longest group={report.longest_group[0]} lines ({report.longest_group[1]})",
        f"d fix   {FIX_DOC_NO} document_id={report.fix_document_id} suspicious_section_number={report.suspicious_paths}",
    ]
    for fix in report.fixes:
        into = f" -> {fix.into_path} (node {fix.into_id})" if fix.into_id is not None else ""
        lines.append(
            f"        {fix.op}: node {fix.node_id} path {fix.node_path} lines {list(fix.line_ids)}{into} allowed={fix.is_allowed}"
        )
    lines.append(
        f"e map   rows={report.mapping_rows} unchanged={report.unchanged} deleted={report.deleted_rows} progress={report.progress}"
    )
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
