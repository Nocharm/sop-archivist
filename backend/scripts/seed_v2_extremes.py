"""Local worst-case UI seed — adds data at the maximum lengths the API boundary accepts (and long lists) on top of
`scripts.reset_db` → `scripts.seed_v2_demo`, so a browser pass can find layouts that only break with extreme data
(docs/lessons/ui-review.md). Local only (AUTH_MODE=dev), never on a server.

What it adds (titles / names start with "EXT" so they can be found):
- directory: ~300 employees (max-length names, 100-char login ids, some left) and an 8-level department path with 300-char names
- access: roles with max-length names / descriptions, one role holding every permission, ~50 grants (+ audit rows)
- reference: ~100 Pick list texts, ~120 plant / instrument values, 15 templates with 255-char file names, icon dictionary
- bundles: ~50 small bundles visible to qa.member (1-char · 200-char · unbroken titles, editor role, 35 members, no documents)
- "EXT UI" (owner qa.member, the idempotency marker): ~30 documents through the upload path (`ingest_upload`), rejected and
  failed rows, max-length document fields and axis lists, max-length mapping texts and a 20-target paragraph, 40 named icons
- notices (live · scheduled · ended, important · normal, 20,000-char Markdown body) with many reads
- operations: batch runs, HR sync history, AI usage, AI jobs, ~6,000 activity rows over 60 days, daily rollups, login records

A second run finds the "EXT UI" bundle and only prints the summary. If a run stops half way, copy the DB again and re-run.

Run (backend/):
    bash:       .venv/bin/python -m scripts.seed_v2_extremes
    PowerShell: .venv\\Scripts\\python -m scripts.seed_v2_extremes
"""

import asyncio
import random
import sys
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import date, timedelta

from sqlalchemy import func, insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import clock
from app.access.audit import add_audit_event
from app.access.catalog import PERMISSIONS
from app.activity.rules import FEATURES, find_feature
from app.batch_runs import JOB_ACTIVITY_ROLLUP, JOB_DB_BACKUP, JOB_HR_SYNC
from app.db import SessionLocal, engine
from app.models import (
    AccessGrant,
    ActivityDaily,
    ActivityEvent,
    AiUsageEvent,
    BatchJobRun,
    Department,
    Employee,
    HrSyncRun,
    LoginRecord,
    Notice,
    NoticeRead,
    Role,
    RolePermission,
)
from app.notices import NoticeInput, create_notice
from app.routers.access import MAX_BATCH_GRANTS
from app.routers.bundles import MAX_JUSTIFICATION_CHARS
from app.routers.notices import BODY_MAX, TITLE_MAX
from app.settings import settings
from app.sop import ingest
from app.sop.axis import AXIS_ALIAS_MAX, AXIS_NAME_MAX, MAX_ALIASES, refresh_tobe_axes
from app.sop.bundles import MAX_MEMBERS, create_bundle, put_member
from app.sop.constants import EDITOR_ROLE, ICON_NAME_MAX
from app.sop.documents import DocumentContext, update_document
from app.sop.extract.worker import WorkerResult
from app.sop.icon_dictionary import load_bundle_icon_md5s
from app.sop.icons import add_dictionary_icon, dismiss_icon_candidate, put_bundle_icon_name
from app.sop.ingest import MAX_FILE_NAME_CHARS, extract_template_file, ingest_upload
from app.sop.mappings import MAX_EXTRA_CHARS, MAX_SUMMARY_CHARS, MAX_TARGETS, MappingSaveIn, save_mappings
from app.sop.models import AiJob, AxisValue, Bundle, DocLine, DocParagraph, Document
from app.sop.pick_lists import MAX_PICK_CHARS, PickCreateIn, PickUpdateIn, create_pick, note_pick, update_pick
from app.sop.templates import create_template
from scripts.demo_docs import DemoDocument
from scripts.extreme_docs import (
    PREFIX,
    build_file_name,
    build_filler,
    build_main_documents,
    make_en,
    make_ko,
    make_unbroken,
)
from scripts.seed_v2_demo import SEED_EDITOR, SEED_OWNER, SEED_PERMISSION
from scripts.synthetic_tobe import TEMPLATE_BUILDERS

MARKER_TITLE = "EXT UI"  # the main bundle — present means "already seeded"
ADMIN = "dev.admin"
DEV_LOGINS = ("dev.admin", "qa.lead", "qa.member", "prod.member", "ops.member")  # app/dev_users.py DEV_USERS

# Column / API limits used below (each is the maximum the boundary accepts)
LOGIN_ID_MAX = 100  # employees.login_id String(100); HR sync skips longer ids (app/hr/service.py)
PERSON_NAME_MAX = 200  # employees.name / korean_name / department / korean_dept / org_lN String(200); HR clips to 200
DEPT_NAME_MAX = 300  # departments.name / name_ko String(300); HR clips to 300
DEPT_CODE_MAX = 100  # departments.dept_code String(100)
ROLE_NAME_MAX = 100  # routers/access.py RoleName
ROLE_DESCRIPTION_MAX = 500  # routers/access.py RoleIn.description
BUNDLE_TITLE_MAX = 200  # routers/bundles.py BundleTitle
DOC_NO_MAX, DOC_VERSION_MAX, DOC_TITLE_MAX = 100, 50, 500  # routers/documents.py DocNo · Version · Title
AXIS_IDS_MAX = 50  # routers/documents.py AxisIds — ids per document field
NOTICE_LONG_BODY = BODY_MAX  # 20,000 chars (routers/notices.py)
AI_MODEL_MAX = 200  # ai_usage_events.model String(200) — the AI_MODEL selector string
BATCH_DETAIL_CHARS = 2000  # batch_job_runs.detail / hr_sync_runs.detail are Text (no limit) — a realistic long failure

DEEP_LEVELS = 8
EMPLOYEES = 300
LEFT_EVERY = 20  # every 20th person has left (active=false) — 15 people
LIST_BUNDLES = 50
CROWDED_MEMBERS = 35
PICKS_PER_FIELD = 50
AXIS_PER_KIND = 60
TEMPLATES_PER_KIND = 5
ACTIVITY_DAYS = 60
ACTIVITY_PER_DAY = 100  # → 6,000 rows
DAILY_DAYS = 60  # activity_daily rows for days just past ACTIVITY_KEEP_DAYS (180) — what the nightly rollup would leave
HR_RUNS = 150  # HR_SYNC_HISTORY_KEEP is 200
AI_USAGE_ROWS = 1500

