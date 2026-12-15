"""문단 조작 넷 · 줄 손질(한 문단 모델 §6.1 · §6.2) — 두 쪽 같은 판정 · 쓰기, 매핑이 지워지는 조작의 확인, 거절 코드, 읽기 API의 can_* 칸."""

from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import BundleEvent, LineTable, StructureEdit
from scripts.synthetic_tobe import TOBE_WI_FILE_NAME, build_tobe_wi
from tests.access_helpers import add_grant, run_in_session
from tests.docx_factory import build_docx, p
from tests.golden.asis_cases import CASES as GOLDEN
from tests.golden.asis_cases import STYLES, h
from tests.paragraph_edit_cases import CASES
from tests.paragraph_edit_helpers import Desk, build_procedure
from tests.sop_helpers import OUTSIDER

SENTENCES = "7.2.1 Clean the synthetic nozzle. Dry the synthetic nozzle. Record the synthetic lot."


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


def _procedure(client: TestClient, side: str = "asis") -> Desk:
    desk = Desk(client)
    desk.upload(build_procedure(), side)
    return desk


START = [
    ("1", ["1. Purpose", "Purpose line one."]),
    ("2", ["2. Procedure", "Alpha step text.", "Beta step text.", "Gamma step text."]),
    ("3", ["3. Records", "Keep the records."]),
]


def _code(response: Any) -> tuple[int, str]:  # noqa: ANN401 -- httpx 응답
    return response.status_code, response.json()["detail"]["code"]


# --- 번호 없는 문단 이름(줄 단위 매핑 설계 L-name) ---


def test_name_numberless_paragraph(client: TestClient) -> None:
    # New paragraph here로 연 번호 없는 문단에 이름 — 저장 · Ctrl+Z · 빈 이름은 지우기, 번호 문단은 422. 판정 can_name은 읽기 API에
    desk = _procedure(client)
    desk.edit("new_paragraph", [desk.line("Beta")])
    beta = desk.line("Beta")
    numberless = desk.paragraph("")
    assert (numberless["can_name"], numberless["name"], desk.paragraph("2")["can_name"]) == (True, "", False)

    desk.edit("rename", [beta], name=" Sample prep ")
    assert desk.paragraph("")["name"] == "Sample prep"
    desk.edit("rename", [beta], name="")
    assert desk.paragraph("")["name"] == ""
    assert desk.undo().status_code == 200
    assert desk.paragraph("")["name"] == "Sample prep"

    refused = desk.post("rename", [desk.line("Alpha")], name="X")
    assert (refused.status_code, refused.json()["detail"]["code"], refused.json()["detail"].get("reason")) == (422, "paragraph_name_refused", "numbered")
    assert desk.post("make_object", [beta], name="").status_code == 422  # 오브젝트 만들기는 이름이 있어야 한다


# --- 문단 조작 넷 (§6.1) ---


def test_new_paragraph_moves_rest_to_new_paragraph(client: TestClient) -> None:
    desk = _procedure(client)
    assert desk.outline() == START
    procedure = desk.paragraph("2")["id"]
    desk.save_mapping("paragraph", procedure, {"kind": "deleted"})
    mapped = desk.mappings()
    revision = desk.revision

    result = desk.edit("new_paragraph", [desk.line("Beta")])

    assert (result["applied"], result["mappings_removed"], result["revision"]) == (True, 0, revision + 1)
    assert result["edit_id"] is not None
    assert desk.outline() == [
        START[0], ("2", ["2. Procedure", "Alpha step text."]), ("", ["Beta step text.", "Gamma step text."]), START[2],
    ]
    new = desk.read()["paragraphs"][2]
    assert (new["label_kind"], new["level"], new["head_line_id"]) == ("none", 1, desk.line("Beta"))
    assert desk.paragraph("2")["id"] == procedure  # P는 제 id · 매핑을 지키고 새 문단 Q는 매핑이 없다
    assert desk.mappings() == mapped
    assert [paragraph["order_index"] for paragraph in desk.read()["paragraphs"]] == [0, 1, 2, 3]
    assert desk.broken() == []


