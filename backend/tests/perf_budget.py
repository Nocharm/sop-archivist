"""규모 시험(`slow`)의 벽시계 예산 — 로컬은 제품 예산 그대로, 배포 CI만 PERF_BUDGET_SCALE로 넓힌다."""

import os

# 배수 — 배포 CI 러너는 운영 스택 · bpm과 같은 서버에서 다른 작업과 CPU를 나눠 써 같은 코드가 로컬(맥)보다 느리다(2026-12-07 넷이 예산을
# 넘음). .gitlab-ci.yml이 slow 시험을 직렬로 돌리며 2를 준다. 로컬은 1 — 예산을 넘으면 코드가 느려진 것이다
PERF_BUDGET_SCALE = float(os.environ.get("PERF_BUDGET_SCALE") or "1")


def scale_budget(seconds: float) -> float:
    """예산(초) × PERF_BUDGET_SCALE."""
    return seconds * PERF_BUDGET_SCALE