RNG_SEED = 20261212  # fixed — the same DB copy gets the same rows


def pad(text: str, length: int) -> str:
    """text cut or padded with words to exactly `length` chars."""
    if len(text) >= length:
        return text[:length].rstrip() + "x" * (length - len(text[:length].rstrip()))
    filled = f"{text} {make_en(length, len(text))}"[:length]
    return filled.rstrip() + "x" * (length - len(filled.rstrip()))


def pad_ko(text: str, length: int) -> str:
    filled = f"{text} {make_ko(length, len(text))}"[:length]
    return filled.rstrip() + "가" * (length - len(filled.rstrip()))


# --- people ---


@dataclass
class People:
    logins: list[str] = field(default_factory=list)  # active EXT employees
    long_logins: list[str] = field(default_factory=list)  # max-length ids / names
    left: list[str] = field(default_factory=list)
    deep_codes: list[str] = field(default_factory=list)  # level 1 → 8
    team_codes: list[str] = field(default_factory=list)
    names: dict[str, str] = field(default_factory=dict)


def _deep_code(level: int) -> str:
    return pad(f"EXT-DEEP-L{level}-", DEPT_CODE_MAX).replace(" ", "-") if level == DEEP_LEVELS else f"EXT-DEEP-L{level}"


async def seed_directory(session: AsyncSession) -> People:
    """Departments (an 8-level path under CORP with 300-char names, ten teams) and ~300 HR employees."""
    people = People()
    parent = "CORP"
    for level in range(1, DEEP_LEVELS + 1):
        code = _deep_code(level)
        session.add(Department(
            dept_code=code, parent_dept_code=parent, level=level + 1,
            name=pad(f"EXT Deep level {level} department", DEPT_NAME_MAX),
            name_ko=pad_ko(f"EXT 깊은 {level}단계 부서", DEPT_NAME_MAX),
        ))
        people.deep_codes.append(code)
        parent = code
    session.add(Department(dept_code="EXT-DIV", parent_dept_code="CORP", level=2, name="EXT Division", name_ko="EXT 본부"))
    for team in range(1, 11):
        code = f"EXT-T{team:02d}"
        session.add(Department(
            dept_code=code, parent_dept_code="EXT-DIV", level=3, name=f"EXT Team {team}", name_ko=f"EXT {team}팀",
        ))
        people.team_codes.append(code)

    leaf = people.deep_codes[-1]
    specials = [
        # (login id, English name, Korean name, dept) — every field at its column maximum
        (pad("ext.long.ascii.", LOGIN_ID_MAX).replace(" ", "."), pad("EXT Longname Person", PERSON_NAME_MAX),
         pad_ko("EXT 긴이름 사람", PERSON_NAME_MAX), leaf),
        (make_unbroken(LOGIN_ID_MAX, "ext.unbroken.").lower(), make_unbroken(PERSON_NAME_MAX, "EXTUNBROKENNAME"),
         make_unbroken(PERSON_NAME_MAX, "EXT끊김없는이름"), leaf),
        ("ext.korean.long", "Ext Korean", pad_ko("EXT 아주 긴 한국어 이름을 가진 사람", PERSON_NAME_MAX), people.deep_codes[3]),
    ]
    for login_id, name, korean_name, dept in specials:
        session.add(Employee(
            login_id=login_id, name=name, korean_name=korean_name, source="hr", active=True, dept_code=dept,
            department=pad("EXT Deep level 8 department", PERSON_NAME_MAX),
            korean_dept=pad_ko("EXT 깊은 8단계 부서", PERSON_NAME_MAX),
            org_l1=pad("EXT org level one", PERSON_NAME_MAX), org_l2=pad("EXT org level two", PERSON_NAME_MAX),
            org_l3=pad("EXT org level three", PERSON_NAME_MAX), org_l4=pad("EXT org level four", PERSON_NAME_MAX),
            org_l5=pad("EXT org level five", PERSON_NAME_MAX),
        ))
        people.long_logins.append(login_id)
        people.logins.append(login_id)
        people.names[login_id] = korean_name
    for index in range(1, EMPLOYEES - len(specials) + 1):
        login_id = f"ext.user.{index:03d}"
        active = index % LEFT_EVERY != 0
        team = people.team_codes[index % len(people.team_codes)]
        name_len = (12, 30, 60, 120)[index % 4]
        session.add(Employee(
            login_id=login_id, name=pad(f"EXT Person {index:03d}", 14 + name_len), korean_name=f"EXT 사람{index:03d}",
            source="hr", active=active, dept_code=team, department=f"EXT Team {team[-2:]}", korean_dept=f"EXT {int(team[-2:])}팀",
        ))
        people.names[login_id] = f"EXT 사람{index:03d}"
        (people.logins if active else people.left).append(login_id)
    await session.commit()
    return people


# --- access ---


