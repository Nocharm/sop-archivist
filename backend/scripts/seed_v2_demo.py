"""로컬 데모 시드 — 합성 사용자로 묶음 둘(출력 언어 ko 하나 · en 하나)과 묶음마다 합성 문서 넷(As-is 둘 · To-be 둘), 번호 문단을
보이는 합성 As-is 셋(언어 배치마다 하나, scripts/synthetic_asis.py), 합성 공식 템플릿 셋(SOP · WI · General), 게시 중 일반 공지 하나를 만든다.
로컬 전용(AUTH_MODE=dev), 서버 실행 금지.

`scripts.reset_db` 뒤에 돌린다(dev 디렉터리와 데모 권한이 있어야 한다). 다시 돌려도 같은 제목의 묶음 · 같은 이름의 문서를 또 만들지
않는다(멱등). `DEV_ENFORCE_PERMISSIONS=true`로 띄운 서버에서 qa.member가 **New bundle**을 쓸 수 있게 `bundle.create`를 직접 부여한다.
문서는 앱의 업로드 흐름(`ingest.ingest_upload` — 자식 프로세스 추출)으로 올린다(문서 내용은 scripts/demo_docs.py) — 두 쪽 모두
그 흐름에서 줄 · 문단이 함께 생긴다. 매핑은 문단 id로 쓴다. 영어 묶음에는 배정 화면의 상태를 보이는 데모 매핑 몇 개를 넣는다(배정됨 · 1:다 · 갈라짐 ·
Deleted) — 한글 묶음은 미배정 그대로 둔다.

`--worst`를 붙이면 최악 합성 묶음(scripts/synthetic_worst.py — As-is 약 8,000줄 · 번호 문단 1,310개, To-be 40문서 · 섹션 1,500개)을
하나 더 만든다. 배정 화면의 첫 그림과 글쇠 이동을 재는 자료다(문서 50개를 올리느라 몇 분 걸린다). 화면 스모크는 이 묶음이 없는
시드를 전제하니 재고 난 뒤에는 DB를 다시 시드한다.

실행 (backend/ 에서):
    bash:       .venv/bin/python -m scripts.seed_v2_demo [--worst]
    PowerShell: .venv\\Scripts\\python -m scripts.seed_v2_demo [--worst]
"""

import asyncio
import sys
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import SessionLocal, engine
from app import clock
from app.models import AccessGrant, Employee, Notice
from app.notices import NoticeInput, create_notice
from app.settings import settings
from app.sop.axis import create_axis_value, load_axis_values
from app.sop.bundles import create_bundle, put_member
from app.sop.constants import EDITOR_ROLE
from app.sop.ingest import extract_template_file, ingest_upload
from app.sop.mappings import MappingSaveIn, save_mappings
from app.sop.models import Bundle, DocLine, DocParagraph, Document, Mapping, Template
from app.sop.templates import create_template
from scripts.demo_docs import AXIS_DEMO_DOCUMENTS, DEMO_DOCUMENTS, DemoDocument
from scripts.synthetic_asis import ASIS_DEMO_DOCUMENTS
from scripts.synthetic_tobe import TEMPLATE_BUILDERS, TEMPLATE_FILE_NAMES
from scripts.synthetic_worst import build_worst_documents

SEED_OWNER = "qa.member"  # 묶음의 owner — 화면 스모크가 이 사람으로 본다
SEED_EDITOR = "qa.lead"
SEED_PERMISSION = "bundle.create"


@dataclass(frozen=True)
class DemoBundle:
    title: str
    output_lang: str
    default_justification: str


# 제목이 열쇠다 — 다시 돌리면 같은 제목은 건너뛴다. 모두 지어낸 글이고 `SYNTHETIC`으로 시작한다
DEMO_BUNDLES: tuple[DemoBundle, ...] = (
    DemoBundle("SYNTHETIC 원심분리기 재구성", "ko", "합성: 기기별 SOP를 공통 SOP와 WI로 다시 묶는다."),
    DemoBundle("SYNTHETIC Balance restructuring", "en", "Synthetic: per-instrument SOPs regrouped into one SOP and WIs."),
)


