"""정답표 씨앗 · 추천 점검 API(N13) — 씨앗 묶음 목록 · 만들기 · 지우기, 정답표 미리보기 · 가져오기, 추천 점검 목록 · 돌리기. 모두
`reference.manage`(`/api/admin/*`는 엔드포인트마다 권한 의존성).

정답표 파일은 저장하지 않는다 — 화면이 고를 때 읽어 둔 바이트를 미리보기와 가져오기에 두 번 보낸다(K3). 파일을 읽고 줄로 해석하는 동안 DB 연결을
놓는다(미리보기 · 가져오기 모두, 보통 묶음의 업로드 · 템플릿 올리기와 같다).
"""

import hashlib
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Path, Query, Response, UploadFile
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.access.deps import require_permission
from app.db import get_session
from app.sop.errors import raise_rule
from app.sop.eval_runs import EvalListOut, EvalRunIn, list_eval_bundles, run_eval
from app.sop.ingest import MAX_FILE_NAME_CHARS
from app.sop.membership import ensure_active_account
from app.sop.paragraph_excel import MAX_EXCEL_BYTES
from app.sop.seeds import (
    LayoutIn,
    SeedBundleOut,
    SeedCreateIn,
    SeedImportResultOut,
    SeedListOut,
    SheetPreviewOut,
    create_seed_bundle,
    delete_seed_bundle,
    get_seed_bundle,
    import_seed_sheet,
    list_seed_bundles,
    load_sheet_rows,
    preview_sheet,
)
from app.sop.segment import has_unstorable_char

router = APIRouter(prefix="/api/admin", tags=["seeds"])

_require_reference_manage = require_permission("reference.manage")
BundleIdPath = Annotated[int, Path(ge=1, le=2_147_483_647)]
Revision = Annotated[int, Query(ge=1)]


async def _read_sheet_file(file: UploadFile) -> tuple[str, bytes]:
    """올린 정답표의 이름과 바이트 — 이름 검사, 상한보다 1바이트 더 읽어 넘었는지만 안다(크기 거절은 seeds.load_sheet_rows)."""
    file_name = file.filename or ""
    if len(file_name) > MAX_FILE_NAME_CHARS:
        raise_rule(422, "file_name_too_long", max_chars=MAX_FILE_NAME_CHARS)
    if has_unstorable_char(file_name):
        raise_rule(422, "invalid_file_name")
    return file_name, await file.read(MAX_EXCEL_BYTES + 1)


@router.get("/seeds", response_model=SeedListOut)
async def get_admin_seeds(
    _: str = Depends(_require_reference_manage), session: AsyncSession = Depends(get_session)
) -> SeedListOut:
    return await list_seed_bundles(session)


@router.post("/seeds", response_model=SeedBundleOut, status_code=201)
async def post_admin_seed(
    body: SeedCreateIn,
    login_id: str = Depends(_require_reference_manage),
    session: AsyncSession = Depends(get_session),
) -> SeedBundleOut:
    # 퇴직자 · 디렉터리에 없는 사람이 만들면 처음부터 열 수 없는 owner만 있는 묶음이 생긴다(보통 묶음과 같다)
    await ensure_active_account(session, login_id)
    bundle = await create_seed_bundle(session, body, actor=login_id)
    await session.commit()
    return next(seed for seed in (await list_seed_bundles(session)).seeds if seed.id == bundle.id)


@router.delete("/seeds/{bundle_id}", status_code=204)
async def remove_admin_seed(
    bundle_id: BundleIdPath,
    revision: Revision,
    _: str = Depends(_require_reference_manage),
    session: AsyncSession = Depends(get_session),
) -> Response:
    await delete_seed_bundle(session, bundle_id, revision=revision)
    await session.commit()
    return Response(status_code=204)


@router.post("/seeds/{bundle_id}/sheet", response_model=SheetPreviewOut)
async def post_admin_seed_sheet(
    bundle_id: BundleIdPath,
    file: UploadFile = File(),
    _: str = Depends(_require_reference_manage),
    session: AsyncSession = Depends(get_session),
) -> SheetPreviewOut:
    await get_seed_bundle(session, bundle_id)
    file_name, data = await _read_sheet_file(file)
    await session.rollback()  # 읽는 동안 DB 연결을 붙잡지 않는다 — 미리보기는 아무것도 쓰지 않는다
    return await preview_sheet(data, file_name)


@router.post("/seeds/{bundle_id}/import", response_model=SeedImportResultOut)
async def post_admin_seed_import(
    bundle_id: BundleIdPath,
    file: UploadFile = File(),
    layout: str = Form(max_length=2000),
    revision: int = Form(ge=1),
    login_id: str = Depends(_require_reference_manage),
    session: AsyncSession = Depends(get_session),
) -> SeedImportResultOut:
    try:
        layout_in = LayoutIn.model_validate_json(layout)
    except ValidationError:
        raise_rule(422, "seed_layout_invalid")
    await get_seed_bundle(session, bundle_id)  # 없는 묶음은 파일을 읽기 전에 404
    file_name, data = await _read_sheet_file(file)
    await session.rollback()  # 파일 읽기 · 줄 해석(스레드) 동안 DB 연결을 붙잡지 않는다 — 쓰기는 아래에서 새 연결로
    rows = await load_sheet_rows(data)
    bundle = await get_seed_bundle(session, bundle_id)
    out = await import_seed_sheet(
        session, bundle, rows, file_name=file_name, sha256=hashlib.sha256(data).hexdigest(), layout_in=layout_in,
        revision=revision, actor=login_id,
    )
    await session.commit()
    return out


# --- 추천 점검 (N13-R8) ---


@router.get("/eval", response_model=EvalListOut)
async def get_admin_eval(
    login_id: str = Depends(_require_reference_manage), session: AsyncSession = Depends(get_session)
) -> EvalListOut:
    return await list_eval_bundles(session, login_id=login_id)


@router.post("/eval/runs", response_model=EvalListOut)
async def post_admin_eval_runs(
    body: EvalRunIn,
    login_id: str = Depends(_require_reference_manage),
    session: AsyncSession = Depends(get_session),
) -> EvalListOut:
    out = await run_eval(session, body, actor=login_id)
    await session.commit()
    return out
