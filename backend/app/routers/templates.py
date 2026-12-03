"""공식 템플릿 관리 API(N5-R2) — 목록 · 올리기 · 지우기, 모두 `reference.manage`(`/api/admin/*`는 엔드포인트마다 권한 의존성).

올리기는 문서 업로드와 같은 격리 추출 자식 · 동시 실행 자리로 읽고(`ingest.extract_template_file`), 읽는 동안 DB 연결을 놓는다.
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, Form, Path, Response, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.access.deps import require_permission
from app.db import get_session
from app.sop.errors import raise_rule
from app.sop.ingest import MAX_FILE_NAME_CHARS, extract_template_file, get_max_file_bytes
from app.sop.segment import has_unstorable_char
from app.sop.templates import TemplateListOut, TemplateOut, create_template, delete_template, list_templates

router = APIRouter(prefix="/api", tags=["templates"])

_require_reference_manage = require_permission("reference.manage")
TemplateIdPath = Annotated[int, Path(ge=1, le=2_147_483_647)]


@router.get("/admin/templates", response_model=TemplateListOut)
async def get_admin_templates(
    _: str = Depends(_require_reference_manage), session: AsyncSession = Depends(get_session)
) -> TemplateListOut:
    return await list_templates(session)


@router.post("/admin/templates", response_model=TemplateOut, status_code=201)
async def post_admin_template(
    kind: Literal["SOP", "WI", "general"] = Form(),
    file: UploadFile = File(),
    login_id: str = Depends(_require_reference_manage),
    session: AsyncSession = Depends(get_session),
) -> TemplateOut:
    file_name = file.filename or ""
    if len(file_name) > MAX_FILE_NAME_CHARS:
        raise_rule(422, "file_name_too_long", max_chars=MAX_FILE_NAME_CHARS)
    if has_unstorable_char(file_name):
        raise_rule(422, "invalid_file_name")
    data = await file.read(get_max_file_bytes() + 1)  # 상한보다 1바이트 더 읽어 넘었는지만 안다
    await session.rollback()  # 읽는 동안(수 초) DB 연결을 붙잡지 않는다
    outcome = await extract_template_file(data, file_name)
    out = await create_template(session, kind=kind, file_name=file_name, data=data, outcome=outcome, actor=login_id)
    await session.commit()
    return out


@router.delete("/admin/templates/{template_id}", status_code=204)
async def remove_admin_template(
    template_id: TemplateIdPath,
    _: str = Depends(_require_reference_manage),
    session: AsyncSession = Depends(get_session),
) -> Response:
    await delete_template(session, template_id)
    await session.commit()
    return Response(status_code=204)