async def seed_access(session: AsyncSession, people: People) -> tuple[int, int]:
    """Roles (max name / description, one with every permission) and ~50 grants, each with its audit row like the API writes."""
    roles: list[Role] = []
    specs = [(pad(f"EXT role {index:02d}", ROLE_NAME_MAX), list(PERMISSIONS[index % 3: index % 3 + 3])) for index in range(1, 11)]
    specs += [
        (make_unbroken(ROLE_NAME_MAX, "EXTROLEUNBROKEN"), ["system.view"]),
        (pad_ko("EXT 아주 긴 한국어 역할", ROLE_NAME_MAX), ["bundle.create", "reference.manage"]),
        (pad("EXT all permissions", ROLE_NAME_MAX), list(PERMISSIONS)),
    ]
    for name, permissions in specs:
        role = Role(name=name, description=pad(f"EXT description for {name[:30]}", ROLE_DESCRIPTION_MAX))
        session.add(role)
        await session.flush()
        session.add_all(RolePermission(role_id=role.id, permission=key) for key in sorted(set(permissions)))
        add_audit_event(session, ADMIN, "role.create", {
            "role_id": role.id, "name": role.name, "description": role.description, "permissions": sorted(set(permissions)),
        })
        roles.append(role)
    subjects: list[tuple[str, str]] = [("dept", code) for code in people.deep_codes + people.team_codes]
    subjects += [("user", login_id) for login_id in people.long_logins + people.logins[3:25]]
    subjects += [("user", pad("ext.gone.person.", LOGIN_ID_MAX).replace(" ", ".")), ("dept", "EXT-GONE-DEPT")]  # subject_missing rows
    grants = 0
    for index, (subject_type, subject_id) in enumerate(subjects):
        use_role = index % 3 != 2
        role = roles[index % len(roles)] if use_role else None
        permission = None if use_role else PERMISSIONS[index % len(PERMISSIONS)]
        grant = AccessGrant(
            subject_type=subject_type, subject_id=subject_id, role_id=role.id if role else None, permission=permission,
            created_by=ADMIN,
        )
        session.add(grant)
        await session.flush()
        add_audit_event(session, ADMIN, "grant.add", {
            "grant_id": grant.id, "subject_type": subject_type, "subject_id": subject_id, "role_id": grant.role_id,
            "role_name": role.name if role else None, "permission": permission,
        })
        grants += 1
    assert grants <= MAX_BATCH_GRANTS
    await session.commit()
    return len(roles), grants


# --- reference data ---


async def seed_picks(session: AsyncSession) -> int:
    """~100 Pick list texts (both fields, ko · en), max 1,000 chars, one unbroken; some off, some still candidates."""
    count = 0
    for field_name in ("justification", "change_summary"):
        for index in range(PICKS_PER_FIELD):
            lang = "ko" if index % 2 else "en"
            if index == 0:
                text = pad(f"EXT {field_name} longest", MAX_PICK_CHARS)
            elif index == 1:
                text = make_unbroken(MAX_PICK_CHARS, f"EXT{field_name.upper()}UNBROKEN")
            elif index == 2:
                text = pad_ko(f"EXT {field_name} 가장 긴 한국어", MAX_PICK_CHARS)
            else:
                base = f"EXT {field_name} {index}"
                length = len(base) + (0, 40, 130, 380)[index % 4]
                text = pad_ko(base, length) if lang == "ko" else pad(base, length)
            if index % 10 == 9:  # still a candidate — collected from someone's save, not listed yet
                await note_pick(session, field_name, text, output_lang=lang, actor=SEED_OWNER)
            else:
                out = await create_pick(session, PickCreateIn(field=field_name, text=text, lang=lang), actor=ADMIN)
                if index % 10 == 8:
                    await update_pick(session, out.id, PickUpdateIn(active=False))
            count += 1
    await session.commit()
    return count


async def seed_axis(session: AsyncSession) -> dict[str, list[int]]:
    """Plant and instrument values (returns the active ids) — rows directly, then one To-be re-read (create_axis_value re-reads after every value).
    Names are unique after `normalize_axis_text`, like `_ensure_names_free` demands."""
    ids: dict[str, list[int]] = {"plant": [], "instrument": []}
    for kind in ("plant", "instrument"):
        label = kind.capitalize()
        for index in range(AXIS_PER_KIND):
            aliases: list[str] = []
            if index == 0:
                name = pad(f"EXT {label} longest", AXIS_NAME_MAX)
            elif index == 1:
                name = make_unbroken(AXIS_NAME_MAX, f"EXT{label.upper()}UNBROKEN")
            elif index == 2:
                name = pad_ko(f"EXT {label} 가장 긴 한국어", AXIS_NAME_MAX)
            elif index == 3:
                name = f"EXT {label} with many aliases"
                aliases = [pad(f"EXT {kind} alias {number:02d}", AXIS_ALIAS_MAX) for number in range(MAX_ALIASES)]
            else:
                base = f"EXT {label} {index:02d}"
                name = pad(base, len(base) + (0, 20, 60)[index % 3])
            active = index % 15 != 14  # a few switched off — documents can only pick active values
            value = AxisValue(kind=kind, name=name, aliases=aliases, active=active, created_by=ADMIN)
            session.add(value)
            await session.flush()
            if active:
                ids[kind].append(value.id)
    await refresh_tobe_axes(session)
    await session.commit()
    return ids


async def seed_more_templates(session: AsyncSession) -> int:
    """Five more uploads per kind with 255-char file names — same bytes as the demo templates so the active (latest) template
    still scores the demo documents the same; only its name is extreme."""
    count = 0
    for kind, build in TEMPLATE_BUILDERS.items():
        data = build()
        names = [
            build_file_name(f"{PREFIX} template {kind} " + make_en(400, count)),
            build_file_name(f"{PREFIX}{make_unbroken(400, f'TEMPLATE{kind.upper()}UNBROKEN')}"),
            build_file_name(f"{PREFIX} 템플릿 {kind} " + make_ko(400, count)),
            f"{PREFIX} t.docx",
            build_file_name(f"{PREFIX} template {kind} latest " + make_en(400, count + 1)),
        ][:TEMPLATES_PER_KIND]
        for file_name in names:
            outcome = await extract_template_file(data, file_name)
            await create_template(session, kind=kind, file_name=file_name, data=data, outcome=outcome, actor=ADMIN)
            count += 1
        await session.commit()
    return count


async def _add_member(session: AsyncSession, bundle: Bundle, *, login_id: str, role: str, actor: str) -> None:
    """put_member, then flush — the next put_member's lock_bundle refreshes the bundle and would lose an unflushed revision."""
    await put_member(session, bundle, revision=bundle.revision, login_id=login_id, role=role, actor=actor)
    await session.flush()


# --- bundles visible to qa.member ---


@dataclass
class ListBundles:
    ids: list[int] = field(default_factory=list)
    one_char: int = 0
    long_title: int = 0
    unbroken_title: int = 0
    editor_role: int = 0
    crowded: int = 0
    documents: int = 0


