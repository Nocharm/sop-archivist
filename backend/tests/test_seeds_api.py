"""정답표 씨앗 API(N13) — 씨앗 묶음 만들기 · 목록 · 지우기(R1), 미리보기의 꼴 A~D 머리 찾기(AC1), 합성 꼴 A 가져오기 수와 배정
결과(AC2 · T3), 줄 글자(AC3), 다시 가져오기의 사람 행 보존과 되돌리기 한 번(AC4 · T4), 압축 폭탄 검사가 openpyxl보다 먼저,
reference.manage 없으면 403 · 목록에 없음(AC6)."""

import json
import time
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import examples, ingest, recommend
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.recommend import ParentView, find_answer_section
from app.sop.models import Bundle, Mapping, MappingExample, SeedClear, SeedImport
from scripts.synthetic_answer_sheets import (
    ANSWER_LINES,
    DEFAULT_JUSTIFICATION,
    EXPECTED_COUNTS,
    EXPECTED_LAYOUTS,
    LAYOUTS,
    SEED_DEMO_DOCUMENTS,
    SEED_TITLE,
    build_answer_sheet,
    get_file_name,
)
from tests.access_helpers import add_grant, run_in_session
from tests.sop_helpers import OWNER, add_member, create_bundle, get_bundle

SEEDER = {"X-Dev-User": "qa.lead"}  # reference.manage를 받은 사람 — 씨앗 묶음을 만들면 owner다
DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


