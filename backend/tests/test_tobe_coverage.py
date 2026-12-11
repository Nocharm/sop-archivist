"""남은 것 판정(tobe_coverage — 새로 더함 설계 §5) — 어느 To-be 문단을 세는지, As-is를 받았는지, 받은 문단에 새 줄이 있는지. 저장하지 않고
읽을 때 계산한다."""

import pytest
from fastapi.testclient import TestClient

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from scripts.synthetic_tobe import build_tobe_wi
from tests.access_helpers import add_grant
from tests.docx_factory import build_docx, p
from tests.golden.asis_cases import STYLES, h
from tests.tobe_only_helpers import MarkDesk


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


# "2"는 제목만 있고 아래 문단이 있다, "2.2"는 제목만 있고 아래가 없다, "2.3"은 번호 문장(제목이 아니다)이고 아래 문단이 있다
TREE = build_docx(
    h("1. Purpose") + p("Purpose line one.")
    + h("2. Procedure")
    + h("2.1. Check", 2) + p("Check the device before use.")
    + h("2.2. Clean", 2)
    + p("2.3. Read the display three times and write down every value.") + p("2.3.1. Read the first value.")
    + h("3. Records") + p("Keep the records."),
    styles=STYLES,
)


def test_counted_paragraphs_are_the_ones_with_their_own_text(client: TestClient) -> None:
    desk = MarkDesk(client, tobe=TREE)

    found = desk.remaining()

    # 제목만 있고 아래가 있는 "2"만 빠진다 — 문장인 2.3은 아래가 있어도 제 내용이 있다
    assert list(found) == ["1", "2.1", "2.2", "2.3", "2.3.1", "3"]
    assert found["1"] == ("paragraph", ["1. Purpose", "Purpose line one."])


def test_receiving_is_per_paragraph(client: TestClient) -> None:
    desk = MarkDesk(client, tobe=TREE)

    desk.send("2", "2")  # 윗문단만
    assert "2.1" in desk.remaining()

    desk.send("1", "1")  # 글이 같다
    assert "1" not in desk.remaining()


def test_a_line_target_receives_its_paragraph(client: TestClient) -> None:
    desk = MarkDesk(client)
    source = [{"kind": "paragraph", "id": desk.paragraph("1", "asis")}]

    desk.save({"op": "set", "sources": source, "targets": [{"kind": "line", "id": desk.line("Alpha")}]})

    # Alpha로 바로 왔다 — 나머지 두 줄은 새 줄이고, 제목 줄은 세지 않는다
    assert desk.remaining()["2"] == ("lines", ["Beta step text.", "Gamma step text."])


@pytest.mark.parametrize("mark", ["added", "no_row"])
def test_marked_paragraphs_do_not_remain(client: TestClient, mark: str) -> None:
    desk = MarkDesk(client)
    desk.insert_mark(mark, desk.paragraph("2"))

    assert list(desk.remaining()) == ["1", "3"]


def test_hidden_paragraphs_are_not_counted(client: TestClient) -> None:
    desk = MarkDesk(client)
    desk.desk.edit("hide", desk.desk.lines_of(desk.paragraph("2"), desk.tobe), doc=desk.tobe)

    assert list(desk.remaining()) == ["1", "3"]


def test_wi_front_tables_are_left_out_and_letters_stand_alone(client: TestClient) -> None:
    desk = MarkDesk(client, tobe=build_tobe_wi())
    before = desk.remaining()
    assert not {"Document Information", "Process Flow"} & set(before)
    assert before["A"][0] == "paragraph"

    # 표 줄에서 따로 연 문단이어도 Governing SOP 표는 세지 않는다
    desk.desk.edit("show", [desk.line("Document Information")], doc=desk.tobe)
    desk.desk.edit("new_paragraph", [desk.line("Governing SOP")], doc=desk.tobe)
    assert [item["title"] for item in desk.desk.read(desk.tobe)["paragraphs"] if item["title"].startswith("Governing SOP")]
    assert not [label for label in desk.remaining() if label.startswith("Governing SOP")]

    # 단계가 받아도 그 아래 A는 받은 것이 아니다
    letters = [label for label in desk.desk.read(desk.tobe)["paragraphs"] if label["label"] == "A" and not label["hidden"]]
    desk.send("1", "1.1")
    coverage = desk.get("/mappings")["coverage"]["documents"]
    assert [(item["document_id"], item["received"]) for item in coverage] == [(desk.tobe, 1)]
    assert len(letters) >= 1 and "A" in desk.remaining()


SIX = [f"{word} step for the pump is written here." for word in ("Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot")]


def _build_split_asis() -> bytes:
    return build_docx(
        h("1. First half") + "".join(p(text) for text in SIX[:3]) + h("2. Second half") + "".join(p(text) for text in SIX[3:]),
        styles=STYLES,
    )


def test_new_lines_join_every_asis(client: TestClient) -> None:
    # Review Focus 1: 둘이 나눠 덮었다 — 합쳐서 견준다. 하나를 빼면 그 줄들이 곧바로 새 줄이다
    desk = MarkDesk(client, asis=_build_split_asis(), tobe=build_docx(h("1. Pump") + "".join(p(text) for text in SIX), styles=STYLES))
    desk.send("1", "1")
    desk.send("2", "1")
    assert desk.remaining() == {}

    desk.save({"op": "clear", "sources": [{"kind": "paragraph", "id": desk.paragraph("2", "asis")}]})
    assert desk.remaining() == {"1": ("lines", SIX[3:])}

    desk.send("2", "1")
    assert desk.remaining() == {}