async def seed_list_bundles(session: AsyncSession, people: People) -> ListBundles:
    out = ListBundles()
    for index in range(LIST_BUNDLES):
        lang = "ko" if index % 2 else "en"
        actor, justification = SEED_OWNER, ""
        if index == 0:
            title = "E"  # 1 char — the shortest title the boundary accepts (min_length=1); cannot carry the EXT prefix
        elif index == 1:
            title = pad("EXT longest bundle title made of ordinary words", BUNDLE_TITLE_MAX)
            justification = pad("EXT default justification", MAX_JUSTIFICATION_CHARS)
        elif index == 2:
            title = make_unbroken(BUNDLE_TITLE_MAX, "EXTBUNDLEUNBROKEN")
            justification = make_unbroken(MAX_JUSTIFICATION_CHARS, "EXTJUSTIFICATIONUNBROKEN")
        elif index == 3:
            title = pad_ko("EXT 가장 긴 한국어 묶음 제목", BUNDLE_TITLE_MAX)
            justification = pad_ko("EXT 기본 사유", MAX_JUSTIFICATION_CHARS)
        elif index == 4:
            title, actor = "EXT editor only — owner has a very long name", people.long_logins[0]
        elif index == 5:
            title = f"EXT crowded — {CROWDED_MEMBERS} members"
        else:
            title = pad(f"EXT list {index:02d}", 11 + (0, 30, 70, 130)[index % 4])
        bundle = await create_bundle(session, title=title, output_lang=lang, default_justification=justification, actor=actor)
        if index == 4:
            await _add_member(session, bundle, login_id=SEED_OWNER, role=EDITOR_ROLE, actor=actor)
            out.editor_role = bundle.id
        if index == 5:
            for login_id in (people.long_logins + people.logins[3:])[: CROWDED_MEMBERS - 1]:
                role = EDITOR_ROLE if len(login_id) % 3 else "owner"
                await _add_member(session, bundle, login_id=login_id, role=role, actor=SEED_OWNER)
            out.crowded = bundle.id
        await session.commit()
        out.ids.append(bundle.id)
        out.one_char = out.one_char or (bundle.id if index == 0 else 0)
        out.long_title = out.long_title or (bundle.id if index == 1 else 0)
        out.unbroken_title = out.unbroken_title or (bundle.id if index == 2 else 0)
    assert CROWDED_MEMBERS <= MAX_MEMBERS
    for offset, bundle_id in enumerate(out.ids[6:16]):  # ten bundles get one small document — counts in the list vary
        bundle = await session.get(Bundle, bundle_id, populate_existing=True)
        assert bundle is not None
        side = "asis" if offset % 2 else "tobe"
        data = build_filler(f"SOP-QA-75{offset:02d}", 500 + offset, sections=3)
        await ingest_upload(
            session, bundle=bundle, side=side, file_name=f"{PREFIX} SOP-QA-75{offset:02d} Small.docx", data=data, actor=SEED_OWNER,
        )
        out.documents += 1
    return out


# --- notices ---


def build_long_markdown(length: int) -> str:
    """Markdown of exactly `length` chars — headings, a wide long table, a 300-char token, a long link, a list."""
    token = make_unbroken(300, "EXTNOTICETOKEN")
    link = "https://example.invalid/" + "/".join(f"segment-{index:03d}" for index in range(40))
    parts = [
        "# EXT very long notice", "", make_en(600, 1), "", "## EXT table", "",
        "| " + " | ".join(f"Column {col}" for col in range(1, 15)) + " |", "|" + "---|" * 14,
    ]
    parts += ["| " + " | ".join(make_en(18, row + col) for col in range(14)) + " |" for row in range(40)]
    parts += ["", "## EXT unbroken token", "", token, "", "## EXT long link", "", f"[{make_en(120, 2)}]({link})", "",
              "### EXT list", ""]
    parts += [f"- {make_ko(80, item)}" for item in range(20)]
    body = "\n".join(parts) + "\n\n## EXT filler\n\n"
    while len(body) < length:
        body += make_en(400, len(body)) + "\n\n"
    return body[:length].rstrip() + "x" * (length - len(body[:length].rstrip()))


@dataclass
class NoticeOutcome:
    ids: list[int] = field(default_factory=list)
    unread_id: int = 0
    reads: int = 0


async def seed_notices(session: AsyncSession, people: People) -> NoticeOutcome:
    """~15 notices; everyone read the live and ended ones except qa.member / dev.admin miss one normal live notice (the dot shows,
    nothing auto-opens). The other dev users read all too — an unread important live notice would open over every page."""
    today = clock.now().date()
    live, scheduled = (today - timedelta(days=3), None), (today + timedelta(days=5), today + timedelta(days=20))
    ended = (today - timedelta(days=40), today - timedelta(days=10))
    short_body = "EXT short body."
    specs: list[tuple[str, str, str, tuple[date, date | None]]] = [
        (pad("EXT important notice with the longest title made of ordinary words", TITLE_MAX), build_long_markdown(NOTICE_LONG_BODY),
         "important", live),
        (make_unbroken(TITLE_MAX, "EXTNOTICEUNBROKENTITLE"), short_body, "normal", live),
        (pad_ko("EXT 가장 긴 한국어 공지 제목", TITLE_MAX), build_long_markdown(5000), "important", live),
        ("EXT unread normal notice", short_body, "normal", (today - timedelta(days=1), today + timedelta(days=30))),
        ("EXT live normal 2", build_long_markdown(3000), "normal", live),
        ("EXT live normal 3", short_body, "normal", live),
        ("EXT live normal 4", short_body, "normal", (today, today)),
        ("EXT scheduled important", build_long_markdown(3000), "important", scheduled),
        (pad("EXT scheduled important long", TITLE_MAX), short_body, "important", scheduled),
        ("EXT scheduled normal", short_body, "normal", scheduled),
        ("EXT scheduled normal 2", short_body, "normal", (today + timedelta(days=60), None)),
        (pad("EXT ended important long", TITLE_MAX), build_long_markdown(NOTICE_LONG_BODY), "important", ended),
        ("EXT ended important", short_body, "important", ended),
        ("EXT ended normal", short_body, "normal", ended),
        (make_unbroken(TITLE_MAX, "EXTENDEDNORMALUNBROKEN"), short_body, "normal", ended),
    ]
    out = NoticeOutcome()
    readers = people.logins[:250]
    now = clock.now()
    for title, body, importance, (start, end) in specs:
        notice = await create_notice(
            session, NoticeInput(title=title, body_md=body, importance=importance, start_date=start, end_date=end, draft_file=None), ADMIN,
        )
        out.ids.append(notice.id)
        if title == "EXT unread normal notice":
            out.unread_id = notice.id
    started = select(Notice).where(Notice.starts_at <= now)  # scheduled notices cannot have been read yet
    rows = []
    for notice in await session.scalars(started):
        starts_at = notice.starts_at if notice.starts_at.tzinfo else notice.starts_at.replace(tzinfo=clock.KST)  # sqlite drops the zone
        read_at = min(now, starts_at + timedelta(hours=2))
        mine = notice.id in out.ids
        who = (readers if mine else []) + [login for login in DEV_LOGINS if not (notice.id == out.unread_id and login in ("qa.member", "dev.admin"))]
        taken = set(await session.scalars(select(NoticeRead.login_id).where(NoticeRead.notice_id == notice.id)))
        rows += [{"notice_id": notice.id, "login_id": login, "read_at": read_at} for login in who if login not in taken]
    if rows:
        await session.execute(insert(NoticeRead), rows)
    await session.commit()
    out.reads = len(rows)
    return out


