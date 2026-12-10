"""최악 합성 묶음(G17 — As-is 약 8,000줄 · 문단 1,310개, To-be 40문서 · 섹션 1,500개)에서 결과 Excel — 미리보기 응답과
.xlsx 만들기를 잰다(인계에 기준 숫자는 없다 — 보고에 적을 숫자만 찍는다). 미리보기는 시트마다 500행까지다.

한 문단(1,500줄)에 300구간이 간 경우는 순수 행 짓기로 시간 · 글 크기 상한을 본다 — 행마다 섹션 전부를 더함으로 싣던 때(검토 지적: 1.6초 ·
980만 자)로 돌아가지 않게."""

import time
from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from openpyxl import load_workbook

from app.sop import ingest
from app.sop.sheet_model import build_preview_sheet
from app.sop.export_rows import (
    BundleSnapshot,
    SnapDocument,
    SnapLine,
    SnapMapping,
    SnapParagraph,
    SnapTargetLine,
    build_restructuring_rows,
    build_restructuring_sheet,
)
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.sheet_model import MAX_PREVIEW_ROWS
from app.sop.unchanged_rules import make_compare_line
from scripts.synthetic_worst import build_worst_documents
from tests.sop_helpers import OWNER, create_bundle, get_bundle
from tests.perf_budget import scale_budget

pytestmark = [pytest.mark.slow, pytest.mark.usefixtures("clean_bundles")]

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
MIN_PARAGRAPHS = 1_300
CHUNKS = 9  # As-is 문단을 나눠 보낼 To-be 문단 수(한 저장의 op 상한 10 — 하나는 줄 갈라짐에 쓴다)
SECTION_LINES, RUNS, RUN_LINES = 1_500, 300, 5  # 한 문단의 줄 수 · 그 문단으로 간 구간(As-is 문단) 수 · 구간마다 줄 수
MAX_ROWS_SECONDS = scale_budget(1.5)  # 300행 짓기 상한(초) — 고친 뒤 직렬 약 0.5초(-n auto 부하에서 두 배쯤), 고치기 전 직렬 3.0초
MAX_ROW_CHARS = 2_000  # 한 행 Change summary 글 상한 — 제 줄 다섯과 그 사이 줄만(고치기 전 한 행에 섹션 전부 약 3만 자)
MAX_PREVIEW_BYTES = 1_000_000  # 미리보기 Restructuring JSON 상한(바이트) — 고치기 전 980만 자
NOUNS = ("chamber", "nozzle", "pan", "door", "filter", "valve", "sensor", "tray", "lid", "hose", "pump")


@pytest.fixture
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


