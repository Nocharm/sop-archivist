"""공식 템플릿 서비스(N05) — 관리(올리기 · 목록 · 지우기, `reference.manage`), 활성 템플릿 읽기, 템플릿이 바뀐 뒤 문서의 참고 값 다시 매기기.

종류마다 가장 최근에 올린 것이 활성이다(옛 것은 남되 쓰지 않는다). 파일 바이트는 DB에만 둔다(G11). 판정은 `template_rules`가 하고
여기는 읽고 쓰기만 한다. 템플릿 파일 읽기(격리 자식)는 라우터가 `ingest.extract_template_file`로 한 뒤 결과를 넘긴다. 커밋은 라우터가 한다.
"""

import logging
from collections.abc import Sequence
from typing import Any

from pydantic import BaseModel
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import set_committed_value

from app.routers.admin import KstDatetime
from app.sop.errors import raise_rule
from app.sop.extract.template_read import list_small_images
from app.sop.extract.worker import WorkerResult
from app.sop.icon_dictionary import load_dictionary_md5s, seed_template_icons
from app.sop.models import Document, Template
from app.sop.template_rules import (
    ActiveTemplate,
    build_icon_basis,
    build_profile_styles,
    build_template_basis,
    check_template,
    compute_score,
    compute_template_refs,
    score_template,
)

logger = logging.getLogger(__name__)

GENERAL_KIND = "general"
_CHECK_KIND = {"SOP": "SOP", "WI": "WI", GENERAL_KIND: "other"}  # 템플릿 종류 → 항목 판정 종류(General은 항목 없음)


class TemplateImageOut(BaseModel):
    md5: str
    content_type: str


class TemplateOut(BaseModel):
    """관리 화면의 템플릿 한 줄 — 자기 점검이 100점이 아니면 화면이 어긋난 항목(checks의 false)을 보인다."""

    id: int
    kind: str
    file_name: str
    size_bytes: int
    uploaded_by: str
    uploaded_at: KstDatetime
    active: bool  # 그 종류에서 가장 최근 것
    checks: dict[str, bool]  # 자기 점검 — General은 빈 dict
    score: int | None  # 자기 점검 점수 — General은 None
    styles: list[str]  # 템플릿 문단이 쓰는 사용자 정의 스타일 이름
    small_images: list[TemplateImageOut]


class TemplateListOut(BaseModel):
    templates: list[TemplateOut]


# --- 활성 템플릿 ---


async def _find_active_ids(session: AsyncSession) -> set[int]:
    return set(await session.scalars(select(func.max(Template.id)).group_by(Template.kind)))


async def load_active_templates(session: AsyncSession) -> list[ActiveTemplate]:
    """종류마다 가장 최근 템플릿의 재료(스타일 이름 · 작은 그림 MD5) — 점수의 참고 값과 SOP 제목 문단 판정이 쓴다."""
    active_ids = await _find_active_ids(session)
    if not active_ids:
        return []
    rows = await session.execute(
        select(Template.id, Template.kind, Template.profile_styles, Template.small_images).where(Template.id.in_(active_ids))
    )
    return [
        ActiveTemplate(
            id=row.id, kind=row.kind, profile_styles=frozenset(row.profile_styles or ()),
            small_images=frozenset(str(image.get("md5")) for image in row.small_images or () if isinstance(image, dict)),
        )
        for row in rows
    ]


# --- 관리 (N5-R2) ---


def _build_out(template: Template, active_ids: set[int]) -> TemplateOut:
    return TemplateOut(
        id=template.id, kind=template.kind, file_name=template.file_name, size_bytes=template.size_bytes,
        uploaded_by=template.uploaded_by, uploaded_at=template.uploaded_at, active=template.id in active_ids,
        checks=dict(template.self_check or {}), score=compute_score(template.self_check or {}),
        styles=list(template.profile_styles or []),
        small_images=[
            TemplateImageOut(md5=str(image["md5"]), content_type=str(image.get("content_type", "")))
            for image in template.small_images or []
        ],
    )


async def list_templates(session: AsyncSession) -> TemplateListOut:
    """템플릿 목록 — 종류 차례(SOP · WI · General), 그 안에서 최근 것이 먼저."""
    order = {"SOP": 0, "WI": 1, GENERAL_KIND: 2}
    rows = list(await session.scalars(select(Template).order_by(Template.id.desc())))
    active_ids = await _find_active_ids(session)
    rows.sort(key=lambda template: order.get(template.kind, len(order)))
    return TemplateListOut(templates=[_build_out(template, active_ids) for template in rows])