# --- the main "EXT UI" bundle ---


@contextmanager
def _extraction_times_out() -> Iterator[None]:
    """The only way an upload ends "failed" is the extraction child crashing / timing out — stand that in for one upload so the
    row is written by the real `ingest_upload` path (same status · reject_code · event)."""
    original = ingest._extract

    async def timed_out(data: bytes, file_name: str) -> WorkerResult:
        return WorkerResult("failed", "timeout", None, None, None, "TimeoutError")

    ingest._extract = timed_out
    try:
        yield
    finally:
        ingest._extract = original


@dataclass
class MainBundle:
    id: int = 0
    code: str = ""
    documents: dict[str, int] = field(default_factory=dict)  # file name → document id
    statuses: dict[str, int] = field(default_factory=dict)
    mapping_rows: int = 0
    icons_named: int = 0
    icons_in_dictionary: int = 0
    meta_document: int = 0


async def _upload(session: AsyncSession, bundle_id: int, demo: DemoDocument, out: MainBundle) -> None:
    bundle = await session.get(Bundle, bundle_id, populate_existing=True)
    assert bundle is not None
    result = await ingest_upload(session, bundle=bundle, side=demo.side, file_name=demo.file_name, data=demo.build(), actor=SEED_OWNER)
    out.documents[demo.file_name] = result.document.id
    out.statuses[result.document.status] = out.statuses.get(result.document.status, 0) + 1


async def _labels(session: AsyncSession, bundle: Bundle, document_id: int) -> dict[str, int]:
    """label → first paragraph id shown in the output language (like seed_v2_showcase._find_paragraph)."""
    shown = select(DocLine.paragraph_id).where(DocLine.lang == bundle.output_lang, DocLine.hidden.is_(False))
    found: dict[str, int] = {}
    for paragraph in await session.scalars(
        select(DocParagraph).where(DocParagraph.document_id == document_id, DocParagraph.label != "", DocParagraph.id.in_(shown))
        .order_by(DocParagraph.order_index)
    ):
        found.setdefault(paragraph.label, paragraph.id)
    return found


async def _seed_mappings(session: AsyncSession, bundle_id: int, out: MainBundle, documents: list[DemoDocument]) -> None:
    """7.1 → 20 To-be paragraphs (MAX_TARGETS) with a 1,000-char justification, 7.2 → Deleted with an unbroken one, 7.3 / 7.5 →
    one target each; then three cards get 32,000-char Change summaries (en words · unbroken · Korean)."""
    bundle = await session.get(Bundle, bundle_id, populate_existing=True)
    assert bundle is not None
    asis = await _labels(session, bundle, out.documents[documents[0].file_name])
    targets = await _labels(session, bundle, out.documents[next(d.file_name for d in documents if "WI-QA-8002" in d.file_name)])
    tobe = await _labels(session, bundle, out.documents[next(d.file_name for d in documents if "SOP-QA-8001" in d.file_name)])
    many = [{"kind": "paragraph", "id": targets[f"1.{index}"]} for index in range(1, MAX_TARGETS + 1)]
    body = MappingSaveIn.model_validate({"revision": bundle.revision, "ops": [
        {"op": "set", "sources": [{"kind": "paragraph", "id": asis["7.1"]}], "targets": many,
         "justification_extra": pad("EXT justification longest", MAX_EXTRA_CHARS)},
        {"op": "set", "sources": [{"kind": "paragraph", "id": asis["7.2"]}], "targets": [{"kind": "deleted"}],
         "justification_extra": make_unbroken(MAX_EXTRA_CHARS, "EXTJUSTUNBROKEN")},
        {"op": "set", "sources": [{"kind": "paragraph", "id": asis["7.3"]}], "targets": [{"kind": "paragraph", "id": tobe["7.3"]}],
         "justification_extra": pad_ko("EXT 가장 긴 한국어 사유", MAX_EXTRA_CHARS)},
        {"op": "set", "sources": [{"kind": "paragraph", "id": asis["7.5"]}], "targets": [{"kind": "paragraph", "id": tobe["7.5"]}]},
    ]})
    saved = await save_mappings(session, bundle, body, actor=SEED_OWNER)
    await session.commit()
    rows = sorted(saved.rows_changed, key=lambda row: row.id)
    first_rows = [row.id for row in rows if row.target_kind == "paragraph"][:3]
    summaries = [
        pad("EXT change summary longest", MAX_SUMMARY_CHARS),
        make_unbroken(MAX_SUMMARY_CHARS, "EXTSUMMARYUNBROKEN"),
        pad_ko("EXT 가장 긴 한국어 변경 요약", MAX_SUMMARY_CHARS),
    ]
    bundle = await session.get(Bundle, bundle_id, populate_existing=True)
    assert bundle is not None
    edit = MappingSaveIn.model_validate({"revision": bundle.revision, "ops": [
        {"op": "edit_row", "mapping_id": mapping_id, "change_summary": {"source": "manual", "text": text}}
        for mapping_id, text in zip(first_rows, summaries, strict=False)
    ]})
    await save_mappings(session, bundle, edit, actor=SEED_OWNER)
    await session.commit()
    out.mapping_rows = len(rows)


