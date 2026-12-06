"""아이콘 사전 서비스(N06) — 묶음의 아이콘 이름 읽기(응답 토큰 · 견줄 글 · Excel이 쓴다), 묶음 아이콘 판(이름 붙이기), 사전 관리
(`reference.manage`), 템플릿 씨앗. 판정 · 이름 고르기는 `icon_rules`에 있고 여기는 읽고 쓰기만 한다. 커밋은 라우터가 한다.

이름은 묶음 출력 언어로 고른다(icon_rules.resolve_icon_name — 묶음 > 사전 > 다른 묶음 제안). 토큰 글에는 묶음 · 사전 이름만 쓴다.
묶음 이름을 쓰는 것은 묶음 쓰기다(lock → revision 검사 → +1 → `icons.name` 기록 한 줄). 사전 쓰기는 묶음을 바꾸지 않는다.
원문 글은 로그에 남기지 않는다(이름 · 줄 글도 싣지 않는다 — MD5 · 수만).
"""

import logging
from collections.abc import Collection, Iterable, Mapping
from dataclasses import dataclass, field
from pathlib import PurePath
from typing import Any

from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import now
from app.routers.admin import KstDatetime
from app.sop.constants import (
    ICON_ORIGIN_ADMIN,
    ICON_ORIGIN_TEMPLATE,
    ASIS_SIDE,
    ICON_ACTIVE,
    ICON_CANDIDATE,
    ICON_DISMISSED,
    ICON_SAMPLE_MAX_BYTES,
    TOBE_SIDE,
)
from app.sop.documents import IMAGE_FALLBACK_TYPE, SAFE_IMAGE_TYPES, load_image_file
from app.sop.errors import check_revision, raise_rule
from app.sop.events import record_event
from app.sop.icon_dictionary import (
    FIGURE_KIND,
    IconNameRow,
    load_bundle_icon_md5s,
    load_bundle_names,
    load_dictionary,
    restore_icon_kind,
)
from app.sop.icon_rules import NAME_SUGGESTION, resolve_icon_name
from app.sop.membership import lock_bundle
from app.sop.models import (
    AsisGroup,
    AsisLine,
    Bundle,
    BundleIconName,
    DocImage,
    Document,
    IconKind,
    TobeLine,
    TobeNode,
)
from app.sop.segment import NEUTRAL
from app.sop.tobe_live import select_live_nodes
from app.sop.tobe_tree import format_node_label

logger = logging.getLogger(__name__)

READY_STATUS = "ready"
MAX_PLACES = 2  # 판의 줄마다 보이는 처음 나온 자리 수(N6-R5)
PLACE_JOINER = " › "
EVENT_NAME = "icons.name"
CANDIDATE_BUNDLE = "bundle"  # 관리 후보의 출처 — 묶음에서 붙인 이름(템플릿 씨앗은 ICON_ORIGIN_TEMPLATE)


# --- 묶음에 나온 아이콘 ---


@dataclass
class _Tally:
    count: int = 0
    places: list[str] = field(default_factory=list)


@dataclass
class _Kind:
    md5: str
    document_id: int  # 그림을 읽을 문서(처음 나온 곳)
    shown: _Tally = field(default_factory=_Tally)  # 묶음 출력 언어 · neutral 줄
    other: _Tally = field(default_factory=_Tally)  # 다른 언어 줄 — 그 언어에만 나오는 종류도 한 번은 센다

    @property
    def tally(self) -> _Tally:
        return self.shown if self.shown.count else self.other


