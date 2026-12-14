"""관리 > Updates — CHANGELOG 읽기(정식 업데이트 · 개발 빌드 · 운영 배포 · 접은 줄 · 급한 수정)와 /api/admin/updates 권한."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.changelog import parse_changelog, read_topics, read_update_log
from app.settings import settings

ROOT = """# Changelog

## Unreleased (dev)

- v2.1.1 — 2026-12-12: **Notices** in the top bar — 상단 바 확성기
  - 배포 메모: 없음.
- v2.1.0 — 2026-12-11: Admin notices table — 관리 공지 탭 (사용자 요청 2026-12-11)

## v2.0.5 — 2026-12-10

- **범위**: v2.0.3 뒤 — 한 문단 모델(As-is · To-be 같은 파서), 표 · 그림 오브젝트(게이트), 줄 단위 매핑. 나머지는 아래.

- v2.0.5 — 2026-12-10: Practice icons — 연습 단추 정리
- v2.0.4 — 2026-12-09: Find bar keeps the whole line. It used to stop at 80 characters.

## v2.0.3 — 2026-12-07

- **범위**: v2.0.2 반짝임이 잘 안 보이던 것. main에서 바로.

- v2.0.3 — 2026-12-07: Stronger flash — 반짝임 진하게

## v2.0.2 — 2026-12-06

- **범위**: v1.0.0 뒤 — 새로 짠 v2.
  - **운영 배포 2026-12-07.** 사내 GitLab으로 올렸다.

- v2.0.2 — 2026-12-06: Smooth scroll — 부드러운 굴림
- v2.0.1 — 2026-12-05: Paragraph sheet — 문단 시트
"""

ARCHIVE = """# Changelog archive

## v1.1.0 ~ v1.1.2 — dev만, 운영에 올리지 않음 (2026-12-01~12-03)

v1 위에 쌓았으나 운영에 올리지 않고 v2로 대신했다.

- v1.1.2 — 2026-12-03: Roles table fits — 권한 표 폭
- v1.1.1 — 2026-12-02: Chip on icon — 칩 붙이기

## v2.0.2 — 2026-12-06

- **범위**: 아카이브의 옛 사본 — 루트가 먼저다.

## v2.0.0 — 2026-12-04

- **범위**: 새로 짠 v2의 첫 번호. 운영에는 v2.0.2로 나갔다.

## v1.2.0 — 2026-11-27

- **범위**: v1 마지막 정식 업데이트.

## v1.0.0 — 2026-11-14

v0.9.0 뒤 dev 업데이트 v0.9.1~v0.9.15 — 화면 검토 반영, 용지 표시 정리.

- 운영 배포 2026-11-14.

## v0.9.0 — 2026-11-12

v0.8.0 뒤 작은 고침.

