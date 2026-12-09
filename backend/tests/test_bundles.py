"""묶음 API — 만들기 권한, 구성원만 여는 묶음(아니면 404), 출력 언어 고정, revision 충돌, 구성원 더하기 · 빼기와 마지막 owner."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Employee
from app.sop.models import Bundle, BundleEvent, BundleMember
from tests.access_helpers import add_grant, run_in_session, update_row
from tests.sop_helpers import ADMIN, EDITOR, OUTSIDER, OWNER, add_member, create_bundle, get_bundle

OPS = {"X-Dev-User": "ops.member"}


@pytest.fixture(autouse=True)
def permissions(
    clean_bundles: None, clean_directory: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    """권한 판정을 켜고 dev.admin만 sysadmin으로 둔다 — qa.member에게 묶음 만들기를 준다.

    판정을 끄면 dev 모드는 모두가 전권(`bundle.admin` 포함)이라 "구성원만 연다"가 보이지 않는다.
    """
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    add_grant("user", "qa.member", permission="bundle.create")


def _list_ids(client: TestClient, headers: dict[str, str]) -> list[int]:
    response = client.get("/api/bundles", headers=headers)
    assert response.status_code == 200, response.text
    return [row["id"] for row in response.json()]


def _load_events(bundle_id: int) -> list[tuple[str, str, dict]]:
    async def _load(session: AsyncSession) -> list[tuple[str, str, dict]]:
        rows = await session.scalars(select(BundleEvent).where(BundleEvent.bundle_id == bundle_id).order_by(BundleEvent.id))
        return [(row.kind, row.actor, row.payload) for row in rows]

    return run_in_session(_load)


# --- 만들기 (N1-T1 · N1-AC2 · N1-AC4) ---


def test_create_needs_the_bundle_create_permission(client: TestClient) -> None:
    body = {"title": "SYNTHETIC bundle", "output_lang": "ko"}

    refused = client.post("/api/bundles", json=body, headers=OUTSIDER)
    created = client.post("/api/bundles", json=body, headers=OWNER)

    assert refused.status_code == 403
    assert created.status_code == 201
    assert _list_ids(client, OUTSIDER) == []


def test_creator_becomes_the_owner_and_sees_the_bundle_at_once(client: TestClient) -> None:
    bundle = create_bundle(client, "SYNTHETIC cleaning", output_lang="en", default_justification="Restructured.")

    assert bundle["code"] == f"BND-{bundle['id']:04d}"
    assert (bundle["title"], bundle["output_lang"], bundle["default_justification"]) == (
        "SYNTHETIC cleaning", "en", "Restructured.",
    )
    assert (bundle["my_role"], bundle["revision"]) == ("owner", 1)
    assert [(member["login_id"], member["role"], member["active"]) for member in bundle["members"]] == [
        ("qa.member", "owner", True)
    ]
    assert (bundle["n_asis_docs"], bundle["n_tobe_docs"], bundle["progress"]) == (0, 0, {"paragraphs": 0, "assigned": 0})
    listed = client.get("/api/bundles", headers=OWNER).json()
    assert [(row["id"], row["code"], row["output_lang"], row["my_role"]) for row in listed] == [
        (bundle["id"], bundle["code"], "en", "owner")
    ]
    assert set(listed[0]) == {
        "id", "code", "title", "output_lang", "my_role", "n_asis_docs", "n_tobe_docs", "progress", "updated_at", "member_names",
    }
    assert [(member["login_id"], member["name"] != "" or member["korean_name"] != "") for member in listed[0]["member_names"]] == [
        ("qa.member", True)
    ]
    assert _load_events(bundle["id"]) == [("bundle.create", "qa.member", {"output_lang": "en"})]



def _add_member_row(bundle_id: int, login_id: str, role: str) -> None:
    """직원 행이 없는 구성원을 바로 넣는다 — API는 직원 목록 밖 사람도 넣지만 시험은 행 하나로 만든다."""

    async def _add(session: AsyncSession) -> None:
        session.add(BundleMember(bundle_id=bundle_id, login_id=login_id, role=role, added_by="qa.member"))
        await session.commit()

    run_in_session(_add)


def test_list_member_names_are_owner_first_then_login_id_per_bundle(client: TestClient) -> None:
    first = create_bundle(client, "SYNTHETIC first")
    second = create_bundle(client, "SYNTHETIC second")
    add_member(client, first["id"], "qa.lead", "editor")
    _add_member_row(first["id"], "aa.ghost", "owner")  # 직원 행 없음 — 이름이 빈 채로 와야 한다
    _add_member_row(first["id"], "zz.ghost", "editor")
    add_member(client, second["id"], "qa.lead", "owner")
    add_grant("user", "ops.member", permission="bundle.admin")

    def read(headers: dict[str, str]) -> dict[int, list[tuple[str, bool]]]:
        rows = client.get("/api/bundles", headers=headers).json()
        return {
            row["id"]: [(m["login_id"], m["name"] == "" and m["korean_name"] == "") for m in row["member_names"]] for row in rows
        }

    expected_first = [("aa.ghost", True), ("qa.member", False), ("qa.lead", False), ("zz.ghost", True)]
    expected_second = [("qa.lead", False), ("qa.member", False)]  # 둘 다 owner면 login_id 순
    for headers in (OWNER, OPS):  # 구성원이 아닌 bundle.admin이 봐도 같다
        assert read(headers) == {first["id"]: expected_first, second["id"]: expected_second}, headers
    assert [m["login_id"] for m in get_bundle(client, first["id"])["member_names"]] == [m[0] for m in expected_first]


@pytest.mark.parametrize(
    "body",
    [
        {"title": "SYNTHETIC"},  # 출력 언어는 기본값이 없다
        {"title": "SYNTHETIC", "output_lang": "fr"},
        {"title": "   ", "output_lang": "ko"},
        {"title": "x" * 201, "output_lang": "ko"},
        {"title": "SYNTHETIC", "output_lang": "ko", "default_justification": "x" * 2001},
        {"title": "SYNTHETIC\x00", "output_lang": "ko"},
    ],
    ids=["no-lang", "unknown-lang", "blank-title", "long-title", "long-justification", "nul"],
)
def test_create_rejects_bad_input(client: TestClient, body: dict) -> None:
    response = client.post("/api/bundles", json=body, headers=OWNER)

    assert response.status_code == 422


def test_inactive_account_cannot_list_or_create(client: TestClient) -> None:
    update_row(Employee, "qa.member", active=False)

    listed = client.get("/api/bundles", headers=OWNER)
    created = client.post("/api/bundles", json={"title": "SYNTHETIC", "output_lang": "ko"}, headers=OWNER)

    assert (listed.status_code, listed.json()["detail"]["code"]) == (403, "inactive_account")
    assert created.status_code == 403  # 퇴직자는 남은 부여가 있어도 권한이 없다


# --- 누가 여는가 (N1-T3 · N1-AC3) ---


def test_non_member_gets_404_and_bundle_admin_reads(client: TestClient) -> None:
    bundle = create_bundle(client)
    add_grant("user", "ops.member", permission="bundle.admin")
    url = f"/api/bundles/{bundle['id']}"

    outsider = client.get(url, headers=OUTSIDER)
    missing = client.get("/api/bundles/999999", headers=OWNER)
    admin = client.get(url, headers=OPS)

    # 구성원이 아니면 있는 묶음도 없는 묶음과 같은 응답이다
    assert (outsider.status_code, outsider.json()) == (missing.status_code, missing.json())
    assert (outsider.status_code, outsider.json()["detail"]) == (404, {"code": "bundle_not_found"})
    assert client.get(f"{url}/members", headers=OUTSIDER).status_code == 404
    assert (admin.status_code, admin.json()["my_role"]) == (200, None)
    assert _list_ids(client, OPS) == [bundle["id"]]
    assert _list_ids(client, OUTSIDER) == []
    assert client.get(f"{url}/members", headers=OPS).status_code == 200


def test_bundle_admin_reads_and_deletes_but_does_not_edit(client: TestClient) -> None:
    bundle = create_bundle(client)
    add_grant("user", "ops.member", permission="bundle.admin")
    url = f"/api/bundles/{bundle['id']}"

    patched = client.patch(url, json={"revision": 1, "title": "SYNTHETIC renamed"}, headers=OPS)
    deleted = client.delete(url, params={"revision": 1}, headers=OPS)

    # 고치기는 owner만의 길이다 — 구성원이 아닌 관리자는 그 길에서 다른 비구성원과 같다
    assert (patched.status_code, patched.json()["detail"]["code"]) == (404, "bundle_not_found")
    assert deleted.status_code == 204
    assert client.get(url, headers=OWNER).status_code == 404


def test_editor_reads_but_only_the_owner_writes(client: TestClient) -> None:
    bundle = create_bundle(client)
    add_member(client, bundle["id"], "qa.lead", "editor")
    url = f"/api/bundles/{bundle['id']}"

    read = client.get(url, headers=EDITOR)
    patched = client.patch(url, json={"revision": 2, "title": "SYNTHETIC renamed"}, headers=EDITOR)
    added = client.post(f"{url}/members", json={"revision": 2, "login_id": "prod.member", "role": "editor"}, headers=EDITOR)
    deleted = client.delete(url, params={"revision": 2}, headers=EDITOR)

    assert (read.status_code, read.json()["my_role"]) == (200, "editor")
    for response in (patched, added, deleted):
        assert (response.status_code, response.json()["detail"]) == (403, {"code": "role_required", "roles": ["owner"]})


def test_seed_bundles_are_listed_only_for_reference_managers(client: TestClient) -> None:
    bundle = create_bundle(client)
    update_row(Bundle, bundle["id"], is_seed=True)

    assert _list_ids(client, OWNER) == []
    add_grant("user", "qa.member", permission="reference.manage")
    assert _list_ids(client, OWNER) == [bundle["id"]]


def test_no_stored_bundle_keeps_the_temporary_code(client: TestClient) -> None:
    # 만든 직후 같은 세션에서 쓰는 길(시드)과 API로 만든 뒤 구성원을 더하는 길 모두 BND 코드로 남는다
    from scripts.seed_v2_demo import seed_demo_bundles

    seeded = run_in_session(seed_demo_bundles)
    made = create_bundle(client, "SYNTHETIC via API")
    add_member(client, made["id"], "qa.lead")

    async def _load_codes(session: AsyncSession) -> dict[int, str]:
        return {bundle.id: bundle.code for bundle in await session.scalars(select(Bundle))}

    codes = run_in_session(_load_codes)
    assert set(codes) == {*seeded, made["id"]}
    assert all(code == f"BND-{bundle_id:04d}" for bundle_id, code in codes.items()), codes


def test_list_is_newest_first(client: TestClient) -> None:
    first = create_bundle(client, "SYNTHETIC first")
    second = create_bundle(client, "SYNTHETIC second")

    client.patch(f"/api/bundles/{first['id']}", json={"revision": 1, "title": "SYNTHETIC first again"}, headers=OWNER)

    assert _list_ids(client, OWNER) == [first["id"], second["id"]]


# --- 고치기 (N1-AC4 · K1) ---


def test_patch_changes_title_and_justification_and_bumps_revision(client: TestClient) -> None:
    bundle = create_bundle(client)
    url = f"/api/bundles/{bundle['id']}"

    response = client.patch(
        url, json={"revision": 1, "title": " SYNTHETIC renamed ", "default_justification": "Why."}, headers=OWNER
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["title"], body["default_justification"], body["revision"]) == ("SYNTHETIC renamed", "Why.", 2)
    # 기록에는 바뀐 칸의 이름만 남는다(글은 담지 않는다)
    assert _load_events(bundle["id"])[-1] == (
        "bundle.update", "qa.member", {"fields": ["title", "default_justification"]}
    )


def test_patch_with_unchanged_values_keeps_revision_and_writes_no_event(client: TestClient) -> None:
    bundle = create_bundle(client, "SYNTHETIC same")
    url = f"/api/bundles/{bundle['id']}"
    events_before = len(_load_events(bundle["id"]))

    response = client.patch(url, json={"revision": 1, "title": "SYNTHETIC same"}, headers=OWNER)

    assert response.status_code == 200, response.text
    assert response.json()["revision"] == 1
    assert len(_load_events(bundle["id"])) == events_before


def test_patch_refuses_the_output_language(client: TestClient) -> None:
    bundle = create_bundle(client, output_lang="ko")
    url = f"/api/bundles/{bundle['id']}"

    response = client.patch(url, json={"revision": 1, "output_lang": "en", "title": "SYNTHETIC"}, headers=OWNER)

    assert response.status_code == 422
    assert get_bundle(client, bundle["id"])["output_lang"] == "ko"
    assert client.patch(url, json={"revision": 1}, headers=OWNER).status_code == 422


def test_stale_revision_is_a_conflict_that_names_the_bundle(client: TestClient) -> None:
    bundle = create_bundle(client)
    url = f"/api/bundles/{bundle['id']}"
    client.patch(url, json={"revision": 1, "title": "SYNTHETIC renamed"}, headers=OWNER)

    patched = client.patch(url, json={"revision": 1, "title": "SYNTHETIC again"}, headers=OWNER)
    member = client.post(f"{url}/members", json={"revision": 1, "login_id": "qa.lead", "role": "editor"}, headers=OWNER)
    removed = client.delete(f"{url}/members/qa.member", params={"revision": 1}, headers=OWNER)
    deleted = client.delete(url, params={"revision": 1}, headers=OWNER)

    for response in (patched, member, removed, deleted):
        assert response.status_code == 409
        assert response.json()["detail"] == {
            "code": "revision_conflict",
            "conflicts": [{"entity": "bundle", "id": bundle["id"], "current_revision": 2}],
        }
    assert get_bundle(client, bundle["id"])["title"] == "SYNTHETIC renamed"


def test_owner_deletes_the_bundle_with_its_members(client: TestClient) -> None:
    bundle = create_bundle(client)
    add_member(client, bundle["id"], "qa.lead")

    response = client.delete(f"/api/bundles/{bundle['id']}", params={"revision": 2}, headers=OWNER)

    assert response.status_code == 204

    async def _count(session: AsyncSession) -> int:
        return len(list(await session.scalars(select(BundleMember).where(BundleMember.bundle_id == bundle["id"]))))

    assert run_in_session(_count) == 0
    assert _load_events(bundle["id"]) == []


# --- 구성원 (N1-T3) ---


def test_members_are_added_changed_and_removed(client: TestClient) -> None:
    bundle = create_bundle(client)
    url = f"/api/bundles/{bundle['id']}/members"

    added = add_member(client, bundle["id"], "qa.lead", "editor")
    promoted = add_member(client, bundle["id"], "qa.lead", "owner")
    same = client.post(url, json={"revision": 3, "login_id": "qa.lead", "role": "owner"}, headers=OWNER)
    removed = client.delete(f"{url}/qa.member", params={"revision": 3}, headers=EDITOR)

    assert [(m["login_id"], m["role"]) for m in added["members"]] == [("qa.member", "owner"), ("qa.lead", "editor")]
    assert [(m["login_id"], m["role"]) for m in promoted["members"]] == [("qa.lead", "owner"), ("qa.member", "owner")]
    assert (same.status_code, same.json()["revision"]) == (200, 3)  # 바뀐 것이 없으면 revision도 그대로다
    assert removed.status_code == 200, removed.text
    assert [(m["login_id"], m["role"]) for m in removed.json()["members"]] == [("qa.lead", "owner")]
    assert client.get(f"/api/bundles/{bundle['id']}", headers=OWNER).status_code == 404
    listed = client.get(url, headers=EDITOR)
    assert [m["login_id"] for m in listed.json()] == ["qa.lead"]
    assert [(kind, payload) for kind, _, payload in _load_events(bundle["id"])[1:]] == [
        ("member.add", {"login_id": "qa.lead", "role": "editor"}),
        ("member.role", {"login_id": "qa.lead", "from": "editor", "to": "owner"}),
        ("member.remove", {"login_id": "qa.member", "role": "owner"}),
    ]


def test_the_last_owner_cannot_leave_or_step_down(client: TestClient) -> None:
    bundle = create_bundle(client)
    add_member(client, bundle["id"], "qa.lead", "editor")
    url = f"/api/bundles/{bundle['id']}/members"

    removed = client.delete(f"{url}/qa.member", params={"revision": 2}, headers=OWNER)
    demoted = client.post(url, json={"revision": 2, "login_id": "qa.member", "role": "editor"}, headers=OWNER)

    for response in (removed, demoted):
        assert (response.status_code, response.json()["detail"]) == (409, {"code": "last_owner"})
    assert get_bundle(client, bundle["id"])["revision"] == 2


def test_an_owner_who_left_does_not_count_as_the_last_owner(client: TestClient) -> None:
    # 퇴직한 owner는 묶음을 열지 못한다 — 그 사람만 남기고 활성 owner가 빠지거나 내려가면 아무도 고칠 수 없다
    bundle = create_bundle(client)
    add_member(client, bundle["id"], "qa.lead", "owner")
    update_row(Employee, "qa.lead", active=False)
    url = f"/api/bundles/{bundle['id']}/members"

    removed = client.delete(f"{url}/qa.member", params={"revision": 2}, headers=OWNER)
    demoted = client.post(url, json={"revision": 2, "login_id": "qa.member", "role": "editor"}, headers=OWNER)
    left_out = client.delete(f"{url}/qa.lead", params={"revision": 2}, headers=OWNER)

    for response in (removed, demoted):
        assert (response.status_code, response.json()["detail"]) == (409, {"code": "last_owner"})
    # 퇴직한 owner를 빼는 것은 된다 — 활성 owner가 남는다
    assert left_out.status_code == 200, left_out.text
    assert [(m["login_id"], m["role"]) for m in left_out.json()["members"]] == [("qa.member", "owner")]


def test_member_must_be_an_active_employee(client: TestClient) -> None:
    bundle = create_bundle(client)
    update_row(Employee, "prod.member", active=False)
    url = f"/api/bundles/{bundle['id']}/members"

    unknown = client.post(url, json={"revision": 1, "login_id": "no.such.person", "role": "editor"}, headers=OWNER)
    retired = client.post(url, json={"revision": 1, "login_id": "prod.member", "role": "editor"}, headers=OWNER)
    bad_role = client.post(url, json={"revision": 1, "login_id": "qa.lead", "role": "reviewer"}, headers=OWNER)
    absent = client.delete(f"{url}/qa.lead", params={"revision": 1}, headers=OWNER)

    assert (unknown.status_code, unknown.json()["detail"]) == (
        422, {"code": "unknown_member", "login_ids": ["no.such.person"]}
    )
    assert (retired.status_code, retired.json()["detail"]["code"]) == (422, "unknown_member")
    assert bad_role.status_code == 422
    assert (absent.status_code, absent.json()["detail"]) == (404, {"code": "member_not_found"})


# --- 옛 주소 (N1-AC5) ---


@pytest.mark.parametrize(
    "path", ["/api/sop/bundles", "/api/bundles/1/documents", "/api/bundles/1/units", "/api/bundles/1/ai/suggestions", "/api/admin/guidelines"]
)
def test_v1_api_paths_are_gone(client: TestClient, path: str) -> None:
    assert client.get(path, headers=ADMIN).status_code == 404


def test_bundle_admin_manages_members_and_the_last_owner_rule_holds(client: TestClient) -> None:
    """구성원이 아닌 bundle.admin도 구성원을 넣고 뺀다(owner가 퇴직한 묶음을 살리는 길) — 마지막 owner 규칙은 그대로다."""
    bundle = create_bundle(client)
    add_grant("user", "ops.member", permission="bundle.admin")
    members_url = f"/api/bundles/{bundle['id']}/members"

    seen = client.get(f"/api/bundles/{bundle['id']}", headers=OPS).json()
    added = client.post(members_url, json={"revision": seen["revision"], "login_id": "qa.lead", "role": "owner"}, headers=OPS)
    removed = client.delete(f"{members_url}/qa.lead", params={"revision": added.json()["revision"]}, headers=OPS)
    last = client.delete(f"{members_url}/qa.member", params={"revision": removed.json()["revision"]}, headers=OPS)

    assert seen["can_manage_members"] is True
    assert added.status_code == 200 and "qa.lead" in [m["login_id"] for m in added.json()["members"]]
    assert removed.status_code == 200 and "qa.lead" not in [m["login_id"] for m in removed.json()["members"]]
    assert (last.status_code, last.json()["detail"]) == (409, {"code": "last_owner"})
    assert client.get(f"/api/bundles/{bundle['id']}", headers=OWNER).json()["can_manage_members"] is True


def test_an_editor_cannot_manage_members(client: TestClient) -> None:
    bundle = create_bundle(client)
    add_member(client, bundle["id"], "qa.lead", "editor")
    seen = client.get(f"/api/bundles/{bundle['id']}", headers=EDITOR).json()

    tried = client.delete(f"/api/bundles/{bundle['id']}/members/qa.member", params={"revision": seen["revision"]}, headers=EDITOR)

    assert seen["can_manage_members"] is False
    assert tried.status_code == 403
