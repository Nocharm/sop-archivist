"""What an API request records — the feature table, the excluded routes and the one should_record verdict (docs/architecture/backend.md §11)."""

from dataclasses import dataclass
from typing import Literal, NamedTuple

from app.settings import settings


class Feature(NamedTuple):
    key: str
    # 묻기만 하는 POST(추천 · 찾기)는 False — 쓰기 기록이 그런 요청으로 덮이지 않게
    is_write: bool


GROUPS = ("problems", "write", "read")

_B = "/api/bundles/{bundle_id}"
_D = "/api/documents/{document_id}"


def _write(key: str, *routes: tuple[str, str]) -> dict[tuple[str, str], Feature]:
    return {route: Feature(key, True) for route in routes}


def _read(key: str, *routes: tuple[str, str]) -> dict[tuple[str, str], Feature]:
    return {route: Feature(key, False) for route in routes}


# (method, 라우트 꼴) → 기능. 여기 없는 GET은 기능 없음(화면 "기타"). GET이 아닌 라우트는 모두 여기나 EXCLUDED_ROUTES에
# 있어야 한다 — tests/test_invariants.py test_every_write_route_has_a_feature
FEATURES: dict[tuple[str, str], Feature] = {
    **_write(
        "access.role",
        ("POST", "/api/access/roles"),
        ("PUT", "/api/access/roles/{role_id}"),
        ("DELETE", "/api/access/roles/{role_id}"),
    ),
    **_write(
        "access.grant",
        ("POST", "/api/access/grants"),
        ("POST", "/api/access/grants/batch"),
        ("DELETE", "/api/access/grants/{grant_id}"),
    ),
    **_write("access.grant_ai", ("POST", "/api/access/grants/ai-read")),
    **_write("admin.hr_sync", ("POST", "/api/admin/hr-sync")),
    **_write("admin.ai_ping", ("POST", "/api/admin/ai/ping"), ("POST", "/api/admin/ai/embed-ping")),
    **_write("admin.ai_models", ("PUT", "/api/admin/ai/models/{selector:path}"), ("PUT", "/api/admin/ai/features/{feature}"),
             ("POST", "/api/admin/ai/model-check")),
    **_write("ai.retry", ("POST", "/api/ai/jobs/{request_id}/retry")),
    **_read("pick.translate", ("POST", "/api/bundles/{bundle_id}/pick-lists/translate")),  # 쓴 글은 남기지 않는다 — 경로만
    **_read("manual.ask", ("POST", "/api/manual/ask")),  # 질문 글은 남기지 않는다 — 경로만(사용자 결정 2026-12-14)
    **_write(
        "admin.reference",
        ("POST", "/api/admin/pick-lists"),
        ("PATCH", "/api/admin/pick-lists/{pick_id}"),
        ("POST", "/api/admin/axis-values"),
        ("PATCH", "/api/admin/axis-values/{value_id}"),
        ("DELETE", "/api/admin/axis-values/{value_id}"),
        ("POST", "/api/admin/templates"),
        ("DELETE", "/api/admin/templates/{template_id}"),
        ("POST", "/api/admin/icons"),
        ("PATCH", "/api/admin/icons/{md5}"),
        ("DELETE", "/api/admin/icons/{md5}"),
        ("POST", "/api/admin/icons/{md5}/dismiss"),
        ("POST", "/api/admin/icons/{md5}/restore"),
    ),
    **_write("admin.usage_recording", ("PUT", "/api/admin/usage/recording")),
    **_write("admin.backup", ("POST", "/api/admin/backups/run")),
    **_write("bundle.create", ("POST", "/api/bundles")),
    **_write("bundle.edit", ("PATCH", _B)),
    **_write("bundle.delete", ("DELETE", _B)),
    **_write("bundle.members", ("POST", f"{_B}/members"), ("DELETE", f"{_B}/members/{{member_login_id}}")),
    **_write("document.upload", ("POST", f"{_B}/documents")),
    **_write("document.edit", ("PATCH", _D), ("POST", f"{_D}/side-answer")),
    **_write("document.reread", ("POST", f"{_D}/reread")),
    **_write("document.replace", ("POST", f"{_D}/replace"), ("POST", f"{_D}/revert")),
    **_read("document.replace_check", ("POST", f"{_D}/replace-preview"), ("POST", f"{_B}/documents/same-number")),
    **_write("document.delete", ("DELETE", _D)),
    **_write("paragraph.edit", ("POST", f"{_B}/paragraph-edits"), ("POST", f"{_B}/paragraph-edits/undo")),
    **_write("object.send", ("POST", f"{_B}/object-sends"), ("POST", f"{_B}/object-sends/undo")),
    **_write("mapping.save", ("POST", f"{_B}/mappings/save")),
    **_write("mapping.reset", ("POST", f"{_B}/reset"), ("POST", f"{_B}/reset/undo")),
    **_write("mapping.undo", ("POST", f"{_B}/mappings/undo")),
    **_write("batch.send", ("POST", f"{_B}/exact-matches/send")),
    **_write("justification.replace", ("POST", f"{_B}/justifications/replace")),
    **_write("step.level", ("POST", f"{_B}/mappings/step-levels")),
    **_write("unchanged.fill", ("POST", f"{_B}/mappings/fill-unchanged")),
    **_write("icon.name", ("PUT", f"{_B}/icons/{{md5}}")),
    **_write("ai.change_summary", ("POST", f"{_B}/mappings/{{mapping_id}}/change-summary/suggest")),
    **_read("suggest", ("POST", f"{_B}/recommendations"), ("POST", f"{_B}/object-gate")),
    **_read("meaning.find", ("POST", f"{_B}/meaning-search"), ("GET", f"{_B}/meaning")),
    **_read("assign.view", ("GET", f"{_B}/paragraphs"), ("GET", f"{_B}/mappings")),
    **_read(
        "mapping.compare",
        ("GET", f"{_B}/mappings/{{mapping_id}}/compare"),
        ("GET", f"{_B}/mappings/{{mapping_id}}/change-summary"),
    ),
    **_read(
        "original.view",
        ("GET", f"{_D}/file"),
        ("GET", f"{_D}/drawings"),
        ("GET", f"{_D}/drawings/{{key}}.png"),
    ),
    **_write("export.layout", ("PUT", f"{_B}/export/layout")),
    **_read("export.preview", ("GET", f"{_B}/export/preview")),
    # 덤프(대외비)를 누가 받았는지 사용 현황에 이름으로 남긴다
    **_read("admin.backup_download", ("GET", "/api/admin/backups/{name}")),
    **_read("export.download", ("GET", f"{_B}/export.xlsx")),
    **_read("export.paragraph_excel", ("GET", f"{_B}/paragraph-excel")),
    **_write(
        "notice.manage",
        ("POST", "/api/admin/notices"),
        ("PATCH", "/api/admin/notices/{notice_id}"),
        ("DELETE", "/api/admin/notices/{notice_id}"),
    ),
    **_write("notice.read", ("POST", "/api/notices/{notice_id}/read")),
}