async def _collect_occurrences(session: AsyncSession, bundle_id: int, output_lang: str) -> dict[str, _Kind]:
    """묶음의 읽은 As-is · To-be 문서 줄 토큰을 문서 차례(As-is 먼저)로 센다 — 종류마다 나온 수 · 처음 나온 자리 둘 · 그림을 읽을 문서.

    흐름 안의 줄만 센다 — 묶음에 드는 As-is 줄(잡음 · 머리말 · 꼬리말 · 각주 · 미주는 묶음 밖이라 빠진다)과 To-be 글 줄(그림 줄의
    토큰은 큰 그림 자리라 뺀다). 수와 자리는 출력 언어 줄에서 세고, 다른 언어 줄에만 나오는 종류는 그 언어 줄로 센다(두 언어가 짝인
    문서가 두 번 세지 않게)."""
    documents = list(await session.execute(
        select(Document.id, Document.side, Document.doc_no, Document.file_name)
        .where(Document.bundle_id == bundle_id, Document.status == READY_STATUS)
        .order_by(Document.id)
    ))
    names = {row.id: row.doc_no or PurePath(row.file_name).stem for row in documents}  # Excel 문서 칸과 같은 꼴(export_rows.get_doc_label)
    asis_ids = [row.id for row in documents if row.side == ASIS_SIDE]
    tobe_ids = [row.id for row in documents if row.side == TOBE_SIDE]
    kinds: dict[str, _Kind] = {}

    def count(tokens: Iterable[Mapping[str, Any]], document_id: int, lang: str, place: Any) -> None:
        for token in tokens:
            md5 = str(token.get("md5", ""))
            kind = kinds.setdefault(md5, _Kind(md5=md5, document_id=document_id))
            tally = kind.shown if lang in (output_lang, NEUTRAL) else kind.other
            tally.count += 1
            if len(tally.places) < MAX_PLACES:
                label = place() if callable(place) else place
                if label not in tally.places:
                    tally.places.append(label)

    if asis_ids:
        keys = dict((await session.execute(
            select(AsisGroup.id, AsisGroup.key).where(AsisGroup.document_id.in_(asis_ids))
        )).tuples().all())
        for line in await session.execute(
            select(AsisLine.document_id, AsisLine.group_id, AsisLine.lang, AsisLine.icon_tokens)
            .where(AsisLine.document_id.in_(asis_ids), AsisLine.group_id.is_not(None), AsisLine.is_noise.is_(False))
            .order_by(AsisLine.document_id, AsisLine.order_index, AsisLine.id)
        ):
            if line.icon_tokens:
                label = PLACE_JOINER.join((names[line.document_id], keys[line.group_id]))
                count(line.icon_tokens, line.document_id, line.lang, label)
    if tobe_ids:
        nodes = {
            row.id: row
            for row in await session.execute(
                select_live_nodes(
                    TobeNode.id, TobeNode.document_id, TobeNode.parent_id, TobeNode.path, TobeNode.level, TobeNode.label,
                    TobeNode.number_parts,
                ).where(TobeNode.document_id.in_(tobe_ids))
            )
        }

        def place_of(node_id: int) -> str:
            chain: list[str] = []
            current = nodes.get(node_id)
            while current is not None and len(chain) <= len(nodes):
                chain.append(format_node_label(current))
                current = nodes.get(current.parent_id) if current.parent_id is not None else None
            node = nodes[node_id]
            return PLACE_JOINER.join([names[node.document_id], *reversed(chain)])

        for line in await session.execute(
            select(TobeLine.node_id, TobeLine.lang, TobeLine.icon_tokens, TobeNode.document_id)
            .join(TobeNode, TobeNode.id == TobeLine.node_id)
            .where(TobeNode.document_id.in_(tobe_ids), TobeLine.kind != FIGURE_KIND)
            .order_by(TobeNode.document_id, TobeLine.order_index, TobeLine.id)
        ):
            if line.icon_tokens:
                node_id = line.node_id
                count(line.icon_tokens, line.document_id, line.lang, lambda node_id=node_id: place_of(node_id))
    return kinds


# --- 묶음 아이콘 판 (N6-R5) ---


class IconSuggestionOut(BaseModel):
    """다른 묶음에서 붙인 이름(가장 최근 것) — 사람이 누르면 이 묶음의 이름으로 저장한다(N6-R4 ③)."""

    name: str
    name_ko: str
    name_en: str


class BundleIconOut(BaseModel):
    md5: str
    count: int  # 그 묶음 줄에 나온 수
    document_id: int  # 그림을 읽을 문서 — GET /api/documents/{id}/images/{md5}
    places: list[str]  # 처음 나온 자리 둘("WI-QA-0201 › Chapter 1 › 1.1")
    name: str | None  # 토큰 이름(묶음 > 사전, 출력 언어) — 없으면 null
    source: str | None  # bundle | dictionary | null
    name_ko: str  # 이 묶음에서 붙인 이름(고치기 칸) — 없으면 빈 글
    name_en: str
    suggestion: IconSuggestionOut | None  # 이름이 없을 때만