async def seed_demo_bundles(session: AsyncSession) -> list[int]:
    """데모 묶음과 owner의 `bundle.create` 부여를 없을 때만 넣고 커밋한다. 묶음 id를 DEMO_BUNDLES 차례로 돌려준다."""
    for login_id in (SEED_OWNER, SEED_EDITOR):
        if await session.get(Employee, login_id) is None:
            raise RuntimeError(f"dev user {login_id} is missing - run scripts.reset_db first")
    grant_filter = AccessGrant.build_identity_filter("user", SEED_OWNER, None, SEED_PERMISSION)
    if await session.scalar(select(AccessGrant.id).where(grant_filter).limit(1)) is None:
        session.add(AccessGrant(subject_type="user", subject_id=SEED_OWNER, permission=SEED_PERMISSION, created_by="seed"))
    bundle_ids: list[int] = []
    for demo in DEMO_BUNDLES:
        bundle = await session.scalar(select(Bundle).where(Bundle.title == demo.title).limit(1))
        if bundle is None:
            bundle = await create_bundle(
                session, title=demo.title, output_lang=demo.output_lang,
                default_justification=demo.default_justification, actor=SEED_OWNER,
            )
            await put_member(
                session, bundle, revision=bundle.revision, login_id=SEED_EDITOR, role=EDITOR_ROLE, actor=SEED_OWNER
            )
        bundle_ids.append(bundle.id)
    await session.commit()
    return bundle_ids


async def seed_templates(session: AsyncSession) -> int:
    """합성 공식 템플릿 셋(SOP · WI · General, scripts/synthetic_tobe.py)을 템플릿이 하나도 없을 때만 올린다(N5-R9) — 관리 화면과 같은
    읽기(격리 자식)로. 문서보다 먼저 올려 데모 To-be의 참고 값(스타일 비율 · 템플릿 밖 아이콘)이 처음부터 찬다. 올린 수를 돌려준다."""
    if await session.scalar(select(Template.id).limit(1)) is not None:
        return 0
    for kind, build in TEMPLATE_BUILDERS.items():
        data, file_name = build(), TEMPLATE_FILE_NAMES[kind]
        outcome = await extract_template_file(data, file_name)
        await create_template(session, kind=kind, file_name=file_name, data=data, outcome=outcome, actor=SEED_OWNER)
    await session.commit()
    return len(TEMPLATE_BUILDERS)


async def seed_demo_documents(
    session: AsyncSession, bundle_ids: list[int], documents: tuple[DemoDocument, ...] = DEMO_DOCUMENTS
) -> int:
    """묶음마다 데모 문서 넷을 없을 때만(같은 쪽 · 같은 파일 이름) 올린다. 새로 올린 수를 돌려준다."""
    uploaded = 0
    for bundle_id in bundle_ids:
        for demo in documents:
            taken = await session.scalar(
                select(Document.id).where(
                    Document.bundle_id == bundle_id, Document.side == demo.side, Document.file_name == demo.file_name
                )
            )
            if taken is not None:
                continue
            bundle = await session.get(Bundle, bundle_id, populate_existing=True)
            if bundle is None:
                raise RuntimeError(f"bundle {bundle_id} is missing")
            result = await ingest_upload(
                session, bundle=bundle, side=demo.side, file_name=demo.file_name, data=demo.build(), actor=SEED_OWNER
            )
            if result.document.status != "ready":
                raise RuntimeError(f"demo document {demo.file_name} was not read: {result.document.reject_code}")
            uploaded += 1
    return uploaded


async def seed_asis_documents(session: AsyncSession, bundle_ids: list[int]) -> int:
    """묶음마다 합성 As-is 셋(한/영 연달아 · 영어만 · 한/영 반쪽)을 올린다 — 업로드가 줄 · 문단을 만든다(N3-R8)."""
    return await seed_demo_documents(session, bundle_ids, ASIS_DEMO_DOCUMENTS)


# 공장 · 기기 값 목록(N7-R8) — (종류, 이름, 별칭)
AXIS_DEMO_VALUES: tuple[tuple[str, str, tuple[str, ...]], ...] = (
    ("plant", "Plant A", ("PA", "P-A")),
    ("plant", "Plant B", ()),
    ("instrument", "Instrument X", ()),
)