def test_attach_up_moves_top_lines_and_reheads(client: TestClient) -> None:
    desk = _procedure(client)
    procedure = desk.paragraph("2")["id"]

    desk.edit("attach_up", [desk.line("Alpha")])

    assert desk.outline() == [
        ("1", ["1. Purpose", "Purpose line one.", "2. Procedure", "Alpha step text."]),
        ("", ["Beta step text.", "Gamma step text."]),  # 남은 첫 줄이 새 대표 — 번호가 없어 빈 label
        START[2],
    ]
    rest = desk.read()["paragraphs"][1]
    assert (rest["id"], rest["label_kind"], rest["level"], rest["head_line_id"]) == (procedure, "none", 1, desk.line("Beta"))
    assert desk.broken() == []


def test_attach_up_whole_paragraph_needs_confirm(client: TestClient) -> None:
    desk = _procedure(client)
    procedure = desk.paragraph("2")["id"]
    alpha = desk.line("Alpha")
    desk.save_mapping("paragraph", procedure, {"kind": "deleted"})
    desk.save_mapping("line", alpha, {"kind": "deleted"})
    revision = desk.revision

    asked = desk.edit("attach_up", [desk.line("Gamma")])  # L = 끝 줄 → P가 통째로 위로 합쳐져 지워진다

    assert (asked["applied"], asked["mappings_removed"], asked["edit_id"], asked["revision"]) == (False, 1, None, revision)
    assert desk.outline() == START and desk.revision == revision  # 확인 없이는 쓰지 않는다

    done = desk.edit("attach_up", [desk.line("Gamma")], confirm=True)

    assert (done["applied"], done["mappings_removed"]) == (True, 1)
    assert desk.outline() == [("1", START[0][1] + START[1][1]), START[2]]
    # 문단 매핑은 문단과 함께 지워지고, 줄 매핑은 줄을 따라간다(옮겨 주기 없음)
    assert [(kind, source, target) for _, kind, source, target, _ in desk.mappings()] == [("line", alpha, "deleted")]
    assert desk.broken() == []


def test_attach_up_counts_incoming_as_is_mappings(client: TestClient) -> None:
    # Review Focus 3: 위에 붙이기로 To-be 문단이 사라지면 확인 수에 그 문단으로 간 As-is 매핑이 든다
    desk = _procedure(client)
    tobe = desk.upload(build_procedure(), "tobe")
    target = desk.paragraph("2", tobe)["id"]
    for label in ("1", "3"):
        desk.save_mapping("paragraph", desk.paragraph(label)["id"], {"kind": "paragraph", "id": target})
    assert len(desk.mappings()) == 2

    asked = desk.edit("attach_up", [desk.line("Gamma", tobe)], doc=tobe)
    done = desk.edit("attach_up", [desk.line("Gamma", tobe)], doc=tobe, confirm=True)

    assert (asked["applied"], asked["mappings_removed"]) == (False, 2)
    assert (done["applied"], done["mappings_removed"]) == (True, 2)
    assert desk.mappings() == []
    assert [label for label, _ in desk.outline(tobe)] == ["1", "3"]


def test_row_menu_moves_the_whole_paragraph_up_or_down(client: TestClient) -> None:
    # 문단 행의 위에 붙이기 · 다음으로 보내기는 문단의 줄 전부를 보낸다(§6.1) — 대표 줄이 첫 줄이어도 문단이 통째로 합쳐진다
    desk = _procedure(client)
    procedure = [line["id"] for line in desk.read()["lines"] if line["paragraph_id"] == desk.paragraph("2")["id"]]

    desk.edit("attach_up", procedure)

    assert desk.outline() == [("1", START[0][1] + START[1][1]), START[2]]

    desk.undo()
    records = [line["id"] for line in desk.read()["lines"] if line["paragraph_id"] == desk.paragraph("2")["id"]]
    assert records == procedure and desk.outline() == START

    desk.edit("send_down", procedure)

    assert desk.outline() == [START[0], ("2", START[1][1] + START[2][1])]  # 다음 문단의 대표가 바뀌어 label을 다시 읽는다
    assert desk.broken() == []