@pytest.fixture(autouse=True)
def permissions(clean_bundles: None, clean_directory: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    add_grant("user", "qa.lead", permission="reference.manage")
    add_grant("user", "qa.member", permission="bundle.create")


@pytest.fixture(autouse=True)
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


@pytest.fixture(autouse=True)
def fresh_caches() -> Iterator[None]:
    recommend.clear_index_cache()
    examples.clear_example_index()
    yield
    recommend.clear_index_cache()
    examples.clear_example_index()


class SeedDesk:
    """합성 씨앗 묶음 하나 — As-is SOP-QA-0114(7.1~7.5)와 To-be WI-QA-0201 · SOP-QA-0101."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        response = client.post("/api/admin/seeds", json={"title": SEED_TITLE, "output_lang": "en"}, headers=SEEDER)
        assert response.status_code == 201, response.text
        self.bundle_id = response.json()["id"]
        for document in SEED_DEMO_DOCUMENTS:
            uploaded = client.post(
                f"/api/bundles/{self.bundle_id}/documents", data={"side": document.side},
                files={"file": (document.file_name, document.build(), DOCX_TYPE)}, headers=SEEDER,
            )
            assert uploaded.status_code == 201, uploaded.text
        asis = client.get(f"/api/bundles/{self.bundle_id}/asis", headers=SEEDER).json()["documents"][0]
        self.groups = {group["key"]: group["id"] for group in asis["groups"]}
        self.lines = {line["id"]: line for group in asis["groups"] for line in group["lines"]}  # 출력 언어(en)로 보이는 줄
        tobe = client.get(f"/api/bundles/{self.bundle_id}/tobe", headers=SEEDER).json()["documents"]
        self.nodes = {(document["doc_no"], node["path"]): node["id"] for document in tobe for node in document["nodes"]}

    def node(self, path: str) -> int:
        doc_no = "SOP-QA-0101" if path[0].isdigit() else "WI-QA-0201"
        return self.nodes[(doc_no, path)]

    @property
    def revision(self) -> int:
        return get_bundle(self.client, self.bundle_id, SEEDER)["revision"]

    def preview(self, data: bytes, name: str = get_file_name("A"), headers: dict[str, str] = SEEDER):  # noqa: ANN201 — httpx 응답
        return self.client.post(
            f"/api/admin/seeds/{self.bundle_id}/sheet", files={"file": (name, data, XLSX_TYPE)}, headers=headers
        )

    def import_sheet(self, data: bytes, layout: dict | None = None):  # noqa: ANN201 — httpx 응답
        if layout is None:
            preview = self.preview(data)
            assert preview.status_code == 200, preview.text
            layout = preview.json()["layout"]
        return self.client.post(
            f"/api/admin/seeds/{self.bundle_id}/import",
            data={"layout": json.dumps(layout), "revision": str(self.revision)},
            files={"file": (get_file_name("A"), data, XLSX_TYPE)}, headers=SEEDER,
        )

    def mappings(self) -> dict:
        response = self.client.get(f"/api/bundles/{self.bundle_id}/mappings", headers=SEEDER)
        assert response.status_code == 200, response.text
        return response.json()

    def group(self, key: str) -> dict:
        return next(group for group in self.mappings()["groups"] if group["id"] == self.groups[key])

    def line_id(self, text: str) -> int:
        return next(line_id for line_id, line in self.lines.items() if line["text"].endswith(text))


@pytest.fixture
def desk(client: TestClient) -> SeedDesk:
    return SeedDesk(client)


def _targets(items: list[dict]) -> set[tuple[str, int | None]]:
    return {(item["kind"], item["node_id"]) for item in items}


# --- N13-R1 씨앗 묶음 ---


def test_a_seed_bundle_is_an_ordinary_bundle_with_is_seed(client: TestClient, desk: SeedDesk) -> None:
    listed = client.get("/api/admin/seeds", headers=SEEDER).json()["seeds"]
    bundle = get_bundle(client, desk.bundle_id, SEEDER)

    assert [(seed["id"], seed["title"], seed["n_asis_docs"], seed["n_tobe_docs"]) for seed in listed] == [
        (desk.bundle_id, SEED_TITLE, 1, 2),
    ]
    assert (bundle["my_role"], bundle["output_lang"]) == ("owner", "en")  # 만든 사람이 owner, 문서 · 배정 화면은 보통 묶음과 같다
    assert run_in_session(lambda session: session.get(Bundle, desk.bundle_id)).is_seed is True


def test_deleting_a_seed_bundle_removes_it_whole(client: TestClient, desk: SeedDesk) -> None:
    assert desk.import_sheet(build_answer_sheet("A")).status_code == 200

    response = client.delete(f"/api/admin/seeds/{desk.bundle_id}", params={"revision": desk.revision}, headers=SEEDER)

    assert response.status_code == 204
    assert client.get("/api/admin/seeds", headers=SEEDER).json()["seeds"] == []

    async def _count(session: AsyncSession) -> list[int]:
        return [len((await session.scalars(select(model))).all()) for model in (Mapping, MappingExample, SeedImport)]

    assert run_in_session(_count) == [0, 0, 0]


def test_the_seed_routes_refuse_an_ordinary_bundle(client: TestClient) -> None:
    ordinary = create_bundle(client, output_lang="en")
    add_grant("user", "qa.member", permission="reference.manage")

    response = client.post(
        f"/api/admin/seeds/{ordinary['id']}/sheet", files={"file": ("x.xlsx", build_answer_sheet("A"), XLSX_TYPE)}, headers=OWNER
    )

    assert (response.status_code, response.json()["detail"]["code"]) == (404, "seed_not_found")


# --- N13-AC1 미리보기 ---


@pytest.mark.parametrize("layout", LAYOUTS)
def test_the_preview_finds_each_synthetic_layout(desk: SeedDesk, layout: str) -> None:
    response = desk.preview(build_answer_sheet(layout), get_file_name(layout))

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["layout"] == EXPECTED_LAYOUTS[layout]
    assert (body["issues"], body["n_rows"], body["file_name"]) == ([], len(ANSWER_LINES), get_file_name(layout))
    assert body["required_roles"] == ["asis_doc", "tobe_doc", "tobe_step"]
    first = body["preview"][0]["cells"]
    columns = body["layout"]["columns"]
    assert (first[columns["asis_doc"]], first[columns["asis_text"]]) == ("SOP-QA-0114", ANSWER_LINES[0].text)
    assert body["headers"][columns["tobe_doc"]] in ("Doc No.", "Document No.", "신규 매핑")


def test_the_preview_writes_nothing(desk: SeedDesk) -> None:
    revision = desk.revision

    desk.preview(build_answer_sheet("A"))

    assert desk.revision == revision
    assert desk.mappings()["rows"] == []


# --- N13-AC2 · AC3 · T3 가져오기 ---


def test_importing_layout_a_counts_and_assigns_like_the_generator(desk: SeedDesk) -> None:
    response = desk.import_sheet(build_answer_sheet("A"))

    assert response.status_code == 200, response.text
    body = response.json()
    counts = {key: body["record"][key] for key in EXPECTED_COUNTS}
    assert counts == EXPECTED_COUNTS
    assert [(item["reason"]) for item in body["unmatched"]] == ["doc", "asis", "tobe"]
    assert body["record"]["sha256"] and body["record"]["file_name"] == get_file_name("A")
    # 7.1: 두 줄이 같은 섹션 → 묶음 매핑 하나(줄 글자 C, N13-AC3)
    group_71 = desk.group("7.1")
    assert (group_71["state"], _targets(group_71["targets"])) == ("assigned", {("node", desk.node("ch1/1.1"))})
    row_71 = next(row for row in desk.mappings()["rows"] if row["source_kind"] == "group" and row["source_id"] == desk.groups["7.1"])
    assert (row_71["origin"], row_71["seed_line_label"]) == ("seed", "C")
    # 7.3: 줄 글자 C(Chapter 2, 2.1)는 2.1에 묶음 C가 없어 섹션 ch2/2.1, 조금 다른 글은 3-gram 코사인으로 맞춘다
    assert _targets(desk.group("7.3")["targets"]) == {("node", desk.node("ch2/2.1"))}
    # 7.2: 1:다 줄은 WI 단계와 SOP 조항 둘 — 줄 매핑
    group_72 = desk.group("7.2")
    press = desk.line_id("Press the zero key and confirm that the display shows 0.0000 g.")
    assert _targets(group_72["line_targets"][str(press)]) == {("node", desk.node("ch1/1.2")), ("node", desk.node("6.1"))}
    # 7.4: 글 칸이 빈 줄은 묶음째(6.1.2 → 6.1로 올림), 다른 대상의 줄만 줄 매핑
    group_74 = desk.group("7.4")
    wipe = desk.line_id("Wipe the pan with a dry wipe and discard it in the designated bin.")
    assert _targets(group_74["targets"]) == {("node", desk.node("6.1"))}
    assert _targets(group_74["line_targets"][str(wipe)]) == {("node", desk.node("ch3"))}
    # 7.5: 삭제 줄과 부록으로 간 제목 줄, 머리 줄(front)은 범위 밖
    group_75 = desk.group("7.5")
    assert _targets(group_75["line_targets"][str(desk.line_id("Tell the supervisor and keep the record."))]) == {("deleted", None)}
    assert _targets(desk.group("(front)")["targets"]) == {("na", None)}


def test_justifications_and_change_summaries_land_on_the_bundle_and_rows(client: TestClient, desk: SeedDesk) -> None:
    desk.import_sheet(build_answer_sheet("A"))

    rows = desk.mappings()["rows"]
    press = desk.line_id("Press the zero key and confirm that the display shows 0.0000 g.")
    wait = desk.line_id("Wait until the display is stable.")

    assert get_bundle(client, desk.bundle_id, SEEDER)["default_justification"] == DEFAULT_JUSTIFICATION
    assert {row["justification_extra"] for row in rows if row["source_id"] == press} == {"Split between WI and SOP."}
    shortened = next(row for row in rows if row["source_id"] == wait)
    assert (shortened["change_summary"], shortened["unchanged_override"]) == ("Shortened.", "changed")
    # 묶음 사유와 같은 글도 행에 그대로 둔다 - Excel Justification은 행의 사유만 싣는다(사용자 결정 2026-12-06)
    assert any(row["justification_extra"] == DEFAULT_JUSTIFICATION for row in rows)


def test_a_long_shared_justification_is_kept_whole_on_the_bundle_and_cut_at_the_row_limit(client: TestClient, desk: SeedDesk) -> None:
    long_text = "Shared reason. " * 100  # 1,500자 — 묶음 사유 상한(2,000) 안, 줄 사유 상한(1,000) 밖
    lines = [type(line)(**{**line.__dict__, "justification": long_text.strip()}) for line in ANSWER_LINES]

    assert desk.import_sheet(build_answer_sheet("A", lines)).status_code == 200

    assert get_bundle(client, desk.bundle_id, SEEDER)["default_justification"] == long_text.strip()
    assert all(row["justification_extra"] == long_text.strip()[:1000] for row in desk.mappings()["rows"])


def test_the_import_refreshes_the_seed_examples(client: TestClient, desk: SeedDesk) -> None:
    desk.import_sheet(build_answer_sheet("A"))

    seed = client.get("/api/admin/seeds", headers=SEEDER).json()["seeds"][0]
    sources = run_in_session(lambda session: _list_example_sources(session, desk.bundle_id))

    assert seed["n_examples"] > 0 and set(sources) == {"seed"}
    assert seed["imports"][0]["matched"] == EXPECTED_COUNTS["matched"]


async def _list_example_sources(session: AsyncSession, bundle_id: int) -> list[str]:
    return list(await session.scalars(select(MappingExample.source).where(MappingExample.bundle_id == bundle_id)))


def test_an_incomplete_layout_is_refused(desk: SeedDesk) -> None:
    layout = {"header_row": 6, "columns": {"asis_doc": "B", "asis_text": "E"}}

    response = desk.import_sheet(build_answer_sheet("A"), layout)

    assert response.status_code == 422
    assert response.json()["detail"] == {"code": "seed_layout_incomplete", "roles": ["tobe_doc", "tobe_step"]}


# --- N13-AC4 · T4 다시 가져오기 · 되돌리기 ---


def test_a_second_import_keeps_human_rows_and_replaces_seed_rows(client: TestClient, desk: SeedDesk) -> None:
    desk.import_sheet(build_answer_sheet("A"))
    saved = client.post(f"/api/bundles/{desk.bundle_id}/mappings/save", json={
        "revision": desk.revision,
        "ops": [{"op": "set", "sources": [{"kind": "group", "id": desk.groups["7.3"]}], "targets": [{"kind": "node", "node_id": desk.node("ch3")}]}],
    }, headers=SEEDER)
    assert saved.status_code == 200, saved.text
    changed = [
        line if line.step != "7.1" else type(line)(**{**line.__dict__, "tobe_step": "Chapter 2 (2.1)", "target": ("ch2/2.1",)})
        for line in ANSWER_LINES
    ]

    response = desk.import_sheet(build_answer_sheet("A", changed))

    assert response.status_code == 200, response.text
    assert response.json()["kept_human_groups"] == 1
    group_73 = desk.group("7.3")
    assert _targets(group_73["targets"]) == {("node", desk.node("ch3"))}
    assert {row["origin"] for row in desk.mappings()["rows"] if row["source_id"] == desk.groups["7.3"]} == {"human"}
    assert _targets(desk.group("7.1")["targets"]) == {("node", desk.node("ch2/2.1"))}  # 씨앗 행만 바뀐다


def test_a_person_editing_a_seed_rows_text_keeps_it_through_a_second_import(client: TestClient, desk: SeedDesk) -> None:
    desk.import_sheet(build_answer_sheet("A"))
    row = next(row for row in desk.mappings()["rows"] if row["source_kind"] == "group" and row["source_id"] == desk.groups["7.1"])
    saved = client.post(f"/api/bundles/{desk.bundle_id}/mappings/save", json={
        "revision": desk.revision, "ops": [{"op": "edit", "mapping_id": row["id"], "justification_extra": "HUMAN NOTE"}],
    }, headers=SEEDER)
    assert saved.status_code == 200, saved.text

    response = desk.import_sheet(build_answer_sheet("A"))

    assert response.status_code == 200, response.text
    rows = [row for row in desk.mappings()["rows"] if row["source_id"] == desk.groups["7.1"]]
    assert [(row["origin"], row["justification_extra"]) for row in rows] == [("human", "HUMAN NOTE")]  # 고친 행은 사람 행이 된다
    assert response.json()["kept_human_groups"] == 1


def _save(client: TestClient, desk: SeedDesk, *ops: dict):  # noqa: ANN202 — httpx 응답
    response = client.post(
        f"/api/bundles/{desk.bundle_id}/mappings/save", json={"revision": desk.revision, "ops": list(ops)}, headers=SEEDER
    )
    assert response.status_code == 200, response.text
    return response


def _rows_of(desk: SeedDesk, kind: str, source_id: int) -> list[dict]:
    return [row for row in desk.mappings()["rows"] if (row["source_kind"], row["source_id"]) == (kind, source_id)]


def _moved_71(target: str) -> bytes:
    """7.1을 다른 섹션으로 보내는 정답표 — 다시 가져오기가 씨앗 답을 새로 썼는지(바뀌었는지) 보려고."""
    changed = [
        line if line.step != "7.1" else type(line)(**{**line.__dict__, "tobe_step": "Chapter 2 (2.1)", "target": (target,)})
        for line in ANSWER_LINES
    ]
    return build_answer_sheet("A", changed)


def test_a_person_clearing_a_seed_group_keeps_it_empty_through_a_second_import(client: TestClient, desk: SeedDesk) -> None:
    # B2: 사람이 틀린 씨앗 답을 지우기(clear)로 고치면 행이 사라진다 — 그래도 "사람이 고침"이라 다시 가져와도 되살아나지 않는다
    desk.import_sheet(build_answer_sheet("A"))
    assert _rows_of(desk, "group", desk.groups["7.1"])
    _save(client, desk, {"op": "clear", "sources": [{"kind": "group", "id": desk.groups["7.1"]}]})

    response = desk.import_sheet(build_answer_sheet("A"))

    assert response.status_code == 200, response.text
    assert _rows_of(desk, "group", desk.groups["7.1"]) == []
    assert desk.group("7.1")["targets"] == []
    assert response.json()["kept_human_groups"] == 1
    assert _rows_of(desk, "group", desk.groups["7.3"])  # 다른 묶음의 씨앗 답은 그대로 다시 쓴다


def test_a_person_clearing_a_seed_line_keeps_it_empty_through_a_second_import(client: TestClient, desk: SeedDesk) -> None:
    # 7.2는 줄 매핑 둘이다(둘째 줄이 1:다) — 줄 하나를 지우면 그 줄은 빈 채로, 같은 묶음의 다른 줄 씨앗 행은 지우지도 다시 쓰지도 않는다
    desk.import_sheet(build_answer_sheet("A"))
    cleared = desk.line_id("confirm that the display shows 0.0000 g.")
    kept = desk.line_id("Wait until the display is stable.")
    kept_before = _rows_of(desk, "line", kept)
    assert _rows_of(desk, "line", cleared) and kept_before
    _save(client, desk, {"op": "clear", "sources": [{"kind": "line", "id": cleared}]})

    response = desk.import_sheet(build_answer_sheet("A"))

    assert response.status_code == 200, response.text
    assert _rows_of(desk, "line", cleared) == []
    assert [row["id"] for row in _rows_of(desk, "line", kept)] == [row["id"] for row in kept_before]
    assert response.json()["kept_human_groups"] == 1


def test_a_person_choosing_another_section_for_a_seed_line_keeps_it_through_a_second_import(
    client: TestClient, desk: SeedDesk
) -> None:
    # 회귀: 사람 행이 남는 고침(다른 섹션 고르기)은 전에도 지켜졌다 — 줄 단위 대상에서도
    desk.import_sheet(build_answer_sheet("A"))
    line_id = desk.line_id("Wait until the display is stable.")
    _save(client, desk, {
        "op": "set", "sources": [{"kind": "line", "id": line_id}], "targets": [{"kind": "node", "node_id": desk.node("ch3")}],
    })

    response = desk.import_sheet(build_answer_sheet("A"))

    assert response.status_code == 200, response.text
    rows = _rows_of(desk, "line", line_id)
    assert [(row["origin"], row["target_node_id"]) for row in rows] == [("human", desk.node("ch3"))]
    assert response.json()["kept_human_groups"] == 1


def test_undoing_a_clear_lets_the_next_import_refresh_the_seed_answer(client: TestClient, desk: SeedDesk) -> None:
    # 지우기를 되돌리면 "사람이 고침" 표시도 풀린다 — 다음 가져오기는 그 묶음의 씨앗 답을 새 정답표로 바꾼다
    desk.import_sheet(build_answer_sheet("A"))
    _save(client, desk, {"op": "clear", "sources": [{"kind": "group", "id": desk.groups["7.1"]}]})
    undone = client.post(f"/api/bundles/{desk.bundle_id}/mappings/undo", json={"revision": desk.revision}, headers=SEEDER)
    assert undone.status_code == 200, undone.text
    assert _targets(desk.group("7.1")["targets"]) == {("node", desk.node("ch1/1.1"))}

    response = desk.import_sheet(_moved_71("ch2/2.1"))

    assert response.status_code == 200, response.text
    assert response.json()["kept_human_groups"] == 0
    assert _targets(desk.group("7.1")["targets"]) == {("node", desk.node("ch2/2.1"))}


def test_a_clear_after_choosing_a_section_still_keeps_the_target_empty(client: TestClient, desk: SeedDesk) -> None:
    # 씨앗 답 → 사람이 다른 섹션(사람 행) → 사람이 지움(행 없음): 마지막 사람 뜻(빈 채)이 남는다 — 지운 행이 씨앗 행이 아니었어도
    desk.import_sheet(build_answer_sheet("A"))
    group = desk.groups["7.1"]
    _save(client, desk, {"op": "set", "sources": [{"kind": "group", "id": group}], "targets": [{"kind": "node", "node_id": desk.node("ch3")}]})
    _save(client, desk, {"op": "clear", "sources": [{"kind": "group", "id": group}]})

    response = desk.import_sheet(_moved_71("ch2/2.1"))

    assert response.status_code == 200, response.text
    assert _rows_of(desk, "group", group) == []
    assert response.json()["kept_human_groups"] == 1


def _count_seed_clears(bundle_id: int) -> int:
    async def _count(session: AsyncSession) -> int:
        return len((await session.scalars(select(SeedClear).where(SeedClear.bundle_id == bundle_id))).all())

    return run_in_session(_count)


def test_the_clear_mark_goes_with_the_asis_document(client: TestClient, desk: SeedDesk) -> None:
    # 대상은 FK가 아니다 — 문서를 지우면 매핑과 함께 그 문서 대상의 표시도 지운다(같은 id가 다른 대상에 다시 쓰여도 막지 않게)
    desk.import_sheet(build_answer_sheet("A"))
    _save(client, desk, {"op": "clear", "sources": [{"kind": "group", "id": desk.groups["7.1"]}]})
    assert _count_seed_clears(desk.bundle_id) == 1
    asis_doc = client.get(f"/api/bundles/{desk.bundle_id}/asis", headers=SEEDER).json()["documents"][0]["id"]

    response = client.delete(f"/api/documents/{asis_doc}?revision={desk.revision}", headers=SEEDER)

    assert response.status_code == 200, response.text
    assert _count_seed_clears(desk.bundle_id) == 0


def test_a_step_with_a_line_letter_falls_back_to_an_sop_clause(desk: SeedDesk) -> None:
    lines = [
        line if line.step != "7.4" or line.text else type(line)(**{**line.__dict__, "tobe_step": "6.1.B", "expect": "matched", "target": ("6.1",)})
        for line in ANSWER_LINES
    ]

    body = desk.import_sheet(build_answer_sheet("A", lines)).json()

    # SOP에는 Chapter가 없다 — `6.1.B`의 `6.1`은 조항 6.1(줄 글자 B는 남긴다)
    assert body["record"]["unmatched_tobe"] == 1 and body["record"]["relaxed"] == 0
    row = next(row for row in desk.mappings()["rows"] if row["source_kind"] == "group" and row["source_id"] == desk.groups["7.4"])
    assert (row["target_node_id"], row["seed_line_label"]) == (desk.node("6.1"), "B")


def _with_71_step(tobe_step: str) -> list:
    return [
        type(line)(**{**line.__dict__, "tobe_step": tobe_step}) if line.step == "7.1" else line for line in ANSWER_LINES
    ]


def _group_71_rows(desk: SeedDesk) -> dict[int, str]:
    return {
        row["target_node_id"]: row["seed_line_label"]
        for row in desk.mappings()["rows"] if row["source_kind"] == "group" and row["source_id"] == desk.groups["7.1"]
    }


def test_line_letters_go_to_the_to_be_groups_of_that_section_one_row_each(desk: SeedDesk) -> None:
    desk.import_sheet(build_answer_sheet("A", _with_71_step("A, B (Chapter 1, 1.1)")))

    # 1.1에 묶음 A · B가 있다 — 섹션이 아니라 묶음마다 행 하나
    assert _group_71_rows(desk) == {desk.node("ch1/1.1/A"): "A", desk.node("ch1/1.1/B"): "B"}


def test_a_line_letter_without_a_step_goes_to_the_group_of_that_chapter(desk: SeedDesk) -> None:
    lines = [
        type(line)(**{**line.__dict__, "tobe_step": "A (Chapter 2)"}) if line.step == "7.1" else line for line in ANSWER_LINES
    ]
    desk.import_sheet(build_answer_sheet("A", lines))

    assert _group_71_rows(desk) == {desk.node("ch2/2.1/A"): "A"}


def test_a_line_letter_without_a_group_in_that_section_keeps_the_section_and_the_memo(desk: SeedDesk) -> None:
    desk.import_sheet(build_answer_sheet("A", _with_71_step("B, C (Chapter 1, 1.2)")))

    # 1.2에는 묶음 B만 있다 — B는 묶음, C는 섹션 1.2 + 메모(묶음을 새로 만들지 않는다)
    assert _group_71_rows(desk) == {desk.node("ch1/1.2/B"): "B", desk.node("ch1/1.2"): "C"}


def test_a_group_target_is_lifted_to_its_section_when_the_recommendation_is_scored() -> None:
    views = {
        1: ParentView(1, None, "chapter", False),
        2: ParentView(2, 1, "step", True),
        3: ParentView(3, 2, "line", False),
    }

    assert find_answer_section(3, views) == 2
    assert find_answer_section(2, views) == 2


def test_one_undo_takes_the_whole_import_back(client: TestClient, desk: SeedDesk) -> None:
    desk.import_sheet(build_answer_sheet("A"))
    assert desk.mappings()["rows"]

    response = client.post(f"/api/bundles/{desk.bundle_id}/mappings/undo", json={"revision": desk.revision}, headers=SEEDER)

    assert response.status_code == 200, response.text
    assert desk.mappings()["rows"] == []
    again = client.post(f"/api/bundles/{desk.bundle_id}/mappings/undo", json={"revision": desk.revision}, headers=SEEDER)
    assert (again.status_code, again.json()["detail"]["code"]) == (422, "nothing_to_undo")


# --- 파일 안전 ---


def test_the_zip_check_runs_before_openpyxl(desk: SeedDesk, monkeypatch: pytest.MonkeyPatch) -> None:
    # 압축 폭탄 검사(extract.docx_reader.open_safe_zip, xlsx 상한)가 풀린 크기를 헤더로 먼저 본다 — 상한을 낮추면 openpyxl 전에 거절된다
    monkeypatch.setattr("app.sop.paragraph_excel.MAX_EXCEL_UNZIPPED_BYTES", 100)

    def refuse(*_: object, **__: object) -> None:
        raise AssertionError("openpyxl must not open an unchecked file")

    monkeypatch.setattr("app.sop.seeds.load_workbook", refuse)

    response = desk.preview(build_answer_sheet("A"))

    assert (response.status_code, response.json()["detail"]["code"]) == (422, "unsafe_zip")


def test_a_huge_step_cell_is_cut_and_counted_without_holding_the_import(desk: SeedDesk) -> None:
    huge = "1) " + " ".join(f"A (Chapter {n})" for n in range(1, 15000))  # 약 200 KB — 실제 정답표 칸이 아니다
    lines = [
        type(line)(**{**line.__dict__, "tobe_step": huge}) if line.step == "7.3" and line.expect == "unmatched_tobe" else line
        for line in ANSWER_LINES
    ]
    started = time.perf_counter()

    response = desk.import_sheet(build_answer_sheet("A", lines))

    assert response.status_code == 200, response.text
    assert time.perf_counter() - started < 10
    assert response.json()["record"]["unmatched_tobe"] == EXPECTED_COUNTS["unmatched_tobe"]
    tobe_row = next(row for row in response.json()["unmatched"] if row["reason"] == "tobe")
    assert len(tobe_row["value"]) <= 80


def test_an_import_with_a_stale_revision_is_refused_and_writes_nothing(desk: SeedDesk) -> None:
    data = build_answer_sheet("A")
    layout = desk.preview(data).json()["layout"]
    stale = desk.revision
    assert desk.import_sheet(data, layout).status_code == 200  # 다른 관리자가 먼저 가져왔다 — revision이 올랐다

    response = desk.client.post(
        f"/api/admin/seeds/{desk.bundle_id}/import", data={"layout": json.dumps(layout), "revision": str(stale)},
        files={"file": (get_file_name("A"), data, XLSX_TYPE)}, headers=SEEDER,
    )

    assert response.status_code == 409, response.text


def test_the_import_reads_the_sheet_without_holding_a_db_connection(desk: SeedDesk, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.db import engine
    from app.sop import seeds

    held: list[int] = []
    real = seeds.read_sheet_rows

    def watch(data: bytes) -> list[tuple[object, ...]]:
        held.append(engine.sync_engine.pool.checkedout())
        return real(data)

    monkeypatch.setattr(seeds, "read_sheet_rows", watch)
    data = build_answer_sheet("A")
    layout = desk.preview(data).json()["layout"]
    held.clear()

    assert desk.import_sheet(data, layout).status_code == 200

    assert held == [0]


def test_a_file_that_is_not_xlsx_is_unreadable(desk: SeedDesk) -> None:
    response = desk.preview(b"not a spreadsheet at all", "SYNTHETIC_bad.xlsx")

    assert response.status_code == 422
    assert response.json()["detail"] == {"code": "seed_sheet_unreadable", "reason": "not_xlsx"}


# --- N13-AC6 권한 ---


def test_without_reference_manage_the_seed_routes_are_403_and_seeds_are_not_listed(client: TestClient, desk: SeedDesk) -> None:
    for method, path in (
        ("GET", "/api/admin/seeds"),
        ("POST", "/api/admin/seeds"),
        ("DELETE", f"/api/admin/seeds/{desk.bundle_id}?revision=1"),
        ("POST", f"/api/admin/seeds/{desk.bundle_id}/sheet"),
        ("POST", f"/api/admin/seeds/{desk.bundle_id}/import"),
    ):
        response = client.request(method, path, headers=OWNER)
        assert (response.status_code, response.json()["detail"]) == (403, "missing permission: reference.manage"), path

    # 구성원이어도 reference.manage가 없으면 목록에는 없고(N01), 상세는 연다(사용자 결정 2026-12-04)
    add_member(client, desk.bundle_id, "qa.member", headers=SEEDER)
    assert desk.bundle_id not in [bundle["id"] for bundle in client.get("/api/bundles", headers=OWNER).json()]
    assert client.get(f"/api/bundles/{desk.bundle_id}", headers=OWNER).status_code == 200
    assert desk.bundle_id in [bundle["id"] for bundle in client.get("/api/bundles", headers=SEEDER).json()]
