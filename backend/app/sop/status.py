"""커버 단위 상태 — 칸 문장은 묶인 표 단위의 판단을, 나머지는 자기 판단을 따른다(view·단위 목록·결과물·검토 조건 공용).
배정 화면 한 줄(짝 하나·짝 없는 단위 하나)의 상태도 여기서 정한다.
"""

from collections.abc import Collection, Iterable, Mapping
from typing import Protocol


UNTOUCHED_STATUS = "unassigned"  # 사람이 한 번도 정하지 않은 판단의 저장 상태
# 제외(제목) — 사람이 정하지 않은 Old 문서의 1수준 제목을 읽을 때 보는 상태(v1.6.50 F8-R3 · 사용자 결정 D11). 저장하는 값이 아니다
# (constants.STATUSES에 없다): 판단 행은 미배정 그대로이고, 사람이 잇거나 지우거나 보류하면 그 결정이 이긴다
EXCLUDED_STATUS = "excluded"
# 줄 상태 순서 — 앞일수록 덜 끝났다. 프런트 classify-model.ts의 STATUS_RANK와 같은 순서여야 한다.
# 제외(제목)이 맨 뒤라 줄의 단위가 모두 제외일 때만 줄이 제외다 — 짝의 다른 쪽이 남아 있으면 그 상태가 줄의 상태다
ROW_STATUS_ORDER: tuple[str, ...] = ("unassigned", "ai_suggested", "on_hold", "confirmed", EXCLUDED_STATUS)
# 정한 줄의 처분 순서 — 구성 단위의 처분이 갈리면 앞선 것 하나가 줄의 처분이다(F3). 프런트 progress-model.ts DECIDED_PARTS와 같은 순서
ROW_DISPOSITION_ORDER: tuple[str, ...] = ("assigned", "delete", "move_external")


class CoverUnit(Protocol):
    """ORM 단위와 결과물 스냅숏 단위가 함께 맞는 모양 — 규칙을 한 벌만 두려고 필요한 필드만 적는다."""

    @property
    def id(self) -> int: ...

    @property
    def group_unit_id(self) -> int | None: ...


class StatusHolder(Protocol):
    @property
    def status(self) -> str: ...


REOPENED_STATUS = "unassigned"  # 숨긴 New 문장에만 이어진 줄의 상태 — 다시 할 일이다(D10)


def is_title_excluded(is_top_heading: bool, stored_status: str) -> bool:
    """제외(제목)인가 — 1수준 제목(`title_exclusion`)이고 사람이 정하지 않았다(F8-R3). 화면 사본 classify-model isTitleExcluded."""
    return is_top_heading and stored_status == UNTOUCHED_STATUS


def get_cover_status(
    unit: CoverUnit, decisions_by_unit_id: Mapping[int, StatusHolder], reopened: Collection[int] = (),
    top_headings: Collection[int] = (),
) -> str:
    """옛 문서 단위의 상태. 판단 행이 없으면 KeyError — 옛 문서 단위는 만들 때 판단 행이 함께 생기므로 버그다.

    reopened는 숨긴 New 문장에만 이어져 다시 할 일이 된 판단 단위(`hidden_sections.load_reopened_unit_ids`) — 저장된 판단은 그대로 두고
    읽을 때만 미배정으로 본다(D10). SQL 사본은 `hidden_sections.reopen_status`가 같은 규칙을 얹는다.
    top_headings는 Old 문서의 1수준 제목 단위(`title_exclusion.load_top_heading_ids`) — 사람이 정하지 않은 것은 제외(제목)으로 읽는다(D11,
    SQL 사본 `title_exclusion.exclude_status`). 다시 할 일이 된 줄은 사람이 이은 줄이라 제외가 아니다.
    """
    decision_unit_id = unit.group_unit_id if unit.group_unit_id is not None else unit.id
    if decision_unit_id in reopened:
        return REOPENED_STATUS
    status = decisions_by_unit_id[decision_unit_id].status
    return EXCLUDED_STATUS if is_title_excluded(unit.id in top_headings, status) else status


def split_excluded(status: str) -> tuple[str, bool]:
    """(응답의 status, title_excluded) — 단위 응답의 status는 저장하는 네 값 그대로 두고 제외(제목)은 따로 싣는다.

    화면의 "미배정이면 …" 판정(고르기 · 잇기 · 지우기)이 그대로 돌아야 하고, 낡은 화면이 모르는 상태 값을 받지 않게.
    """
    return (UNTOUCHED_STATUS, True) if status == EXCLUDED_STATUS else (status, False)


def pick_row_status(statuses: Iterable[str]) -> str:
    """줄의 상태 — 구성 단위 중 가장 덜 끝난 것. 빈 입력은 confirmed(프런트 pickRowStatus와 같다)."""
    return min(statuses, key=ROW_STATUS_ORDER.index, default="confirmed")
