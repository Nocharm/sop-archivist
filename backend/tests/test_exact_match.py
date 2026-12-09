"""Batch 보내기 — 글자까지 같은 섹션 판정(match_exact_sections)과 GET · POST /bundles/{id}/exact-matches(사용자 결정 2026-12-06).

합성 As-is(S_AC1)의 번호 묶음 7.4.1은 줄 셋이다. To-be WI는 코드로 짓는다 — 1.1 단계의 줄을 그 셋과 같게, 한 글자 다르게, 차례를 바꿔.
"""

from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from app.sop import ingest
from app.sop.exact_match import GroupText, SectionText, _Node, build_match_text, list_body_lines, match_exact_sections, read_title_match_text
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.unchanged_rules import make_compare_line
from scripts.synthetic_asis import build_balance_check_sop
from scripts.synthetic_tobe import TOBE_WI_SPEC, WiChapter, WiLine, WiStep, build_tobe_sop, build_tobe_wi, build_wi
from tests.access_helpers import add_grant
from tests.golden.asis_cases import CASES
from tests.sop_helpers import OUTSIDER, OWNER, create_bundle, get_bundle

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
FIRST, SECOND, THIRD = "합성 노즐을 점검한다.", "점검 결과를 기록지에 적는다.", "합성 노즐 마개를 연다."


# --- 판정 (순수) ---


class _L:
    def __init__(self, kind: str, text: str = "x") -> None:
        self.kind, self.text, self.is_noise, self.lang = kind, text, False, "ko"


def _text(*lines: str) -> str:
    return build_match_text(make_compare_line(None, "ko", line) for line in lines)


def test_the_match_text_drops_numbers_bullets_and_closing_periods_but_keeps_every_letter() -> None:
    assert _text("7.4.1 합성 노즐을 점검한다.", "• 점검 결과를 적는다") == _text("합성 노즐을 점검한다", "점검 결과를 적는다.")
    assert _text("합성 노즐을 점검한다.") != _text("합성 노즐을 점검했다.")
    # 줄은 빈칸 하나로 잇는다 — 마침표 없는 두 줄은 그 둘을 이은 한 줄과 같고, 글 가운데 마침표는 글자다
    assert _text("합성 노즐을 점검하고", "결과를 적는다") == _text("합성 노즐을 점검하고 결과를 적는다")
    assert _text("합성 노즐을 점검한다.", "결과를 적는다.") != _text("합성 노즐을 점검한다. 결과를 적는다.")


def test_one_section_with_the_same_text_is_a_candidate() -> None:
    text = _text(FIRST, SECOND)

    found = match_exact_sections([GroupText(1, "ko", text)], [SectionText(10, "ko", text), SectionText(11, "ko", _text(FIRST))])

    assert (found.matches, found.ambiguous) == ({1: 10}, frozenset())


def test_a_different_letter_or_order_is_not_a_candidate() -> None:
    sections = [SectionText(10, "ko", _text(FIRST, SECOND))]

    found = match_exact_sections([GroupText(1, "ko", _text(FIRST, "점검 결과를 기록지에 남긴다.")), GroupText(2, "ko", _text(SECOND, FIRST))], sections)

    assert (found.matches, found.ambiguous) == ({}, frozenset())


def test_two_sections_with_the_same_text_are_ambiguous() -> None:
    text = _text(FIRST, SECOND)

    found = match_exact_sections([GroupText(1, "ko", text)], [SectionText(10, "ko", text), SectionText(20, "ko", text)])

    assert (found.matches, found.ambiguous) == ({}, frozenset({1}))


def test_languages_are_compared_only_with_their_own_set() -> None:
    text = _text(FIRST, SECOND)

    found = match_exact_sections([GroupText(1, "en", text)], [SectionText(10, "ko", text)])

    assert found.matches == {}


def test_a_weak_text_is_neither_a_candidate_nor_ambiguous() -> None:
    weak = _text("N/A")

    found = match_exact_sections([GroupText(1, "ko", weak)], [SectionText(10, "ko", weak), SectionText(11, "ko", weak)])

    assert (found.matches, found.ambiguous) == ({}, frozenset())


# --- API ---


@pytest.fixture(autouse=True)
def permissions(clean_bundles: None, clean_directory: None, enforce: None, demo_access: None) -> None:
    add_grant("user", "qa.member", permission="bundle.create")


@pytest.fixture(autouse=True)
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


