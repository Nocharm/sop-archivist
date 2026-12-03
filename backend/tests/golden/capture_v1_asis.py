"""v1 As-is 줄 골든 뜨기 — 태그 v1-final의 backend 코드로 asis_cases.CASES를 추출 · 쪼개 asis_v1.json을 쓴다(N3-T7).

v1 코드는 이 저장소에 없으니(N01이 걷었다) 태그를 풀어 그 자리에서 돌린다. 한 번 떠 두면 다시 돌릴 일은 사례를 더할 때뿐이다:

    git archive v1-final backend | tar -x -C <임시>/v1
    cd backend && <venv>/bin/python -I tests/golden/capture_v1_asis.py --v1-backend <임시>/v1/backend \\
        --out tests/golden/asis_v1.json

v1 업로드(create_initial_units)와 같은 인자로 `units._build_unit_rows`를 부른다: 규칙 2 · docx(줄바꿈에서도 나눔) · As-is(제목 다듬기) ·
Reference 절 확정 · 띠 표 레이아웃 켬과 band_levels. 블록 id 자리에는 seq, 표 id 자리에는 표 순번을 넣는다(v2 asis_lines와 같다).
"""

import argparse
import importlib.util
import json
import os
import pathlib
import sys
import tempfile

GOLDEN_FIELDS = ("kind", "lang", "text", "spans", "number_read", "number_source", "number_len", "noise_kind")
MIB = 1024 * 1024


def _load_cases(v1_backend: str) -> dict:
    sys.path.insert(0, v1_backend)  # 사례 파일의 `tests.docx_factory`와 `app.*`가 v1 것을 가리킨다
    path = pathlib.Path(__file__).resolve().parent / "asis_cases.py"
    spec = importlib.util.spec_from_file_location("asis_cases", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.CASES


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--v1-backend", required=True, help="v1-final 태그를 푼 backend 폴더")
    parser.add_argument("--out", required=True, help="쓸 JSON 경로")
    args = parser.parse_args()
    # v1 app.settings가 읽는 값 — DB는 쓰지 않지만 import가 엔진을 만든다
    os.environ.setdefault("DATABASE_URL", f"sqlite+aiosqlite:///{tempfile.gettempdir()}/capture_v1_asis.db")
    os.environ.setdefault("AUTH_MODE", "dev")
    cases = _load_cases(args.v1_backend)

    from app.sop.doc_meta import detect_language_layout
    from app.sop.extract.docx_reader import read_docx
    from app.sop.extract.types import ExtractLimits
    from app.sop.segment import RULE_PARAGRAPH, is_band_table, is_certain_band, read_band_level
    from app.sop.units import _build_unit_rows

    limits = ExtractLimits(
        max_unzipped_bytes=200 * MIB, max_zip_entries=2000, max_compression_ratio=200, max_pdf_pages=500,
        max_chars=2_000_000,
    )
    golden: dict[str, object] = {}
    for key, build in cases.items():
        result = read_docx(build(), limits)
        layout = detect_language_layout(
            result.blocks, has_language_halves=result.has_language_halves, rule=RULE_PARAGRAPH, split_lines=True
        )
        bands = {table.index for table in result.tables if is_certain_band(table.signals, table.parent_index, table.part)}
        block_rows = [
            (
                block.seq, block.seq, block.kind, block.part, block.text, block.heading_level, list(block.flags),
                block.table_index, block.row_index, dict(block.signals) or None,
            )
            for block in result.blocks
        ]
        table_rows = [(table.index, table.index in bands, is_band_table(table.signals)) for table in result.tables]
        band_levels = {table.index: read_band_level(table.signals) for table in result.tables}
        _, rows = _build_unit_rows(0, block_rows, table_rows, layout, True, True, True, RULE_PARAGRAPH, band_levels)
        golden[key] = {"layout": layout, "rows": [{name: row[name] for name in GOLDEN_FIELDS} for row in rows]}
    pathlib.Path(args.out).write_text(json.dumps(golden, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"cases={len(golden)} rows={sum(len(case['rows']) for case in golden.values())}")  # noqa: T201 -- 뜬 사례 수를 알리는 도구 출력


if __name__ == "__main__":
    main()