def test_send_down_reheads_next(client: TestClient) -> None:
    desk = _procedure(client)
    gamma = desk.line("Gamma")

    desk.edit("send_down", [gamma])

    records = desk.read()["paragraphs"][2]
    assert desk.outline()[1:] == [
        ("2", ["2. Procedure", "Alpha step text.", "Beta step text."]), ("", ["Gamma step text.", "3. Records", "Keep the records."]),
    ]
    assert (records["head_line_id"], records["label_kind"]) == (gamma, "none")  # R의 대표가 보낸 줄 — label을 다시 읽는다

    heading = desk.line("2. Procedure")
    desk.edit("attach_up", [heading])  # 제목 줄만 위로 — 남은 문단은 번호가 없다
    assert desk.outline()[1] == ("", ["Alpha step text.", "Beta step text."])

    desk.edit("send_down", [heading])  # 다시 아래 문단 머리로 — 제목 줄이 대표가 되어 "2"를 되찾는다

    back = desk.read()["paragraphs"][1]
    assert desk.outline()[:2] == [START[0], ("2", ["2. Procedure", "Alpha step text.", "Beta step text."])]
    assert (back["label_kind"], back["level"], back["head_line_id"], back["title"]) == ("clause", 1, heading, "Procedure")
    assert desk.broken() == []


def test_hide_all_lines_hides_paragraph_and_drops_its_mappings(client: TestClient) -> None:
    # Review Focus 2: 줄이 모두 숨으면 문단이 숨는다 — label은 그대로, 그 문단의 매핑은 지워진다(사용자 결정 2026-12-10, 줄 단위 매핑
    # 설계 L-hide — 전에는 남겼다). 한 줄만 숨기면 문단 매핑은 그대로다
    desk = _procedure(client)
    procedure = desk.paragraph("2")
    desk.save_mapping("paragraph", procedure["id"], {"kind": "deleted"})
    mapped = desk.mappings()
    lines = desk.lines_of(procedure["id"])

    desk.edit("hide", [lines[0]])  # 대표 줄만 숨기면 보이는 다음 줄이 대표 — 번호는 문단을 연 줄에서 읽은 그대로
    head_hidden = desk.paragraph("2")
    assert (head_hidden["head_line_id"], head_hidden["hidden"]) == (lines[1], False)
    assert desk.mappings() == mapped

    asked = desk.edit("hide", lines)
    desk.edit("hide", lines, confirm=True)

    hidden = desk.paragraph("2")
    assert (asked["applied"], asked["mappings_removed"]) == (False, 1)
    assert (hidden["hidden"], hidden["counts"], hidden["head_line_id"]) == (True, {"lines": 0, "hidden_lines": 4}, lines[0])
    assert desk.mappings() == []

    desk.edit("show", lines)

    assert desk.paragraph("2")["hidden"] is False and desk.outline() == START


def test_attach_up_into_hidden_paragraph_allowed(client: TestClient) -> None:
    desk = _procedure(client)
    desk.edit("hide", desk.lines_of(desk.paragraph("1")["id"]))
    assert desk.paragraph("1")["hidden"] is True

    desk.edit("attach_up", [desk.line("Alpha")])

    first = desk.read()["paragraphs"][0]
    assert desk.outline()[0] == ("1", ["1. Purpose", "Purpose line one.", "2. Procedure", "Alpha step text."])
    assert (first["hidden"], first["head_line_id"]) == (False, desk.line("2. Procedure"))


def test_span_across_paragraphs_only_hide(client: TestClient) -> None:
    desk = _procedure(client)
    span = [desk.line("Purpose line one."), desk.line("Alpha")]

    refused = [desk.post(op, span) for op in ("attach_up", "send_down", "new_paragraph")]
    hidden = desk.post("hide", span)

    assert [_code(response) for response in refused] == [(422, "paragraph_edit_span")] * 3
    assert hidden.status_code == 200, hidden.text
    assert desk.outline() == START


def test_new_paragraph_reads_a_six_part_number(client: TestClient) -> None:
    # 6~8마디 조항을 앞 문단에 붙였다가 다시 새 문단으로 열면 번호 · 수준이 돌아온다(예전 한계 5마디에서는 번호 없는 문단이 됐다)
    desk = Desk(client)
    desk.upload(build_docx(
        h("6 Procedure") + h("6.1 Prepare", 2) + h("6.1.2 Check", 3) + h("6.1.2.1 Detail", 3) + h("6.1.2.1.1 Deeper", 3)
        + p("Deeper step text.") + h("6.1.2.1.1.1 Deepest", 3) + p("Deepest step text."),
        styles=STYLES,
    ))
    assert (desk.paragraph("6.1.2.1.1.1")["level"], desk.paragraph("6.1.2.1.1.1")["label_kind"]) == (6, "clause")

    desk.edit("attach_up", [desk.line("6.1.2.1.1.1 Deepest"), desk.line("Deepest step text.")])
    assert [label for label, _ in desk.outline()][-1] == "6.1.2.1.1"
    desk.edit("new_paragraph", [desk.line("6.1.2.1.1.1 Deepest")])

    assert desk.outline()[-1] == ("6.1.2.1.1.1", ["6.1.2.1.1.1 Deepest", "Deepest step text."])
    made = desk.paragraph("6.1.2.1.1.1")
    assert (made["label_kind"], made["level"]) == ("clause", 6)