- 운영 배포 2026-11-14 — 따로 올리지 않고 v1.0.0 배포에 함께 들어갔다.
"""


@pytest.fixture
def log():
    return parse_changelog([ROOT, ARCHIVE])


def _entry(log, version):
    return next(entry for entry in log.entries if entry.version == version)


def test_entries_newest_first_with_the_three_heads(log) -> None:
    assert [(entry.kind, entry.version) for entry in log.entries] == [
        ("unreleased", "v2.1.1"), ("release", "v2.0.5"), ("hotfix", "v2.0.3"), ("release", "v2.0.2"), ("release", "v2.0.0"),
        ("release", "v1.2.0"), ("shelved", "v1.1.2"), ("release", "v1.0.0"), ("release", "v0.9.0"),
    ]
    assert (log.production, log.tagged, log.dev) == ("v2.0.2", "v2.0.5", "v2.1.1")


def test_status_says_where_each_entry_stands(log) -> None:
    status = {entry.version: entry.status for entry in log.entries}
    assert status == {
        "v2.1.1": "in_development", "v2.0.5": "waiting", "v2.0.3": "waiting", "v2.0.2": "production",
        "v2.0.0": "shipped_with", "v1.2.0": "not_deployed",
        "v1.1.2": "shelved", "v1.0.0": "deployed", "v0.9.0": "shipped_with",
    }
    assert _entry(log, "v0.9.0").deployed_with == "v1.0.0"
    # 기록 없는 옛 번호는 같은 MAJOR에서 그 위로 가장 가까운 운영 번호와 함께 나갔다 — MAJOR를 넘지 않는다(v1 마지막은 v2로 다시 짰다)
    assert _entry(log, "v2.0.0").deployed_with == "v2.0.2"
    assert _entry(log, "v1.2.0").deployed_with is None
    assert str(_entry(log, "v1.0.0").deployed_on) == "2026-11-14"


def test_builds_go_to_the_release_that_carries_them(log) -> None:
    assert [build.version for build in _entry(log, "v2.0.5").builds] == ["v2.0.5", "v2.0.4"]
    assert [build.version for build in _entry(log, "v2.0.2").builds] == ["v2.0.2", "v2.0.1"]
    assert [build.version for build in _entry(log, "v2.1.1").builds] == ["v2.1.1", "v2.1.0"]
    # 급한 수정은 제 줄 하나 — 그 글이 화면에 남는다
    assert [build.version for build in _entry(log, "v2.0.3").builds] == ["v2.0.3"]
    # 접은 줄의 빌드는 어느 정식 업데이트에도 들지 않는다
    assert [build.version for build in _entry(log, "v1.1.2").builds] == ["v1.1.2", "v1.1.1"]


def test_build_title_is_the_korean_tail_without_the_request_note(log) -> None:
    newest, older = _entry(log, "v2.1.1").builds
    assert (newest.title, newest.text) == ("상단 바 확성기", "Notices in the top bar")
    assert older.title == "관리 공지 탭"
    # 한국어 꼬리가 없으면 첫 문장
    assert _entry(log, "v2.0.5").builds[1].title == "Find bar keeps the whole line."


def test_only_a_patch_from_main_is_a_hotfix() -> None:
    log = parse_changelog(["## v3.1.0 — 2026-12-20\n\n- **범위**: 사용성 묶음 하나. `main`에서 바로 작업.\n\n- v3.1.0 — 2026-12-20: Usability — 사용성 묶음\n"])
    assert [(entry.kind, [build.title for build in entry.builds]) for entry in log.entries] == [("release", ["사용성 묶음"])]


def test_summarised_release_counts_builds_from_its_range(log) -> None:
    assert _entry(log, "v1.0.0").build_count == 15
    assert _entry(log, "v2.0.5").build_count == 2


def test_root_file_wins_over_the_archive(log) -> None:
    assert _entry(log, "v2.0.2").summary.startswith("v1.0.0 뒤 — 새로 짠 v2")


def test_topics_drop_the_lead_and_brackets() -> None:
    assert read_topics("v2.0.3 뒤 — 한 문단 모델(As-is · To-be 같은 파서), 표 · 그림 오브젝트(게이트), 줄 단위 매핑. 나머지는 아래.") == [
        "한 문단 모델", "표 · 그림 오브젝트", "줄 단위 매핑",
    ]
    assert read_topics("운영 v2.1.3 뒤의 v2.2.0 ~ v2.3.98 전부 — 한 문단 모델, 뜻으로 찾기") == ["한 문단 모델", "뜻으로 찾기"]
    assert read_topics("v1.4.0 뒤 dev 업데이트 v1.4.1~v1.4.19 — Assign 피드백 13가지(B1–B13). 줄마다의 기록") == ["Assign 피드백 13가지"]
    assert read_topics("v2.1.3 뒤 배정 화면 사용성 묶음 하나") == ["배정 화면 사용성 묶음 하나"]
    assert read_topics("v0.13.0 뒤 사용자 요청 — AI 작업 상태, 섹션 번호 생략") == ["AI 작업 상태", "섹션 번호 생략"]
    assert read_topics("v0.16.0 뒤 dev 업데이트 v0.16.1~v0.16.15 — 언어 축 걷어 내기 (1)~(4)(결과물 한 벌), 작은 화면 개선") == ["언어 축 걷어 내기", "작은 화면 개선"]
    assert read_topics("v2 첫 정식 업데이트 — v1을 걷어 내고 새로 짠 v2") == ["v2 첫 정식 업데이트", "v1을 걷어 내고 새로 짠 v2"]


def test_no_files_gives_an_empty_log(tmp_path: Path) -> None:
    log = read_update_log(tmp_path)
    assert (log.entries, log.production, log.tagged, log.dev) == ([], None, None, None)


@pytest.mark.usefixtures("enforce", "clean_directory", "demo_access")
def test_updates_api_needs_system_view(client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    (tmp_path / "docs" / "history").mkdir(parents=True)
    (tmp_path / "CHANGELOG.md").write_text(ROOT, encoding="utf-8")
    (tmp_path / "docs" / "history" / "CHANGELOG-archive.md").write_text(ARCHIVE, encoding="utf-8")
    monkeypatch.setattr(settings, "app_changelog_dir", str(tmp_path))

    assert client.get("/api/admin/updates", headers={"X-Dev-User": "qa.member"}).status_code == 403
    response = client.get("/api/admin/updates", headers={"X-Dev-User": "prod.member"})

    assert response.status_code == 200
    body = response.json()
    assert (body["production"], body["tagged"], body["dev"]) == ("v2.0.2", "v2.0.5", "v2.1.1")
    first = body["entries"][0]
    assert first["kind"] == "unreleased" and first["status"] == "in_development" and first["build_count"] == 2
    assert first["builds"][0] == {"version": "v2.1.1", "date": "2026-12-12", "title": "상단 바 확성기", "text": "Notices in the top bar"}
    assert _find(body, "v2.0.5")["topics"] == ["한 문단 모델", "표 · 그림 오브젝트", "줄 단위 매핑"]


def _find(body, version):
    return next(entry for entry in body["entries"] if entry["version"] == version)