@pytest.mark.usefixtures("inline_extract")
def test_export_of_the_worst_bundle(client: TestClient) -> None:
    bundle_id = create_bundle(client, default_justification="Synthetic worst case.")["id"]
    for demo in build_worst_documents():
        response = client.post(
            f"/api/bundles/{bundle_id}/documents", data={"side": demo.side},
            files={"file": (demo.file_name, demo.build(), DOCX_TYPE)}, headers=OWNER,
        )
        assert response.status_code == 201 and response.json()["document"]["status"] == "ready", response.text
    asis = client.get(f"/api/bundles/{bundle_id}/paragraphs", params={"side": "asis"}, headers=OWNER).json()["documents"]
    tobe = client.get(f"/api/bundles/{bundle_id}/paragraphs", params={"side": "tobe"}, headers=OWNER).json()["documents"]
    paragraphs = [paragraph for document in asis for paragraph in document["paragraphs"] if not paragraph["hidden"]]
    sections = [paragraph["id"] for document in tobe for paragraph in document["paragraphs"] if not paragraph["hidden"]]
    assert len(paragraphs) >= MIN_PARAGRAPHS
    # 문단을 To-be 문단 아홉으로 나눠 보내고(첫 덩이는 1:다), 문서마다 줄 하나는 Deleted로 갈라 둔다
    size = len(paragraphs) // CHUNKS + 1
    ops = [
        {
            "op": "set", "sources": [{"kind": "paragraph", "id": paragraph["id"]} for paragraph in paragraphs[start:start + size]],
            "targets": [{"kind": "paragraph", "id": paragraph_id} for paragraph_id in sections[index * 7:index * 7 + (2 if index == 0 else 1)]],
        }
        for index, start in enumerate(range(0, len(paragraphs), size))
    ]
    lines = []
    for document in asis:
        visible = {paragraph["id"]: 0 for paragraph in document["paragraphs"] if not paragraph["hidden"]}
        first: dict[int, int] = {}
        for line in document["lines"]:
            if not line["hidden"] and line["kind"] in ("heading", "sentence", "cell") and line["paragraph_id"] in visible:
                visible[line["paragraph_id"]] += 1
                first.setdefault(line["paragraph_id"], line["id"])
        lines.append({"kind": "line", "id": first[next(key for key, count in visible.items() if count >= 2)]})
    ops.append({"op": "set", "sources": lines, "targets": [{"kind": "deleted"}]})
    saved = client.post(
        f"/api/bundles/{bundle_id}/mappings/save", headers=OWNER,
        json={"revision": get_bundle(client, bundle_id)["revision"], "ops": ops},
    )
    assert saved.status_code == 200, saved.text
    client.get(f"/api/bundles/{bundle_id}/export/preview", headers=OWNER)  # 첫 질의의 준비(문장 캐시)를 재지 않는다

    started = time.perf_counter()
    preview = client.get(f"/api/bundles/{bundle_id}/export/preview", headers=OWNER)
    preview_seconds = time.perf_counter() - started
    started = time.perf_counter()
    download = client.get(f"/api/bundles/{bundle_id}/export.xlsx", headers=OWNER)
    file_seconds = time.perf_counter() - started

    assert preview.status_code == 200 and download.status_code == 200
    sheets = {sheet["name"]: sheet for sheet in preview.json()["sheets"]}
    restructuring = sheets["Restructuring"]
    book = load_workbook(BytesIO(download.content), read_only=True)
    print(  # noqa: T201 — 보고에 적을 숫자
        f"export worst: paragraphs={len(paragraphs)} rows={restructuring['total']} preview={preview_seconds:.3f}s "
        f"preview_bytes={len(preview.content)} xlsx={file_seconds:.3f}s xlsx_bytes={len(download.content)}"
    )
    assert len(restructuring["rows"]) == MAX_PREVIEW_ROWS < restructuring["total"]
    assert restructuring["total"] >= len(paragraphs) and book["Restructuring"].max_row == restructuring["total"] + 1


def _section_line(index: int) -> str:
    return f"Step {index}: wipe the {NOUNS[index % len(NOUNS)]} unit {index} with a dry cloth and log reading {index * 7}."


def test_many_runs_into_one_large_paragraph_stay_small_and_fast() -> None:
    # 한 To-be 문단(제목 줄 + 1,500줄)에 As-is 문단 300개(줄 다섯)가 바뀜으로 간다 — 넷에 하나는 줄 하나만, 다섯째마다 줄 전부를 고쳐 닻이 없다
    target = SnapParagraph(id=900, label="Chapter 9", label_kind="chapter", level=1, title="Cleaning and logging")
    tobe = SnapDocument(
        id=20, side="tobe", status="ready", kind="WI", doc_no="WI-QA-0900", version="1", title="Big", file_name="SYNTHETIC_big.docx",
        paragraphs=(target,),
    )
    section = (
        make_compare_line(None, "en", "Cleaning and logging", paragraph_id=900),
        *(make_compare_line(10_000 + index, "en", _section_line(index), paragraph_id=900) for index in range(SECTION_LINES)),
    )
    paragraphs = []
    for run in range(RUNS):
        texts = [_section_line(run * RUN_LINES + offset) for offset in range(RUN_LINES)]
        edited = range(RUN_LINES) if run % 5 == 4 else (2,)
        texts = [text.replace("wipe", "clean") if offset in edited else text for offset, text in enumerate(texts)]
        lines = tuple(
            SnapLine(id=run * 100 + offset + 1, kind="sentence", lang="en", text=text, number_hidden_len=0, hidden=False)
            for offset, text in enumerate(texts)
        )
        paragraphs.append(SnapParagraph(id=100_000 + run, label=f"{run + 1}.1", label_kind="clause", level=2, title="", lines=lines))
    asis = SnapDocument(
        id=10, side="asis", status="ready", kind="SOP", doc_no="SOP-QA-0900", version="1", title="", file_name="SYNTHETIC_asis.docx",
        paragraphs=tuple(paragraphs),
    )
    shot = BundleSnapshot(
        bundle_id=1, code="BND-0001", title="SYNTHETIC big section", output_lang="en", default_justification="", documents=(asis, tobe),
        target_lines={900: section},
        mappings=tuple(
            SnapMapping(run + 1, "paragraph", paragraph.id, "paragraph", 900, 0, unchanged_state="changed")
            for run, paragraph in enumerate(paragraphs)
        ),
    )

    started = time.perf_counter()
    rows = build_restructuring_rows(shot)
    seconds = time.perf_counter() - started
    sizes = [len(row.cells[7].text) for row in rows]
    preview_bytes = len(build_preview_sheet(build_restructuring_sheet(rows), MAX_PREVIEW_ROWS, None).model_dump_json())
    print(  # noqa: T201 — 보고에 적을 숫자
        f"one paragraph: rows={len(rows)} seconds={seconds:.3f} summary_chars={sum(sizes)} max_row_chars={max(sizes)} preview_bytes={preview_bytes}"
    )

    assert len(rows) == RUNS and all(sizes)
    assert seconds < MAX_ROWS_SECONDS and max(sizes) < MAX_ROW_CHARS and preview_bytes < MAX_PREVIEW_BYTES
    assert "Cleaning and logging" not in rows[0].cells[7].text  # 문단 제목 줄 · 다른 문단의 줄은 싣지 않는다
    assert [piece.kind for piece in rows[0].cells[7].segments or ()] == ["same", "del", "add", "same"]