def test_first_last_and_head_refusals(client: TestClient) -> None:
    desk = _procedure(client)

    first = desk.post("attach_up", [desk.line("Purpose line one.")])
    last = desk.post("send_down", [desk.line("Keep the records.")])
    head = desk.post("new_paragraph", [desk.line("2. Procedure")])

    assert [_code(response) for response in (first, last, head)] == [
        (422, "paragraph_edit_first"), (422, "paragraph_edit_last"), (422, "paragraph_edit_head"),
    ]
    assert desk.outline() == START


def _drop_ids(document: dict) -> dict:
    """id를 뺀 문서 꼴 — 두 쪽의 같은 조작 결과를 견준다."""
    position = {paragraph["id"]: index for index, paragraph in enumerate(document["paragraphs"])}
    return {
        "paragraphs": [
            {key: value for key, value in paragraph.items() if key not in ("id", "head_line_id")} for paragraph in document["paragraphs"]
        ],
        "lines": [
            {**{key: value for key, value in line.items() if key not in ("id", "paragraph_id")}, "paragraph": position[line["paragraph_id"]]}
            for line in document["lines"]
        ],
    }


def test_same_ops_on_asis_and_tobe_documents(client: TestClient) -> None:
    desk = _procedure(client)
    asis, tobe = desk.docs[0], desk.upload(build_procedure(), "tobe")

    for doc in (asis, tobe):
        desk.edit("new_paragraph", [desk.line("Beta", doc)], doc=doc)
        desk.edit("send_down", [desk.line("Alpha", doc)], doc=doc)
        desk.edit("hide", [desk.line("Keep the records.", doc)], doc=doc)
        desk.edit("split_line", [desk.line("Gamma", doc)], doc=doc, at=len("Gamma "))

    assert _drop_ids(desk.read(asis)) == _drop_ids(desk.read(tobe))
    assert desk.outline(tobe) == [
        START[0], ("2", ["2. Procedure"]), ("", ["Alpha step text.", "Beta step text.", "Gamma", "step text."]), START[2],
    ]


def test_paragraphs_carry_the_menu_verdicts(client: TestClient) -> None:
    # 판정은 서버 한 곳(paragraph_edit) — 문단 행은 문단의 줄 전부(행 메뉴가 보내는 범위)로, 줄은 그 줄 하나로 같은 함수를 부른 값이다
    desk = _procedure(client)

    def flags(item: dict) -> tuple[bool, bool, bool]:
        return item["can_start"], item["can_attach_up"], item["can_send_down"]

    document = desk.read()
    lines = {line["text"]: line for line in document["lines"]}
    assert [flags(paragraph) for paragraph in document["paragraphs"]] == [
        (False, False, True), (False, True, True), (False, True, False),
    ]
    assert flags(lines["Alpha step text."]) == (True, True, True)
    assert flags(lines["2. Procedure"]) == (False, True, True)
    assert flags(lines["Purpose line one."]) == (True, False, True)
    # 행 메뉴는 문단 통째로 옮긴다 — 첫 줄이 든 범위라 행에서 새 문단은 늘 꺼진다
    assert all(not paragraph["can_start"] for paragraph in document["paragraphs"])

    desk.edit("hide", [desk.line("2. Procedure")])

    lines = {line["text"]: line for line in desk.read()["lines"]}
    assert flags(lines["Alpha step text."])[0] is False  # 새 대표 줄에서는 새 문단을 열 수 없다
    assert flags(lines["2. Procedure"])[0] is False  # 문단의 첫 줄


# --- 줄 손질 (§6.2) ---