# 스위치와 상관없이 늘 남기는 기능 — 덤프(대외비) 받기는 누가 받았는지 남긴다고 약속했다(docs/deploy/backup.md §2.5).
# 기록 설정 화면에 스위치로 나오지 않고(routers/usage), 저장에서 끌 수 없다(recording._check_keys)
ALWAYS_RECORDED: frozenset[str] = frozenset({"admin.backup_download"})

# 남기지 않는 라우트 — 헬스 체크와 화면을 열 때마다(또는 몇 초마다) 불려 기록을 덮는 것
EXCLUDED_ROUTES: frozenset[tuple[str, str]] = frozenset(
    {
        ("GET", "/api/health"),
        ("GET", "/api/ai/jobs/recent"),
        ("GET", "/api/me"),
        ("GET", "/api/auth/mode"),
        # 글을 쓰는 동안 멈출 때마다 부른다(영문 문구 추천)
        ("POST", "/api/pick-lists/suggest"),
        # 앱을 열 때(와 탭이 다시 보일 때) 상단 바 확성기가 부른다
        ("GET", "/api/notices"),
    }
)


@dataclass(frozen=True)
class RecordingSetting:
    """꺼진 갈래 · 기능 — 빈 집합이 기본(전부 켜짐)."""

    disabled_groups: frozenset[str] = frozenset()
    disabled_features: frozenset[str] = frozenset()


def find_feature(method: str, route: str) -> Feature | None:
    return FEATURES.get((method, route))


def read_group(method: str, route: str) -> Literal["write", "read"]:
    """쓰기 · 읽기 갈래 — 표에 있으면 그 표시, 없으면 GET만 읽기(맞는 라우트가 없는 DELETE 등은 쓰기로 본다)."""
    feature = find_feature(method, route)
    if feature is not None:
        return "write" if feature.is_write else "read"
    return "read" if method in ("GET", "HEAD") else "write"


ERROR_STATUS = 500  # 이 상태 이상이 오류 — 요약 KPI · 오류 목록 · 하루 접기 · CSV가 같은 값을 쓴다


def is_problem(status: int, duration_ms: int) -> bool:
    return status >= ERROR_STATUS or duration_ms >= settings.activity_slow_ms


def is_switchable(key: str) -> bool:
    """기록 설정에서 끌 수 있는 기능인가 — ALWAYS_RECORDED가 아니면."""
    return key not in ALWAYS_RECORDED


def is_feature_off(feature: Feature, setting: RecordingSetting) -> bool:
    """그 기능의 요청을 스위치가 막는가 — 갈래나 기능이 꺼졌다(늘 남기는 기능은 아니다). should_record · 사용 현황의 "꺼짐"이 같이 부른다."""
    if not is_switchable(feature.key):
        return False
    return ("write" if feature.is_write else "read") in setting.disabled_groups or feature.key in setting.disabled_features


def should_record(method: str, route: str, status: int, duration_ms: int, setting: RecordingSetting) -> bool:
    """이 요청을 한 줄 남길지 — 오류 · 느림 갈래가 켜져 있으면 다른 스위치가 꺼져도 남는다(docs/architecture/backend.md 11절). 늘 남기는 기능은 스위치를 보지 않는다."""
    if (method, route) in EXCLUDED_ROUTES:
        return False
    if "problems" not in setting.disabled_groups and is_problem(status, duration_ms):
        return True
    feature = find_feature(method, route)
    if feature is None:
        return read_group(method, route) not in setting.disabled_groups
    return not is_feature_off(feature, setting)


def list_write_feature_keys() -> list[str]:
    return sorted({feature.key for feature in FEATURES.values() if feature.is_write})
