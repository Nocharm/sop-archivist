"""Usage person card — names and department path, unknown logins, the mail address from MAIL_DOMAIN, system.view only."""

import asyncio

import pytest
from fastapi.testclient import TestClient

from app.db import SessionLocal
from app.models import Department, Employee
from app.settings import settings

URL = "/api/admin/usage/people/{login_id}"
ADMIN = {"X-Dev-User": "dev.admin"}


def _seed(login_id: str, *, active: bool = True) -> None:
    async def _run() -> None:
        async with SessionLocal() as session:
            for code, parent, name in (("D1", None, "Quality Division"), ("D2", "D1", "QA Team 9")):
                if await session.get(Department, code) is None:
                    session.add(Department(dept_code=code, parent_dept_code=parent, name=name, name_ko=name, level=1 if parent else 0))
            employee = await session.get(Employee, login_id)
            if employee is None:
                employee = Employee(login_id=login_id)
                session.add(employee)
            employee.name, employee.korean_name, employee.department = "Card Person", "카드 사람", "QA Team 9"
            employee.korean_dept, employee.dept_code, employee.active = "품질 9팀", "D2", active
            await session.commit()

    asyncio.run(_run())


def test_person_card_has_names_and_department_path(client: TestClient) -> None:
    _seed("card.person")

    body = client.get(URL.format(login_id="card.person"), headers=ADMIN).json()

    assert body["is_known"] is True and body["is_active"] is True
    assert (body["name"], body["korean_name"], body["korean_dept"]) == ("Card Person", "카드 사람", "품질 9팀")
    assert body["dept_path"][-1] == "QA Team 9" and len(body["dept_path"]) >= 1


def test_person_card_marks_people_who_left(client: TestClient) -> None:
    _seed("card.left", active=False)

    assert client.get(URL.format(login_id="card.left"), headers=ADMIN).json()["is_active"] is False


def test_person_card_for_an_unknown_login_keeps_only_the_id(client: TestClient) -> None:
    body = client.get(URL.format(login_id="nobody.here"), headers=ADMIN).json()

    assert body["is_known"] is False and body["name"] == "" and body["dept_path"] == []


@pytest.mark.parametrize(("domain", "expected"), [("", None), ("example.com", "card.person@example.com"), ("@example.com", "card.person@example.com"), ("not a domain", None)])
def test_person_card_mail_follows_mail_domain(client: TestClient, monkeypatch: pytest.MonkeyPatch, domain: str, expected: str | None) -> None:
    _seed("card.person")
    monkeypatch.setattr(settings, "mail_domain", domain)

    assert client.get(URL.format(login_id="card.person"), headers=ADMIN).json()["mail"] == expected


@pytest.mark.usefixtures("enforce")
def test_person_card_needs_system_view(client: TestClient) -> None:
    response = client.get(URL.format(login_id="card.person"), headers={"X-Dev-User": "qa.member"})

    assert response.status_code == 403


def test_person_card_has_no_mail_for_an_id_that_is_not_a_mail_name(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "mail_domain", "example.com")

    assert client.get(URL.format(login_id="odd%3Fcc%3Dx"), headers=ADMIN).json()["mail"] is None