def test_split_keeps_the_number_on_the_front_piece_and_join_takes_the_front_number(client: TestClient) -> None:
    desk = Desk(client, output_lang="ko")
    desk.upload(CASES["E_SPLIT"]())
    step = desk.line("1.3.1 합성")

    desk.edit("split_line", [step], at=len("1.3.1 합성 "))

    lines = {line["text"]: line for line in desk.read()["lines"]}
    front, back = lines["1.3.1 합성"], lines["필터를 교체한다."]
    assert (front["id"], front["number"], back["number"], front["edited"], back["edited"]) == (step, "1.3.1", None, True, True)
    assert desk.outline()[1] == ("1.3.1", ["1.3.1 합성", "필터를 교체한다.", "합성 필터 번호를 기록한다."])  # 조각은 같은 문단

    desk.edit("join_next", [step])

    again = next(line for line in desk.read()["lines"] if line["id"] == step)
    assert (again["number"], again["text"]) == ("1.3.1", "1.3.1 합성 필터를 교체한다.")
    assert desk.outline()[1] == ("1.3.1", ["1.3.1 합성 필터를 교체한다.", "합성 필터 번호를 기록한다."])
    assert desk.broken() == []


def test_split_by_sentence_is_one_edit_and_pieces_inherit_the_line_mapping(client: TestClient) -> None:
    desk = Desk(client)
    desk.upload(CASES["E_SENTENCES"]())
    step = desk.line("7.2.1 Clean")
    desk.save_mapping("line", step, {"kind": "deleted"})
    cuts = client.get(f"/api/bundles/{desk.bundle_id}/lines/{step}/sentence-cuts", headers={"X-Dev-User": "qa.member"}).json()["cuts"]
    edits = _count_edits(desk.docs[0])

    desk.edit("split_line", [step], cuts=cuts)

    texts = [line["text"] for line in desk.read()["lines"]]
    at = texts.index("7.2.1 Clean the synthetic nozzle.")
    assert texts[at:at + 3] == ["7.2.1 Clean the synthetic nozzle.", "Dry the synthetic nozzle.", "Record the synthetic lot."]
    pieces = [desk.line(text) for text in texts[at:at + 3]]
    assert pieces[0] == step
    assert sorted(source for _, kind, source, _, _ in desk.mappings() if kind == "line") == sorted(pieces)
    assert _count_edits(desk.docs[0]) == edits + 1


def test_split_and_join_refusals(client: TestClient) -> None:
    desk = Desk(client, output_lang="ko")
    desk.upload(CASES["E_SPLIT"]())
    step, follower, last = desk.line("1.3.1 합성"), desk.line("합성 필터 번호"), desk.line("1.3.2 Replace")
    tables = Desk(client)
    tables.upload(CASES["E_STEP_TABLE"]())
    procedure = _procedure(client)

    edge = desk.post("split_line", [step], at=len("1.3.1 합성 필터를 교체한다."))
    blank = desk.post("split_line", [step], at=len("1.3.1 합성 필터를 교체한다.") + 5)
    at_end = desk.post("split_line", [step], cuts=[len("1.3.1 합성 "), len("1.3.1 합성 필터를 교체한다.")])
    other_lang = desk.post("join_next", [follower, last])
    no_next = desk.post("join_next", [last])
    row_line = tables.post("split_line", [tables.line("Item | Value")], at=3)
    across_cells = tables.post("join_next", [tables.line("Record the cleaning"), tables.line("Synthetic criteria")])
    across_paragraphs = procedure.post("join_next", [procedure.line("Purpose line one.")])
    same_cell = tables.post("join_next", [tables.line("Clean the synthetic nozzle")])

    assert [_code(response) for response in (edge, blank, at_end)] == [(422, "split_at_edge")] * 3
    assert _code(other_lang) == (422, "join_language_differs")
    assert _code(no_next) == (422, "join_not_adjacent")
    assert _code(row_line) == (422, "line_not_editable")
    assert _code(across_cells) == (422, "join_not_adjacent")
    assert _code(across_paragraphs) == (422, "join_not_adjacent")  # 붙이기는 한 문단 안 — 다른 문단은 먼저 붙이기 · 보내기로
    assert same_cell.status_code == 200, same_cell.text  # 같은 칸 안의 두 문단은 붙는다


