"""문단 API — 한 쪽의 문단 · 줄 전부(GET /bundles/{id}/paragraphs, 두 쪽 같은 꼴), 줄의 문장마다 나누기 자리(두 쪽), 구성원만."""

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from tests.access_helpers import add_grant
from tests.docx_factory import build_docx, make_grid_table, make_row, p
from tests.golden.asis_cases import MEDIA, STEP_NUMBERING, STYLES, h
from tests.paragraph_edit_helpers import Desk
from tests.paragraph_edit_cases import CASES as EDIT_CASES
from tests.golden.asis_cases import CASES
from scripts.synthetic_asis import build_interleaved_sop, build_kept_title_sop, build_order_jump_sop
from tests.sop_helpers import ADMIN, OUTSIDER, OWNER, create_bundle

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
SENTENCES = "7.2.1 Clean the synthetic nozzle. Dry the synthetic nozzle. Record the synthetic lot."
CELL = "Wipe the synthetic tray. Rinse the synthetic tray. Dry the synthetic tray."


@pytest.fixture(autouse=True)
def permissions(clean_bundles: None, clean_directory: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    add_grant("user", "qa.member", permission="bundle.create")


@pytest.fixture(autouse=True)
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


def _upload(client: TestClient, bundle_id: int, data: bytes, name: str, side: str) -> dict:
    response = client.post(
        f"/api/bundles/{bundle_id}/documents", data={"side": side}, files={"file": (name, data, DOCX_TYPE)}, headers=OWNER,
    )
    assert response.status_code == 201, response.text
    return response.json()["document"]


def _read(client: TestClient, bundle_id: int, side: str, headers: dict[str, str] = OWNER) -> Any:  # noqa: ANN401 -- httpx 응답 또는 JSON
    return client.get(f"/api/bundles/{bundle_id}/paragraphs", params={"side": side}, headers=headers)


def _drop_ids(document: dict) -> dict:
    """id · 쪽을 뺀 문서 꼴 — 같은 docx를 두 쪽에 올리면 이 값이 같아야 한다(줄은 문단 차례 번호로)."""
    position = {paragraph["id"]: index for index, paragraph in enumerate(document["paragraphs"])}
    heads = {paragraph["head_line_id"] for paragraph in document["paragraphs"]}
    return {
        "paragraphs": [
            {key: value for key, value in paragraph.items() if key not in ("id", "head_line_id")}
            for paragraph in document["paragraphs"]
        ],
        "lines": [
            {**{key: value for key, value in line.items() if key not in ("id", "paragraph_id")},
             "paragraph": position[line["paragraph_id"]], "head": line["id"] in heads}
            for line in document["lines"]
        ],
    }


def test_paragraphs_api_same_shape_both_sides(client: TestClient) -> None:
    # 한 문단 모델: 같은 docx는 어느 쪽에 올려도 같은 문단 · 줄 · 숨김 · 대표 줄이다(화면이 두 쪽에 같은 부품을 쓴다)
    bundle_id = create_bundle(client)["id"]
    data = CASES["S_AC1"]()
    asis = _upload(client, bundle_id, data, "SYNTHETIC_SOP-QA-0101 AC1.docx", "asis")
    tobe = _upload(client, bundle_id, data, "SYNTHETIC_SOP-QA-0101 AC1.docx", "tobe")

    left, right = _read(client, bundle_id, "asis"), _read(client, bundle_id, "tobe")

    assert left.status_code == right.status_code == 200, (left.text, right.text)
    left_doc, right_doc = left.json()["documents"], right.json()["documents"]
    assert [(doc["id"], doc["side"]) for doc in left_doc] == [(asis["id"], "asis")]
    assert [(doc["id"], doc["side"]) for doc in right_doc] == [(tobe["id"], "tobe")]
    assert left.json()["revision"] == right.json()["revision"]
    assert _drop_ids(left_doc[0]) == _drop_ids(right_doc[0])
    paragraphs = left_doc[0]["paragraphs"]
    assert [(p["label"], p["label_kind"], p["level"]) for p in paragraphs] == [
        ("", "none", 1), ("7.4", "clause", 2), ("7.4.1", "clause", 3), ("7.4.1.1", "clause", 4), ("7.4.2", "clause", 3),
        ("7.5", "clause", 2),
    ]
    # 대표 줄은 문단의 보이는 첫 줄이고, 제목은 그 글에서 번호를 뺀 것 — 메뉴 판정 칸은 서버(paragraph_edit)가 대표 줄로 셈한 값
    lines = {line["id"]: line for line in left_doc[0]["lines"]}
    assert all(lines[p["head_line_id"]]["is_head"] and lines[p["head_line_id"]]["paragraph_id"] == p["id"] for p in paragraphs)
    assert [p["title"] for p in paragraphs[1:3]] == ["합성 세척 준비", "합성 노즐을 점검한다."]
    assert [(p["can_start"], p["can_attach_up"], p["can_send_down"]) for p in (paragraphs[0], paragraphs[-1])] == [
        (False, False, True), (False, True, False),
    ]
    assert paragraphs[4]["counts"] == {"lines": 2, "hidden_lines": 1}


def test_paragraphs_open_to_members_only_and_take_one_side(client: TestClient) -> None:
    bundle_id = create_bundle(client)["id"]
    _upload(client, bundle_id, CASES["S_AC1"](), "SYNTHETIC_SOP-QA-0101 AC1.docx", "asis")

    assert _read(client, bundle_id, "tobe").json()["documents"] == []  # To-be 문서가 없으면 빈 목록
    # 원문 글이라 구성원이 아니면 묶음이 없는 것과 같다 — bundle.admin에게도 열지 않는다
    assert _read(client, bundle_id, "asis", OUTSIDER).status_code == 404
    assert _read(client, bundle_id, "asis", ADMIN).status_code == 404
    assert _read(client, bundle_id, "both").status_code == 422
    assert client.get(f"/api/bundles/{bundle_id}/paragraphs", headers=OWNER).status_code == 422  # 쪽은 꼭 고른다


@pytest.mark.parametrize("side", ["asis", "tobe"])
def test_each_document_carries_its_tables_with_the_read_and_the_original_place(client: TestClient, side: str) -> None:
    # 화면의 Read table as… 항목과 표 줄 짚기(원본의 그 표로)가 읽는다 — 줄의 table_index가 가리키는 표가 모두 있고 자리가 있다
    bundle_id = create_bundle(client)["id"]
    _upload(client, bundle_id, build_interleaved_sop(), "SYNTHETIC_asis_ko_en_interleaved.docx", side)

    document = _read(client, bundle_id, side).json()["documents"][0]

    tables = document["tables"]
    assert tables, "the interleaved demo has a table"
    used = {line["table_index"] for line in document["lines"] if line["table_index"] is not None}
    assert used <= {table["index"] for table in tables}
    assert all(table["xml_path"] and table["read_as"] in ("paragraphs", "rows", "heading") for table in tables)
    assert set(tables[0]) == {"index", "parent_index", "n_rows", "n_cols", "read_as", "read_as_auto", "is_frame", "xml_path", "head_line_id", "box_index", "grid"}
    # 손잡이 줄은 서버가 정한다 — 그 표의 첫 보이는 줄(숨은 표 자리 줄은 건너뛴다)
    for table in tables:
        own = [line for line in document["lines"] if line["table_index"] == table["index"]]
        visible = [line for line in own if not line["hidden"]]
        assert table["head_line_id"] == (visible[0]["id"] if visible else None)
    # 데모 표의 첫 줄은 숨은 표 자리 줄이라 손잡이가 아니다 — 그 다음 보이는 줄이 손잡이
    first_own = next(line for line in document["lines"] if line["table_index"] == tables[0]["index"])
    assert first_own["hidden"]
    assert tables[0]["head_line_id"] is not None and tables[0]["head_line_id"] != first_own["id"]


def test_order_breaks_mark_the_numbers_that_go_back(client: TestClient) -> None:
    # 번호 튐 ⚠는 서버가 셈해 보낸다 — 2.2 뒤 1.4, 3 뒤 2.5(배정 화면 스모크 Number jumps가 쓰는 합성 문서)
    bundle_id = create_bundle(client, output_lang="en")["id"]
    _upload(client, bundle_id, build_order_jump_sop(), "SYNTHETIC_asis_order_jumps.docx", "asis")

    paragraphs = _read(client, bundle_id, "asis").json()["documents"][0]["paragraphs"]

    assert [p["label"] for p in paragraphs] == ["1", "2", "2.1", "2.2", "1.4", "3", "2.5"]
    assert [p["label"] for p in paragraphs if p["order_break"]] == ["1.4", "2.5"]
    # ⚠ 툴팁이 말할 튐 — 바로 앞에 나온 번호(서버가 견준 것)
    assert [(p["order_break_from"], p["label"]) for p in paragraphs if p["order_break"]] == [("2.2", "1.4"), ("3", "2.5")]
    assert all(p["order_break_from"] == "" for p in paragraphs if not p["order_break"])


def test_kept_titles_mark_korean_headings_kept_by_english_below(client: TestClient) -> None:
    # 영어 묶음 — 아래 문단의 영어 때문에 남은 한국어 제목만 짚는다(앞 셋 + 더 있음), 대신 보이는 7 폐기 · 짝이 있는 1 목적은 아니다
    bundle_id = create_bundle(client, output_lang="en")["id"]
    _upload(client, bundle_id, build_kept_title_sop(), "SYNTHETIC_asis_kept_titles.docx", "asis")

    paragraphs = _read(client, bundle_id, "asis").json()["documents"][0]["paragraphs"]

    kept = {p["label"]: p["kept_by_below"] for p in paragraphs if p["kept_by_below"] is not None}
    assert kept == {
        "5": {"labels": ["5.1", "5.1.1", "5.1.2"], "more": True},
        "5.2": {"labels": ["5.2.1", "5.2.2"], "more": False},
        "6": {"labels": ["6.1"], "more": False},
    }
    assert {p["label"] for p in paragraphs} >= {"1", "7", "7.1"}


def test_kept_titles_are_not_marked_in_a_korean_bundle(client: TestClient) -> None:
    # 한국어 묶음 — 한국어 문서도 제목을 영어로 쓰는 일이 흔해 짚지 않는다(사용자 결정 2026-12-14)
    bundle_id = create_bundle(client, output_lang="ko")["id"]
    _upload(client, bundle_id, build_kept_title_sop(), "SYNTHETIC_asis_kept_titles.docx", "asis")

    paragraphs = _read(client, bundle_id, "asis").json()["documents"][0]["paragraphs"]

    assert all(p["kept_by_below"] is None for p in paragraphs)


def _line_id(client: TestClient, bundle_id: int, side: str, start: str) -> int:
    documents = _read(client, bundle_id, side).json()["documents"]
    return next(line["id"] for document in documents for line in document["lines"] if line["text"].startswith(start))


def _sentence_cuts(client: TestClient, bundle_id: int, line_id: int, headers: dict[str, str] = OWNER):  # noqa: ANN202 -- httpx 응답
    return client.get(f"/api/bundles/{bundle_id}/lines/{line_id}/sentence-cuts", headers=headers)


@pytest.mark.parametrize("side", ["asis", "tobe"])
def test_sentence_cuts_are_the_starts_of_the_second_sentence_on(client: TestClient, side: str) -> None:
    # 문장마다 나누기의 자리는 두 쪽 같다(옛 /asis/lines/{id}/sentence-cuts를 옮김)
    bundle_id = create_bundle(client, output_lang="en")["id"]
    other_id = create_bundle(client, output_lang="en")["id"]
    _upload(client, bundle_id, EDIT_CASES["E_SENTENCES"](), "SYNTHETIC_SOP-QA-0101 E_SENTENCES.docx", side)

    three = _sentence_cuts(client, bundle_id, _line_id(client, bundle_id, side, "7.2.1 Clean"))
    cell = _sentence_cuts(client, bundle_id, _line_id(client, bundle_id, side, "Wipe the synthetic tray."))
    one = _sentence_cuts(client, bundle_id, _line_id(client, bundle_id, side, "Keep the synthetic records."))
    outsider = _sentence_cuts(client, bundle_id, _line_id(client, bundle_id, side, "7.2.1 Clean"), headers=OUTSIDER)
    other_bundle = _sentence_cuts(client, other_id, _line_id(client, bundle_id, side, "7.2.1 Clean"))
    missing = _sentence_cuts(client, bundle_id, 2_000_000_000)

    assert three.status_code == 200, three.text
    assert three.json() == {"cuts": [SENTENCES.index("Dry"), SENTENCES.index("Record")]}
    assert cell.json() == {"cuts": [CELL.index("Rinse"), CELL.index("Dry")]}
    assert one.json() == {"cuts": []}  # 문장이 하나면 나눌 자리가 없다
    assert outsider.status_code == 404
    # 다른 묶음의 줄은 없는 줄과 같다 — 있는지 없는지 새지 않게
    assert (other_bundle.status_code, other_bundle.json()["detail"]["code"]) == (404, "line_not_found")
    assert (missing.status_code, missing.json()["detail"]["code"]) == (404, "line_not_found")


# --- 표 칸 격자 재료(표 · 그림 오브젝트 스텝 0) — 화면은 행 줄을 " | "로 자르지 않고 격자를 스스로 판정하지 않는다 ---


def _desk_with(client: TestClient, body: str) -> Desk:
    desk = Desk(client)
    desk.upload(build_docx(body, styles=STYLES, numbering=STEP_NUMBERING, media=MEDIA))
    return desk


def test_row_line_carries_cells(client: TestClient) -> None:
    desk = Desk(client)
    desk.upload(EDIT_CASES["E_SPEC"]())
    desk.edit("read_table", [], table_index=0, read_as="rows")

    lines = desk.read()["lines"]

    row = next(line for line in lines if line["text"] == "Item | Specification")
    assert row["cells"] == [{"col": 0, "text": "Item"}, {"col": 1, "text": "Specification"}]
    assert next(line for line in lines if line["text"].startswith("Weight"))["cells"] == [
        {"col": 0, "text": "Weight"}, {"col": 1, "text": "7.2 kg"},
    ]
    assert all(line["cells"] is None for line in lines if line["table_index"] is None)

    desk.edit("read_table", [], table_index=0, read_as="paragraphs")

    cells = [line for line in desk.read()["lines"] if line["kind"] == "cell"]
    assert cells and all(line["cells"] is None for line in cells)  # 칸 줄은 제 칸(row_index · col_index)에 선다


def test_grid_table_flags(client: TestClient) -> None:
    simple = Desk(client)
    simple.upload(EDIT_CASES["E_SPEC"]())
    nested = Desk(client)
    nested.upload(EDIT_CASES["E_STEP_TABLE"]())
    merged = _desk_with(client, h("1. Scope") + p("Synthetic scope.") + make_grid_table(
        3, make_row(["Wide head", "Side"], spans=[2, 1]) + make_row(["A", "B", "C"]),
    ))

    assert [table["grid"] for table in simple.read()["tables"]] == [True]
    # 행이 단계 문단을 여는 바깥 표는 뼈대(상자 없음), 그 칸 안의 값 표는 제 상자라 격자로 — 내용 표 안의 표는 test_table_boxes
    assert [(table["box_index"], table["grid"]) for table in nested.read()["tables"]] == [(None, False), (1, True)]
    assert [table["grid"] for table in merged.read()["tables"]] == [False]  # 병합 칸


def test_lines_carry_their_marker(client: TestClient) -> None:
    # 줄 머리 표지는 서버 한 곳(read_line_marker) — 화면 칩 · 받은 표시가 이 값만 쓴다(줄 단위 매핑 설계 §5.2)
    desk = _desk_with(client, h("1. Scope") + p("Synthetic scope.") + p("1) Place the synthetic container.") + p("Check the synthetic drain."))

    lines = {line["text"]: line for line in desk.read()["lines"]}

    assert lines["1) Place the synthetic container."]["marker"] == "1)"
    assert lines["Check the synthetic drain."]["marker"] == ""