async def seed_axis_demo(session: AsyncSession, bundle_ids: list[int]) -> int:
    """값 목록을 없을 때만 넣고(넣으면 이미 올린 To-be 문서의 공장 · 기기를 다시 읽는다), 주어진 묶음마다 제목에 `(PA)`가 있는 합성 As-is
    하나와 Building 칸이 Plant B인 둘째 합성 WI를 올린다. 새로 올린 문서 수를 돌려준다. 시드의 main은 한글 묶음에만 넣는다 — 영어 묶음은
    배정 · Excel 스모크의 수가 그대로여야 한다."""
    if not await load_axis_values(session):
        for kind, name, aliases in AXIS_DEMO_VALUES:
            await create_axis_value(session, kind=kind, name=name, aliases=aliases, actor=SEED_OWNER)
        await session.commit()
    return await seed_demo_documents(session, bundle_ids, AXIS_DEMO_DOCUMENTS)


MAPPED_ASIS_FILE = ASIS_DEMO_DOCUMENTS[0].file_name  # 데모 매핑을 넣는 As-is 문서(scripts/synthetic_asis.py 한/영 연달아)
SAME_TEXT_ASIS_FILE = ASIS_DEMO_DOCUMENTS[1].file_name  # 영어만 든 As-is — 7.1 제목(Preparation)이 WI Chapter 1 제목과 같은 글이지만, 문단 모델은 Chapter 1의 Key Point 줄까지 견주어 바뀜이다
MAPPED_WI_DOC_NO = "WI-QA-0201"
MAPPED_SOP_DOC_NO = "SOP-QA-0101"
DEMO_EXTRA = "Synthetic: the retention rule moved to the SOP."


async def seed_demo_mappings(session: AsyncSession, bundle_id: int) -> int:
    """묶음 하나에 데모 매핑을 없을 때만 넣는다 — 7.1 배정됨, 7.2.1 두 곳으로(1:다 + 덧붙인 사유), 7.3 갈라짐(줄 하나만 Deleted),
    7.5 Deleted(여기까지 바뀐 글), 영어만 든 As-is의 7.1은 WI Chapter 1로(제목만 같다 — 바뀜). 앱의 저장 흐름(`mappings.save_mappings`)을
    그대로 쓴다. 만든 행 수를 돌려준다."""
    bundle = await session.get(Bundle, bundle_id, populate_existing=True)
    if bundle is None:
        raise RuntimeError(f"bundle {bundle_id} is missing")
    if await session.scalar(select(Mapping.id).where(Mapping.bundle_id == bundle_id).limit(1)) is not None:
        return 0
    async def find_paragraphs(side: str, file_name: str | None = None, doc_no: str | None = None) -> dict[str, DocParagraph]:
        """문서의 문단 — 번호 글(label)이 열쇠다(같은 글이 또 나오면 문서에서 먼저 나온 것). 번호 없는 문단은 열쇠가 없다.
        한 문서에 국문 · 영문 두 세트가 따로 선 WI는 같은 번호가 두 번 나오므로, 출력 언어 줄이 보이는 문단만 고른다."""
        shown_in_lang = select(DocLine.paragraph_id).where(DocLine.lang == bundle.output_lang, DocLine.hidden.is_(False))
        query = (
            select(DocParagraph).join(Document, Document.id == DocParagraph.document_id)
            .where(Document.bundle_id == bundle_id, Document.side == side, DocParagraph.label != "", DocParagraph.id.in_(shown_in_lang))
            .order_by(DocParagraph.order_index)
        )
        query = query.where(Document.file_name == file_name) if file_name is not None else query.where(Document.doc_no == doc_no)
        found: dict[str, DocParagraph] = {}
        for paragraph in await session.scalars(query):
            found.setdefault(paragraph.label, paragraph)
        return found

    asis = await find_paragraphs("asis", file_name=MAPPED_ASIS_FILE)
    same_text = await find_paragraphs("asis", file_name=SAME_TEXT_ASIS_FILE)
    wi = await find_paragraphs("tobe", doc_no=MAPPED_WI_DOC_NO)
    sop = await find_paragraphs("tobe", doc_no=MAPPED_SOP_DOC_NO)

    split_line = await session.scalar(
        select(DocLine.id)
        .where(
            DocLine.paragraph_id == asis["7.3"].id, DocLine.kind == "cell", DocLine.lang == bundle.output_lang,
            DocLine.hidden.is_(False),
        )
        .order_by(DocLine.order_index.desc())
        .limit(1)
    )
    if split_line is None:
        raise RuntimeError("demo As-is paragraph 7.3 has no cell line to split off")

    def paragraph(found: dict[str, DocParagraph], label: str) -> dict[str, object]:
        if label not in found:
            raise RuntimeError(f"demo paragraph {label} is missing - seed the documents first")
        return {"kind": "paragraph", "id": found[label].id}

    body = MappingSaveIn.model_validate({
        "revision": bundle.revision,
        "ops": [
            {"op": "set", "sources": [paragraph(asis, "7.1")], "targets": [paragraph(wi, "1.1")]},
            {
                "op": "set", "sources": [paragraph(asis, "7.2.1")], "justification_extra": DEMO_EXTRA,
                "targets": [paragraph(wi, "1.2"), paragraph(sop, "6.1")],
            },
            {"op": "set", "sources": [paragraph(asis, "7.3")], "targets": [paragraph(wi, "Chapter 3")]},
            {"op": "set", "sources": [{"kind": "line", "id": split_line}], "targets": [{"kind": "deleted"}]},
            {"op": "set", "sources": [paragraph(asis, "7.5")], "targets": [{"kind": "deleted"}]},
            {"op": "set", "sources": [paragraph(same_text, "7.1")], "targets": [paragraph(wi, "Chapter 1")]},
        ],
    })
    out = await save_mappings(session, bundle, body, actor=SEED_OWNER)
    await session.commit()
    return len(out.rows_changed)