def test_lines_carry_the_split_and_join_verdicts(client: TestClient) -> None:
    # 메뉴의 Split here… · Join with next도 서버 판정(can_split · can_join) — 쓰기가 거절할 줄은 메뉴가 꺼져 있다(사용자 요청 2026-12-10)
    desk = Desk(client, output_lang="ko")
    desk.upload(CASES["E_SPLIT"]())
    tables = Desk(client)
    tables.upload(CASES["E_STEP_TABLE"]())
    procedure = _procedure(client)

    def flags(owner: Desk, text: str) -> tuple[bool, bool]:
        line = next(line for line in owner.read()["lines"] if line["text"].startswith(text))
        return line["can_split"], line["can_join"]

    assert flags(desk, "1.3.2 Replace")[1] is False  # 다음 같은 언어 줄이 없다
    assert flags(tables, "Item | Value") == (False, False)  # 행 줄은 나누지도 붙이지도 못한다
    assert flags(tables, "Record the cleaning")[1] is False  # 다음 같은 언어 줄이 다른 칸
    assert flags(procedure, "Purpose line one.") == (True, False)  # 다음 줄이 다른 문단
    assert flags(procedure, "Alpha step text.") == (True, True)
    assert flags(tables, "Clean the synthetic nozzle")[1] is True  # 같은 칸 안
    assert "noise_kind" not in procedure.read()["lines"][0]


def test_join_drops_the_back_line_mapping_only_with_confirm(client: TestClient) -> None:
    desk = _procedure(client)
    alpha, beta = desk.line("Alpha"), desk.line("Beta")
    desk.save_mapping("line", beta, {"kind": "deleted"})

    asked = desk.edit("join_next", [alpha])
    done = desk.edit("join_next", [alpha], confirm=True)

    assert (asked["applied"], asked["mappings_removed"]) == (False, 1)
    assert (done["applied"], done["mappings_removed"]) == (True, 1)
    assert desk.mappings() == []
    assert desk.outline()[1] == ("2", ["2. Procedure", "Alpha step text. Beta step text.", "Gamma step text."])


def test_icons_follow_their_text_and_leave_a_line_that_can_no_longer_host_them(client: TestClient) -> None:
    desk = Desk(client)
    desk.upload(CASES["E_ICON"]())

    def read_tokens() -> dict[str, list[int]]:
        return {line["text"]: [token["at"] for token in line["icon_tokens"]] for line in desk.read()["lines"] if line["icon_tokens"]}

    wipe = desk.line("Wipe the synthetic nozzle")
    assert read_tokens() == {"Wipe the synthetic nozzle carefully.": [len("Wipe the synthetic nozzle")]}

    desk.edit("split_line", [wipe], at=len("Wipe the "))
    assert read_tokens() == {"synthetic nozzle carefully.": [len("synthetic nozzle")]}  # 그 자리의 글이 든 뒤 조각이 갖는다
    desk.edit("join_next", [wipe])

    desk.edit("join_next", [desk.line("7.2 Cleaning"), wipe])

    # 붙인 줄은 문단을 여는 번호 줄이라 아이콘을 품지 못한다 — 뒤 글 줄 앞으로. 문단은 그 줄에서 다시 읽어 "7.2"
    assert desk.outline()[0] == ("7.2", ["7.2 Cleaning Wipe the synthetic nozzle carefully.", "Dry the synthetic nozzle."])
    assert read_tokens() == {"Dry the synthetic nozzle.": [0]}


def test_read_table_rows_makes_one_line_per_row_and_paragraphs_brings_the_lines_back(client: TestClient) -> None:
    desk = Desk(client)
    desk.upload(CASES["E_STEP_TABLE"]())
    start = desk.outline()

    desk.edit("read_table", [], table_index=0, read_as="rows")

    assert desk.outline() == [
        ("7", ["7. Procedure"]),
        ("7.2", ["7.2 Cleaning", "", "Step | Description | Criteria"]),
        ("7.2.1", [
            "7.2.1 | Clean the synthetic nozzle thoroughly before every run. | Record the cleaning in the synthetic logbook."
            " | Synthetic criteria",
            "", "Item | Value", "Pressure | Low",
        ]),
        ("7.2.2", ["7.2.2 | Open the synthetic valve slowly until the pressure settles. | Synthetic value"]),
        ("7.3", ["7.3 Records", "Keep the synthetic records."]),
    ]
    assert desk.broken() == []

    desk.edit("read_table", [], table_index=0, read_as="paragraphs")

    assert desk.outline() == start  # 처음 줄 · 문단 · label로 돌아간다
    assert [paragraph["label_kind"] for paragraph in desk.read()["paragraphs"]] == ["clause"] * 5


