"""작업 종류 → 핸들러 표 — 실행기가 kind로 찾는다. 새 종류는 `JobHandler`를 여기에, 종류 이름은 constants.AI_JOB_KINDS(DB CHECK)와
화면 이름(i18n `ai.kind.<kind>`)에 함께 더한다."""

from typing import Any

from app.sop.ai.change_summary_job import ChangeSummaryHandler
from app.sop.ai.runner import JobHandler
from app.sop.ai.section_rank_job import SectionRankHandler
from app.sop.constants import AI_KIND_CHANGE_SUMMARY, AI_KIND_SECTION_RANK

HANDLERS: dict[str, JobHandler[Any]] = {
    AI_KIND_SECTION_RANK: SectionRankHandler(), AI_KIND_CHANGE_SUMMARY: ChangeSummaryHandler(),
}
