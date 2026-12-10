"""줄 단위 매핑과 문단 조작(줄 단위 매핑 설계 §5.4 · §5.5) — 줄 대상은 줄을 따라가고, 나누면 조각마다 베끼고, 사라지는 줄 · 숨긴 줄의
행은 지워지며(두 쪽), 보이게 해도 돌아오지 않고, 되돌리기만 되살린다."""

import pytest
from fastapi.testclient import TestClient

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from tests.access_helpers import add_grant
from tests.paragraph_edit_cases import CASES
from tests.paragraph_edit_helpers import Desk, build_procedure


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


class Pair:
    """As-is · To-be 둘 다 합성 절차 문서(문단 "1" · "2" [Alpha, Beta, Gamma] · "3")."""

    def __init__(self, client: TestClient, tobe: bytes | None = None) -> None:
        self.desk = Desk(client)
        self.asis = self.desk.upload(build_procedure(), "asis")
        self.tobe = self.desk.upload(tobe or build_procedure(), "tobe", name="SYNTHETIC_WI-QA-0101 Edit.docx")

    def source(self, label: str) -> int:
        return self.desk.paragraph(label, self.asis)["id"]

    def tobe_line(self, start: str) -> int:
        return self.desk.line(start, self.tobe)

    def to_line(self, label: str, start: str) -> None:
        self.desk.save_mapping("paragraph", self.source(label), {"kind": "line", "id": self.tobe_line(start)})

    def to_paragraph(self, label: str, target: str) -> None:
        self.desk.save_mapping("paragraph", self.source(label), {"kind": "paragraph", "id": self.desk.paragraph(target, self.tobe)["id"]})

    def edit(self, op: str, line_ids: list[int], *, side: str = "tobe", **body: object) -> dict:
        return self.desk.edit(op, line_ids, doc=self.tobe if side == "tobe" else self.asis, **body)

    def line_targets(self) -> list[int | None]:
        return [line_id for *_, line_id in self.desk.targets()]


# --- 줄 대상은 줄을 따라간다 ---


def test_new_paragraph_keeps_line_target(client: TestClient) -> None:
    pair = Pair(client)
    beta = pair.tobe_line("Beta")
    pair.to_line("1", "Beta")

    done = pair.edit("new_paragraph", [beta])

    assert (done["applied"], done["mappings_removed"], done["mappings_following"]) == (True, 0, 0)
    assert pair.line_targets() == [beta]


def test_attach_up_keeps_line_target_drops_paragraph_target(client: TestClient) -> None:
    pair = Pair(client)
    keep = pair.tobe_line("Keep the records.")
    pair.to_paragraph("1", "3")
    pair.to_line("2", "Keep the records.")

    asked = pair.edit("attach_up", [pair.tobe_line("3. Records"), keep])
    done = pair.edit("attach_up", [pair.tobe_line("3. Records"), keep], confirm=True)

    assert (asked["applied"], asked["mappings_removed"], asked["mappings_following"]) == (False, 1, 1)
    assert (done["applied"], done["mappings_removed"], done["mappings_following"]) == (True, 1, 1)
    assert pair.desk.targets() == [("paragraph", pair.source("2"), "line", None, keep)]


def test_split_copies_line_target_to_pieces(client: TestClient) -> None:
    pair = Pair(client)
    alpha = pair.tobe_line("Alpha")
    pair.to_line("1", "Alpha")

    done = pair.edit("split_line", [alpha], at=len("Alpha "))

    back = pair.tobe_line("step text.")
    assert (done["applied"], done["mappings_removed"]) == (True, 0)
    assert sorted(pair.line_targets()) == sorted([alpha, back])
    assert {source for _, source, *_ in pair.desk.targets()} == {pair.source("1")}


def test_join_removes_back_line_target(client: TestClient) -> None:
    pair = Pair(client)
    pair.to_line("1", "Beta")

    asked = pair.edit("join_next", [pair.tobe_line("Alpha")])
    done = pair.edit("join_next", [pair.tobe_line("Alpha")], confirm=True)

    assert (asked["applied"], asked["mappings_removed"]) == (False, 1)
    assert (done["applied"], done["mappings_removed"]) == (True, 1)
    assert pair.desk.targets() == []


def test_read_table_removes_cell_targets(client: TestClient) -> None:
    pair = Pair(client, CASES["E_STEP_TABLE"]())
    pair.to_line("1", "Item | Value")

    asked = pair.edit("read_table", [], table_index=1, read_as="paragraphs")
    done = pair.edit("read_table", [], table_index=1, read_as="paragraphs", confirm=True)

    assert (asked["applied"], asked["mappings_removed"]) == (False, 1)
    assert (done["applied"], done["mappings_removed"]) == (True, 1)
    assert pair.desk.targets() == []


# --- 숨기기는 두 쪽 매핑을 지운다(사용자 결정 2026-12-10 — 확인 창 없이 토스트, 화면이 confirm을 실어 보낸다) ---