def test_new_lines_skip_title_and_marked(client: TestClient) -> None:
    asis = build_docx(h("1. Old name") + p("Keep the pump dry.") + h("2. Cleaning") + p("Clean the pump weekly."), styles=STYLES)
    tobe = build_docx(
        h("1. Brand new title") + p("Keep the pump dry.") + h("2. Cleaning") + p("Clean the pump weekly.") + p("Log every visit. Call QA first."),
        styles=STYLES,
    )
    desk = MarkDesk(client, asis=asis, tobe=tobe)
    desk.send("1", "1")
    desk.send("2", "2")
    assert desk.remaining() == {"2": ("lines", ["Log every visit. Call QA first."])}  # 제목만 다른 1은 새 줄이 없다

    line = desk.line("Log every visit.")
    desk.insert_mark("added", desk.paragraph("2"), line_id=line)
    assert desk.remaining() == {}

    desk.desk.edit("split_line", [line], doc=desk.tobe, at=len("Log every visit. "))
    # 나눈 조각은 원래 줄의 표시를 물려받는다(문단 조작의 지금 규칙) — 표시 없는 새 줄은 따로 만들어 본다
    desk.save({"op": "remove", "mapping_ids": [desk.mark_rows()[-1]["id"]]})
    assert desk.remaining() == {"2": ("lines", ["Call QA first."])}


def test_line_marks_do_not_cover_an_unreceived_paragraph(client: TestClient) -> None:
    desk = MarkDesk(client)
    source = {"kind": "paragraph", "id": desk.paragraph("1", "asis")}
    desk.save({"op": "set", "sources": [source], "targets": [{"kind": "line", "id": desk.line("Alpha")}]})
    for start in ("Beta", "Gamma"):
        desk.insert_mark("added", desk.paragraph("2"), line_id=desk.line(start))
    assert "2" not in desk.remaining()

    desk.save({"op": "clear", "sources": [source]})

    assert desk.remaining()["2"][0] == "paragraph"


def test_coverage_rides_on_every_mapping_answer(client: TestClient) -> None:
    desk = MarkDesk(client)
    sent = desk.send("1", "1")
    assert sent["coverage"] == {"documents": [{"document_id": desk.tobe, "received": 1, "total": 3}], "marks": []}

    desk.insert_mark("added", desk.paragraph("2"))
    desk.insert_mark("no_row", desk.paragraph("3"), line_id=desk.line("Keep the records."))
    desk.insert_mark("added", desk.paragraph("3"), line_id=desk.line("3. Records"))

    assert desk.get("/mappings")["coverage"]["marks"] == [  # 두 종류가 함께면 새로 더함이 이긴다
        {"paragraph_id": desk.paragraph("2"), "mark": "added"}, {"paragraph_id": desk.paragraph("3"), "mark": "added"},
    ]


def test_a_sentence_that_opens_the_paragraph_can_be_new(client: TestClient) -> None:
    # 번호 문장은 제목이 아니라 내용이다 — As-is에 없으면 새 줄로 나와야 Excel에서 빠지지 않는다
    gloves = "1.1 The operator shall wear gloves before opening the cover."
    desk = MarkDesk(
        client, asis=build_docx(h("1. Pump") + p("Keep the pump dry at all times."), styles=STYLES),
        tobe=build_docx(h("1. Pump") + p(gloves) + p("Keep the pump dry at all times."), styles=STYLES),
    )
    desk.send("1", "1.1")

    assert desk.remaining() == {"1.1": ("lines", [gloves])}


def test_a_paragraph_whose_asis_lines_all_left_has_only_new_lines(client: TestClient) -> None:
    desk = MarkDesk(client)
    desk.send("2", "2")
    source = desk.desk.read(desk.asis)
    lines = [line["id"] for line in source["lines"] if line["paragraph_id"] == desk.paragraph("2", "asis")]
    desk.save({
        "op": "set", "sources": [{"kind": "line", "id": line_id} for line_id in lines],
        "targets": [{"kind": "paragraph", "id": desk.paragraph("3")}],
    })

    assert desk.remaining()["2"] == ("lines", ["Alpha step text.", "Beta step text.", "Gamma step text."])


def test_only_the_wi_table_row_is_left_out(client: TestClient) -> None:
    text = "Governing SOP shall be reviewed yearly by QA."
    desk = MarkDesk(client, tobe=build_docx(h("1. Purpose") + p("Purpose line one.") + p(text) + p("Keep a log."), styles=STYLES))
    desk.desk.edit("new_paragraph", [desk.line("Governing")], doc=desk.tobe)

    assert text in desk.remaining()


def test_a_document_sent_elsewhere_piece_by_piece_leaves_its_target_open(client: TestClient) -> None:
    # 문서째 보낸 곳에 실제로 간 줄이 없다(문단이 모두 따로 갔다) — 제목뿐인 문단도 남은 것이고 실을 수 있다
    desk = MarkDesk(client, tobe=build_docx(h("1. Purpose") + p("Purpose line one.") + h("2. Cleaning") + h("3. Records") + p("Keep it."), styles=STYLES))
    desk.save({
        "op": "set", "sources": [{"kind": "document", "id": desk.asis}], "targets": [{"kind": "paragraph", "id": desk.paragraph("2")}],
    })
    for label in ("1", "2", "3"):
        desk.send(label, "1")

    assert desk.remaining()["2"] == ("lines", ["2. Cleaning"])
    desk.mark("added", "2")
    assert "2" not in desk.remaining()
