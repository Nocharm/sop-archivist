"""아이콘 사전 읽기와 템플릿 씨앗(N06) — 묶음의 토큰 이름(묶음 이름 > 사전 이름, 출력 언어)을 읽고(As-is · To-be 응답, 바뀌지 않음의
견줄 글, Excel, 템플릿 참고 값이 쓴다), 올린 템플릿의 작은 그림을 사전 후보로 낸다(템플릿 서비스가 부른다). 모델과 `icon_rules`만
들인다 — 문서 · As-is · 템플릿 서비스가 이 모듈을 불러도 고리가 생기지 않게. 판 · 관리 쓰기는 `icons.py`.
"""

import asyncio
from collections.abc import Mapping
import zipfile
from dataclasses import dataclass
from io import BytesIO

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.constants import (
    ASIS_SIDE,
    ICON_ACTIVE,
    ICON_CANDIDATE,
    ICON_DISMISSED,
    ICON_ORIGIN_ADMIN,
    ICON_ORIGIN_TEMPLATE,
    ICON_SAMPLE_MAX_BYTES,
    TOBE_SIDE,
)
from app.sop.extract.types import ExtractResult
from app.sop.icon_rules import build_name_table, find_template_icon_seeds
from app.sop.models import AsisLine, Bundle, BundleIconName, Document, IconKind, TobeLine, TobeNode


@dataclass(frozen=True)
class IconNameRow:
    name_ko: str
    name_en: str


async def load_bundle_names(session: AsyncSession, bundle_id: int) -> dict[str, IconNameRow]:
    rows = await session.execute(
        select(BundleIconName.md5, BundleIconName.name_ko, BundleIconName.name_en).where(BundleIconName.bundle_id == bundle_id)
    )
    return {row.md5: IconNameRow(row.name_ko, row.name_en) for row in rows}


async def load_dictionary(session: AsyncSession) -> dict[str, IconNameRow]:
    rows = await session.execute(
        select(IconKind.md5, IconKind.name_ko, IconKind.name_en).where(IconKind.status == ICON_ACTIVE)
    )
    return {row.md5: IconNameRow(row.name_ko, row.name_en) for row in rows}


async def load_dictionary_md5s(session: AsyncSession) -> frozenset[str]:
    """사전에 있는 종류 — 템플릿 점수의 참고 값(템플릿 밖 아이콘)이 뺀다(N05)."""
    return frozenset(await session.scalars(select(IconKind.md5).where(IconKind.status == ICON_ACTIVE)))


async def load_icon_names(session: AsyncSession, bundle_id: int, lang: str) -> dict[str, str]:
    """MD5 → 그 묶음에서 쓰는 토큰 이름(묶음 이름 > 사전 이름, 출력 언어). 이름이 없는 종류는 싣지 않는다."""
    bundle_names = await load_bundle_names(session, bundle_id)
    dictionary = await load_dictionary(session)
    return build_name_table({*bundle_names, *dictionary}, lang, bundle_names=bundle_names, dictionary=dictionary)



# --- 묶음에 나온 아이콘 종류 (알림 · 남은 일 · Excel) ---

READY_STATUS = "ready"
FIGURE_KIND = "figure"  # To-be 그림 줄의 토큰은 큰 그림 자리라 아이콘으로 세지 않는다


async def load_bundle_icon_md5s(session: AsyncSession, bundle_id: int) -> set[str]:
    """그 묶음의 흐름 안 줄(icons._collect_occurrences와 같은 거름)에 나온 아이콘 종류 — 자리를 셈하지 않는 가벼운 읽기(알림 · 남은 일 · Excel)."""
    ready = (Document.bundle_id == bundle_id) & (Document.status == READY_STATUS)
    asis = await session.scalars(
        select(AsisLine.icon_tokens)
        .join(Document, Document.id == AsisLine.document_id)
        .where(ready, Document.side == ASIS_SIDE, AsisLine.group_id.is_not(None), AsisLine.is_noise.is_(False))
    )
    tobe = await session.scalars(
        select(TobeLine.icon_tokens)
        .join(TobeNode, TobeNode.id == TobeLine.node_id)
        .join(Document, Document.id == TobeNode.document_id)
        .where(ready, Document.side == TOBE_SIDE, TobeLine.kind != FIGURE_KIND)
    )
    return {str(token.get("md5", "")) for tokens in (*asis, *tobe) for token in tokens or ()}


