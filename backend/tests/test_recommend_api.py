"""섹션 추천 API와 점검 — 글이 거의 같은 묶음의 1순위(N8-AC1), 앞 묶음 가산(N8-AC2), 사람의 문서 거름(N8-AC3), 응답에 점수
없음(N8-AC4), 색인 캐시 무효화(N8-T4), evaluate_bundle(N8-T6), 구성원만 · 쓰기 없음."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import ingest, recommend
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import Document, Mapping, TobeNode
from app.sop.recommend import AxisDoc, evaluate_bundle, pick_allowed_docs
from scripts.synthetic_asis import RECOMMEND_DEMO_DOCUMENT
from scripts.synthetic_tobe import TOBE_SOP_FILE_NAME, TOBE_WI_FILE_NAME, build_tobe_sop, build_tobe_wi
from tests.access_helpers import add_grant, run_in_session
from tests.sop_helpers import ADMIN, OUTSIDER, OWNER, create_bundle, get_bundle

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


@pytest.fixture(autouse=True)
def permissions(clean_bundles: None, clean_directory: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    add_grant("user", "qa.member", permission="bundle.create")


@pytest.fixture(autouse=True)
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


@pytest.fixture(autouse=True)
def fresh_cache() -> Iterator[None]:
    # 시험마다 묶음을 지우고 다시 만든다 — sqlite가 id를 다시 쓰면 지난 시험의 색인을 집을 수 있다
    recommend.clear_index_cache()
    yield
    recommend.clear_index_cache()


def _upload(client: TestClient, bundle_id: int, data: bytes, name: str, side: str) -> int:
    response = client.post(
        f"/api/bundles/{bundle_id}/documents", data={"side": side}, files={"file": (name, data, DOCX_TYPE)}, headers=OWNER
    )
    assert response.status_code == 201, response.text
    return response.json()["document"]["id"]


class Desk:
    """영어 묶음 하나 — As-is 저울 점검(7.1~7.5, To-be WI의 단계 글을 옮겨 적음)과 To-be WI-QA-0201(Chapter 셋)."""

    def __init__(self, client: TestClient, *, with_sop: bool = False) -> None:
        self.client = client
        self.bundle_id = create_bundle(client, output_lang="en")["id"]
        self.asis = _upload(client, self.bundle_id, RECOMMEND_DEMO_DOCUMENT.build(), RECOMMEND_DEMO_DOCUMENT.file_name, "asis")
        self.wi = _upload(client, self.bundle_id, build_tobe_wi(), TOBE_WI_FILE_NAME, "tobe")
        self.sop = _upload(client, self.bundle_id, build_tobe_sop(), TOBE_SOP_FILE_NAME, "tobe") if with_sop else None
        asis = client.get(f"/api/bundles/{self.bundle_id}/asis", headers=OWNER).json()["documents"][0]
        self.groups = {group["key"]: group["id"] for group in asis["groups"]}
        tobe = client.get(f"/api/bundles/{self.bundle_id}/tobe", headers=OWNER).json()["documents"]
        self.nodes = {(document["id"], node["path"]): node["id"] for document in tobe for node in document["nodes"]}
        self.doc_of = {node["id"]: document["id"] for document in tobe for node in document["nodes"]}

    def node(self, path: str) -> int:
        return self.nodes[(self.wi, path)]

    def ask(self, *keys: str, tobe_doc_ids: list[int] | None = None, headers: dict[str, str] = OWNER):  # noqa: ANN201 — httpx 응답
        body: dict = {"group_ids": [self.groups[key] for key in keys]}
        if tobe_doc_ids is not None:
            body["tobe_doc_ids"] = tobe_doc_ids
        return self.client.post(f"/api/bundles/{self.bundle_id}/recommendations", json=body, headers=headers)

    def candidates(self, key: str, **kwargs: object) -> list[dict]:
        response = self.ask(key, **kwargs)  # type: ignore[arg-type]
        assert response.status_code == 200, response.text
        return response.json()["items"][0]["candidates"]

    def save(self, key: str, path: str) -> None:
        body = {
            "revision": get_bundle(self.client, self.bundle_id)["revision"],
            "ops": [{"op": "set", "sources": [{"kind": "group", "id": self.groups[key]}], "targets": [{"kind": "node", "node_id": self.node(path)}]}],
        }
        response = self.client.post(f"/api/bundles/{self.bundle_id}/mappings/save", json=body, headers=OWNER)
        assert response.status_code == 200, response.text


@pytest.fixture
def desk(client: TestClient) -> Desk:
    return Desk(client)


@pytest.fixture(params=[False, True], ids=["wi", "wi+sop"])
def either_desk(client: TestClient, request: pytest.FixtureRequest) -> Desk:
    """To-be WI만, 또는 SOP까지 — 배정 화면 스모크는 둘 다 올린 묶음에서 본다."""
    return Desk(client, with_sop=request.param)


@pytest.mark.parametrize(
    ("key", "path"), [("7.1", "ch1/1.1"), ("7.2", "ch1/1.2"), ("7.3", "ch2/2.1"), ("7.4", "ch3")]
)
def test_the_section_with_the_same_text_is_first(either_desk: Desk, key: str, path: str) -> None:
    found = either_desk.candidates(key)

    assert found[0] == {"node_id": either_desk.node(path), "basis": ["text"]}
    assert 1 <= len(found) <= 3


def test_the_previous_group_target_turns_an_unclear_group(either_desk: Desk) -> None:
    desk = either_desk
    before = desk.candidates("7.5")
    assert before[0]["node_id"] != desk.node("ch2/2.1")
    assert all("prev" not in candidate["basis"] for candidate in before)

    desk.save("7.4", "ch2/2.1")
    after = desk.candidates("7.5")

    assert after[0]["node_id"] == desk.node("ch2/2.1")
    assert "prev" in after[0]["basis"]


def test_a_previous_group_sent_to_a_tobe_group_lifts_the_prev_bonus_to_its_section(desk: Desk) -> None:
    # G1: 앞 묶음이 To-be 묶음(줄 마디 B)으로 갔으면 그 섹션(1.2)이 앞 묶음 가산 · 근거를 받는다 — 줄 마디 id는 색인 후보가 아니다
    before = desk.candidates("7.5")
    assert all("prev" not in candidate["basis"] for candidate in before)

    desk.save("7.4", "ch1/1.2/B")
    after = desk.candidates("7.5")

    assert any(candidate["node_id"] == desk.node("ch1/1.2") and "prev" in candidate["basis"] for candidate in after), after


def test_a_chosen_document_keeps_its_sections_only(client: TestClient) -> None:
    desk = Desk(client, with_sop=True)

    found = desk.candidates("7.1", tobe_doc_ids=[desk.sop])
    unfiltered = desk.candidates("7.1")

    assert found and {desk.doc_of[candidate["node_id"]] for candidate in found} == {desk.sop}
    assert unfiltered[0]["node_id"] == desk.node("ch1/1.1")
    # 이 묶음 것이 아닌 문서 id는 거름에 쓰지 않는다 — 남는 것이 없으면 거르지 않는다
    assert desk.candidates("7.1", tobe_doc_ids=[999_999]) == unfiltered


PLANT_A, PLANT_B, PLANT_C = 1, 2, 3  # 공장 값 id — 거름은 id만 견준다(axis.filter_candidates_with_flag)


def test_the_human_choice_wins_over_the_axis_filter() -> None:
    asis = AxisDoc(10, [PLANT_A], [])
    tobe = [AxisDoc(1, [PLANT_A], []), AxisDoc(2, [], []), AxisDoc(3, [PLANT_B], [])]

    assert pick_allowed_docs(asis, tobe, ()) == ({1, 2}, False)  # 공장이 빈 문서는 공통이라 통과
    assert pick_allowed_docs(asis, tobe, {3}) == ({3}, False)  # 사람이 Plant B 문서를 고르면 그 문서만
    assert pick_allowed_docs(asis, tobe, {2, 3}) == ({2}, False)
    assert pick_allowed_docs(AxisDoc(10, [PLANT_C], []), tobe[::2], ()) == ({1, 3}, True)  # 남는 것이 없으면 풀고 알린다


def _set_plants(plants: dict[int, list[int]]) -> None:
    async def write(session: AsyncSession) -> None:
        # 공장 값은 업로드가 읽거나 사람이 고른다(N07) — 여기서는 거름만 보려 문서 칸에 바로 적는다
        for document_id, ids in plants.items():
            await session.execute(update(Document).where(Document.id == document_id).values(axis_plants=ids))
        await session.commit()

    run_in_session(write)


def test_plant_a_asis_gets_no_plant_b_sections_unless_the_human_picks_that_document(client: TestClient) -> None:
    desk = Desk(client, with_sop=True)
    assert desk.sop is not None
    _set_plants({desk.asis: [PLANT_A], desk.wi: [PLANT_A], desk.sop: [PLANT_B]})
    keys = ["7.1", "7.2", "7.3", "7.4", "7.5"]

    plain = desk.ask(*keys).json()
    chosen = desk.ask(*keys, tobe_doc_ids=[desk.sop]).json()

    docs = {desk.doc_of[candidate["node_id"]] for item in plain["items"] for candidate in item["candidates"]}
    assert docs == {desk.wi} and plain["axis_relaxed"] is False  # Plant B 문서의 섹션은 후보에 없다(N8-AC3)
    chosen_docs = {desk.doc_of[candidate["node_id"]] for item in chosen["items"] for candidate in item["candidates"]}
    assert chosen_docs == {desk.sop}  # 사람이 고른 것이 이긴다

    _set_plants({desk.asis: [PLANT_C]})
    relaxed = desk.ask("7.1").json()
    assert relaxed["axis_relaxed"] is True and relaxed["items"][0]["candidates"][0]["node_id"] == desk.node("ch1/1.1")


def test_a_chosen_document_without_sections_gives_no_candidates(client: TestClient) -> None:
    desk = Desk(client, with_sop=True)

    async def drop_sections(session: AsyncSession) -> None:
        await session.execute(update(TobeNode).where(TobeNode.document_id == desk.sop).values(is_section=False))
        await session.commit()

    run_in_session(drop_sections)
    recommend.clear_index_cache()  # 나무는 고치지 않는 것이라 해시가 그대로다 — 시험만 색인을 다시 짓게 한다

    assert desk.candidates("7.1", tobe_doc_ids=[desk.sop]) == []  # 거름을 버리고 WI를 추천하지 않는다
    assert desk.candidates("7.1")[0]["node_id"] == desk.node("ch1/1.1")


def test_the_response_carries_no_score(desk: Desk) -> None:
    response = desk.ask("7.1", "7.2")

    body = response.json()
    assert set(body) == {"items", "axis_relaxed", "ai"}
    assert body["axis_relaxed"] is False and body["ai"] == {"state": "off"}
    assert [item["group_id"] for item in body["items"]] == [desk.groups["7.1"], desk.groups["7.2"]]
    for item in body["items"]:
        assert set(item) == {"group_id", "candidates", "deleted_hint", "ai_pending"} and item["deleted_hint"] is False  # N12-R7 Deleted? 칩
        assert item["ai_pending"] is False  # AI가 꺼져 있으면 기다릴 것이 없다(P4)
        for candidate in item["candidates"]:
            assert set(candidate) == {"node_id", "basis"}


def test_unknown_groups_are_left_out_and_the_request_is_capped(desk: Desk) -> None:
    url = f"/api/bundles/{desk.bundle_id}/recommendations"

    response = desk.client.post(url, json={"group_ids": [desk.groups["7.1"], 999_999]}, headers=OWNER)
    assert [item["group_id"] for item in response.json()["items"]] == [desk.groups["7.1"]]
    assert desk.client.post(url, json={"group_ids": list(range(1, 102))}, headers=OWNER).status_code == 422
    assert desk.client.post(url, json={"group_ids": [], "score": 1}, headers=OWNER).status_code == 422
    assert desk.client.post(url, json={"group_ids": []}, headers=OWNER).json()["items"] == []


def test_members_only_and_nothing_is_written(desk: Desk) -> None:
    revision = get_bundle(desk.client, desk.bundle_id)["revision"]

    assert desk.ask("7.1").status_code == 200
    assert desk.ask("7.1", headers=OUTSIDER).status_code == 404
    assert desk.ask("7.1", headers=ADMIN).status_code == 404
    assert get_bundle(desk.client, desk.bundle_id)["revision"] == revision


def test_the_index_is_built_again_when_a_tobe_document_is_added(desk: Desk, monkeypatch: pytest.MonkeyPatch) -> None:
    builds: list[int] = []
    real = recommend._build_index

    def spy(*args: object) -> object:
        builds.append(1)
        return real(*args)  # type: ignore[arg-type]

    monkeypatch.setattr(recommend, "_build_index", spy)
    desk.candidates("7.1")
    desk.candidates("7.2")
    assert len(builds) == 1  # 둘째 요청은 캐시

    sop = _upload(desk.client, desk.bundle_id, build_tobe_sop(), TOBE_SOP_FILE_NAME, "tobe")
    found = desk.candidates("7.1", tobe_doc_ids=[sop])

    assert len(builds) == 2
    assert found  # 새 문서의 섹션이 후보에 든다


# --- N8-T6 evaluate_bundle ---


def _evaluate(bundle_id: int) -> dict[str, int]:
    return run_in_session(lambda session: evaluate_bundle(session, bundle_id))


def test_evaluate_counts_the_confirmed_groups(desk: Desk) -> None:
    assert _evaluate(desk.bundle_id) == {"top1": 0, "top3": 0, "doc1": 0, "n": 0}
    for key, path in (("7.1", "ch1/1.1"), ("7.2", "ch1/1.2"), ("7.3", "ch2/2.1"), ("7.4", "ch3")):
        desk.save(key, path)
    revision = get_bundle(desk.client, desk.bundle_id)["revision"]

    assert _evaluate(desk.bundle_id) == {"top1": 4, "top3": 4, "doc1": 4, "n": 4}
    assert get_bundle(desk.client, desk.bundle_id)["revision"] == revision  # 쓰지 않는다

    desk.save("7.1", "ch3")  # 틀린 정답 — 세기는 하고 맞지는 않는다
    assert _evaluate(desk.bundle_id) == {"top1": 3, "top3": 3, "doc1": 4, "n": 4}


def test_evaluate_lifts_a_line_target_to_its_section(desk: Desk) -> None:
    async def add_line_mapping(session: AsyncSession) -> None:
        # 줄 마디(To-be 묶음, G1) 대상 — 점검이 섹션으로 올리는지 보려 행을 바로 넣는다
        session.add(Mapping(
            bundle_id=desk.bundle_id, source_kind="group", source_id=desk.groups["7.2"], target_kind="node",
            target_node_id=desk.node("ch1/1.2/B"), origin="human", created_by="qa.member", updated_by="qa.member",
        ))
        await session.commit()

    run_in_session(add_line_mapping)

    assert _evaluate(desk.bundle_id) == {"top1": 1, "top3": 1, "doc1": 1, "n": 1}


def test_evaluate_needs_the_ai_rankings_of_a_rank_eval_job(desk: Desk) -> None:
    # N13이 AI 칸을 이었다 — AI 순위는 rank_eval 작업이 물어 넘긴다(점검 함수는 AI를 부르지 않는다)
    with pytest.raises(ValueError, match="ai_rankings"):
        run_in_session(lambda session: evaluate_bundle(session, desk.bundle_id, use_ai=True))
