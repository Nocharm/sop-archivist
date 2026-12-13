"""scripts.seed_v2_extremes — every extreme text is the maximum the API boundary accepts (one more char is refused), the parts without
uploads seed cleanly (notices: one normal unread, nothing auto-opens for qa.member), and a present "EXT UI" bundle skips the run."""

import asyncio
from collections.abc import Callable, Iterator

import pytest
from fastapi.testclient import TestClient
from pydantic import TypeAdapter, ValidationError
from sqlalchemy import delete

from app.db import SessionLocal
from app.models import LoginRecord, Notice, NoticeRead
from app.routers.access import RoleIn
from app.routers.bundles import BundleCreateIn
from app.routers.documents import DocumentUpdateIn
from app.routers.icons import IconName
from app.routers.notices import Body, Title
from app.sop.axis import AxisAlias, AxisName
from app.sop.bundles import create_bundle
from app.sop.mappings import SetOp, SummaryIn
from app.sop.pick_lists import PickCreateIn
from scripts import seed_v2_extremes as seed
from scripts.extreme_docs import make_unbroken
from tests.access_helpers import run_in_session
from tests.sop_helpers import OWNER

pytestmark = pytest.mark.usefixtures("clean_bundles", "clean_directory", "demo_access")


@pytest.fixture(autouse=True)
def clean_notices() -> Iterator[None]:
    async def _run() -> None:
        async with SessionLocal() as session:
            for model in (NoticeRead, Notice, LoginRecord):
                await session.execute(delete(model))
            await session.commit()

    asyncio.run(_run())
    yield
    asyncio.run(_run())


def _accepts(check: Callable[[str], object], value: str) -> bool:
    try:
        check(value)
    except ValidationError:
        return False
    return True


BOUNDARY_CHECKS = [  # (what, the seed's max, a validator for one text)
    ("bundle title", seed.BUNDLE_TITLE_MAX, lambda text: BundleCreateIn(title=text, output_lang="ko")),
    ("bundle justification", seed.MAX_JUSTIFICATION_CHARS,
     lambda text: BundleCreateIn(title="t", output_lang="ko", default_justification=text)),
    ("role name", seed.ROLE_NAME_MAX, lambda text: RoleIn(name=text)),
    ("role description", seed.ROLE_DESCRIPTION_MAX, lambda text: RoleIn(name="r", description=text)),
    ("doc no", seed.DOC_NO_MAX, lambda text: DocumentUpdateIn(revision=1, doc_no=text)),
    ("doc version", seed.DOC_VERSION_MAX, lambda text: DocumentUpdateIn(revision=1, version=text)),
    ("doc title", seed.DOC_TITLE_MAX, lambda text: DocumentUpdateIn(revision=1, title=text)),
    ("pick text", seed.MAX_PICK_CHARS, lambda text: PickCreateIn(field="justification", text=text, lang="en")),
    ("axis name", seed.AXIS_NAME_MAX, TypeAdapter(AxisName).validate_python),
    ("axis alias", seed.AXIS_ALIAS_MAX, TypeAdapter(AxisAlias).validate_python),
    ("icon name", seed.ICON_NAME_MAX, TypeAdapter(IconName).validate_python),
    ("justification", seed.MAX_EXTRA_CHARS,
     lambda text: SetOp(op="set", sources=[{"kind": "paragraph", "id": 1}], targets=[{"kind": "deleted"}], justification_extra=text)),
    ("change summary", seed.MAX_SUMMARY_CHARS, lambda text: SummaryIn(source="manual", text=text)),
    ("notice title", seed.TITLE_MAX, TypeAdapter(Title).validate_python),
    ("notice body", seed.NOTICE_LONG_BODY, TypeAdapter(Body).validate_python),
]


@pytest.mark.parametrize(("what", "limit", "check"), BOUNDARY_CHECKS, ids=[item[0] for item in BOUNDARY_CHECKS])
def test_extreme_lengths_are_the_boundary_maximum(what: str, limit: int, check: Callable[[str], object]) -> None:
    longest = make_unbroken(limit)

    assert len(seed.pad("EXT words", limit)) == limit and len(seed.pad_ko("EXT 글", limit)) == limit
    assert _accepts(check, longest), f"{what}: the seed's {limit} chars is refused — the API limit shrank"
    assert not _accepts(check, longest + "x"), f"{what}: {limit + 1} chars is accepted — the API limit grew, raise the seed's"


def test_seed_parts_without_uploads_fill_every_screen(client: TestClient) -> None:
    async def _seed(session):  # type: ignore[no-untyped-def]
        people = await seed.seed_directory(session)
        roles, grants = await seed.seed_access(session, people)
        axis = await seed.seed_axis(session)
        picks = await seed.seed_picks(session)
        notices = await seed.seed_notices(session, people)
        batch = await seed.seed_batch_runs(session)
        hr_runs = await seed.seed_hr_runs(session, people)
        return people, roles, grants, axis, picks, notices, batch, hr_runs

    people, roles, grants, axis, picks, notices, batch, hr_runs = run_in_session(_seed)

    assert len(people.logins) + len(people.left) == seed.EMPLOYEES and len(people.deep_codes) == seed.DEEP_LEVELS
    assert roles == 13 and grants >= 40 and picks == 2 * seed.PICKS_PER_FIELD and (batch, hr_runs) == (7, seed.HR_RUNS)
    assert all(len(ids) >= seed.AXIS_IDS_MAX for ids in axis.values())
    feed = client.get("/api/notices", headers=OWNER).json()
    assert feed["auto_open_id"] is None
    assert [item["id"] for item in feed["notices"] if not item["is_read"]] == [notices.unread_id]


def test_seed_skips_when_the_marker_bundle_exists(client: TestClient) -> None:
    async def _make_marker(session):  # type: ignore[no-untyped-def]
        await create_bundle(session, title=seed.MARKER_TITLE, output_lang="ko", default_justification="", actor="qa.member")
        await session.commit()

    run_in_session(_make_marker)

    assert run_in_session(seed.seed_extremes) is None
