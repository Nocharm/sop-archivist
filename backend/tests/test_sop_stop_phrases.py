"""Same-text stop phrases (F6 · D6): the admin list API (guideline.manage) and the read the candidate query uses."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.identity_text import load_identity_stop_phrases
from app.sop.models import IdentityStopPhrase
from tests.access_helpers import add_grant, run_in_session
from tests.sop_helpers import ADMIN

STOP_PHRASES = "/api/admin/identity-stop-phrases"
NOBODY = {"X-Dev-User": "dev.admin"}  # with enforce on, the same person holds no grant
MANAGER = {"X-Dev-User": "qa.member"}
SEEDED = ["n/a", "해당 없음", "not applicable", "없음"]


def _read_phrases() -> list[str]:
    async def _read(session: AsyncSession) -> list[str]:
        return list(await session.scalars(select(IdentityStopPhrase.phrase).order_by(IdentityStopPhrase.id)))

    return run_in_session(_read)


@pytest.fixture
def restore_stop_phrases(client: TestClient) -> Iterator[None]:
    """The list is global and the session shares one DB — put the rows back exactly (same ids, same order) after the test."""

    async def _snapshot(session: AsyncSession) -> list[dict[str, object]]:
        rows = await session.scalars(select(IdentityStopPhrase).order_by(IdentityStopPhrase.id))
        return [
            {"id": row.id, "phrase": row.phrase, "created_by": row.created_by, "created_at": row.created_at} for row in rows
        ]

    before = run_in_session(_snapshot)
    yield

    async def _restore(session: AsyncSession) -> None:
        await session.execute(delete(IdentityStopPhrase))
        await session.execute(insert(IdentityStopPhrase), before)
        await session.commit()

    run_in_session(_restore)


def test_the_list_starts_with_the_migrated_phrases(client: TestClient) -> None:
    response = client.get(STOP_PHRASES, headers=ADMIN)

    assert response.status_code == 200
    assert [item["phrase"] for item in response.json()] == SEEDED
    assert set(response.json()[0]) == {"id", "phrase", "created_by", "created_at"}


@pytest.mark.usefixtures("restore_stop_phrases")
def test_a_phrase_is_stored_normalized_and_read_by_the_candidate_query(client: TestClient) -> None:
    # Act
    response = client.post(STOP_PHRASES, json={"phrase": "  • See  the Attachment. "}, headers=ADMIN)

    # Assert
    assert response.status_code == 201, response.text
    assert response.json()["phrase"] == "see the attachment"
    assert response.json()["created_by"] == "dev.admin"
    assert _read_phrases() == [*SEEDED, "see the attachment"]
    assert run_in_session(load_identity_stop_phrases) == frozenset([*SEEDED, "see the attachment"])


@pytest.mark.usefixtures("restore_stop_phrases")
def test_the_same_phrase_after_normalization_is_refused(client: TestClient) -> None:
    client.post(STOP_PHRASES, json={"phrase": "See the attachment"}, headers=ADMIN)

    again = client.post(STOP_PHRASES, json={"phrase": "- SEE THE ATTACHMENT."}, headers=ADMIN)
    seeded = client.post(STOP_PHRASES, json={"phrase": "Not Applicable."}, headers=ADMIN)

    assert again.status_code == 409
    assert again.json()["detail"] == {"code": "stop_phrase_exists", "phrase": "see the attachment"}
    assert seeded.status_code == 409
    assert _read_phrases() == [*SEEDED, "see the attachment"]


@pytest.mark.parametrize("phrase", ["", "   ", "​", "x" * 201, "bad\x00phrase"])
def test_a_phrase_that_cannot_be_stored_is_refused(client: TestClient, phrase: str) -> None:
    response = client.post(STOP_PHRASES, json={"phrase": phrase}, headers=ADMIN)

    assert response.status_code == 422
    assert _read_phrases() == SEEDED


@pytest.mark.usefixtures("restore_stop_phrases")
def test_a_phrase_that_grows_past_the_column_when_case_folded_is_refused(client: TestClient) -> None:
    # "ß" folds to "ss" — 200 characters in, 400 to store
    response = client.post(STOP_PHRASES, json={"phrase": "\u00df" * 200}, headers=ADMIN)

    assert response.status_code == 422
    assert response.json()["detail"] == {"code": "stop_phrase_too_long", "max_chars": 200}
    assert _read_phrases() == SEEDED


@pytest.mark.usefixtures("restore_stop_phrases")
def test_a_phrase_can_be_removed_and_added_back(client: TestClient) -> None:
    # Arrange
    listed = client.get(STOP_PHRASES, headers=ADMIN).json()
    target = next(item for item in listed if item["phrase"] == "not applicable")

    # Act
    removed = client.delete(f"{STOP_PHRASES}/{target['id']}", headers=ADMIN)
    missing = client.delete(f"{STOP_PHRASES}/{target['id']}", headers=ADMIN)

    # Assert
    assert removed.status_code == 204
    assert missing.status_code == 404
    assert missing.json()["detail"] == {"code": "stop_phrase_not_found"}
    assert "not applicable" not in run_in_session(load_identity_stop_phrases)
    assert client.post(STOP_PHRASES, json={"phrase": "Not applicable"}, headers=ADMIN).status_code == 201


def test_an_id_past_the_database_integer_is_a_validation_error(client: TestClient) -> None:
    assert client.delete(f"{STOP_PHRASES}/2147483648", headers=ADMIN).status_code == 422
    assert client.delete(f"{STOP_PHRASES}/0", headers=ADMIN).status_code == 422


@pytest.mark.usefixtures("enforce", "clean_directory", "demo_access", "restore_stop_phrases")
def test_the_list_needs_guideline_manage(client: TestClient) -> None:
    calls = [
        ("GET", STOP_PHRASES, None),
        ("POST", STOP_PHRASES, {"phrase": "See the attachment"}),
        ("DELETE", f"{STOP_PHRASES}/2147483648", None),  # permission comes before the id bound
    ]

    for method, path, body in calls:
        denied = client.request(method, path, json=body, headers=NOBODY)
        assert denied.status_code == 403, (method, path)
        assert denied.json() == {"detail": "missing permission: guideline.manage"}
    assert _read_phrases() == SEEDED  # a refused request adds nothing

    add_grant("user", "qa.member", permission="guideline.manage")
    assert client.get(STOP_PHRASES, headers=MANAGER).status_code == 200
    added = client.post(STOP_PHRASES, json={"phrase": "See the attachment"}, headers=MANAGER)
    assert added.status_code == 201
    assert added.json()["created_by"] == "qa.member"
    assert client.delete(f"{STOP_PHRASES}/{added.json()['id']}", headers=MANAGER).status_code == 204