async def create_template(
    session: AsyncSession, *, kind: str, file_name: str, data: bytes, outcome: WorkerResult, actor: str
) -> TemplateOut:
    """읽은 템플릿을 저장한다 — 읽지 못한 파일은 거절(받지 않는 파일은 문서 업로드와 같은 코드, 실패는 template_unreadable).

    자기 점검이 100점이 아니어도 저장한다(화면이 어긋난 항목을 보인다). 저장하면 그 종류의 활성 템플릿이 된다.
    """
    result = outcome.result
    if outcome.outcome == "rejected":
        raise_rule(422, outcome.code)
    if result is None or result.template_facts is None:
        raise_rule(422, "template_unreadable", reason=outcome.code)
    facts = result.template_facts
    profile = build_profile_styles(facts)
    md5s = set(list_small_images(result))
    images = [
        {"md5": image.md5, "part": image.part, "content_type": image.content_type}
        for image in result.images
        if image.md5 in md5s
    ]
    unique_images = list({image["md5"]: image for image in images}.values())
    template = Template(
        kind=kind, file_name=file_name, size_bytes=len(data), content=data, profile_styles=profile,
        small_images=unique_images, self_check=check_template(facts, _CHECK_KIND[kind], sop_styles=profile),
        uploaded_by=actor,
    )
    session.add(template)
    seeded = await seed_template_icons(session, result, data, actor=actor)  # 작은 그림은 아이콘 사전 후보로(N6-R2)
    await session.flush()
    logger.info(
        "template upload: template=%d kind=%s styles=%d images=%d score=%s icon_candidates=%d",
        template.id, kind, len(profile), len(unique_images), compute_score(template.self_check), seeded,
    )
    return _build_out(template, await _find_active_ids(session))


async def delete_template(session: AsyncSession, template_id: int) -> None:
    """템플릿 하나를 지운다 — 활성 것을 지우면 그 종류의 바로 앞 것이 활성이 된다."""
    template = await session.get(Template, template_id)
    if template is None:
        raise_rule(404, "template_not_found")
    await session.delete(template)


# --- 문서 점수 (N5-R4 · R5 · R8) ---


async def refresh_template_refs(session: AsyncSession, documents: Sequence[Document]) -> bool:
    """활성 템플릿이나 아이콘 사전(N06)이 바뀐 뒤 문서의 참고 값(스타일 비율 · 템플릿 밖 아이콘)만 다시 매긴다(N5-R8) — 업로드 때 점수에 함께 저장한 재료
    (`ref_inputs`)로 셈해 큰 사실(template_facts)을 읽지 않고, 원본도 다시 읽지 않는다. 항목 결과 · 점수는 그대로 둔다.
    바꾼 문서가 있으면 True(부르는 쪽이 커밋한다). 묶음 revision은 올리지 않는다 — 사람의 쓰기가 아니라 계산해 둔 값이 따라가는 것이다.

    읽기(GET)가 쓰는 길이라 사람의 쓰기와 겹칠 수 있다: 문서 행을 잠그고 지금 값을 다시 읽어, 아직 옛 basis일 때만 참고 값 칸만
    바꿔 쓴다 — 그 사이 종류를 고쳐 다시 매긴 점수 · 항목 결과를 옛 값으로 덮지 않는다.
    """
    active = await load_active_templates(session)
    basis = build_template_basis(active)
    dictionary = await load_dictionary_md5s(session)
    icon_basis = build_icon_basis(dictionary)

    def is_stale(score: object) -> bool:
        return isinstance(score, dict) and (score.get("basis") != basis or score.get("icon_basis", "") != icon_basis)

    stale = [document.id for document in documents if is_stale(document.template_score)]
    by_id = {document.id: document for document in documents}
    changed = 0
    for document_id in stale:
        current = await session.scalar(
            select(Document.template_score).where(Document.id == document_id).with_for_update()
        )
        if not is_stale(current):
            set_committed_value(by_id[document_id], "template_score", current)
            continue
        share, odd = compute_template_refs(current.get("ref_inputs") or {}, active, dictionary)
        merged = {**current, "style_share": share, "odd_icons": odd, "basis": basis, "icon_basis": icon_basis}
        await session.execute(
            update(Document).where(Document.id == document_id).values(template_score=merged)
            .execution_options(synchronize_session=False)
        )
        set_committed_value(by_id[document_id], "template_score", merged)  # 응답이 새 값을 싣는다(다시 쓰지 않게 깨끗한 값으로)
        changed += 1
    if changed:
        logger.info("template refs refreshed: documents=%d basis=%s", changed, basis)
    return changed > 0


async def rescore_document(session: AsyncSession, document: Document) -> None:
    """사람이 종류를 고친 문서의 점수를 그 종류로 다시 매긴다 — 저장해 둔 사실이 없는 문서(옛 추출)는 점수 없음 그대로."""
    facts: dict[str, Any] | None = await session.scalar(
        select(Document.template_facts).where(Document.id == document.id)
    )
    if facts is not None:
        document.template_score = score_template(
            facts, document.kind, await load_active_templates(session), await load_dictionary_md5s(session)
        )