async def _find_frame_table(session: AsyncSession, document_id: int) -> int:
    return await session.scalar(
        select(LineTable.table_index).where(LineTable.document_id == document_id, LineTable.is_frame.is_(True)).limit(1)
    )


def test_read_table_refusals(client: TestClient) -> None:
    desk = Desk(client)
    desk.upload(CASES["E_STEP_TABLE"]())
    wi = Desk(client, output_lang="ko")
    wi.upload(build_tobe_wi(), "tobe", TOBE_WI_FILE_NAME)

    frame_index = run_in_session(lambda session: _find_frame_table(session, wi.docs[0]))

    not_band = desk.post("read_table", [], table_index=0, read_as="heading")
    missing = desk.post("read_table", [], table_index=99, read_as="rows")
    frame = wi.post("read_table", [], table_index=frame_index, read_as="rows")

    assert _code(not_band) == (422, "table_read_not_allowed")
    assert _code(missing) == (404, "line_not_found")
    assert _code(frame) == (422, "table_read_not_allowed")  # WI 틀 표는 표 읽기가 없다


def test_read_table_drops_line_mappings_only_with_confirm(client: TestClient) -> None:
    desk = Desk(client)
    desk.upload(CASES["E_STEP_TABLE"]())
    desk.save_mapping("line", desk.line("Item | Value"), {"kind": "deleted"})

    asked = desk.edit("read_table", [], table_index=1, read_as="paragraphs")
    done = desk.edit("read_table", [], table_index=1, read_as="paragraphs", confirm=True)

    assert (asked["applied"], asked["mappings_removed"]) == (False, 1)
    assert (done["applied"], done["mappings_removed"]) == (True, 1)
    assert desk.outline()[2][1][-4:] == ["Item", "Value", "Pressure", "Low"]
    assert desk.mappings() == []


def test_a_band_table_goes_back_to_a_table_and_to_a_band_again(client: TestClient) -> None:
    desk = Desk(client, output_lang="ko")
    desk.upload(GOLDEN["S_STEP_TABLE"]())
    start = [row[1:] for row in desk.stored_lines()]
    labels = [label for label, _ in desk.outline()]
    assert "7.2" in labels

    desk.edit("read_table", [], table_index=1, read_as="paragraphs")

    texts = [row[1] for row in desk.stored_lines()]
    assert "7.2" in texts and "합성 세척" in texts and "7.2 합성 세척" not in texts  # 띠 표의 칸이 제 줄이 된다
    assert _code(desk.post("read_table", [], table_index=1, read_as="rows")) == (422, "table_read_not_allowed")

    desk.edit("read_table", [], table_index=1, read_as="heading")

    assert [row[1:4] for row in desk.stored_lines()] == [row[:3] for row in start]
    assert [label for label, _ in desk.outline()] == labels


# --- 쓰기 꼴 · 경계 ---


def _count_edits(document_id: int) -> int:
    async def _load(session: AsyncSession) -> int:
        return await session.scalar(select(func.count()).select_from(StructureEdit).where(StructureEdit.document_id == document_id)) or 0

    return run_in_session(_load)


def _events(bundle_id: int) -> list[tuple[str, dict]]:
    async def _load(session: AsyncSession) -> list[tuple[str, dict]]:
        rows = await session.execute(
            select(BundleEvent.kind, BundleEvent.payload).where(BundleEvent.bundle_id == bundle_id).order_by(BundleEvent.id)
        )
        return [tuple(row) for row in rows]

    return run_in_session(_load)


def test_an_edit_bumps_the_revision_and_leaves_one_event_and_one_edit_row(client: TestClient) -> None:
    desk = _procedure(client)
    revision, events = desk.revision, len(_events(desk.bundle_id))

    result = desk.edit("new_paragraph", [desk.line("Beta")])

    assert desk.revision == revision + 1 and _count_edits(desk.docs[0]) == 1
    kind, payload = _events(desk.bundle_id)[-1]
    assert len(_events(desk.bundle_id)) == events + 1
    assert (kind, payload["edit_id"], payload["op"], payload["document_id"]) == (
        "paragraph.edit", result["edit_id"], "new_paragraph", desk.docs[0],
    )
    stored = run_in_session(lambda session: session.get(StructureEdit, result["edit_id"]))
    assert "Beta step text." not in str(stored.payload)  # 원문 글은 기록에 담지 않는다