async def _seed_document_fields(session: AsyncSession, bundle_id: int, out: MainBundle, axis: dict[str, list[int]]) -> None:
    """Max-length number · version · title and 50 plants + 50 instruments on one As-is; three max-length plants on a To-be;
    the 20-target To-be has no number, so its long title stands where a number would (cards, suggestions, comparison)."""
    meta_id = next(doc_id for name, doc_id in out.documents.items() if "SOP-QA-7006" in name)
    tobe_id = next(doc_id for name, doc_id in out.documents.items() if "SOP-QA-8001" in name)
    unnumbered_id = next(doc_id for name, doc_id in out.documents.items() if "WI-QA-8002" in name)
    changes_by_doc = {
        meta_id: {
            "doc_no": make_unbroken(DOC_NO_MAX, "SOP-QA-7006-EXT"), "version": pad("v1.0 EXT", DOC_VERSION_MAX),
            "title": pad("EXT document title longest", DOC_TITLE_MAX),
            "axis_plants": axis["plant"][:AXIS_IDS_MAX], "axis_instruments": axis["instrument"][:AXIS_IDS_MAX],
        },
        tobe_id: {"title": pad_ko("EXT 가장 긴 한국어 문서 제목", DOC_TITLE_MAX), "axis_plants": axis["plant"][:3]},
        unnumbered_id: {"doc_no": "", "title": pad("EXT document without a number", DOC_TITLE_MAX)},
    }
    for document_id, changes in changes_by_doc.items():
        bundle = await session.get(Bundle, bundle_id, populate_existing=True)
        document = await session.get(Document, document_id)
        assert bundle is not None and document is not None
        ctx = DocumentContext(document=document, bundle=bundle, login_id=SEED_OWNER, role="owner")
        await update_document(session, ctx, revision=bundle.revision, changes=changes, actor=SEED_OWNER)
        await session.commit()
    out.meta_document = meta_id


def _icon_name(index: int) -> str:
    if index == 0:
        return pad("EXT icon name longest", ICON_NAME_MAX)
    if index == 1:
        return make_unbroken(ICON_NAME_MAX, "EXTICONUNBROKEN")
    if index == 2:
        return pad_ko("EXT 가장 긴 한국어 아이콘 이름", ICON_NAME_MAX)
    return pad(f"EXT icon {index:02d}", 11 + (0, 20, 50, 89)[index % 4])


async def _seed_icons(session: AsyncSession, bundle_id: int, out: MainBundle) -> None:
    """Bundle names for all 40 icons, 30 of them in the dictionary (other names), 3 dismissed, the rest stay candidates."""
    md5s = sorted(await load_bundle_icon_md5s(session, bundle_id))
    for index, md5 in enumerate(md5s):
        bundle = await session.get(Bundle, bundle_id, populate_existing=True)
        assert bundle is not None
        await put_bundle_icon_name(session, bundle, md5, revision=bundle.revision, name=_icon_name(index), actor=SEED_OWNER)
        await session.commit()
    for index, md5 in enumerate(md5s[:30]):
        await add_dictionary_icon(session, md5, name=_icon_name((index + 1) % 30), actor=ADMIN)
    for md5 in md5s[30:33]:
        await dismiss_icon_candidate(session, md5, actor=ADMIN)
    await session.commit()
    out.icons_named, out.icons_in_dictionary = len(md5s), min(30, len(md5s))


async def seed_main_bundle(session: AsyncSession, axis: dict[str, list[int]], people: People) -> MainBundle:
    bundle = await create_bundle(
        session, title=MARKER_TITLE, output_lang="ko",
        default_justification=pad_ko("EXT 묶음 기본 사유", MAX_JUSTIFICATION_CHARS), actor=SEED_OWNER,
    )
    await _add_member(session, bundle, login_id=SEED_EDITOR, role=EDITOR_ROLE, actor=SEED_OWNER)
    for login_id in people.long_logins:
        await _add_member(session, bundle, login_id=login_id, role=EDITOR_ROLE, actor=SEED_OWNER)
    await session.commit()
    out = MainBundle(id=bundle.id, code=bundle.code)
    documents = build_main_documents()
    for demo in documents:
        await _upload(session, out.id, demo, out)
    rejected = [
        DemoDocument(build_file_name(f"{PREFIX} SOP-QA-7900 Scanned copy " + make_en(400, 9), length=MAX_FILE_NAME_CHARS + 1)[:-5] + ".pdf", "asis",
                     lambda: b"%PDF-1.4 EXT synthetic, not a docx"),
        DemoDocument(f"{PREFIX} SOP-QA-7901 Broken zip.docx", "asis", lambda: b"PK\x03\x04 EXT broken docx bytes"),
    ]
    for demo in rejected:
        await _upload(session, out.id, demo, out)
    with _extraction_times_out():
        await _upload(session, out.id, DemoDocument(
            f"{PREFIX} SOP-QA-7902 Timed out.docx", "asis", lambda: build_filler("SOP-QA-7902", 902),
        ), out)
    await _seed_document_fields(session, out.id, out, axis)
    await _seed_mappings(session, out.id, out, documents)
    await _seed_icons(session, out.id, out)
    return out


# --- operations: batch, HR history, AI, usage ---


def _long_failure(seed: int) -> str:
    """~2,000 chars: a sentence, a stack-like unbroken path, then words."""
    head = f"EXT failure {seed}: upstream returned an unexpected payload while reading page {seed}; "
    path = make_unbroken(300, "EXT/TRACE/")
    return pad(f"{head}{path} {make_ko(300, seed)}", BATCH_DETAIL_CHARS)


async def seed_batch_runs(session: AsyncSession) -> int:
    """Latest row per (job, outcome) — every job with success and failure, plus a backup that is running now."""
    now = clock.now()
    rows = []
    for job in (JOB_HR_SYNC, JOB_DB_BACKUP, JOB_ACTIVITY_ROLLUP):
        rows.append(BatchJobRun(job=job, outcome="success", ran_at=now - timedelta(hours=3), detail=pad(f"EXT {job} ok", 400)))
        rows.append(BatchJobRun(job=job, outcome="failure", ran_at=now - timedelta(days=1), detail=_long_failure(len(job))))
    rows.append(BatchJobRun(job=JOB_DB_BACKUP, outcome="running", ran_at=now - timedelta(minutes=95), detail=SEED_OWNER))
    for row in rows:
        await session.merge(row)
    await session.commit()
    return len(rows)


