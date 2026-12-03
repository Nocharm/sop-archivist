"""작업 종류 → 핸들러 표 — 실행기가 kind로 찾는다. 새 종류는 `JobHandler`를 여기에 등록한다(지금은 등록된 종류가 없다)."""

from typing import Any

from app.sop.ai.runner import JobHandler

HANDLERS: dict[str, JobHandler[Any]] = {}
