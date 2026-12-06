"""scripts.seed_v2_showcase — 시연 묶음 하나에 Batch 후보 · 애매 · 한 글자 다름, 찾기 낱말, 깊은 나무, 잘못 읽힌 To-be 세 곳, 미리 저장한
매핑이 든다(숫자는 시드가 찍는 그대로), 다시 돌려도 그대로(멱등), 구조를 바로잡으면 Batch 후보가 는다."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop.models import Bundle
from app.sop.tobe_edit import TobeEditIn, apply_edit, get_last_edit
from scripts.seed_v2_demo import SEED_EDITOR, SEED_OWNER
from scripts.seed_v2_showcase import ShowcaseReport, collect_showcase_report, seed_showcase
from tests.access_helpers import run_in_session
from tests.sop_helpers import OWNER

pytestmark = pytest.mark.usefixtures("clean_bundles", "clean_directory", "demo_access")


def _read_report(bundle_id: int) -> ShowcaseReport:
    return run_in_session(lambda session: collect_showcase_report(session, bundle_id))


def test_showcase_seed_builds_every_scene_once(client: TestClient) -> None:
    first = run_in_session(seed_showcase)
    second = run_in_session(seed_showcase)

    report = _read_report(first.bundle_id)

    assert (first.documents, first.mappings) == (9, 8)
    assert (second.bundle_id, second.documents, second.mappings, second.templates) == (first.bundle_id, 0, 0, 0)
    # e) 국문 묶음, As-is 다섯 · To-be 넷, owner qa.member · editor qa.lead
    detail = client.get(f"/api/bundles/{first.bundle_id}", headers=OWNER).json()
    assert detail["output_lang"] == "ko" and detail["title"].startswith("SYNTHETIC")
    assert [(member["login_id"], member["role"]) for member in detail["members"]] == [(SEED_OWNER, "owner"), (SEED_EDITOR, "editor")]
    assert (report.n_asis, report.n_tobe) == (5, 4)
    # a) Batch — 글자까지 같은 묶음 8~12개(문서 둘 이상), 애매 2, 한 글자만 달라 후보가 아닌 것 3
    assert 8 <= len(report.candidates) <= 12 and len({doc_no for doc_no, _ in report.candidates}) >= 2
    assert report.ambiguous == [("SOP-QA-1004", "3.1"), ("SOP-QA-1004", "3.2")]
    assert report.near_miss == [("SOP-QA-1001", "7.5"), ("SOP-QA-1002", "7.4"), ("SOP-QA-1004", "3.3")]
    # b) 찾기 낱말은 As-is 여러 묶음 · To-be 여러 마디의 줄에만 있다
    assert [hit.word for hit in report.words] == ["진동이나 바람", "건조 캐비닛", "교정 성적서"]
    assert all(hit.asis_groups >= 2 and hit.tobe_nodes >= 2 and hit.heading_hits == 0 for hit in report.words), report.words
    # c) 깊은 나무와 긴 섹션 · 묶음
    assert report.tobe_depth["SOP"] == (5, "SOP-QA-2001 6.1.2.1.1") and report.tobe_depth["WI"][0] == 4
    assert 8 <= report.longest_section[0] <= 15 and 8 <= report.longest_group[0] <= 15
    assert report.asis_depth[0] == 3
    # d) 잘못 읽힌 세 곳 — 화면의 can_promote · can_demote · edge와 같은 판정으로 고칠 수 있다
    assert [(fix.op, fix.node_path, fix.into_path, fix.is_allowed) for fix in report.fixes] == [
        ("promote", "6.3.2", "", True), ("demote", "0.5", "5", True), ("move_lines", "6.1.2", "6.1.1", True),
    ]
    assert report.suspicious_paths == ["0.5"]
    # e) 사람이 저장한 매핑 — 같은 글 · 바뀐 글 · Deleted, 나머지는 미배정
    assert report.unchanged == {"same": 2, "changed": 5} and report.deleted_rows == 1
    assert report.progress["assigned"] == 7 and report.progress["unassigned"] > 20


def test_fixing_the_misread_tobe_sections_adds_batch_candidates(client: TestClient) -> None:
    # 경계를 한 줄 앞으로(6.1.2 → 6.1.1), 번호 서식이 빠진 "폐기 기록"을 새 섹션 6.3.3으로 — As-is SOP-QA-1003 6.1.1 · 6.3.2가 후보가 된다
    outcome = run_in_session(seed_showcase)
    before = _read_report(outcome.bundle_id)
    promote, demote, move = before.fixes

    async def fix(session: AsyncSession) -> list[bool]:
        bundle = await session.get(Bundle, outcome.bundle_id)
        assert bundle is not None
        applied = []
        for op, extra in (
            ("move_lines", {"line_ids": list(move.line_ids), "direction": "prev"}),
            ("promote", {"line_ids": list(promote.line_ids), "label": "6.3.3"}),
            ("demote", {"node_id": demote.node_id}),
        ):
            base, _ = await get_last_edit(session, before.fix_document_id)
            body = TobeEditIn(revision=bundle.revision, document_id=before.fix_document_id, base_edit_id=base, op=op, **extra)
            applied.append((await apply_edit(session, bundle, body, actor=SEED_OWNER))["applied"])
            await session.commit()
        return applied

    applied = run_in_session(fix)
    after = _read_report(outcome.bundle_id)

    assert applied == [True, True, True]
    assert sorted(set(after.candidates) - set(before.candidates)) == [("SOP-QA-1003", "6.1.1"), ("SOP-QA-1003", "6.3.2")]
    assert set(before.candidates) <= set(after.candidates)
    assert [fix.is_allowed for fix in after.fixes] == [False, False, False]  # 세 곳 모두 고쳐져 더는 그 자리에 없다
