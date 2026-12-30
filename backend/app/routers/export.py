"""결과 Excel API — 미리보기(남은 일 목록 + 시트 셋)와 .xlsx 받기(N11-R6 · R8). 원문 글이 실리므로 묶음 구성원과 `bundle.view`만 연다(아니면 404)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.sop.constants import EDITOR_ROLE, OWNER_ROLE
from app.sop.documents import build_content_disposition
from app.sop.export import ExportLayoutIn, ExportPreviewOut, create_export_file, load_export_preview, set_row_layout
from app.sop.membership import BundleContext, require_bundle_role

router = APIRouter(prefix="/api/bundles", tags=["export"])

# 구성원과 `bundle.view`(구성원이 아니어도 읽기만, 사용자 결정 2026-12-14) — 읽기만 하는 경로다
_require_reader = require_bundle_role(OWNER_ROLE, EDITOR_ROLE, view=True)
_require_member = require_bundle_role(OWNER_ROLE, EDITOR_ROLE)
# 파일을 지은 장면 — 화면이 보이는 표(미리보기의 revision · row_layout)와 견줘 다르면 표를 다시 읽는다
REVISION_HEADER, ROW_LAYOUT_HEADER = "X-Bundle-Revision", "X-Row-Layout"
XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
# 화면 빌드의 앱 버전(상단 바와 같은 값) — Info 시트에 적는다. backend는 앱 버전을 모르므로 화면이 싣는다
AppVersion = Annotated[str, Query(max_length=20, pattern=r"^[0-9A-Za-z.+-]*$")]
# 배정 화면 바닥 시트(D23)가 커서 문단 둘레의 행을 받는다 — 없으면 시트마다 앞 500행(Export 화면 그대로)
AroundParagraph = Annotated[int | None, Query(ge=1)]
# "빈 칸만"을 켠 동안 방금 쓴 행 — 채워졌어도 눈앞에서 사라지지 않게 남긴다
KeepCards = Annotated[list[int] | None, Query(max_length=100)]


@router.get("/{bundle_id}/export/preview", response_model=ExportPreviewOut)
async def get_export_preview(
    app_version: AppVersion = "",
    around_paragraph: AroundParagraph = None,
    only_missing: bool = False,
    keep_card: KeepCards = None,
    ctx: BundleContext = Depends(_require_reader),
    session: AsyncSession = Depends(get_session),
) -> ExportPreviewOut:
    return await load_export_preview(
        session, ctx.bundle, actor=ctx.login_id, app_version=app_version, around_paragraph_id=around_paragraph,
        only_missing=only_missing, keep_cards=keep_card or (),
    )


@router.put("/{bundle_id}/export/layout", response_model=ExportLayoutIn)
async def put_export_layout(
    body: ExportLayoutIn, ctx: BundleContext = Depends(_require_member), session: AsyncSession = Depends(get_session)
) -> ExportLayoutIn:
    """결과 표와 Excel의 행 묶기(To-be를 한 행에 · To-be마다 한 행) — 묶음마다 하나, 매핑과 글은 그대로."""
    set_row_layout(ctx.bundle, body.row_layout, actor=ctx.login_id)
    await session.commit()
    return body


@router.get("/{bundle_id}/export.xlsx")
async def get_export_file(
    app_version: AppVersion = "",
    ctx: BundleContext = Depends(_require_reader),
    session: AsyncSession = Depends(get_session),
) -> Response:
    made = await create_export_file(session, ctx.bundle, actor=ctx.login_id, app_version=app_version)
    await session.commit()
    return Response(content=made.data, media_type=XLSX_TYPE, headers={
        "Content-Disposition": build_content_disposition(made.file_name), REVISION_HEADER: str(made.revision), ROW_LAYOUT_HEADER: made.row_layout,
    })