def _build_wi(doc_no: str, lines: tuple[str, str, str]) -> bytes:
    """1.1 단계의 줄이 lines(설명 행 · A · B)인 WI — 단계 이름은 As-is에 없는 글이다(마디 제목이라 견주지 않는다)."""
    note, a, b = lines
    step = WiStep("합성 새 단계 이름", "Synthetic new step", note, "Check the synthetic nozzle.", (WiLine("A", a, "Write the result."), WiLine("B", b, "Open the cap.")))
    chapter = WiChapter(
        number=1, title_ko="합성 세척 준비", title_en="Synthetic cleaning preparation", key_point_ko="합성 핵심이다.",
        key_point_en="Synthetic key point.", steps=(step,),
    )
    other = WiChapter(
        number=2, title_ko="합성 마무리", title_en="Synthetic finish", key_point_ko="합성 마무리 핵심.", key_point_en="Finish.",
        lines=(WiLine("A", "합성 다른 줄이다.", "Another line."),),
    )
    return build_wi(replace(TOBE_WI_SPEC, doc_no=doc_no, chapters=(chapter, other), has_icons=False))


SAME = (FIRST, SECOND, f"9.9 {THIRD}")  # 번호만 다른 줄은 같은 글이다
ONE_LETTER = (FIRST, "점검 결과를 기록지에 적는다!", THIRD)
SWAPPED = (SECOND, FIRST, THIRD)


class Desk:
    def __init__(self, client: TestClient, output_lang: str = "ko") -> None:
        self.client = client
        self.bundle_id = create_bundle(client, output_lang=output_lang)["id"]
        self.upload(CASES["S_AC1"](), "SYNTHETIC_SOP-QA-0101 AC1.docx", "asis")
        asis = client.get(f"/api/bundles/{self.bundle_id}/asis", headers=OWNER).json()["documents"][0]
        self.asis_id = asis["id"]
        self.groups = {group["key"]: group for group in asis["groups"]}

    def upload(self, data: bytes, name: str, side: str) -> dict:
        response = self.client.post(
            f"/api/bundles/{self.bundle_id}/documents", data={"side": side}, files={"file": (name, data, DOCX_TYPE)}, headers=OWNER,
        )
        assert response.status_code == 201, response.text
        return response.json()["document"]

    def add_wi(self, doc_no: str, lines: tuple[str, str, str]) -> dict[str, int]:
        document = self.upload(_build_wi(doc_no, lines), f"SYNTHETIC_{doc_no}.docx", "tobe")
        tobe = self.client.get(f"/api/bundles/{self.bundle_id}/tobe", headers=OWNER).json()["documents"]
        nodes = next(item for item in tobe if item["id"] == document["id"])["nodes"]
        return {"document_id": document["id"], **{node["path"]: node["id"] for node in nodes}}

    def matches(self, headers: dict[str, str] = OWNER):  # noqa: ANN201 -- httpx 응답
        return self.client.get(f"/api/bundles/{self.bundle_id}/exact-matches", headers=headers)

    def revision(self) -> int:
        return get_bundle(self.client, self.bundle_id)["revision"]

    def save(self, *ops: dict) -> dict:
        response = self.client.post(f"/api/bundles/{self.bundle_id}/mappings/save", headers=OWNER, json={"revision": self.revision(), "ops": list(ops)})
        assert response.status_code == 200, response.text
        return response.json()

    def send(self, items: list[dict], revision: int | None = None):  # noqa: ANN201 -- httpx 응답
        return self.client.post(
            f"/api/bundles/{self.bundle_id}/exact-matches/send", headers=OWNER,
            json={"revision": revision or self.revision(), "items": items},
        )

    def rows(self) -> list[dict]:
        return self.client.get(f"/api/bundles/{self.bundle_id}/mappings", headers=OWNER).json()["rows"]


def test_a_group_with_the_same_text_as_one_section_is_listed(client: TestClient) -> None:
    desk = Desk(client)
    wi = desk.add_wi("WI-QA-0301", SAME)
    desk.add_wi("WI-QA-0302", ONE_LETTER)

    out = desk.matches().json()

    group = desk.groups["7.4.1"]
    assert out["items"] == [{
        "group_id": group["id"], "group_key": "7.4.1", "heading": group["heading_text"], "document_id": desk.asis_id,
        "node_id": wi["ch1/1.1"], "tobe_document_id": wi["document_id"], "node_label": "1.1", "n_lines": 3,
    }]
    assert out["counts"] == {"candidates": 1, "ambiguous": 0}
    assert out["revision"] == desk.revision()


@pytest.mark.parametrize("lines", [ONE_LETTER, SWAPPED], ids=["one-letter", "swapped-order"])
def test_one_letter_or_another_order_is_not_listed(client: TestClient, lines: tuple[str, str, str]) -> None:
    desk = Desk(client)
    desk.add_wi("WI-QA-0301", lines)

    out = desk.matches().json()

    assert (out["items"], out["counts"]) == ([], {"candidates": 0, "ambiguous": 0})