class BundleIconsOut(BaseModel):
    unnamed: int  # 이름 없는 종류 수 — 0이면 상단 알림이 없다
    kinds: list[BundleIconOut]  # 이름 없는 것 먼저, 각각 나온 수가 많은 차례
    bundle_revision: int


async def _find_suggestions(session: AsyncSession, bundle_id: int, md5s: Collection[str], lang: str) -> dict[str, IconSuggestionOut]:
    """이름이 없는 종류마다 다른 묶음에서 가장 최근에 붙인 이름."""
    if not md5s:
        return {}
    found: dict[str, IconSuggestionOut] = {}
    rows = await session.execute(
        select(BundleIconName.md5, BundleIconName.name_ko, BundleIconName.name_en)
        .where(BundleIconName.md5.in_(list(md5s)), BundleIconName.bundle_id != bundle_id)
        .order_by(BundleIconName.named_at.desc(), BundleIconName.bundle_id.desc())
    )
    for row in rows:
        if row.md5 in found:
            continue
        resolved = resolve_icon_name(row.md5, lang, bundle_names={}, dictionary={}, other_bundles={row.md5: IconNameRow(row.name_ko, row.name_en)})
        if resolved is not None and resolved.source == NAME_SUGGESTION:
            found[row.md5] = IconSuggestionOut(name=resolved.name, name_ko=row.name_ko, name_en=row.name_en)
    return found


async def load_bundle_icons(session: AsyncSession, bundle: Bundle) -> BundleIconsOut:
    """묶음 아이콘 판 — 이름 없는 종류를 나온 수가 많은 차례로, 이름 있는 종류는 그 뒤에(화면은 접어 둔다)."""
    kinds = await _collect_occurrences(session, bundle.id, bundle.output_lang)
    bundle_names = await load_bundle_names(session, bundle.id)
    dictionary = await load_dictionary(session)
    resolved = {
        md5: resolve_icon_name(md5, bundle.output_lang, bundle_names=bundle_names, dictionary=dictionary) for md5 in kinds
    }
    unnamed = [md5 for md5, name in resolved.items() if name is None]
    suggestions = await _find_suggestions(session, bundle.id, unnamed, bundle.output_lang)
    out = []
    for kind in kinds.values():
        name = resolved[kind.md5]
        own = bundle_names.get(kind.md5)
        out.append(BundleIconOut(
            md5=kind.md5, count=kind.tally.count, document_id=kind.document_id, places=list(kind.tally.places),
            name=name.name if name is not None else None, source=name.source if name is not None else None,
            name_ko=own.name_ko if own is not None else "", name_en=own.name_en if own is not None else "",
            suggestion=suggestions.get(kind.md5) if name is None else None,
        ))
    out.sort(key=lambda item: (item.name is not None, -item.count, item.md5))
    return BundleIconsOut(unnamed=len(unnamed), kinds=out, bundle_revision=bundle.revision)


async def put_bundle_icon_name(
    session: AsyncSession, bundle: Bundle, md5: str, *, revision: int, name_ko: str, name_en: str, actor: str
) -> None:
    """그 묶음에서 아이콘 종류의 이름을 쓴다 — 두 언어가 모두 비면 묶음 이름을 지운다(사전 이름이 다시 보인다).

    묶음에 나오지 않는 MD5는 404 icon_not_found. 같은 그림은 모두 이 한 행을 따라가므로 줄을 고치지 않는다(읽을 때 이름을 싣는다).
    """
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, revision, bundle.revision)
    if md5 not in await load_bundle_icon_md5s(session, bundle.id):
        raise_rule(404, "icon_not_found")
    row = await session.get(BundleIconName, (bundle.id, md5))
    cleared = not name_ko and not name_en
    if cleared:
        if row is not None:
            await session.delete(row)
    elif row is None:
        session.add(BundleIconName(bundle_id=bundle.id, md5=md5, name_ko=name_ko, name_en=name_en, named_by=actor))
    else:
        row.name_ko, row.name_en, row.named_by, row.named_at = name_ko, name_en, actor, now()
    bundle.revision += 1
    record_event(session, bundle_id=bundle.id, actor=actor, kind=EVENT_NAME, payload={"md5": md5, "cleared": cleared})