def test_an_edit_that_changes_nothing_leaves_no_record(client: TestClient) -> None:
    desk = _procedure(client)
    revision = desk.revision

    result = desk.edit("show", [desk.line("Alpha")])  # 이미 보이는 줄

    assert (result["applied"], result["edit_id"], result["revision"]) == (True, None, revision)
    assert desk.revision == revision and _count_edits(desk.docs[0]) == 0


def test_edits_are_for_members_and_for_lines_of_that_document(client: TestClient) -> None:
    desk = _procedure(client)
    other = _procedure(client)
    alpha = desk.line("Alpha")

    outsider = desk.post("hide", [alpha], headers=OUTSIDER)
    foreign_line = desk.post("hide", [other.line("Alpha")])
    foreign_doc = desk.post("hide", [alpha], doc=other.docs[0])

    assert outsider.status_code == 404
    assert _code(foreign_line) == (404, "line_not_found")
    assert _code(foreign_doc) == (404, "document_not_found")


@pytest.mark.parametrize("body", [
    {"op": "merge"},
    {"op": "hide", "line_ids": []},
    {"op": "split_line"},
    {"op": "split_line", "payload": {"at": 3, "cuts": [3]}},
    {"op": "split_line", "payload": {"cuts": [5, 3]}},
    {"op": "join_next", "line_ids": [1, 2, 3]},
    {"op": "read_table", "payload": {"table_index": 0}},
    {"op": "hide", "payload": {"at": 3}},
    {"op": "hide", "extra": True},
])
def test_malformed_edits_are_rejected_at_the_boundary(client: TestClient, body: dict) -> None:
    desk = _procedure(client)
    alpha = desk.line("Alpha")
    request = {"document_id": desk.docs[0], "line_ids": [alpha], "base_revision": desk.revision, **body}

    response = client.post(f"/api/bundles/{desk.bundle_id}/paragraph-edits", json=request, headers={"X-Dev-User": "qa.member"})

    assert response.status_code == 422, response.text


def _list_start_slips(desk: Desk, doc: int | None = None) -> list[str]:
    """새 문단을 열 수 있다는 줄 가운데 그 문단의 대표 줄(보이는 첫 줄)보다 앞이거나 같은 것 — 열면 앞 문단에 숨은 줄만 남는다."""
    document = desk.read(doc)
    slips = []
    for paragraph in document["paragraphs"]:
        own = [line for line in document["lines"] if line["paragraph_id"] == paragraph["id"]]
        # 조작의 대표 줄(paragraphs.pick_head_line - 보이는 첫 줄). head_line_id는 행에 그리는 줄이라 글 없는 그림 줄이면 없다(pick_row_head_line)
        head = next((index for index, line in enumerate(own) if not line["hidden"]), None)
        if head is None:
            continue
        slips += [repr(line["text"]) for index, line in enumerate(own) if line["can_start"] and index <= head]
    return slips


def test_new_paragraph_is_refused_up_to_the_representative(client: TestClient) -> None:
    desk = _procedure(client)
    desk.edit("hide", [desk.line("2. Procedure"), desk.line("Alpha")])  # 대표 줄이 Beta — 앞은 숨은 줄뿐

    refused = desk.post("new_paragraph", [desk.line("Alpha")])

    assert _code(refused) == (422, "paragraph_edit_head")
    assert _list_start_slips(desk) == []
    assert desk.edit("new_paragraph", [desk.line("Gamma")])["applied"]  # 대표 줄 뒤는 된다


@pytest.mark.parametrize("case", ["E_STEP_TABLE", "S_STEP_TABLE", "WI"])
def test_no_line_before_the_representative_offers_a_new_paragraph(client: TestClient, case: str) -> None:
    desk = Desk(client)
    if case == "WI":
        desk.upload(build_tobe_wi(), "tobe", TOBE_WI_FILE_NAME)
    else:
        desk.upload((CASES.get(case) or GOLDEN[case])())

    assert _list_start_slips(desk) == []
