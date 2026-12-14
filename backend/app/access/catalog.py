"""권한 카탈로그 — 권한 키는 코드가 정의한다. frontend lib/access.ts PERMISSIONS·i18n permission.<key>와 같은 순서·값."""

# 관리용 6개(백업 관리 — 목록 · 받기 · 지금 백업, 공지 관리 — 쓰기 · 고치기 · 지우기) + 제품용 4개(묶음 만들기 · 전체 묶음 관리 · 전체 묶음 읽기만 ·
# 참조 자료 관리 — 템플릿, 아이콘 사전, 공장·기기 목록, 사유 목록, 정답표 씨앗).
# 묶음 안의 owner · editor 역할은 권한 표가 아니라 묶음 구성원 표가 정한다. 키를 빼면 이미 저장된 역할·부여의 그 키는
# 판정에서 버려진다(행은 남는다). 키를 더하면 frontend 두 곳도 같은 커밋에서 갱신한다.
PERMISSIONS: tuple[str, ...] = (
    "permission.manage", "directory.sync", "ai.admin", "system.view", "backup.manage", "notice.manage",
    "bundle.create", "bundle.admin", "bundle.view", "reference.manage",
)


def is_known_permission(key: str) -> bool:
    return key in PERMISSIONS
