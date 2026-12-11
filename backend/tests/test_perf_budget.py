"""규모 시험의 재기 규칙 — 모두 start_clock으로 시작한다(다른 시험의 쓰레기 수집이 재는 값에 끼지 않게)."""

import re
from pathlib import Path


def test_scale_tests_start_timing_with_start_clock() -> None:
    files = sorted(Path(__file__).parent.glob("test_*_scale.py"))
    assert files
    direct = [path.name for path in files if re.search(r"=\s*time\.perf_counter\(\)\s*(#.*)?$", path.read_text(encoding="utf-8"), re.MULTILINE)]
    assert not direct, f"start timing with tests.perf_budget.start_clock() instead of time.perf_counter(): {direct}"