async def seed_hr_runs(session: AsyncSession, people: People) -> int:
    now = clock.now()
    people_rows = [{"login_id": login, "name": people.names.get(login, login), "department": "EXT Team"} for login in people.long_logins]
    people_rows += [{"login_id": login, "name": people.names[login], "department": "EXT Team"} for login in people.logins[3:60]]
    for index in range(HR_RUNS):
        ran_at = now - timedelta(days=index, hours=index % 5)
        failed = index % 10 == 3
        mass = index % 25 == 7
        changes = None
        if not failed:
            changes = {
                "created": people_rows[: 2 + index % 5], "deactivated": people_rows[: 60 if mass else index % 3],
                "reactivated": people_rows[3:4] if index % 7 == 0 else [], "deleted": people_rows[5:6] if index % 9 == 0 else [],
                "duplicates": people_rows[:2] if index % 11 == 0 else [],
            }
        session.add(HrSyncRun(
            ran_at=ran_at, outcome="failure" if failed else "success", detail=_long_failure(index) if failed else None,
            scanned=0 if failed else 4200 + index, created=0 if failed else 2 + index % 5, deactivated=60 if mass else index % 3,
            reactivated=1 if index % 7 == 0 else 0, deleted=1 if index % 9 == 0 else 0, skipped=index % 4,
            duplicates=2 if index % 11 == 0 else 0, managed=4100, mass_departure=mass, changes=changes,
        ))
    await session.commit()
    return HR_RUNS


def _users(people: People) -> list[str]:
    return list(DEV_LOGINS) + people.long_logins + people.logins[3:80]


async def seed_ai_usage(session: AsyncSession, people: People, rng: random.Random) -> int:
    now = clock.now()
    users = _users(people)
    features = ("section_rank", "change_summary", "grant_ai", "ping", "meaning_search", "meaning_index")
    models = ("", "ext-model-small", pad("ext-model-with-a-very-long-selector-name", AI_MODEL_MAX).replace(" ", "-"))
    rows = []
    for _ in range(AI_USAGE_ROWS):
        ok = rng.random() > 0.12
        rows.append({
            "occurred_at": now - timedelta(minutes=rng.randrange(ACTIVITY_DAYS * 24 * 60)), "login_id": rng.choice(users),
            "feature": rng.choice(features), "model": rng.choice(models),
            "prompt_tokens": rng.randrange(200, 90_000) if ok else None, "completion_tokens": rng.randrange(20, 8000) if ok else None,
            "ok": ok,
        })
    await session.execute(insert(AiUsageEvent), rows)
    await session.commit()
    return len(rows)


AI_FAILURE_CODES = ("timeout", "server_error", "client_error", "connection", "config", "invalid_reply", "internal", "interrupted", "unknown_kind")


async def seed_ai_jobs(session: AsyncSession, main: MainBundle) -> dict[str, int]:
    """Jobs on the EXT UI bundle in every status — failed with every code. Running jobs turn "interrupted" when the backend starts;
    queued jobs stay queued while AI is off."""
    paragraph_ids = list((await session.scalars(
        select(DocParagraph.id).join(Document, Document.id == DocParagraph.document_id)
        .where(Document.bundle_id == main.id, Document.side == "asis").order_by(DocParagraph.id).limit(400)
    )).all())
    now = clock.now()
    statuses = [("failed", code) for code in AI_FAILURE_CODES] + [("done", "")] * 12 + [("stale", "")] * 3
    statuses += [("cancelled", "")] * 3 + [("queued", "")] * 5 + [("running", "")] * 2
    counts: dict[str, int] = {}
    for index, (status, error) in enumerate(statuses):
        chunk = paragraph_ids[index * 10: index * 10 + 10] or paragraph_ids[:10]
        finished = status in ("failed", "done", "stale", "cancelled")
        session.add(AiJob(
            bundle_id=main.id, kind="section_rank", status=status, paragraph_ids=chunk, payload={"tobe_doc_ids": []},
            attempts=1 if status != "queued" else 0, error=error, requested_by=SEED_OWNER, request_id=f"{'ext' * 3}{index // 12:023d}",
            background=index % 4 == 3, created_at=now - timedelta(minutes=60 - index),
            started_at=None if status == "queued" else now - timedelta(minutes=50 - index),
            finished_at=now - timedelta(minutes=40 - index) if finished else None,
        ))
        counts[status] = counts.get(status, 0) + 1
    await session.commit()
    return counts


def _request_id(rng: random.Random) -> str:
    return f"{rng.getrandbits(32):08x}"  # app/activity/middleware.new_request_id — 8 hex chars