def test_two_sections_with_the_same_text_are_only_counted(client: TestClient) -> None:
    desk = Desk(client)
    desk.add_wi("WI-QA-0301", SAME)
    desk.add_wi("WI-QA-0302", SAME)

    out = desk.matches().json()

    assert (out["items"], out["counts"]) == ([], {"candidates": 0, "ambiguous": 1})


def test_a_sent_or_inherited_group_is_not_listed(client: TestClient) -> None:
    desk = Desk(client)
    wi = desk.add_wi("WI-QA-0301", SAME)
    group = desk.groups["7.4.1"]

    desk.save({"op": "set", "sources": [{"kind": "document", "id": desk.asis_id}], "targets": [{"kind": "node", "node_id": wi["ch2"]}]})
    assert desk.matches().json()["items"] == []  # 문서째 보낸 대상을 물려받는다
    desk.save({"op": "clear", "sources": [{"kind": "document", "id": desk.asis_id}]})
    assert [item["group_id"] for item in desk.matches().json()["items"]] == [group["id"]]

    desk.save({"op": "set", "sources": [{"kind": "line", "id": group["lines"][1]["id"]}], "targets": [{"kind": "na"}]})
    assert desk.matches().json()["items"] == []  # 줄 하나를 보냈으면 보낸 묶음이다(Partial)


def test_the_output_language_picks_the_lines_that_are_compared(client: TestClient) -> None:
    # 영어 묶음 — 한글뿐인 As-is는 한글 줄을 대체 언어로 보이고, 그 줄은 To-be의 한글 세트와 견준다
    desk = Desk(client, output_lang="en")
    wi = desk.add_wi("WI-QA-0301", SAME)

    assert [item["node_id"] for item in desk.matches().json()["items"]] == [wi["ch1/1.1"]]


def test_send_saves_them_in_one_write_that_one_undo_takes_back(client: TestClient) -> None:
    desk = Desk(client)
    wi = desk.add_wi("WI-QA-0301", SAME)
    before = desk.revision()
    items = [{"group_id": item["group_id"], "node_id": item["node_id"]} for item in desk.matches().json()["items"]]

    response = desk.send(items)

    assert response.status_code == 200, response.text
    out = response.json()
    assert (out["sent"], out["skipped"], out["changed"], out["revision"]) == (1, 0, True, before + 1)
    [row] = desk.rows()
    assert (row["source_kind"], row["target_node_id"], row["origin"]) == ("group", wi["ch1/1.1"], "human")
    assert (row["unchanged"]["state"], row["change_summary"]) == ("same", "")  # 같은 글이라 Change summary는 비어 있다(N10)
    assert desk.matches().json()["items"] == []

    undone = client.post(f"/api/bundles/{desk.bundle_id}/mappings/undo", headers=OWNER, json={"revision": desk.revision()})
    assert undone.status_code == 200, undone.text
    assert desk.rows() == [] and len(desk.matches().json()["items"]) == 1


def test_send_skips_a_group_sent_in_between(client: TestClient) -> None:
    desk = Desk(client)
    wi = desk.add_wi("WI-QA-0301", SAME)
    items = [{"group_id": item["group_id"], "node_id": item["node_id"]} for item in desk.matches().json()["items"]]
    desk.save({"op": "set", "sources": [{"kind": "group", "id": desk.groups["7.4.1"]["id"]}], "targets": [{"kind": "node", "node_id": wi["ch2"]}]})
    revision = desk.revision()

    out = desk.send(items).json()

    assert (out["sent"], out["skipped"], out["changed"], out["revision"]) == (0, 1, False, revision)
    assert [row["target_node_id"] for row in desk.rows()] == [wi["ch2"]]


def test_send_checks_the_revision(client: TestClient) -> None:
    desk = Desk(client)
    desk.add_wi("WI-QA-0301", SAME)
    items = [{"group_id": item["group_id"], "node_id": item["node_id"]} for item in desk.matches().json()["items"]]

    response = desk.send(items, revision=desk.revision() + 5)

    assert response.status_code == 409 and response.json()["detail"]["code"] == "revision_conflict"


def test_only_members_read_the_list(client: TestClient) -> None:
    desk = Desk(client)

    assert desk.matches(OUTSIDER).status_code == 404


