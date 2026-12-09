"""To-be 마디의 원본 자리(U7 · 제품 명세 §2.3 U-g) — 읽을 때 셈한다(스키마 없음). 머리 블록 찾기 · 출력 언어 반쪽 · 표 안 단계 · 구성원만."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import Block, Extraction
from app.sop.tobe_places import (
    LineBlock,
    PlaceBlock,
    PlaceLine,
    PlaceNode,
    PlaceTable,
    build_node_places,
    find_line_place,
    has_frame_tables,
    read_block_numbers,
    read_place_titles,
)
from scripts.synthetic_tobe import TOBE_SOP_FILE_NAME, TOBE_WI_FILE_NAME, build_tobe_sop, build_tobe_wi
from tests.access_helpers import add_grant, run_in_session
from tests.sop_helpers import ADMIN, OUTSIDER, OWNER, create_bundle

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def _node(node_id: int, parent: int | None = None, *, section: bool = True, level: str = "step", titles: tuple[str, ...] = ()) -> PlaceNode:
    return PlaceNode(node_id, parent, section, level, titles)


def _block(seq: int, text: str, part: str = "body") -> PlaceBlock:
    return PlaceBlock(seq, part, text, f"document/body/p[{seq + 1}]")


# --- 셈(순수) ---


def test_a_section_takes_its_heading_block_first_then_its_lines_in_document_order() -> None:
    # 1.1 머리 문단(줄이 아니다) → 1.1 글 둘 → 줄 마디 A의 글(섹션이 아니라 1.1의 글에 든다) → 1.2 머리 → 1.2 글
    nodes = [_node(1, titles=read_place_titles({"ko": "", "en": "Check the level"}, "1.1")), _node(2, 1, section=False, level="line"),
             _node(3, titles=("Zero the balance",))]
    lines = [PlaceLine(1, "en", 0, 1), PlaceLine(1, "en", 1, 2), PlaceLine(2, "en", 2, 3), PlaceLine(3, "en", 3, 5)]
    blocks = [_block(0, "1.1. Check the level"), _block(1, "Look at the bubble."), _block(2, "It must be inside."),
              _block(3, "Turn the feet."), _block(4, "1.2. Zero the balance"), _block(5, "Press zero.")]

    places = build_node_places(nodes, lines, blocks, "en")

    assert places[1] == ["document/body/p[1]", "document/body/p[2]", "document/body/p[3]", "document/body/p[4]"]
    assert places[2] == ["document/body/p[4]"]  # 줄 마디 A는 제목이 없어 머리를 찾지 않는다
    assert places[3] == ["document/body/p[5]", "document/body/p[6]"]


def test_the_heading_search_stops_at_a_line_of_the_node_before_and_at_another_part() -> None:
    nodes = [_node(1, titles=("Purpose",)), _node(2, titles=("Purpose",))]
    # 2의 첫 줄 바로 앞이 1의 줄이다 - 그 앞의 "Purpose" 머리는 1의 것이라 2의 머리로 잡지 않는다
    lines = [PlaceLine(1, "en", 0, 1), PlaceLine(2, "en", 1, 2), PlaceLine(1, "en", 2, 4)]
    blocks = [_block(0, "1. Purpose"), _block(1, "Body one."), _block(2, "Body two."), _block(3, "Purpose", part="header"), _block(4, "Body three.")]

    places = build_node_places(nodes, lines, blocks, "en")

    assert places[2] == ["document/body/p[3]"]
    assert places[1] == ["document/body/p[1]", "document/body/p[2]", "document/body/p[5]"]


def test_lines_of_the_output_language_win_and_the_other_half_fills_in() -> None:
    nodes = [_node(1, titles=("목적", "Purpose")), _node(2, titles=("범위", "Scope"))]
    lines = [PlaceLine(1, "en", 0, 1), PlaceLine(2, "en", 1, 3), PlaceLine(1, "ko", 2, 5)]
    blocks = [_block(0, "1. Purpose"), _block(1, "Weigh."), _block(2, "2. Scope"), _block(3, "Plant A."), _block(4, "1. 목적"), _block(5, "잰다.")]

    places = build_node_places(nodes, lines, blocks, "ko")

    assert places[1] == ["document/body/p[5]", "document/body/p[6]"]  # 국문 반쪽
    assert places[2] == ["document/body/p[3]", "document/body/p[4]"]  # 국문 줄이 없는 마디는 영문 반쪽으로 대신


def test_auto_number_label_cells_find_the_head_by_title_or_paint_only_the_lines() -> None:
    # 자동 번호뿐인 라벨 칸(empty_labels) · 글 없는 번호 문단(labels_before)은 번호 글자가 블록 글에 없다 - 라벨로는 머리를 못 찾는다
    label_cell = {"empty_labels": [[0, "1.1.", "WI Step"]]}
    chapter_cell = {"empty_labels": [[0, "Chapter 2.", "WI Chapter"]]}
    nodes = [_node(1, titles=read_place_titles({"ko": "", "en": "Level"}, "1.1")),
             _node(2, section=False, level="chapter", titles=read_place_titles({"ko": "", "en": ""}, "Chapter 2")), _node(3, 2, titles=("Zz",))]
    lines = [PlaceLine(1, "en", 0, 2), PlaceLine(3, "en", 1, 5)]
    blocks = [PlaceBlock(0, "body", "", "document/body/tbl[1]/tr[1]/tc[1]", label_cell),  # 단계 라벨 칸 - 번호만
              PlaceBlock(1, "body", "Level", "document/body/tbl[1]/tr[1]/tc[2]"),  # 단계 제목 칸
              PlaceBlock(2, "body", "Look at the bubble.", "document/body/tbl[1]/tr[2]/tc[2]"),
              PlaceBlock(3, "body", "", "document/body/tbl[2]/tr[1]/tc[1]", chapter_cell),  # 제목이 목차에서 온 Chapter의 머리 칸 - 번호만
              PlaceBlock(4, "body", "Wipe", "document/body/tbl[2]/tr[2]/tc[2]"),
              PlaceBlock(5, "body", "Wipe the pan.", "document/body/p[9]", {"labels_before": [["3.", "List Number"]]})]

    places = build_node_places(nodes, lines, blocks, "en")
    numbers = read_block_numbers(blocks)

    assert places[1] == ["document/body/tbl[1]/tr[1]/tc[2]", "document/body/tbl[1]/tr[2]/tc[2]"]  # 제목 칸으로 머리를 찾는다
    assert places[2] == ["document/body/p[9]"]  # 라벨이 블록 글에 없다 - 머리 없이 아래 첫 줄만
    assert places[3] == ["document/body/p[9]"]  # 짧은 제목(Zz)은 머리를 찾지 않고 줄만
    # 라벨 칸의 번호는 칸 자리에 걸고, 블록이 없는 번호 문단(labels_before)의 번호는 걸 자리가 없어 내지 않는다
    assert numbers == [("document/body/tbl[1]/tr[1]/tc[1]", "1.1."), ("document/body/tbl[2]/tr[1]/tc[1]", "Chapter 2.")]


def test_a_node_without_its_own_text_points_at_its_heading_or_the_first_line_below() -> None:
    # 단계만 든 Chapter(섹션이 아니고 제 줄이 없다)와 제목뿐인 조항, 그리고 머리를 못 찾는 Chapter
    nodes = [_node(1, section=False, level="chapter", titles=("Preparation", "Chapter 1")), _node(2, 1, titles=("Level",)),
             _node(3, section=False, level="chapter", titles=("Cleanup",)), _node(4, 3, titles=("Wipe",))]
    lines = [PlaceLine(2, "en", 0, 2), PlaceLine(4, "en", 1, 5)]
    blocks = [_block(0, "Chapter 1. Preparation"), _block(1, "1.1. Level"), _block(2, "Look."), _block(3, "Chapter 2."), _block(4, "2.1. Wipe"),
              _block(5, "Wipe the pan.")]

    places = build_node_places(nodes, lines, blocks, "en")

    assert places[1] == ["document/body/p[1]"]  # 머리 블록 하나
    assert places[3] == ["document/body/p[6]"]  # 머리를 못 찾으면 아래 첫 줄
    assert places[2] == ["document/body/p[2]", "document/body/p[3]"]


def _clause(node_id: int, parent: int | None, label: str, en: str, ko: str = "") -> PlaceNode:
    return PlaceNode(node_id, parent, True, "step", read_place_titles({"ko": ko, "en": en}, label), (("ko", ko), ("en", en)))


def test_title_only_clauses_between_two_anchors_find_their_heads_in_the_window() -> None:
    # SOP-00088 6장 꼴 - 조항 문장 전체가 제목이라 6.1 · 6.1.1 · 6.1.1.1 · 6.1.2 · 6.2 · 6.2.1은 제 줄이 없다(윗마디도). 6.1.2의 머리는
    # 6.1.2.1 첫 줄에서 HEAD_LOOKBACK보다 멀다. 6.2 구간에는 같은 제목의 목차 줄이 끼어 있다
    nodes = [_clause(6, None, "6", "Procedures"), _clause(61, 6, "6.1", "Tester Solution Preparation and Inspection"),
             _clause(611, 61, "6.1.1", "Solution Preparation"), _clause(6111, 611, "6.1.1.1", "Gold solution and cleaning solution are prepared."),
             _clause(612, 61, "6.1.2", "Absorbance Calculation"), _clause(6121, 612, "6.1.2.1", "Calculate absorbance as below."),
             _clause(62, 6, "6.2", "Filter installation"), _clause(621, 62, "6.2.1", "The spool removal is in WI-00001."),
             _clause(7, None, "7", "Document Relationships")]
    lines = [PlaceLine(6, "en", 0, 1), PlaceLine(6121, "en", 1, 9), PlaceLine(7, "en", 2, 14)]
    blocks = [_block(0, "6. Procedures"), _block(1, "Follow the steps."),
              _block(2, "6.1 Tester Solution Preparation and Inspection"), _block(3, "6.1.1 Solution Preparation"),
              _block(4, "6.1.1.1 Gold solution and cleaning solution are prepared."), _block(5, "6.1.2 Absorbance Calculation"),
              _block(6, "Figure 1"), _block(7, "Table 1"), _block(8, "Note"), _block(9, "Calculate absorbance as below."),
              PlaceBlock(10, "body", "6.2 Filter installation 5", "document/body/p[11]", {"toc": ["leader"]}),
              _block(11, "6.2 Filter installation"), _block(12, "6.2.1 The spool removal is in WI-00001."),
              _block(13, "7. Document Relationships"), _block(14, "Associated documents.")]

    places = build_node_places(nodes, lines, blocks, "en")

    assert places[61] == ["document/body/p[3]"]
    assert places[611] == ["document/body/p[4]"]  # 제목 아랫마디는 윗마디 머리 뒤에서 - 윗마디 대체 자리(첫 줄 p[10])를 닻으로 삼지 않는다
    assert places[6111] == ["document/body/p[5]"]
    assert places[612] == ["document/body/p[6]"]  # 머리가 첫 줄에서 셋보다 멀어도 구간에서 찾는다(전에는 아래 첫 줄 p[10])
    assert places[6121] == ["document/body/p[10]"]
    assert places[62] == ["document/body/p[12]"]  # 목차 줄(p[11])은 머리가 아니다
    assert places[621] == ["document/body/p[13]"]
    assert places[6] == ["document/body/p[1]", "document/body/p[2]"]  # 제 줄이 있는 마디는 전과 같다
    assert places[7] == ["document/body/p[14]", "document/body/p[15]"]


def test_a_block_equal_to_the_title_wins_over_one_that_contains_it() -> None:
    # 윗마디가 제목이 없어 머리를 잡지 않았다 - 아랫마디 구간에 윗마디 제목 블록(아랫마디 제목을 품는다)과 제 제목 블록이 함께 있다
    nodes = [_clause(1, None, "1", "Scope"), _clause(2, None, "2", ""), _clause(21, 2, "2.1", "Solution Preparation"), _clause(3, None, "3", "End")]
    lines = [PlaceLine(1, "en", 0, 0), PlaceLine(3, "en", 1, 4)]
    blocks = [_block(0, "Scope text."), _block(1, "2. Solution Preparation and Inspection"), _block(2, "2.1 Solution Preparation"),
              _block(3, "3. End"), _block(4, "End text.")]

    places = build_node_places(nodes, lines, blocks, "en")

    assert places[21] == ["document/body/p[3]"]  # 품은 블록(p[2])보다 같은 블록


def test_a_node_only_in_the_other_half_is_found_with_the_other_language_anchors_or_falls_back_to_its_parent() -> None:
    # 영문 반쪽(블록 0~3) · 국문 반쪽(블록 4~8). 6.7.5는 국문 반쪽에만 머리가 있다. 6.7.6은 어디에도 머리가 없다
    nodes = [_clause(6, None, "6", "Procedures", "절차"), _clause(67, 6, "6.7", "Management", "관리"),
             _clause(675, 67, "6.7.5", "", "연간 유지보수 활동"), _clause(676, 67, "6.7.6", "Nowhere", "없음없음"),
             _clause(7, None, "7", "Relationships", "관계")]
    lines = [PlaceLine(6, "en", 0, 0), PlaceLine(7, "en", 1, 3), PlaceLine(6, "ko", 2, 4), PlaceLine(7, "ko", 3, 8)]
    blocks = [_block(0, "Do the steps."), _block(1, "6.7 Management"), _block(2, "7. Relationships"), _block(3, "See WI."),
              _block(4, "단계를 따른다."), _block(5, "6.7 관리"), _block(6, "6.7.5 연간 유지보수 활동"), _block(7, "7. 관계"), _block(8, "WI 참조.")]

    places = build_node_places(nodes, lines, blocks, "en")

    assert places[67] == ["document/body/p[2]"]
    assert places[675] == ["document/body/p[7]"]  # 영문 구간에 없어 국문 닻의 구간에서
    assert places[676] == ["document/body/p[2]"]  # 어디에도 없으면 가장 가까운 윗마디(6.7)의 첫 자리


def test_parts_and_nodes_without_any_line_have_no_heading_search_and_drop_out() -> None:
    nodes = [_node(1, level="part", titles=("Document Information",)), _node(2, titles=("Empty",))]
    lines = [PlaceLine(1, "ko", 0, 1)]
    blocks = [_block(0, "Document Information"), _block(1, "Governing SOP")]

    assert build_node_places(nodes, lines, blocks, "en") == {1: ["document/body/p[2]"]}


def test_auto_numbers_are_read_like_asis_line_numbers_and_typed_ones_are_left_in_the_text() -> None:
    blocks = [
        PlaceBlock(0, "body", "6.1. Procedure 1", "document/body/p[1]", {"numbers": [[0, 5, "auto"]]}),
        PlaceBlock(1, "body", "7.2 typed number", "document/body/p[2]", {"numbers": [[0, 4, "typed"]]}),
        PlaceBlock(2, "body", "Plain text.", "document/body/p[3]", None),
        PlaceBlock(3, "body", "Preparation", "document/body/tbl[1]/tr[1]/tc[1]", {"empty_labels": [[0, "Chapter 2. ", "SYN_Chapter"]]}),
        PlaceBlock(4, "body", "1.", "document/body/p[4]", {"numbers": [[0, 2, "auto"]]}),  # 번호뿐인 문단은 번호가 아니다(As-is와 같다)
    ]

    assert read_block_numbers(blocks) == [("document/body/p[1]", "6.1."), ("document/body/tbl[1]/tr[1]/tc[1]", "Chapter 2.")]


def test_a_figure_line_goes_to_its_block_and_a_table_cell_line_to_the_whole_table() -> None:
    # 그림 · 표 줄을 누르면 원본의 그 자리로(사용자 요청 2026-12-06) — 표 칸 줄은 칸이 아니라 그 표 전체
    tables = {10: PlaceTable(10, None, "document/body/tbl[1]"), 11: PlaceTable(11, 10, "document/body/tbl[1]/tr[2]/tc[1]/tbl[1]")}
    figure = LineBlock(3, "document/body/p[4]")
    cell = LineBlock(4, "document/body/tbl[1]/tr[1]/tc[1]", table_id=10)
    inner = LineBlock(5, "document/body/tbl[1]/tr[2]/tc[1]/tbl[1]/tr[1]/tc[1]", table_id=11)

    assert find_line_place("figure", figure, tables, frame_tables=False) == ("figure", "document/body/p[4]")
    assert find_line_place("cell", cell, tables, frame_tables=False) == ("table", "document/body/tbl[1]")
    assert find_line_place("cell", inner, tables, frame_tables=False) == ("table", "document/body/tbl[1]/tr[2]/tc[1]/tbl[1]")  # 안쪽 표는 제 표
    assert find_line_place("sentence", LineBlock(6, "document/body/p[7]"), tables, frame_tables=False) is None
    assert find_line_place("figure", LineBlock(7, ""), tables, frame_tables=False) is None  # 자리를 모르는 그림
    assert find_line_place("cell", None, tables, frame_tables=False) is None  # 블록을 못 찾은 줄


def test_wi_outer_tables_are_the_frame_so_only_tables_inside_a_cell_are_table_lines() -> None:
    tables = {10: PlaceTable(10, None, "document/body/tbl[1]"), 11: PlaceTable(11, 10, "document/body/tbl[1]/tr[2]/tc[1]/tbl[1]")}
    cell = LineBlock(4, "document/body/tbl[1]/tr[1]/tc[1]", table_id=10)
    inner = LineBlock(5, "document/body/tbl[1]/tr[2]/tc[1]/tbl[1]/tr[1]/tc[1]", table_id=11)
    figure_in_step = LineBlock(6, "document/body/tbl[1]/tr[3]/tc[2]/p[1]", table_id=10)

    assert has_frame_tables(["chapter", "step", "line"]) and not has_frame_tables(["clause", "part"])
    assert find_line_place("cell", cell, tables, frame_tables=True) is None  # Chapter 표 · 단계 행의 글
    assert find_line_place("cell", inner, tables, frame_tables=True) == ("table", "document/body/tbl[1]/tr[2]/tc[1]/tbl[1]")
    assert find_line_place("figure", figure_in_step, tables, frame_tables=True) == ("figure", "document/body/tbl[1]/tr[3]/tc[2]/p[1]")


# --- API ---


@pytest.fixture(autouse=True)
def permissions(
    clean_bundles: None, clean_directory: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    add_grant("user", "qa.member", permission="bundle.create")


@pytest.fixture(autouse=True)
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


def _upload(client: TestClient, bundle_id: int, data: bytes, name: str, side: str = "tobe") -> dict:
    response = client.post(
        f"/api/bundles/{bundle_id}/documents", data={"side": side}, files={"file": (name, data, DOCX_TYPE)}, headers=OWNER
    )
    assert response.status_code == 201, response.text
    return response.json()["document"]


def _read_places(client: TestClient, bundle_id: int, document_id: int) -> dict[str, list[str]]:
    """마디 경로 → 칠할 자리의 블록 글(자리를 DB의 블록과 짝지어 읽는다)."""
    response = client.get(f"/api/documents/{document_id}/tobe-places", headers=OWNER)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["document_id"] == document_id
    paths = {node["id"]: node["path"] for node in client.get(f"/api/bundles/{bundle_id}/tobe", headers=OWNER).json()["documents"][0]["nodes"]}

    async def _load(session: AsyncSession) -> dict[str, str]:
        extraction_id = await session.scalar(select(Extraction.id).where(Extraction.document_id == document_id))
        return dict((await session.execute(select(Block.xml_path, Block.text).where(Block.extraction_id == extraction_id))).tuples().all())

    text_of = run_in_session(_load)
    return {paths[place["node_id"]]: [text_of[path] for path in place["xml_paths"]] for place in body["places"]}


def test_wi_steps_inside_tables_start_at_their_heading_cell_in_the_output_half(client: TestClient) -> None:
    korean, english = create_bundle(client, "SYNTHETIC ko"), create_bundle(client, "SYNTHETIC en", output_lang="en")
    ko_doc = _upload(client, korean["id"], build_tobe_wi(), TOBE_WI_FILE_NAME)
    en_doc = _upload(client, english["id"], build_tobe_wi(), TOBE_WI_FILE_NAME)

    ko = _read_places(client, korean["id"], ko_doc["id"])
    en = _read_places(client, english["id"], en_doc["id"])

    assert ko["ch1/1.1"][:2] == ["1.1. 저울 수평 확인", "Instrument X의 수평계를 본다."]
    assert en["ch1/1.1"][:2] == ["1.1. Check the balance level", "Look at the level indicator of Instrument X."]
    # 단계의 글은 줄 마디(A · A-1 · B)까지 — 다른 섹션(1.2)은 빼고
    assert len(ko["ch1/1.1"]) == 5 and "1.2. 영점 맞추기" not in ko["ch1/1.1"]
    assert en["ch3"][0] == "Chapter 3."  # 제목이 목차에서 온 Chapter는 라벨로 머리를 찾는다
    assert en["ch1/1.1/A/A-1"] == ["A-1", "Tell the supervisor if the bubble does not move."]
    response = client.get(f"/api/documents/{en_doc['id']}/tobe-places", headers=OWNER).json()
    step = next(place for place in response["places"] if place["xml_paths"][0].startswith("document/body/tbl["))
    assert "/tc[" in step["xml_paths"][0]  # 표 안 단계는 칸 자리다


def test_sop_clauses_follow_the_output_language_of_two_halves(client: TestClient) -> None:
    korean, english = create_bundle(client, "SYNTHETIC ko"), create_bundle(client, "SYNTHETIC en", output_lang="en")
    ko_doc = _upload(client, korean["id"], build_tobe_sop(), TOBE_SOP_FILE_NAME)
    en_doc = _upload(client, english["id"], build_tobe_sop(), TOBE_SOP_FILE_NAME)

    ko = _read_places(client, korean["id"], ko_doc["id"])
    en = _read_places(client, english["id"], en_doc["id"])

    assert (ko["6.1"], en["6.1"]) == (["6.1. 절차 1", "무게를 재기 전에 저울을 준비한다."], ["6.1. Procedure 1", "Prepare the balance before weighing."])
    assert en["7"] == ["7. Document Relationships"]  # 제목뿐인 조항은 머리 문단 하나
    numbers = client.get(f"/api/documents/{en_doc['id']}/tobe-places", headers=OWNER).json()["numbers"]
    assert [row["number"] for row in numbers][:7] == ["1.", "2.", "3.", "4.", "5.", "6.", "6.1."]  # 두 반쪽 모두의 자동 번호(문서 차례)


def test_places_open_to_members_only_and_an_asis_document_has_none(client: TestClient) -> None:
    bundle = create_bundle(client)
    tobe = _upload(client, bundle["id"], build_tobe_wi(), TOBE_WI_FILE_NAME)
    asis = _upload(client, bundle["id"], build_tobe_wi(), TOBE_WI_FILE_NAME, side="asis")

    outsider = client.get(f"/api/documents/{tobe['id']}/tobe-places", headers=OUTSIDER)
    admin = client.get(f"/api/documents/{tobe['id']}/tobe-places", headers=ADMIN)
    as_is = client.get(f"/api/documents/{asis['id']}/tobe-places", headers=OWNER)

    assert (outsider.status_code, outsider.json()["detail"]["code"]) == (404, "document_not_found")
    assert admin.status_code == 404  # 원문 자리라 묶음을 고치지 않는 관리자에게는 열지 않는다(원본 파일과 같다)
    assert as_is.json() == {"document_id": asis["id"], "places": [], "numbers": [], "line_paths": []}


def _read_line_places(client: TestClient, bundle_id: int) -> dict[str, list[tuple[str, str, str]]]:
    """마디 경로 → 펼친 글에서 자리가 있는 줄의 (종류, 글, 자리)."""
    nodes = client.get(f"/api/bundles/{bundle_id}/tobe", headers=OWNER).json()["documents"][0]["nodes"]
    found: dict[str, list[tuple[str, str, str]]] = {}
    for node in nodes:
        lines = client.get(f"/api/tobe-nodes/{node['id']}/lines", headers=OWNER).json()["lines"]
        placed = [
            (line["place"]["kind"], line["text"], line["place"]["xml_path"])
            for line in lines if line["place"] is not None and not line["hidden"]
        ]
        if placed:
            found[node["path"]] = placed
    return found


def test_sop_table_and_figure_lines_carry_their_place_and_the_places_plant_them(client: TestClient) -> None:
    bundle = create_bundle(client, "SYNTHETIC en", output_lang="en")
    document = _upload(client, bundle["id"], build_tobe_sop(), TOBE_SOP_FILE_NAME)

    lines = _read_line_places(client, bundle["id"])
    line_paths = client.get(f"/api/documents/{document['id']}/tobe-places", headers=OWNER).json()["line_paths"]

    assert lines["3"][:2] == [("table", "Term", "document/body/tbl[4]"), ("table", "Definition", "document/body/tbl[4]")]
    assert [kind for kind, _, _ in lines["6"]] == ["table", "figure"]  # 흐름도 표의 글 칸과 그 칸의 그림
    assert lines["6"][1][2].startswith(lines["6"][0][2] + "/")  # 그림은 표 안의 제 문단
    shown = {path for placed in lines.values() for _, _, path in placed}
    assert shown <= set(line_paths) and len(line_paths) == len(set(line_paths))  # 펼친 글의 자리는 모두 미리 심는다


def test_wi_step_lines_are_not_table_lines_but_the_flow_figure_is(client: TestClient) -> None:
    bundle = create_bundle(client, "SYNTHETIC en", output_lang="en")
    _upload(client, bundle["id"], build_tobe_wi(), TOBE_WI_FILE_NAME)

    lines = _read_line_places(client, bundle["id"])

    assert list(lines) == ["part:flow"]  # 단계 행(Chapter 표)의 글에는 자리를 싣지 않는다
    assert [kind for kind, _, _ in lines["part:flow"]] == ["figure"]
