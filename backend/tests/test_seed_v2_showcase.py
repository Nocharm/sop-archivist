"""scripts.seed_v2_showcase — 시연 묶음 하나에 Batch 후보, 한 글자 다름 문단, 찾기 낱말, 깊은 문단 수준, 미리 저장한 매핑이 든다(숫자는
시드가 찍는 그대로), 다시 돌려도 그대로(멱등)."""

import pytest
from fastapi.testclient import TestClient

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
    assert first.edits > 0 and second.edits == 0
    # 국문 묶음, As-is 다섯 · To-be 넷, owner qa.member · editor qa.lead
    detail = client.get(f"/api/bundles/{first.bundle_id}", headers=OWNER).json()
    assert detail["output_lang"] == "ko" and detail["title"].startswith("SYNTHETIC")
    assert [(member["login_id"], member["role"]) for member in detail["members"]] == [(SEED_OWNER, "owner"), (SEED_EDITOR, "editor")]
    assert (report.n_asis, report.n_tobe) == (5, 4)
    # Batch — 보내면 바뀌지 않음이 되는 곳이 하나: 공통 SOP로 옮겨 간 1003의 조항 다섯, 앞 조항(6.3.2)에 합쳐진 6.3.3, WI 문단 안에 든 1004 3.1
    # (2026-12-14 넓힘 — 전에는 글자까지 같은 다섯뿐), 애매는 없다
    assert report.candidates == [
        ("SOP-QA-1003", "4.1"), ("SOP-QA-1003", "4.2"), ("SOP-QA-1003", "6.1.2.1"), ("SOP-QA-1003", "6.1.2.1.1"), ("SOP-QA-1003", "6.3.1"),
        ("SOP-QA-1003", "6.3.3"), ("SOP-QA-1004", "3.1"),
    ]
    # 줄 단위(2단계) — SOP 조항 한 문단이 WI 단계 + 아래 A · B로 갈라졌다. SOP-QA-1004 3.2는 줄 하나가 두 곳에 있어 그 줄은 두 곳 모두로
    # (2026-12-15 Q2 — 전에는 애매)
    assert report.splits == [
        ("SOP-QA-1001", "7.1"), ("SOP-QA-1001", "7.2"), ("SOP-QA-1001", "7.3"), ("SOP-QA-1001", "7.4"), ("SOP-QA-1001", "7.6"),
        ("SOP-QA-1002", "7.1"), ("SOP-QA-1002", "7.2"), ("SOP-QA-1002", "7.3"), ("SOP-QA-1002", "7.6"), ("SOP-QA-1003", "6.1.1"),
        ("SOP-QA-1004", "3.2"), ("SOP-QA-1004", "3.4"),
    ]
    assert report.ambiguous == []
    # 한 글자만 달라 Same text가 아닌 문단 3 — 2026-12-15부터 Similar(줄 단위 낱말 적중률)로 뜬다, 1003 6.1은 제목만 달라 Similar
    assert report.near_miss == [("SOP-QA-1001", "7.5"), ("SOP-QA-1002", "7.4"), ("SOP-QA-1004", "3.3")]
    assert report.similar == [("SOP-QA-1001", "7.5"), ("SOP-QA-1002", "7.4"), ("SOP-QA-1003", "6.1"), ("SOP-QA-1004", "3.3")]
    # 찾기 낱말은 As-is 여러 문단 · To-be 여러 문단의 줄에만 있다(문단 제목에는 없다)
    assert [hit.word for hit in report.words] == ["진동이나 바람", "건조 캐비닛", "교정 성적서"]
    assert all(hit.asis_paragraphs >= 2 and hit.tobe_paragraphs >= 2 and hit.heading_hits == 0 for hit in report.words), report.words
    # 깊은 문단 수준과 긴 문단
    assert report.tobe_depth["SOP"] == (5, "SOP-QA-2001 6.1.2.1.1") and report.tobe_depth["WI"][0] == 4
    assert report.asis_depth[0] == 5
    assert 8 <= report.longest_paragraph[0] <= 15 and 8 <= report.longest_asis[0] <= 15
    # 사람이 저장한 매핑 — 바뀐 글 · Deleted, 나머지는 미배정
    assert report.unchanged == {"same": 2, "changed": 5} and report.deleted_rows == 1
    assert report.progress["assigned"] == 7 and report.progress["unassigned"] > 20
    # 문단 조작 장면 — 네 조작이 한 번 이상, 다시 돌려도 늘지 않는다
    assert all(report.structure_edits.get(op, 0) >= 1 for op in ("new_paragraph", "attach_up", "send_down", "hide"))
    assert sum(report.structure_edits.values()) == first.edits