# --- 사전 관리 (N6-R6) ---


class IconDictionaryOut(BaseModel):
    md5: str
    name_ko: str
    name_en: str
    origin: str  # template | admin
    created_by: str
    created_at: KstDatetime


class IconVariantOut(BaseModel):
    """묶음에서 붙인 이름 한 갈래 — 같은 이름을 쓴 묶음 수."""

    name_ko: str
    name_en: str
    bundles: int


class IconCandidateOut(BaseModel):
    md5: str
    origin: str  # template(템플릿 씨앗) | bundle(묶음에서 붙인 이름)
    name_ko: str  # 미리 채운 이름 — 템플릿 씨앗은 Key Symbol 칸 글(영어), 묶음 후보는 가장 많이 쓴 갈래
    name_en: str
    bundles: int  # 이 종류에 이름을 붙인 묶음 수
    variants: list[IconVariantOut]  # 이름 갈래(쓴 묶음 수가 많은 차례)


class IconDismissedOut(BaseModel):
    """후보에서 뺀 종류(U-e) — Restore로 후보로 되돌린다."""

    md5: str
    origin: str  # template(템플릿 씨앗) | bundle(묶음에서 붙인 이름)
    name_ko: str  # 템플릿 씨앗은 Key Symbol 칸 글, 묶음 후보는 가장 많이 쓴 갈래
    name_en: str
    bundles: int
    # 뺀 사람 · 때 — Dismiss가 행을 새로 만든 묶음 후보만 안다. 템플릿 씨앗 행은 올린 사람 · 때만 있어 null
    dismissed_by: str | None
    dismissed_at: KstDatetime | None


class IconAdminOut(BaseModel):
    dictionary: list[IconDictionaryOut]
    candidates: list[IconCandidateOut]
    dismissed: list[IconDismissedOut]


async def _load_variants(session: AsyncSession) -> dict[str, list[IconVariantOut]]:
    counts: dict[str, dict[tuple[str, str], int]] = {}
    for row in await session.execute(select(BundleIconName.md5, BundleIconName.name_ko, BundleIconName.name_en)):
        variant = (row.name_ko.strip(), row.name_en.strip())
        by_name = counts.setdefault(row.md5, {})
        by_name[variant] = by_name.get(variant, 0) + 1
    return {
        md5: [
            IconVariantOut(name_ko=ko, name_en=en, bundles=n)
            for (ko, en), n in sorted(by_name.items(), key=lambda item: (-item[1], item[0]))
        ]
        for md5, by_name in counts.items()
    }


async def load_icon_admin(session: AsyncSession) -> IconAdminOut:
    """사전 목록과 후보, 뺀 것 — 후보는 템플릿 씨앗(아직 올리지 않음)과 사전에 없는 묶음 이름(뺀 것은 빼고)."""
    rows = list(await session.execute(
        select(
            IconKind.md5, IconKind.name_ko, IconKind.name_en, IconKind.origin, IconKind.status, IconKind.created_by,
            IconKind.created_at,
        ).order_by(IconKind.created_at, IconKind.md5)
    ))
    variants = await _load_variants(session)
    status = {row.md5: row.status for row in rows}
    dictionary = [
        IconDictionaryOut(
            md5=row.md5, name_ko=row.name_ko, name_en=row.name_en, origin=row.origin, created_by=row.created_by,
            created_at=row.created_at,
        )
        for row in rows if row.status == ICON_ACTIVE
    ]
    candidates: list[IconCandidateOut] = []
    for row in rows:
        if row.status == ICON_CANDIDATE:
            found = variants.get(row.md5, [])
            candidates.append(IconCandidateOut(
                md5=row.md5, origin=ICON_ORIGIN_TEMPLATE, name_ko=row.name_ko, name_en=row.name_en,
                bundles=sum(item.bundles for item in found), variants=found,
            ))
    dismissed = [_build_dismissed(row, variants.get(row.md5, [])) for row in rows if row.status == ICON_DISMISSED]
    for md5, found in sorted(variants.items(), key=lambda item: (-sum(v.bundles for v in item[1]), item[0])):
        if md5 in status:
            continue
        candidates.append(IconCandidateOut(
            md5=md5, origin=CANDIDATE_BUNDLE, name_ko=found[0].name_ko, name_en=found[0].name_en,
            bundles=sum(item.bundles for item in found), variants=found,
        ))
    return IconAdminOut(dictionary=dictionary, candidates=candidates, dismissed=dismissed)


