"""로컬 데모 시드 — 합성 사용자로 묶음 둘(출력 언어 ko 하나 · en 하나)과 묶음마다 합성 문서 넷(As-is 둘 · To-be 둘), 번호 묶음을
보이는 합성 As-is 셋(언어 배치마다 하나, scripts/synthetic_asis.py)을 만든다.
로컬 전용(AUTH_MODE=dev), 서버 실행 금지.

`scripts.reset_db` 뒤에 돌린다(dev 디렉터리와 데모 권한이 있어야 한다). 다시 돌려도 같은 제목의 묶음 · 같은 이름의 문서를 또 만들지
않는다(멱등). `DEV_ENFORCE_PERMISSIONS=true`로 띄운 서버에서 qa.member가 **New bundle**을 쓸 수 있게 `bundle.create`를 직접 부여한다.
문서는 앱의 업로드 흐름(`ingest.ingest_upload` — 자식 프로세스 추출)으로 올린다(문서 내용은 scripts/demo_docs.py) — To-be 문서는
그 흐름에서 섹션 나무가 함께 생긴다. 매핑은 그 표를 만드는 모듈이 여기에 더해 간다.

실행 (backend/ 에서):
    bash:       .venv/bin/python -m scripts.seed_v2_demo
    PowerShell: .venv\\Scripts\\python -m scripts.seed_v2_demo
"""

import asyncio
import sys
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import SessionLocal, engine
from app.models import AccessGrant, Employee
from app.settings import settings
from app.sop.bundles import create_bundle, put_member
from app.sop.constants import EDITOR_ROLE
from app.sop.ingest import ingest_upload
from app.sop.models import Bundle, Document
from scripts.demo_docs import DEMO_DOCUMENTS, DemoDocument
from scripts.synthetic_asis import ASIS_DEMO_DOCUMENTS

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


async def main() -> int:
    try:
        if settings.resolved_auth_mode() != "dev":
            print("refusing to seed: demo bundles are for a local dev database (AUTH_MODE=dev)", file=sys.stderr)
            return 1
        async with SessionLocal() as session:
            bundle_ids = await seed_demo_bundles(session)
            documents = await seed_demo_documents(session, bundle_ids)
            documents += await seed_asis_documents(session, bundle_ids)
        print(
            f"seeded  bundles={bundle_ids} documents={documents} owner={SEED_OWNER} editor={SEED_EDITOR} "
            f"grant={SEED_PERMISSION}"
        )
        return 0
    finally:
        await engine.dispose()


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