async def count_unnamed_icons(session: AsyncSession, bundle: Bundle, names: Mapping[str, str] | None = None) -> int:
    """그 묶음에 나온 아이콘 종류 가운데 이름(묶음 · 사전)이 없는 수 — 남은 일 · Info 시트. names를 주면 다시 읽지 않는다."""
    if names is None:
        names = await load_icon_names(session, bundle.id, bundle.output_lang)
    return sum(1 for md5 in await load_bundle_icon_md5s(session, bundle.id) if md5 not in names)


# --- 템플릿 씨앗 (N6-R2) ---


def _read_part(data: bytes, part: str) -> bytes | None:
    with zipfile.ZipFile(BytesIO(data)) as archive:
        try:
            info = archive.getinfo(part)
        except KeyError:
            return None
        if info.file_size > ICON_SAMPLE_MAX_BYTES:
            return None
        with archive.open(info) as entry:
            return entry.read(info.file_size)


@dataclass(frozen=True)
class TemplateIconFill:
    """템플릿이 가진 그 종류의 이름 · 그림 — 후보 · 뺀 행의 빈 칸만 채운다."""

    name_en: str
    sample: bytes | None
    content_type: str


async def restore_icon_kind(session: AsyncSession, row: IconKind, fill: TemplateIconFill | None = None) -> bool:
    """뺀 종류(dismissed)를 후보로 되살린다 — Restore와 템플릿 업로드가 부르는 상태 판정 하나(U-e, G15). 되살렸으면 True.

    사전(active) 행은 건드리지 않는다. fill이 없으면(Restore) 뺀 행만 되살린다: Dismiss가 묶음 이름 후보에 남긴 표지(origin admin)는
    지워 묶음 이름 후보로 돌아가게 하고, 템플릿 씨앗은 candidate로. fill이 있으면(관리자가 올린 템플릿) 템플릿 후보가 되고 빈 이름 ·
    그림을 채운다 — 이미 후보인 행도 빈 칸은 채운다.
    """
    if row.status == ICON_ACTIVE:
        return False
    revived = row.status == ICON_DISMISSED
    if fill is None:
        if revived and row.origin == ICON_ORIGIN_ADMIN:
            await session.delete(row)
        elif revived:
            row.status = ICON_CANDIDATE
        return revived
    row.status, row.origin = ICON_CANDIDATE, ICON_ORIGIN_TEMPLATE
    if not row.name_en and fill.name_en:
        row.name_en = fill.name_en
    if fill.sample is not None:
        await session.refresh(row, ["sample"])  # 지연 칸 — 비동기 세션은 그냥 읽으면 잠긴다
        if row.sample is None:
            row.sample, row.content_type = fill.sample, fill.content_type
    return revived


async def seed_template_icons(session: AsyncSession, result: ExtractResult, data: bytes, *, actor: str) -> int:
    """올린 템플릿의 작은 그림을 사전 후보로 낸다 — 새 종류는 후보 행으로, 뺀 종류는 후보로 되살리고(관리자가 명시적으로 올린 템플릿이라서,
    U-e) 후보 · 뺀 행의 빈 이름(Key Symbol 영어 이름) · 그림을 채운다. 사전(active) 종류는 그대로 둔다.

    더하거나 되살린 후보 수를 돌려준다. 그림 바이트는 템플릿 파일(docx zip)의 그 파트에서 읽는다(상한을 넘으면 담지 않는다).
    """
    added = 0
    for seed in find_template_icon_seeds(result):
        row = await session.get(IconKind, seed.md5)
        if row is not None and row.status == ICON_ACTIVE:
            continue
        sample = await asyncio.to_thread(_read_part, data, seed.part)
        if row is not None:
            fill = TemplateIconFill(name_en=seed.name_en or "", sample=sample, content_type=seed.content_type)
            added += await restore_icon_kind(session, row, fill)
            continue
        session.add(IconKind(
            md5=seed.md5, name_en=seed.name_en or "", origin=ICON_ORIGIN_TEMPLATE, status=ICON_CANDIDATE, sample=sample,
            content_type=seed.content_type, created_by=actor,
        ))
        added += 1
    return added
