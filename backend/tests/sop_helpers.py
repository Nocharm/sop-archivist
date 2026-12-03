"""묶음 API 테스트 공용 헬퍼 — dev 사용자 헤더와 묶음 만들기 · 읽기."""

from fastapi.testclient import TestClient

OWNER = {"X-Dev-User": "qa.member"}
EDITOR = {"X-Dev-User": "qa.lead"}
OUTSIDER = {"X-Dev-User": "prod.member"}
ADMIN = {"X-Dev-User": "dev.admin"}


def create_bundle(
    client: TestClient, title: str = "SYNTHETIC bundle", *, output_lang: str = "ko", headers: dict[str, str] = OWNER,
    default_justification: str = "",
) -> dict:
    response = client.post(
        "/api/bundles",
        json={"title": title, "output_lang": output_lang, "default_justification": default_justification},
        headers=headers,
    )
    assert response.status_code == 201, response.text
    return response.json()


def get_bundle(client: TestClient, bundle_id: int, headers: dict[str, str] = OWNER) -> dict:
    response = client.get(f"/api/bundles/{bundle_id}", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def add_member(
    client: TestClient, bundle_id: int, login_id: str, role: str = "editor", headers: dict[str, str] = OWNER
) -> dict:
    """구성원을 더하거나 역할을 바꾼다 — 지금 revision을 읽어 싣는다."""
    revision = get_bundle(client, bundle_id, headers)["revision"]
    response = client.post(
        f"/api/bundles/{bundle_id}/members", json={"revision": revision, "login_id": login_id, "role": role},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    return response.json()