def test_the_balance_check_demo_has_7_3_same_as_wi_2_1(client: TestClient) -> None:
    """스모크(assign.mjs "Batch")가 기대는 자료 — 합성 저울 점검 As-is의 7.3은 WI-QA-0201 2.1과 영어 글이 같다(7.1 · 7.2 · 7.4는 다르다)."""
    bundle_id = create_bundle(client, output_lang="en")["id"]
    for data, name, side in (
        (build_balance_check_sop(), "SYNTHETIC_asis_balance_check.docx", "asis"),
        (build_tobe_wi(), "SYNTHETIC_tobe_WI-QA-0201.docx", "tobe"),
        (build_tobe_sop(), "SYNTHETIC_tobe_SOP-QA-0101.docx", "tobe"),
    ):
        response = client.post(f"/api/bundles/{bundle_id}/documents", data={"side": side}, files={"file": (name, data, DOCX_TYPE)}, headers=OWNER)
        assert response.status_code == 201, response.text
    wi = next(item for item in client.get(f"/api/bundles/{bundle_id}/tobe", headers=OWNER).json()["documents"] if item["doc_no"] == "WI-QA-0201")

    out = client.get(f"/api/bundles/{bundle_id}/exact-matches", headers=OWNER).json()

    nodes = {node["path"]: node["id"] for node in wi["nodes"]}
    assert [(item["group_key"], item["node_id"]) for item in out["items"]] == [("7.3", nodes["ch2/2.1"])]


# --- 제목으로 견주기 (1차 I, Q08-4 (c)) ---


def _node(level: str, label: str, parts: tuple[int | str, ...], title_ko: str, title_en: str) -> _Node:
    return _Node(
        id=1, document_id=1, parent_id=None, level=level, label=label, path=label, number_parts=parts, is_section=True,
        title_ko=title_ko, title_en=title_en,
    )


def test_a_title_only_section_compares_by_its_title_in_that_language() -> None:
    node = _node("step", "1.1", (1, 1), "합성 세척 준비", "Synthetic cleaning preparation")

    assert read_title_match_text(node, "ko") == _text("합성 세척 준비")
    assert read_title_match_text(node, "en") == build_match_text([make_compare_line(None, "en", "Synthetic cleaning preparation")])


def test_a_label_only_or_empty_title_is_not_compared() -> None:
    assert read_title_match_text(_node("part", "Appendix 1", (1,), "Appendix 1", "Appendix 1"), "en") == ""
    assert read_title_match_text(_node("clause", "6.2", (6, 2), "6.2", "6.2"), "en") == ""
    assert read_title_match_text(_node("step", "1.1", (1, 1), "", ""), "ko") == ""


def test_a_group_of_heading_lines_only_compares_by_them_and_a_group_with_body_does_not() -> None:
    heading_only = [(_L("heading", "합성 세척 준비"), False)]
    with_body = [(_L("heading", "합성 세척 준비"), False), (_L("sentence", "본문"), False)]

    assert [line.text for line in list_body_lines(heading_only)] == ["합성 세척 준비"]
    assert [line.text for line in list_body_lines(with_body)] == ["본문"]


def test_title_only_sections_follow_the_same_unique_and_ambiguous_rules() -> None:
    title = _text("합성 세척 준비")

    unique = match_exact_sections([GroupText(1, "ko", title)], [SectionText(10, "ko", title)])
    twice = match_exact_sections([GroupText(1, "ko", title)], [SectionText(10, "ko", title), SectionText(11, "ko", title)])

    assert (unique.matches, twice.matches, twice.ambiguous) == ({1: 10}, {}, frozenset({1}))


def test_a_heading_only_group_lists_against_a_title_only_section_and_not_against_a_section_with_lines(client: TestClient) -> None:
    desk = Desk(client)
    step = WiStep("합성 세척 준비", "Synthetic cleaning preparation", "", "")  # 줄이 없는 단계 — 제목만 있는 섹션
    chapter = WiChapter(
        number=1, title_ko="합성 첫 장", title_en="Synthetic first chapter", key_point_ko="합성 핵심이다.", key_point_en="Synthetic key point.",
        steps=(step,),
    )
    data = build_wi(replace(TOBE_WI_SPEC, doc_no="WI-QA-0311", chapters=(chapter,), has_icons=False))
    document = desk.upload(data, "SYNTHETIC_WI-QA-0311.docx", "tobe")
    nodes = {
        node["path"]: node["id"]
        for node in next(item for item in client.get(f"/api/bundles/{desk.bundle_id}/tobe", headers=OWNER).json()["documents"] if item["id"] == document["id"])["nodes"]
    }

    items = desk.matches().json()["items"]

    heading_group = desk.groups["7.4"]
    assert [(item["group_id"], item["node_id"]) for item in items] == [(heading_group["id"], nodes["ch1/1.1"])]