WORST_BUNDLE = DemoBundle("SYNTHETIC Worst case", "ko", "합성: 최악 규모의 묶음.")


async def seed_worst_bundle(session: AsyncSession) -> tuple[int, int]:
    """최악 합성 묶음을 없을 때만 만들고 그 문서를 올린다(G17 — 배정 화면 첫 그림 재기). (묶음 id, 새로 올린 문서 수)."""
    bundle = await session.scalar(select(Bundle).where(Bundle.title == WORST_BUNDLE.title).limit(1))
    if bundle is None:
        bundle = await create_bundle(
            session, title=WORST_BUNDLE.title, output_lang=WORST_BUNDLE.output_lang,
            default_justification=WORST_BUNDLE.default_justification, actor=SEED_OWNER,
        )
        await session.commit()
    bundle_id = bundle.id
    return bundle_id, await seed_demo_documents(session, [bundle_id], tuple(build_worst_documents()))


SEED_NOTICE_TITLE = "SYNTHETIC 공지 — 시연"  # 제목이 열쇠 — 다시 돌리면 건너뛴다


async def seed_demo_notice(session: AsyncSession) -> int:
    """게시 중 일반 공지 하나 — 중요 공지는 만들지 않는다(시드를 쓰는 다른 스모크에서 창이 저절로 열려 화면을 덮지 않게)."""
    if await session.scalar(select(Notice.id).where(Notice.title == SEED_NOTICE_TITLE)) is not None:
        return 0
    data = NoticeInput(
        title=SEED_NOTICE_TITLE, body_md="합성 공지입니다.\n\n오른쪽 위 **확성기**에서 지난 공지를 다시 볼 수 있습니다.",
        importance="normal", start_date=clock.now().date(), end_date=None, draft_file=None,
    )
    await create_notice(session, data, "dev.admin")
    return 1


async def main(argv: list[str]) -> int:
    try:
        if settings.resolved_auth_mode() != "dev":
            print("refusing to seed: demo bundles are for a local dev database (AUTH_MODE=dev)", file=sys.stderr)
            return 1
        if any(arg != "--worst" for arg in argv):
            print("usage: python -m scripts.seed_v2_demo [--worst]", file=sys.stderr)
            return 2
        async with SessionLocal() as session:
            bundle_ids = await seed_demo_bundles(session)
            templates = await seed_templates(session)
            documents = await seed_demo_documents(session, bundle_ids)
            documents += await seed_asis_documents(session, bundle_ids)
            mappings = await seed_demo_mappings(session, bundle_ids[1])
            documents += await seed_axis_demo(session, bundle_ids[:1])
            notices = await seed_demo_notice(session)
            print(
                f"seeded  bundles={bundle_ids} templates={templates} documents={documents} mappings={mappings} owner={SEED_OWNER} "
                f"editor={SEED_EDITOR} grant={SEED_PERMISSION} notices={notices}"
            )
            if "--worst" in argv:
                worst_id, worst_documents = await seed_worst_bundle(session)
                print(f"seeded  worst bundle={worst_id} documents={worst_documents}")
        return 0
    finally:
        await engine.dispose()


if __name__ == "__main__":
    sys.exit(asyncio.run(main(sys.argv[1:])))
