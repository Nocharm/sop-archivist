"""로컬 데모 시드 — 합성 사용자로 묶음 둘(출력 언어 ko 하나 · en 하나)과 묶음마다 합성 문서 넷(As-is 둘 · To-be 둘), 번호 묶음을
보이는 합성 As-is 셋(언어 배치마다 하나, scripts/synthetic_asis.py), 합성 공식 템플릿 셋(SOP · WI · General)을 만든다.
로컬 전용(AUTH_MODE=dev), 서버 실행 금지.

`scripts.reset_db` 뒤에 돌린다(dev 디렉터리와 데모 권한이 있어야 한다). 다시 돌려도 같은 제목의 묶음 · 같은 이름의 문서를 또 만들지
않는다(멱등). `DEV_ENFORCE_PERMISSIONS=true`로 띄운 서버에서 qa.member가 **New bundle**을 쓸 수 있게 `bundle.create`를 직접 부여한다.
문서는 앱의 업로드 흐름(`ingest.ingest_upload` — 자식 프로세스 추출)으로 올린다(문서 내용은 scripts/demo_docs.py) — To-be 문서는
그 흐름에서 섹션 나무가 함께 생긴다. 영어 묶음에는 배정 화면의 상태를 보이는 데모 매핑 몇 개를 넣는다(배정됨 · 1:다 · 갈라짐 ·
Deleted) — 한글 묶음은 미배정 그대로 둔다.

`--worst`를 붙이면 최악 합성 묶음(scripts/synthetic_worst.py — As-is 약 8,000줄 · 번호 묶음 1,310개, To-be 40문서 · 섹션 1,500개)을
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
from app.models import AccessGrant, Employee
from app.settings import settings
from app.sop.axis import create_axis_value, load_axis_values
from app.sop.bundles import create_bundle, put_member
from app.sop.constants import EDITOR_ROLE
from app.sop.ingest import extract_template_file, ingest_upload
from app.sop.mappings import MappingSaveIn, save_mappings
from app.sop.models import AsisGroup, AsisLine, Bundle, Document, Mapping, Template, TobeNode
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
    """묶음마다 합성 As-is 셋(한/영 연달아 · 영어만 · 한/영 반쪽)을 올린다 — 업로드가 줄 · 번호 묶음을 만든다(N3-R8)."""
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
SAME_TEXT_ASIS_FILE = ASIS_DEMO_DOCUMENTS[1].file_name  # 영어만 든 As-is — 7.1 제목(Preparation)이 WI Chapter 1 제목과 같은 글이다(바뀌지 않음 N10)
MAPPED_WI_DOC_NO = "WI-QA-0201"
MAPPED_SOP_DOC_NO = "SOP-QA-0101"
DEMO_EXTRA = "Synthetic: the retention rule moved to the SOP."


async def seed_demo_mappings(session: AsyncSession, bundle_id: int) -> int:
    """묶음 하나에 데모 매핑을 없을 때만 넣는다 — 7.1 배정됨, 7.2.1 두 곳으로(1:다 + 덧붙인 사유), 7.3 갈라짐(줄 하나만 Deleted),
    7.5 Deleted(여기까지 바뀐 글), 영어만 든 As-is의 7.1은 WI Chapter 1로(같은 글 — Same text). 앱의 저장 흐름(`mappings.save_mappings`)을
    그대로 쓴다. 만든 행 수를 돌려준다."""
    bundle = await session.get(Bundle, bundle_id, populate_existing=True)
    if bundle is None:
        raise RuntimeError(f"bundle {bundle_id} is missing")
    if await session.scalar(select(Mapping.id).where(Mapping.bundle_id == bundle_id).limit(1)) is not None:
        return 0
    async def find_groups(file_name: str) -> dict[str, int]:
        return dict((await session.execute(
            select(AsisGroup.key, AsisGroup.id)
            .join(Document, Document.id == AsisGroup.document_id)
            .where(Document.bundle_id == bundle_id, Document.side == "asis", Document.file_name == file_name)
        )).all())

    groups = await find_groups(MAPPED_ASIS_FILE)
    same_text = await find_groups(SAME_TEXT_ASIS_FILE)

    async def find_node(doc_no: str, path: str) -> int:
        node_id = await session.scalar(
            select(TobeNode.id)
            .join(Document, Document.id == TobeNode.document_id)
            .where(Document.bundle_id == bundle_id, Document.side == "tobe", Document.doc_no == doc_no, TobeNode.path == path)
        )
        if node_id is None:
            raise RuntimeError(f"demo To-be node {doc_no} {path} is missing - seed the documents first")
        return node_id

    split_line = await session.scalar(
        select(AsisLine.id)
        .where(AsisLine.group_id == groups["7.3"], AsisLine.kind == "cell", AsisLine.lang == bundle.output_lang)
        .order_by(AsisLine.order_index.desc())
        .limit(1)
    )
    if split_line is None:
        raise RuntimeError("demo As-is group 7.3 has no cell line to split off")

    def group(key: str) -> dict[str, object]:
        return {"kind": "group", "id": groups[key]}

    def node(node_id: int) -> dict[str, object]:
        return {"kind": "node", "node_id": node_id}

    body = MappingSaveIn.model_validate({
        "revision": bundle.revision,
        "ops": [
            {"op": "set", "sources": [group("7.1")], "targets": [node(await find_node(MAPPED_WI_DOC_NO, "ch1/1.1"))]},
            {
                "op": "set", "sources": [group("7.2.1")], "justification_extra": DEMO_EXTRA,
                "targets": [
                    node(await find_node(MAPPED_WI_DOC_NO, "ch1/1.2")), node(await find_node(MAPPED_SOP_DOC_NO, "6.1")),
                ],
            },
            {"op": "set", "sources": [group("7.3")], "targets": [node(await find_node(MAPPED_WI_DOC_NO, "ch3"))]},
            {"op": "set", "sources": [{"kind": "line", "id": split_line}], "targets": [{"kind": "deleted"}]},
            {"op": "set", "sources": [group("7.5")], "targets": [{"kind": "deleted"}]},
            {
                "op": "set", "sources": [{"kind": "group", "id": same_text["7.1"]}],
                "targets": [node(await find_node(MAPPED_WI_DOC_NO, "ch1"))],
            },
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
            print(
                f"seeded  bundles={bundle_ids} templates={templates} documents={documents} mappings={mappings} owner={SEED_OWNER} "
                f"editor={SEED_EDITOR} grant={SEED_PERMISSION}"
            )
            if "--worst" in argv:
                worst_id, worst_documents = await seed_worst_bundle(session)
                print(f"seeded  worst bundle={worst_id} documents={worst_documents}")
        return 0
    finally:
        await engine.dispose()


if __name__ == "__main__":
    sys.exit(asyncio.run(main(sys.argv[1:])))