def test_many_line_targets_into_one_large_paragraph_stay_fast() -> None:
    # 검토 초점 5(줄 단위 매핑 설계) — As-is 문단 300개가 큰 To-be 문단 하나의 줄로(문단마다 줄 둘) 바뀜으로 간다. Step No.는 문단마다 한 번
    # 세고 줄 표지만 붙이며, Change summary는 고른 줄만 견준다 — 시간 · 글 크기가 문단 대상 시험과 같은 상한 안이다
    target = SnapParagraph(id=900, label="Chapter 9", label_kind="chapter", level=1, title="Cleaning and logging")
    tobe = SnapDocument(
        id=20, side="tobe", status="ready", kind="WI", doc_no="WI-QA-0900", version="1", title="Big", file_name="SYNTHETIC_big.docx",
        paragraphs=(target,),
    )
    section = tuple(make_compare_line(10_000 + index, "en", _section_line(index), paragraph_id=900) for index in range(SECTION_LINES))
    places = {10_000 + index: SnapTargetLine(paragraph_id=900, marker=f"{index + 1})", order=index) for index in range(SECTION_LINES)}
    paragraphs, mappings = [], []
    for run in range(RUNS):
        texts = [_section_line(run * RUN_LINES + offset).replace("wipe", "clean") for offset in range(2)]
        lines = tuple(
            SnapLine(id=run * 100 + offset + 1, kind="sentence", lang="en", text=text, number_hidden_len=0, hidden=False)
            for offset, text in enumerate(texts)
        )
        paragraph = SnapParagraph(id=100_000 + run, label=f"{run + 1}.1", label_kind="clause", level=2, title="", lines=lines)
        paragraphs.append(paragraph)
        for offset in range(2):
            mappings.append(SnapMapping(
                len(mappings) + 1, "paragraph", paragraph.id, "line", None, offset, unchanged_state="changed",
                target_line_id=10_000 + run * RUN_LINES + offset,
            ))
    asis = SnapDocument(
        id=10, side="asis", status="ready", kind="SOP", doc_no="SOP-QA-0900", version="1", title="", file_name="SYNTHETIC_asis.docx",
        paragraphs=tuple(paragraphs),
    )
    shot = BundleSnapshot(
        bundle_id=1, code="BND-0001", title="SYNTHETIC big section", output_lang="en", default_justification="", documents=(asis, tobe),
        target_lines={900: section}, mappings=tuple(mappings), tobe_line_places=places,
    )

    started = time.perf_counter()
    rows = build_restructuring_rows(shot)
    seconds = time.perf_counter() - started
    sizes = [len(row.cells[7].text) for row in rows]
    print(f"line targets: rows={len(rows)} seconds={seconds:.3f} max_row_chars={max(sizes)}")  # noqa: T201 — 보고에 적을 숫자

    assert len(rows) == RUNS and seconds < MAX_ROWS_SECONDS and max(sizes) < MAX_ROW_CHARS
    assert rows[1].cells[6].text == "6), 7) (Chapter 9)"  # 둘째 문단은 줄 6 · 7로
