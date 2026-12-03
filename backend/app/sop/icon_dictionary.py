"""아이콘 사전 읽기와 템플릿 씨앗(N06) — 묶음의 토큰 이름(묶음 이름 > 사전 이름, 출력 언어)을 읽고(As-is · To-be 응답, 바뀌지 않음의
견줄 글, Excel, 템플릿 참고 값이 쓴다), 올린 템플릿의 작은 그림을 사전 후보로 낸다(템플릿 서비스가 부른다). 모델과 `icon_rules`만
들인다 — 문서 · As-is · 템플릿 서비스가 이 모듈을 불러도 고리가 생기지 않게. 판 · 관리 쓰기는 `icons.py`.
"""

import asyncio
import zipfile
from dataclasses import dataclass
from io import BytesIO

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.constants import ICON_ACTIVE, ICON_CANDIDATE, ICON_ORIGIN_TEMPLATE, ICON_SAMPLE_MAX_BYTES
from app.sop.extract.types import ExtractResult
from app.sop.icon_rules import build_name_table, find_template_icon_seeds
from app.sop.models import BundleIconName, IconKind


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


async def seed_template_icons(session: AsyncSession, result: ExtractResult, data: bytes, *, actor: str) -> int:
    """올린 템플릿의 작은 그림을 사전 후보로 낸다 — 이미 있는 종류는 건드리지 않되, 이름 없는 후보에 Key Symbol 영어 이름이 생기면 채운다.

    더한 후보 수를 돌려준다. 그림 바이트는 템플릿 파일(docx zip)의 그 파트에서 읽는다(상한을 넘으면 담지 않는다).
    """
    added = 0
    for seed in find_template_icon_seeds(result):
        row = await session.get(IconKind, seed.md5)
        if row is not None:
            if row.status == ICON_CANDIDATE and not row.name_en and seed.name_en:
                row.name_en = seed.name_en
            continue
        sample = await asyncio.to_thread(_read_part, data, seed.part)
        session.add(IconKind(
            md5=seed.md5, name_en=seed.name_en or "", origin=ICON_ORIGIN_TEMPLATE, status=ICON_CANDIDATE, sample=sample,
            content_type=seed.content_type, created_by=actor,
        ))
        added += 1
    return added