def _build_dismissed(row: Any, found: list[IconVariantOut]) -> IconDismissedOut:
    # origin admin인 뺀 행은 Dismiss가 묶음 이름 후보에 남긴 표지라 created_by · created_at이 곧 뺀 사람 · 때다
    from_bundle = row.origin == ICON_ORIGIN_ADMIN
    named = found[0] if from_bundle and found and not (row.name_ko or row.name_en) else None
    return IconDismissedOut(
        md5=row.md5, origin=CANDIDATE_BUNDLE if from_bundle else ICON_ORIGIN_TEMPLATE,
        name_ko=named.name_ko if named is not None else row.name_ko, name_en=named.name_en if named is not None else row.name_en,
        bundles=sum(item.bundles for item in found),
        dismissed_by=row.created_by if from_bundle else None, dismissed_at=row.created_at if from_bundle else None,
    )


def _ensure_some_name(name_ko: str, name_en: str) -> None:
    if not name_ko and not name_en:
        raise_rule(422, "icon_name_required")


async def _find_bundle_image(session: AsyncSession, md5: str, *, named_only: bool) -> tuple[Document, DocImage] | None:
    """그 MD5 그림이 든 읽은 문서 하나 — named_only면 그 종류에 이름을 붙인 묶음의 문서만(관리 후보의 그림, N6-R6 [D])."""
    query = (
        select(Document, DocImage)
        .join(DocImage, DocImage.document_id == Document.id)
        .where(DocImage.md5 == md5, Document.status == READY_STATUS)
        .order_by(Document.id, DocImage.id)
        .limit(1)
    )
    if named_only:
        query = query.join(
            BundleIconName, (BundleIconName.bundle_id == Document.bundle_id) & (BundleIconName.md5 == md5)
        )
    found = (await session.execute(query)).first()
    return (found[0], found[1]) if found is not None else None


async def _read_sample(session: AsyncSession, md5: str) -> tuple[bytes | None, str]:
    """사전에 담을 그림 바이트 — 그 이름을 붙인 묶음의 문서에서. 상한을 넘으면 담지 않는다."""
    found = await _find_bundle_image(session, md5, named_only=True)
    if found is None:
        return None, ""
    loaded = await load_image_file(session, found[0], found[1])
    return (loaded.content if len(loaded.content) <= ICON_SAMPLE_MAX_BYTES else None), found[1].content_type


async def add_dictionary_icon(session: AsyncSession, md5: str, *, name_ko: str, name_en: str, actor: str) -> IconDictionaryOut:
    """후보를 사전에 올린다(Add to dictionary) — 템플릿 씨앗 · 뺀 후보 행은 active로, 묶음 이름만 있던 종류는 새 행(origin admin)으로.

    묶음 이름은 그대로 둔다(묶음 이름이 이긴다, N6-R4). 이미 사전에 있으면 409 icon_exists, 후보가 아니면 404 icon_not_found.
    """
    _ensure_some_name(name_ko, name_en)
    row = await session.get(IconKind, md5)
    if row is not None and row.status == ICON_ACTIVE:
        raise_rule(409, "icon_exists")
    if row is None:
        has_names = await session.scalar(select(BundleIconName.md5).where(BundleIconName.md5 == md5).limit(1))
        if has_names is None:
            raise_rule(404, "icon_not_found")
        sample, content_type = await _read_sample(session, md5)
        row = IconKind(md5=md5, origin=ICON_ORIGIN_ADMIN, sample=sample, content_type=content_type, created_by=actor)
        session.add(row)
    row.name_ko, row.name_en, row.status = name_ko, name_en, ICON_ACTIVE
    await session.flush()
    logger.info("icon dictionary add: md5=%s origin=%s", md5, row.origin)
    return IconDictionaryOut(
        md5=row.md5, name_ko=row.name_ko, name_en=row.name_en, origin=row.origin, created_by=row.created_by,
        created_at=row.created_at,
    )


