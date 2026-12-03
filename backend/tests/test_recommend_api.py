"""섹션 추천 API와 점검 — 글이 거의 같은 묶음의 1순위(N8-AC1), 앞 묶음 가산(N8-AC2), 사람의 문서 거름(N8-AC3), 응답에 점수
없음(N8-AC4), 색인 캐시 무효화(N8-T4), evaluate_bundle(N8-T6), 구성원만 · 쓰기 없음."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import ingest, recommend
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import Mapping
from app.sop.recommend import evaluate_bundle, pick_allowed_docs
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
        _upload(client, self.bundle_id, RECOMMEND_DEMO_DOCUMENT.build(), RECOMMEND_DEMO_DOCUMENT.file_name, "asis")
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


def test_a_chosen_document_keeps_its_sections_only(client: TestClient) -> None:
    desk = Desk(client, with_sop=True)

    found = desk.candidates("7.1", tobe_doc_ids=[desk.sop])
    unfiltered = desk.candidates("7.1")

    assert found and {desk.doc_of[candidate["node_id"]] for candidate in found} == {desk.sop}
    assert unfiltered[0]["node_id"] == desk.node("ch1/1.1")
    # 이 묶음 것이 아닌 문서 id는 거름에 쓰지 않는다 — 남는 것이 없으면 거르지 않는다
    assert desk.candidates("7.1", tobe_doc_ids=[999_999]) == unfiltered


def test_the_human_choice_wins_over_the_axis_filter(monkeypatch: pytest.MonkeyPatch) -> None:
    # 공장 거름(N07)이 Plant A 문서(1 · 2)만 남겨도, 사람이 Plant B 문서(3)를 고르면 그 문서만
    monkeypatch.setattr(recommend, "filter_docs_by_axis", lambda _asis, _tobe: ({1, 2}, False))

    assert pick_allowed_docs(10, {1, 2, 3}, ()) == ({1, 2}, False)
    assert pick_allowed_docs(10, {1, 2, 3}, {3}) == ({3}, False)
    assert pick_allowed_docs(10, {1, 2, 3}, {2, 3}) == ({2}, False)


def test_the_axis_seam_lets_every_document_through_for_now() -> None:
    assert recommend.filter_docs_by_axis(10, {1, 2}) == ({1, 2}, False)


def test_the_response_carries_no_score(desk: Desk) -> None:
    response = desk.ask("7.1", "7.2")

    body = response.json()
    assert set(body) == {"items", "axis_relaxed", "ai"}
    assert body["axis_relaxed"] is False and body["ai"] == {"state": "off"}
    assert [item["group_id"] for item in body["items"]] == [desk.groups["7.1"], desk.groups["7.2"]]
    for item in body["items"]:
        assert set(item) == {"group_id", "candidates"}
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
        # 줄 마디 대상은 1단계 저장이 받지 않는다(2단계 N15) — 점검이 섹션으로 올리는지 보려 행을 바로 넣는다
        session.add(Mapping(
            bundle_id=desk.bundle_id, source_kind="group", source_id=desk.groups["7.2"], target_kind="node",
            target_node_id=desk.node("ch1/1.2/B"), origin="human", created_by="qa.member", updated_by="qa.member",
        ))
        await session.commit()

    run_in_session(add_line_mapping)

    assert _evaluate(desk.bundle_id) == {"top1": 1, "top3": 1, "doc1": 1, "n": 1}


def test_evaluate_refuses_the_ai_rank_until_it_exists(desk: Desk) -> None:
    with pytest.raises(ValueError, match="N12"):
        run_in_session(lambda session: evaluate_bundle(session, desk.bundle_id, use_ai=True))