async def seed_activity(session: AsyncSession, people: People, bundle_ids: list[int], rng: random.Random) -> tuple[int, int, int]:
    """Raw rows for the last 60 days (long route templates, 5xx, slow requests, ~85 people), daily rollups just past the keep
    window (180 days), and one login record per person per active day."""
    now = clock.now()
    users = _users(people)
    routes = sorted(FEATURES) + [("GET", "/api/bundles"), ("GET", "/api/bundles/{bundle_id}"),
                                 ("GET", "/api/bundles/{bundle_id}/documents"), ("GET", "<unmatched>")]
    rows, seen = [], {}
    for day in range(ACTIVITY_DAYS):
        for _ in range(ACTIVITY_PER_DAY):
            method, route = rng.choice(routes)
            roll = rng.random()
            status = 500 if roll < 0.02 else 503 if roll < 0.03 else 404 if roll < 0.07 else 422 if roll < 0.09 else 200
            slow = rng.random() < 0.04
            at = now - timedelta(days=day, minutes=rng.randrange(24 * 60))
            login_id = None if status == 404 and rng.random() < 0.3 else rng.choice(users)
            feature = find_feature(method, route)
            rows.append({
                "at": at, "login_id": login_id, "method": method, "route": route, "feature": feature.key if feature else None,
                "status": status, "duration_ms": rng.randrange(5000, 180_000) if slow else rng.randrange(5, 1800),
                "bundle_id": rng.choice(bundle_ids) if "{bundle_id}" in route else None, "request_id": _request_id(rng),
            })
            if login_id is not None:
                key = (login_id, at.date())
                seen[key] = min(seen.get(key, at), at)
    await session.execute(insert(ActivityEvent), rows)
    keep = settings.activity_keep_days
    feature_keys = sorted({feature.key for feature in FEATURES.values()})[:6] + ["other"]
    daily = []
    for offset in range(DAILY_DAYS):
        day = now.date() - timedelta(days=keep + 1 + offset)
        for login_id in [""] + users[:12]:
            for feature_key in feature_keys:
                requests = rng.randrange(1, 400)
                daily.append({
                    "day": day, "login_id": login_id, "feature": feature_key, "requests": requests,
                    "errors": rng.randrange(0, max(1, requests // 10)), "slow": rng.randrange(0, max(1, requests // 20)),
                })
    await session.execute(insert(ActivityDaily), daily)
    names = dict((await session.execute(select(Employee.login_id, Employee.name))).all())
    logins = [{"login_id": login_id, "name": names.get(login_id), "occurred_at": at} for (login_id, _), at in seen.items()]
    await session.execute(insert(LoginRecord), logins)
    await session.commit()
    return len(rows), len(daily), len(logins)


# --- run ---


@dataclass
class ExtremesOutcome:
    main: MainBundle
    lists: ListBundles
    notices: NoticeOutcome
    counts: dict[str, object]


async def seed_extremes(session: AsyncSession) -> ExtremesOutcome | None:
    """Everything once — None when the "EXT UI" bundle is already there."""
    if await session.scalar(select(Bundle.id).where(Bundle.title == MARKER_TITLE).limit(1)) is not None:
        return None
    for login_id in (SEED_OWNER, SEED_EDITOR, ADMIN):
        if await session.get(Employee, login_id) is None:
            raise RuntimeError(f"dev user {login_id} is missing - run scripts.reset_db and scripts.seed_v2_demo first")
    if await session.scalar(select(AccessGrant.id).where(AccessGrant.build_identity_filter("user", SEED_OWNER, None, SEED_PERMISSION))) is None:
        raise RuntimeError("qa.member has no bundle.create grant - run scripts.seed_v2_demo first")
    rng = random.Random(RNG_SEED)
    people = await seed_directory(session)
    roles, grants = await seed_access(session, people)
    axis = await seed_axis(session)
    picks = await seed_picks(session)
    templates = await seed_more_templates(session)
    main = await seed_main_bundle(session, axis, people)
    lists = await seed_list_bundles(session, people)
    notices = await seed_notices(session, people)
    batch = await seed_batch_runs(session)
    hr_runs = await seed_hr_runs(session, people)
    ai_usage = await seed_ai_usage(session, people, rng)
    ai_jobs = await seed_ai_jobs(session, main)
    demo_ids = list((await session.scalars(select(Bundle.id).where(Bundle.title.like("SYNTHETIC%")))).all())
    activity, daily, logins = await seed_activity(session, people, [main.id, *demo_ids], rng)
    counts: dict[str, object] = {
        "employees": EMPLOYEES, "left": len(people.left), "deep_departments": DEEP_LEVELS, "roles": roles, "grants": grants,
        "axis_values": AXIS_PER_KIND * 2, "axis_active": sum(len(ids) for ids in axis.values()), "picks": picks, "templates_added": templates,
        "batch_runs": batch, "hr_runs": hr_runs, "ai_usage": ai_usage, "ai_jobs": ai_jobs, "activity_events": activity,
        "activity_daily": daily, "login_records": logins,
    }
    return ExtremesOutcome(main=main, lists=lists, notices=notices, counts=counts)


async def describe_existing(session: AsyncSession) -> list[str]:
    """Summary from the DB (second run)."""
    main = await session.scalar(select(Bundle).where(Bundle.title == MARKER_TITLE).limit(1))
    assert main is not None
    documents = await session.scalar(select(func.count()).select_from(Document).where(Document.bundle_id == main.id))
    ext_bundles = await session.scalar(select(func.count()).select_from(Bundle).where(Bundle.title.like("EXT%")))
    return [
        f"skipped  {MARKER_TITLE!r} already present: bundle={main.id} code={main.code} documents={documents} ext_bundles={ext_bundles}",
        f"open     /bundles/{main.id}",
    ]


def format_summary(outcome: ExtremesOutcome) -> list[str]:
    main, lists, notices = outcome.main, outcome.lists, outcome.notices
    long_names = [name for name in main.documents if len(name) == MAX_FILE_NAME_CHARS]
    return [
        f"seeded   {MARKER_TITLE!r} bundle={main.id} code={main.code} owner={SEED_OWNER} documents={len(main.documents)} "
        f"status={main.statuses} mapping_rows={main.mapping_rows} icons named={main.icons_named} dictionary={main.icons_in_dictionary}",
        f"         open /bundles/{main.id} (Documents, Assign, Export); max-field document id={main.meta_document}; "
        f"255-char file names={len(long_names)}",
        f"lists    bundles={len(lists.ids)} ids {lists.ids[0]}..{lists.ids[-1]} one_char={lists.one_char} long_title={lists.long_title} "
        f"unbroken_title={lists.unbroken_title} editor_role={lists.editor_role} crowded={lists.crowded} with_documents={lists.documents}",
        f"notices  ids={notices.ids[0]}..{notices.ids[-1]} unread_for_qa.member={notices.unread_id} reads_added={notices.reads}",
        f"counts   {outcome.counts}",
        "pages    /admin (access, directory, reference: picks · axis · templates · icons, batch, AI usage, usage, notices)",
    ]


async def main(argv: list[str]) -> int:
    try:
        if settings.resolved_auth_mode() != "dev":
            print("refusing to seed: extreme data is for a local dev database (AUTH_MODE=dev)", file=sys.stderr)
            return 1
        if argv:
            print("usage: python -m scripts.seed_v2_extremes", file=sys.stderr)
            return 2
        async with SessionLocal() as session:
            outcome = await seed_extremes(session)
            lines = await describe_existing(session) if outcome is None else format_summary(outcome)
        for line in lines:
            print(line)
        return 0
    finally:
        await engine.dispose()


if __name__ == "__main__":  # upload extraction re-imports this file in the child process — the seed runs only in the parent
    sys.exit(asyncio.run(main(sys.argv[1:])))