async def update_dictionary_icon(session: AsyncSession, md5: str, *, name_ko: str | None, name_en: str | None) -> IconDictionaryOut:
    row = await session.get(IconKind, md5)
    if row is None or row.status != ICON_ACTIVE:
        raise_rule(404, "icon_not_found")
    next_ko = row.name_ko if name_ko is None else name_ko
    next_en = row.name_en if name_en is None else name_en
    _ensure_some_name(next_ko, next_en)
    row.name_ko, row.name_en = next_ko, next_en
    await session.flush()
    return IconDictionaryOut(
        md5=row.md5, name_ko=row.name_ko, name_en=row.name_en, origin=row.origin, created_by=row.created_by,
        created_at=row.created_at,
    )


async def delete_dictionary_icon(session: AsyncSession, md5: str) -> None:
    """사전에서 뺀다 — 묶음 이름이 남아 있으면 다시 후보로 나온다."""
    row = await session.get(IconKind, md5)
    if row is None or row.status != ICON_ACTIVE:
        raise_rule(404, "icon_not_found")
    await session.execute(delete(IconKind).where(IconKind.md5 == md5))
    logger.info("icon dictionary delete: md5=%s", md5)


async def dismiss_icon_candidate(session: AsyncSession, md5: str, *, actor: str) -> None:
    """후보에서 뺀다(Dismiss) — 다시 후보로 나오지 않게 dismissed 행을 남긴다. 사전에 있는 종류는 404(사전에서 빼기는 지우기)."""
    row = await session.get(IconKind, md5)
    if row is not None:
        if row.status != ICON_CANDIDATE:
            raise_rule(404, "icon_not_found")
        row.status = ICON_DISMISSED
        return
    has_names = await session.scalar(select(BundleIconName.md5).where(BundleIconName.md5 == md5).limit(1))
    if has_names is None:
        raise_rule(404, "icon_not_found")
    session.add(IconKind(md5=md5, origin=ICON_ORIGIN_ADMIN, status=ICON_DISMISSED, content_type="", created_by=actor))


async def restore_icon_candidate(session: AsyncSession, md5: str) -> None:
    """뺀 종류를 후보로 되돌린다(Restore, U-e) — 판정은 icon_dictionary.restore_icon_kind. 뺀 것이 아니면 404 icon_not_found."""
    row = await session.get(IconKind, md5)
    if row is None or not await restore_icon_kind(session, row):
        raise_rule(404, "icon_not_found")
    logger.info("icon candidate restore: md5=%s", md5)


@dataclass(frozen=True)
class IconImage:
    content: bytes
    media_type: str


async def load_admin_icon_image(session: AsyncSession, md5: str) -> IconImage:
    """관리 화면의 그림 — 사전 행에 담은 바이트, 없으면 그 이름을 붙인 묶음의 문서에서 읽는다(구성원이 아니어도 그림만, N6-R6 [D]).

    사전 행도 묶음 이름도 없는 MD5는 404 — 아무 문서의 그림이나 꺼내 보는 길이 되지 않게.
    """
    row = (await session.execute(
        select(IconKind.sample, IconKind.content_type).where(IconKind.md5 == md5)
    )).first()
    if row is not None and row.sample is not None:
        media_type = row.content_type if row.content_type in SAFE_IMAGE_TYPES else IMAGE_FALLBACK_TYPE
        return IconImage(content=row.sample, media_type=media_type)
    found = await _find_bundle_image(session, md5, named_only=row is None)
    if found is None:
        raise_rule(404, "image_not_found")
    loaded = await load_image_file(session, found[0], found[1])
    return IconImage(content=loaded.content, media_type=loaded.media_type)