def test_hide_line_removes_line_targets_and_sources(client: TestClient) -> None:
    pair = Pair(client)
    asis_alpha = pair.desk.line("Alpha", pair.asis)
    pair.desk.save_mapping("line", asis_alpha, {"kind": "deleted"})
    pair.to_line("1", "Beta")

    asked = pair.edit("hide", [asis_alpha], side="asis")
    source_gone = pair.edit("hide", [asis_alpha], side="asis", confirm=True)
    target_gone = pair.edit("hide", [pair.tobe_line("Beta")], confirm=True)

    assert (asked["applied"], asked["mappings_removed"]) == (False, 1)
    assert (source_gone["applied"], source_gone["mappings_removed"]) == (True, 1)
    assert (target_gone["applied"], target_gone["mappings_removed"]) == (True, 1)
    assert pair.desk.targets() == []


def test_hide_one_line_keeps_paragraph_target(client: TestClient) -> None:
    pair = Pair(client)
    pair.to_paragraph("1", "2")
    pair.desk.save_mapping("paragraph", pair.source("2"), {"kind": "deleted"})
    before = pair.desk.targets()

    tobe_done = pair.edit("hide", [pair.tobe_line("Alpha")])
    asis_done = pair.edit("hide", [pair.desk.line("Alpha", pair.asis)], side="asis")

    assert [(done["applied"], done["mappings_removed"]) for done in (tobe_done, asis_done)] == [(True, 0)] * 2
    assert pair.desk.targets() == before


def test_hide_all_lines_removes_paragraph_rows(client: TestClient) -> None:
    pair = Pair(client)
    pair.desk.save_mapping("paragraph", pair.source("2"), {"kind": "deleted"})
    pair.to_paragraph("1", "3")

    source_gone = pair.edit("hide", pair.desk.lines_of(pair.source("2"), pair.asis), side="asis", confirm=True)
    target_gone = pair.edit("hide", pair.desk.lines_of(pair.desk.paragraph("3", pair.tobe)["id"], pair.tobe), confirm=True)

    assert (source_gone["applied"], source_gone["mappings_removed"]) == (True, 1)
    assert (target_gone["applied"], target_gone["mappings_removed"]) == (True, 1)
    assert pair.desk.targets() == []


def test_hide_document_level_only_removes_nothing(client: TestClient) -> None:
    # Review Focus 4: 문서째 보낸 행은 문단 · 줄의 행이 아니다 — 그 문서의 문단을 다 숨겨도 남는다
    pair = Pair(client)
    pair.desk.save_mapping("document", pair.asis, {"kind": "paragraph", "id": pair.desk.paragraph("2", pair.tobe)["id"]})
    before = pair.desk.targets()

    done = pair.edit("hide", pair.desk.lines_of(pair.source("1"), pair.asis), side="asis")

    assert (done["applied"], done["mappings_removed"]) == (True, 0)
    assert pair.desk.targets() == before


def test_show_does_not_restore(client: TestClient) -> None:
    pair = Pair(client)
    beta = pair.tobe_line("Beta")
    pair.to_line("1", "Beta")
    pair.edit("hide", [beta], confirm=True)

    done = pair.edit("show", [beta])

    assert (done["applied"], done["mappings_removed"]) == (True, 0)
    assert pair.desk.targets() == []


def test_title_take_over_drops_the_hidden_title_line_targets(client: TestClient) -> None:
    # 검토 지적: 제목 대체(새 문단 → 제목 줄 숨김)도 숨기기라 숨긴 제목 줄로 보낸 행을 지운다
    pair = Pair(client)
    title = pair.tobe_line("2. Procedure")
    pair.to_line("1", "2. Procedure")

    done = pair.edit("new_paragraph", [pair.tobe_line("Alpha")])

    assert (done["edits"], done["mappings_removed"]) == (2, 1)
    assert title not in pair.line_targets()


# --- 되돌리기 ---


def test_undo_of_show_conflicts_when_the_line_took_a_mapping(client: TestClient) -> None:
    # 검토 지적: 보이기를 되돌리면 줄이 다시 숨는다 — 그 사이 그 줄로 보냈으면 숨은 줄에 매핑이 남으니 409
    pair = Pair(client)
    beta = pair.tobe_line("Beta")
    pair.edit("hide", [beta])
    pair.edit("show", [beta])
    pair.to_line("1", "Beta")

    response = pair.desk.undo(doc=pair.tobe)

    assert (response.status_code, response.json()["detail"]["code"]) == (409, "undo_conflict")


def test_undo_hide_restores_mappings(client: TestClient) -> None:
    pair = Pair(client)
    beta = pair.tobe_line("Beta")
    pair.to_line("1", "Beta")
    pair.to_paragraph("3", "3")
    before = pair.desk.mappings()
    pair.edit("hide", [beta, *pair.desk.lines_of(pair.desk.paragraph("3", pair.tobe)["id"], pair.tobe)], confirm=True)
    assert pair.desk.targets() == []

    response = pair.desk.undo(doc=pair.tobe)

    assert response.status_code == 200, response.text
    assert pair.desk.mappings() == before


def test_undo_split_drops_copied_targets(client: TestClient) -> None:
    pair = Pair(client)
    alpha = pair.tobe_line("Alpha")
    pair.to_line("1", "Alpha")
    before = pair.desk.mappings()
    pair.edit("split_line", [alpha], at=len("Alpha "))

    response = pair.desk.undo(doc=pair.tobe)

    assert response.status_code == 200, response.text
    assert pair.desk.mappings() == before
    assert pair.line_targets() == [alpha]
