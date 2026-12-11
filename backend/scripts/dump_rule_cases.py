"""Write frontend/src/lib/rule-cases.json — inputs and backend answers for the rules the frontend copies.

A screen draws what the server computed and keeps no copy of a judgment. Where a copy is unavoidable (to preview before the
save answer arrives) it is listed here: `tests/test_rule_cases.py` fails when the file is stale and `rule-cases.test.ts` fails
when the frontend copy answers differently, so a rule change on either side breaks CI until both agree.
Copies today: identity_text.normalize_identity (frontend lib/identity-text.ts normalizeIdentity).

Run from backend/: `.venv/bin/python -m scripts.dump_rule_cases`
"""

import json
from pathlib import Path
from typing import Any

from app.sop.identity_text import normalize_identity

OUT = Path(__file__).resolve().parents[2] / "frontend" / "src" / "lib" / "rule-cases.json"

# Same-text normalization (identity_text.normalize_identity): numbers, bullets, blanks, quote and dash shapes, one closing period.
IDENTITY_SAMPLES = [
    "1.1 Record the log.", "7.1.3 Record the log.", "Record the log", "Record the log..", "record the log", "1. Record", "12.5 %", "0.1 N acid", "0.1. Record", "0. Record",
    "\u2022 기록한다.", "- 기록한다", "\u00b7 기록한다", "\u25a0 기록한다", "*주의", "-5 \u00b0C or lower", "- ", "-",
    "C-1 Check", "C-1. Check", "C-1-2 Check", "QA-12-3 Check", "TK-101 Check", "V-730 Check", "pH-7 buffer", "a) Check", "(1) Check", "(a)Check", "가) 점검한다", "a. Check",
    "\u2460 Check", "\u2460Check", "\u2460", "1.2", "6.1.", "3 times a day", "\uff11.\uff11 전각 번호",
    "Record   the\tlog", "  Record the log  ", "Record\u3000the log", "Record\u00a0the log", "Rec\u200bord the log",
    "Record\x1cthe\x85log", "\ufeffRecord the log", "\u201cReady\u201d is shown", "the operator\u2019s log",
    "2\u20138 \u00b0C", "2\u20148 \u00b0C", "2\u22128", "\u2013 기록한다", "\u2022 1.1 a) \u2460 Record the log.", ".", "", " ",
]


def build_rule_cases() -> dict[str, Any]:
    return {
        "identity_text": [{"text": text, "normalized": normalize_identity(text)} for text in IDENTITY_SAMPLES],
    }


def render_rule_cases() -> str:
    return json.dumps(build_rule_cases(), ensure_ascii=False, indent=2) + "\n"


def main() -> None:
    OUT.write_text(render_rule_cases(), encoding="utf-8")
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
