"""문단 추천 API — 글이 거의 같은 문단의 1순위(N8-AC1), 앞 문단 가산(N8-AC2), 사람의 문서 거름(N8-AC3), 응답에 점수
없음(N8-AC4), 색인 캐시 무효화(N8-T4), 후보 = 보이는 To-be 문단(한 문단 모델 §7), 구성원만 · 쓰기 없음."""

from collections.abc import Iterator

from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import ingest, recommend
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import DocLine, Document, StructureEdit
from app.sop.recommend import AxisDoc, pick_allowed_docs
from app.sop.section_rank import SectionEntry, build_section_index, normalize_score_text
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


def list_paths(document: dict) -> dict[str, int]:
    """보이는 문단마다 윗 문단 label을 이은 경로 → id(처음 나온 것) — WI는 "Chapter 1/1.1/A"."""
    paths: dict[str, int] = {}
    stack: list[tuple[int, str]] = []
    for paragraph in document["paragraphs"]:
        if paragraph["hidden"]:
            continue
        while stack and stack[-1][0] >= paragraph["level"]:
            stack.pop()
        stack.append((paragraph["level"], paragraph["label"]))
        paths.setdefault("/".join(label for _, label in stack), paragraph["id"])
    return paths


class Desk:
    """영어 묶음 하나 — As-is 저울 점검(7.1~7.5, To-be WI의 단계 글을 옮겨 적음)과 To-be WI-QA-0201(Chapter 셋)."""

    def __init__(self, client: TestClient, *, with_sop: bool = False) -> None:
        self.client = client
        self.bundle_id = create_bundle(client, output_lang="en")["id"]
        self.asis = _upload(client, self.bundle_id, RECOMMEND_DEMO_DOCUMENT.build(), RECOMMEND_DEMO_DOCUMENT.file_name, "asis")
        self.wi = _upload(client, self.bundle_id, build_tobe_wi(), TOBE_WI_FILE_NAME, "tobe")
        self.sop = _upload(client, self.bundle_id, build_tobe_sop(), TOBE_SOP_FILE_NAME, "tobe") if with_sop else None
        asis = self.read_side("asis")[0]
        self.paragraphs = {paragraph["label"]: paragraph["id"] for paragraph in asis["paragraphs"] if paragraph["label"]}
        # 첫 번호 앞의 줄들은 라벨 없는 첫 문단이다 — 시험은 v2 때 이름 그대로 "(front)"로 부른다
        self.paragraphs["(front)"] = next(paragraph["id"] for paragraph in asis["paragraphs"] if not paragraph["label"])
        self.asis_lines = asis["lines"]
        tobe = self.read_side("tobe")
        self.paths = {document["id"]: list_paths(document) for document in tobe}
        self.doc_of = {paragraph["id"]: document["id"] for document in tobe for paragraph in document["paragraphs"]}
        self.hidden = {paragraph["id"] for document in tobe for paragraph in document["paragraphs"] if paragraph["hidden"]}

    def read_side(self, side: str) -> list[dict]:
        response = self.client.get(f"/api/bundles/{self.bundle_id}/paragraphs", params={"side": side}, headers=OWNER)
        assert response.status_code == 200, response.text
        return response.json()["documents"]

    def tobe(self, path: str, document_id: int | None = None) -> int:
        return self.paths[document_id or self.wi][path]

    def ask(self, *keys: str, tobe_doc_ids: list[int] | None = None, headers: dict[str, str] = OWNER):  # noqa: ANN201 — httpx 응답
        body: dict = {"paragraph_ids": [self.paragraphs[key] for key in keys]}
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
            "ops": [{"op": "set", "sources": [{"kind": "paragraph", "id": self.paragraphs[key]}], "targets": [{"kind": "paragraph", "id": self.tobe(path)}]}],
        }
        response = self.client.post(f"/api/bundles/{self.bundle_id}/mappings/save", json=body, headers=OWNER)
        assert response.status_code == 200, response.text

    def hide_paragraphs(self, document_id: int, paragraph_ids: list[int] | None = None) -> None:
        """문단의 줄을 모두 숨기고(한 문단이 숨는 꼴) 구조 조작 기록 한 줄을 더한다 — 조작(스텝 4)이 줄 · 문단을 바꿀 때 남기는 흔적이다."""

        async def write(session: AsyncSession) -> None:
            where = DocLine.document_id == document_id
            if paragraph_ids is not None:
                where = where & DocLine.paragraph_id.in_(paragraph_ids)
            await session.execute(update(DocLine).where(where).values(hidden=True))
            session.add(StructureEdit(document_id=document_id, actor="qa.member", op="hide", payload={}))
            await session.commit()

        run_in_session(write)


@pytest.fixture
def desk(client: TestClient) -> Desk:
    return Desk(client)


@pytest.fixture(params=[False, True], ids=["wi", "wi+sop"])
def either_desk(client: TestClient, request: pytest.FixtureRequest) -> Desk:
    """To-be WI만, 또는 SOP까지 — 배정 화면 스모크는 둘 다 올린 묶음에서 본다."""
    return Desk(client, with_sop=request.param)


@pytest.mark.parametrize(
    ("key", "path", "heading"),
    [
        # As-is 조항은 단계 제목 + 본문 한 줄 + 글자 행 글이라 단계와 그 아래 글자 행이 둘 다 가깝다 — 작은 단위(글자 행)가 먼저, 단계는 뒤
        # (사용자 결정 2026-12-15). 7.2의 마지막 줄은 A · B 글을 이은 것이라 더 많이 겹치는 B가 먼저다
        ("7.1", "Chapter 1/1.1/A", "Chapter 1/1.1"), ("7.2", "Chapter 1/1.2/B", "Chapter 1/1.2"),
        ("7.3", "Chapter 2/2.1/A", "Chapter 2/2.1"), ("7.4", "Chapter 3/A", "Chapter 3"),  # 7.4는 글자 행 A와 같은 글로 시작한다
    ],
)
def test_the_smallest_paragraph_with_the_text_comes_before_its_heading(either_desk: Desk, key: str, path: str, heading: str) -> None:
    found = either_desk.candidates(key)

    assert (found[0]["paragraph_id"], found[0]["basis"]) == (either_desk.tobe(path), ["text"])
    assert either_desk.tobe(heading) in [candidate["paragraph_id"] for candidate in found[1:]]
    assert 1 <= len(found) <= 3


def test_each_candidate_carries_its_reason_lines(desk: Desk) -> None:
    # 근거 줄(사용자 결정 2026-12-15 줄 추천 Q1): 후보 To-be 문단 본문 가운데 As-is 본문과 가장 겹친 줄 — 그 문단의 줄이고 대표 줄은 아니다.
    # 7.1의 본문 "Look at the level indicator …"는 단계 1.1의 본문 줄이다. 1위 글자 행 A는 대표 줄이 곧 맞은 글이라 근거를 따로 내지 않는다
    tobe = {line["id"]: line for document in desk.read_side("tobe") for line in document["lines"]}
    heads = {paragraph["head_line_id"] for document in desk.read_side("tobe") for paragraph in document["paragraphs"]}

    found = {candidate["paragraph_id"]: candidate["reason_line_ids"] for candidate in desk.candidates("7.1")}

    assert found[desk.tobe("Chapter 1/1.1/A")] == []
    assert [tobe[line]["text"] for line in found[desk.tobe("Chapter 1/1.1")]] == ["Look at the level indicator of Instrument X."]
    for paragraph_id, lines in found.items():
        assert all(tobe[line]["paragraph_id"] == paragraph_id and line not in heads for line in lines)


def _read_query(texts: list[str], *, has_children: bool = False) -> str:
    """As-is 문단 하나(줄 글 차례대로)의 근거 줄 질문 글 — 문단 전체."""
    lines = [SimpleNamespace(id=at, kind="sentence", text=text, hidden=False, lang="en", number_hidden_len=0, label_kind="clause") for at, text in enumerate(texts, start=1)]
    return recommend._build_reason_query(recommend._ParagraphJob(1, "", set(), None, has_children=has_children), lines)


def test_a_one_line_clause_asks_with_that_line_and_a_heading_with_children_asks_nothing() -> None:
    # 번호 조항 한 줄(2.3)은 그 줄이 내용이다 — 대표 줄을 빼면 물을 글이 없어 근거 줄이 늘 비었다(사용자 보고 2026-12-16)
    assert _read_query(["Wipe the case with ethanol."]) == normalize_score_text("Wipe the case with ethanol.")
    assert _read_query(["Cleaning"], has_children=True) == ""  # 하위 문단이 있는 제목뿐인 문단은 전처럼 근거 줄이 없다
    assert _read_query(["Cleaning", "Wipe the case."]) == normalize_score_text("Wipe the case.")  # 본문이 있으면 대표 줄은 뺀다


def test_short_sections_offer_no_line_slot(desk: Desk) -> None:
    # 데모 WI의 문단은 본문이 짧다 — 근거 줄이 있어도 줄 칸(can_send_lines)은 내지 않는다(사용자 결정 2026-12-15 줄 추천 Q3 B)
    found = [candidate for key in ("7.1", "7.2", "7.3") for candidate in desk.candidates(key)]

    assert any(candidate["reason_line_ids"] for candidate in found)
    assert not any(candidate["can_send_lines"] for candidate in found)


def _reason_source(*body: str, is_object: bool = False) -> recommend._ReasonLines:
    texts = [normalize_score_text(text) for text in ("Decontamination", *body)]
    return recommend._ReasonLines([(10 + at, text) for at, text in enumerate(texts)], is_object)


LONG_INDEX = build_section_index([SectionEntry(1, 1, normalize_score_text("decontamination wipe the case remove the scrapped unit from the list"))])
LONG_BODY = ("Wipe the case with ethanol.", "Let it dry for 30 minutes.", "Remove the scrapped unit number from the equipment list.", "Close the lid.")


def test_a_long_text_section_offers_its_reason_lines() -> None:
    query = normalize_score_text("Remove the scrapped unit number from the equipment list.")

    reason = recommend._pick_reason(query, _reason_source(*LONG_BODY), LONG_INDEX, {})

    assert reason == recommend._Reason((13,), True)


def test_a_short_section_or_a_table_keeps_the_whole_section() -> None:
    query = normalize_score_text("Remove the scrapped unit number from the equipment list.")

    short = recommend._pick_reason(query, _reason_source(*LONG_BODY[1:]), LONG_INDEX, {})
    table = recommend._pick_reason(query, _reason_source(*LONG_BODY, is_object=True), LONG_INDEX, {})

    assert short.line_ids and not short.can_send_lines  # 본문 3줄 — 근거 줄만 짚는다
    assert table.line_ids and not table.can_send_lines  # 표 · 그림 문단은 줄로 보내지 않는다


def test_lines_the_ai_picked_replace_the_reason_lines() -> None:
    # 줄까지 고르기(사용자 결정 2026-12-15 줄 추천 Q6 B) — AI가 고른 본문 줄이 근거 줄 · 줄 칸을 대신한다(줄 칸은 can_send_ai_lines — 반 규칙 없음)
    query = normalize_score_text("Remove the scrapped unit number from the equipment list.")

    picked = recommend._pick_reason(query, _reason_source(*LONG_BODY), LONG_INDEX, {}, (14, 11))
    three = recommend._pick_reason(query, _reason_source(*LONG_BODY), LONG_INDEX, {}, (11, 12, 13))
    every = recommend._pick_reason(query, _reason_source(*LONG_BODY), LONG_INDEX, {}, (11, 12, 13, 14))
    gone = recommend._pick_reason(query, _reason_source(*LONG_BODY), LONG_INDEX, {}, (10, 99))
    table = recommend._pick_reason(query, _reason_source(*LONG_BODY, is_object=True), LONG_INDEX, {}, (11,))
    no_query = recommend._pick_reason("", _reason_source(*LONG_BODY), LONG_INDEX, {}, (12,))

    assert picked == recommend._Reason((11, 14), True, by_ai=True)  # 문서 차례
    assert three == recommend._Reason((11, 12, 13), True, by_ai=True)  # 반을 넘어도 AI가 일부라 답했으면 줄 칸(재점검)
    assert every == recommend._Reason((11, 12, 13, 14), False, by_ai=True)  # 본문 전부 — 문단째로
    assert gone == recommend._Reason((13,), True)  # 대표 줄 · 없는 줄뿐이면 서버 근거 줄
    assert table == recommend._Reason((11,), False, by_ai=True)
    assert no_query == recommend._Reason()  # 제목뿐인 As-is 문단은 AI가 골랐어도 근거 줄 · 줄 칸이 없다(Q1)


def test_an_ai_answer_of_no_lines_keeps_the_reason_line_but_not_the_slot() -> None:
    # AI가 줄을 보고 빈 목록("맞는 줄 없음 · 대부분")으로 답했으면 서버 근거 줄은 보이되 줄 칸은 끈다(재점검 2026-12-15)
    query = normalize_score_text("Remove the scrapped unit number from the equipment list.")

    said_none = recommend._pick_reason(query, _reason_source(*LONG_BODY), LONG_INDEX, {}, ())
    not_asked = recommend._pick_reason(query, _reason_source(*LONG_BODY), LONG_INDEX, {}, None)

    assert said_none == recommend._Reason((13,), False)
    assert not_asked == recommend._Reason((13,), True)


def test_candidates_are_visible_paragraphs(either_desk: Desk) -> None:
    # 영어 묶음의 To-be는 한글 줄이 숨어 있다 — 줄이 모두 숨은 문단(한글 Chapter · 단계 · 글자 행)은 어느 문서에서도 후보에 들지 않고,
    # 단계 · 글자 행처럼 어느 level의 문단이든 후보가 된다
    desk = either_desk
    assert desk.hidden  # 숨은 To-be 문단이 있어야 시험이 뜻이 있다
    seen: set[int] = set()
    for key in desk.paragraphs:
        for candidate in desk.candidates(key):
            seen.add(candidate["paragraph_id"])
            assert candidate["paragraph_id"] in desk.doc_of and candidate["paragraph_id"] not in desk.hidden

    letters = {desk.tobe(path) for path in ("Chapter 1/1.1/A", "Chapter 1/1.1/B", "Chapter 3/A", "Chapter 3/B")}
    assert seen & letters  # 글자 행(level 3)도 후보다 — 후보는 섹션만이 아니다


def test_hidden_paragraph_not_a_candidate(desk: Desk) -> None:
    first = desk.candidates("7.1")[0]["paragraph_id"]
    assert first == desk.tobe("Chapter 1/1.1/A")

    desk.hide_paragraphs(desk.wi, [first])  # 그 문단의 줄이 모두 숨는다 — 다음 요청이 색인을 다시 짓는다
    after = desk.candidates("7.1")

    assert first not in {candidate["paragraph_id"] for candidate in after}
    assert after  # 다른 문단이 후보로 남는다


def test_the_previous_paragraph_target_turns_an_unclear_paragraph(either_desk: Desk) -> None:
    desk = either_desk
    before = desk.candidates("7.5")
    assert all("prev" not in candidate["basis"] for candidate in before)

    desk.save("7.4", "Chapter 2/2.1")
    after = desk.candidates("7.5")

    # 글이 거의 겹치지 않는 문단이라 1순위는 아니지만 앞 문단의 대상이 가산 · 근거 prev를 받아 후보에 든다
    turned = [candidate for candidate in after if candidate["paragraph_id"] == desk.tobe("Chapter 2/2.1")]
    assert len(turned) == 1 and "prev" in turned[0]["basis"], after


def test_the_previous_paragraph_sent_to_a_letter_paragraph_gets_the_bonus_on_that_paragraph(desk: Desk) -> None:
    # 후보가 모든 보이는 문단이라 앞 문단의 대상이 글자 행(1.2의 B)이어도 섹션으로 올리지 않고 그 문단이 가산 · 근거를 받는다
    before = desk.candidates("7.5")
    assert all("prev" not in candidate["basis"] for candidate in before)

    desk.save("7.4", "Chapter 1/1.2/B")
    after = desk.candidates("7.5")

    assert any(candidate["paragraph_id"] == desk.tobe("Chapter 1/1.2/B") and "prev" in candidate["basis"] for candidate in after), after
    assert all(candidate["paragraph_id"] != desk.tobe("Chapter 1/1.2") or "prev" not in candidate["basis"] for candidate in after)


def test_a_chosen_document_keeps_its_paragraphs_only(client: TestClient) -> None:
    desk = Desk(client, with_sop=True)

    found = desk.candidates("7.1", tobe_doc_ids=[desk.sop])
    unfiltered = desk.candidates("7.1")

    assert found and {desk.doc_of[candidate["paragraph_id"]] for candidate in found} == {desk.sop}
    assert unfiltered[0]["paragraph_id"] == desk.tobe("Chapter 1/1.1/A")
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


def test_plant_a_asis_gets_no_plant_b_paragraphs_unless_the_human_picks_that_document(client: TestClient) -> None:
    desk = Desk(client, with_sop=True)
    assert desk.sop is not None
    _set_plants({desk.asis: [PLANT_A], desk.wi: [PLANT_A], desk.sop: [PLANT_B]})
    keys = ["7.1", "7.2", "7.3", "7.4", "7.5"]

    plain = desk.ask(*keys).json()
    chosen = desk.ask(*keys, tobe_doc_ids=[desk.sop]).json()

    docs = {desk.doc_of[candidate["paragraph_id"]] for item in plain["items"] for candidate in item["candidates"]}
    assert docs == {desk.wi} and plain["axis_relaxed"] is False  # Plant B 문서의 문단은 후보에 없다(N8-AC3)
    chosen_docs = {desk.doc_of[candidate["paragraph_id"]] for item in chosen["items"] for candidate in item["candidates"]}
    assert chosen_docs == {desk.sop}  # 사람이 고른 것이 이긴다

    _set_plants({desk.asis: [PLANT_C]})
    relaxed = desk.ask("7.1").json()
    assert relaxed["axis_relaxed"] is True and relaxed["items"][0]["candidates"][0]["paragraph_id"] == desk.tobe("Chapter 1/1.1/A")


def test_a_chosen_document_without_visible_paragraphs_gives_no_candidates(client: TestClient) -> None:
    desk = Desk(client, with_sop=True)
    assert desk.sop is not None
    desk.hide_paragraphs(desk.sop)  # SOP의 줄이 모두 숨는다

    assert desk.candidates("7.1", tobe_doc_ids=[desk.sop]) == []  # 거름을 버리고 WI를 추천하지 않는다
    assert desk.candidates("7.1")[0]["paragraph_id"] == desk.tobe("Chapter 1/1.1/A")


def test_the_response_carries_no_score(desk: Desk) -> None:
    response = desk.ask("7.1", "7.2")

    body = response.json()
    assert set(body) == {"items", "axis_relaxed", "ai"}
    assert body["axis_relaxed"] is False and body["ai"] == {"state": "off"}
    assert [item["paragraph_id"] for item in body["items"]] == [desk.paragraphs["7.1"], desk.paragraphs["7.2"]]
    for item in body["items"]:
        assert set(item) == {"paragraph_id", "line_ids", "candidates", "deleted_hint", "ai_pending", "ai_stale", "ai_model", "ai_switched_from"} and item["deleted_hint"] is False  # N12-R7 Deleted? 칩
        assert item["line_ids"] == []  # 문단 전체로 낸 항목 — 고른 줄 항목만 줄을 싣는다
        assert item["ai_model"] == ""  # 점수가 아니라 AI 순위를 낸 모델 이름 — AI가 꺼져 있으면 빈 값
        assert item["ai_pending"] is False  # AI가 꺼져 있으면 기다릴 것이 없다(P4)
        for candidate in item["candidates"]:
            assert set(candidate) == {"paragraph_id", "basis", "reason_line_ids", "can_send_lines", "reason_by_ai"}  # 근거 줄은 줄 id뿐 — 점수가 아니다


def test_unknown_paragraphs_are_left_out_and_the_request_is_capped(desk: Desk) -> None:
    url = f"/api/bundles/{desk.bundle_id}/recommendations"

    response = desk.client.post(url, json={"paragraph_ids": [desk.paragraphs["7.1"], 999_999]}, headers=OWNER)
    assert [item["paragraph_id"] for item in response.json()["items"]] == [desk.paragraphs["7.1"]]
    assert desk.client.post(url, json={"paragraph_ids": list(range(1, 102))}, headers=OWNER).status_code == 422
    assert desk.client.post(url, json={"paragraph_ids": [], "score": 1}, headers=OWNER).status_code == 422
    assert desk.client.post(url, json={"paragraph_ids": []}, headers=OWNER).json()["items"] == []


def test_members_only_and_nothing_is_written(desk: Desk) -> None:
    revision = get_bundle(desk.client, desk.bundle_id)["revision"]

    assert desk.ask("7.1").status_code == 200
    assert desk.ask("7.1", headers=OUTSIDER).status_code == 404
    assert desk.ask("7.1", headers=ADMIN).status_code == 404
    assert get_bundle(desk.client, desk.bundle_id)["revision"] == revision


def test_the_index_is_built_again_when_a_tobe_document_is_added(desk: Desk, monkeypatch: pytest.MonkeyPatch) -> None:
    builds: list[int] = []
    real = recommend._build_index

    def spy(*args: object, **kwargs: object) -> object:
        builds.append(1)
        return real(*args, **kwargs)  # type: ignore[arg-type]

    monkeypatch.setattr(recommend, "_build_index", spy)
    desk.candidates("7.1")
    desk.candidates("7.2")
    assert len(builds) == 1  # 둘째 요청은 캐시

    sop = _upload(desk.client, desk.bundle_id, build_tobe_sop(), TOBE_SOP_FILE_NAME, "tobe")
    found = desk.candidates("7.1", tobe_doc_ids=[sop])

    assert len(builds) == 2
    assert found  # 새 문서의 문단이 후보에 든다


def test_index_hash_changes_after_structure_edit(desk: Desk, monkeypatch: pytest.MonkeyPatch) -> None:
    # 구조 조작은 structure_edits에 한 줄을 남긴다(조작 id 목록이 해시에 든다) — 그 줄만 직접 넣어도 다음 요청이 색인을 다시 짓는다
    builds: list[int] = []
    real = recommend._build_index

    def spy(*args: object, **kwargs: object) -> object:
        builds.append(1)
        return real(*args, **kwargs)  # type: ignore[arg-type]

    monkeypatch.setattr(recommend, "_build_index", spy)
    desk.candidates("7.1")
    desk.candidates("7.1")
    assert len(builds) == 1

    async def insert_edit(session: AsyncSession) -> None:
        session.add(StructureEdit(document_id=desk.wi, actor="qa.member", op="new_paragraph", payload={}))
        await session.commit()

    run_in_session(insert_edit)
    desk.candidates("7.1")
    assert len(builds) == 2

    run_in_session(insert_edit)  # 조작이 하나 더 — 되돌려 지워지는 것도 id 목록이 바뀌는 것이라 같다
    desk.candidates("7.1")
    assert len(builds) == 3


# --- 고른 줄(사용자 결정 2026-12-14) ---


def _line_id(desk: Desk, text: str) -> int:
    return next(line["id"] for line in desk.asis_lines if line["text"] == text)


def _ask_lines(desk: Desk, key: str, line_ids: list[int], *, with_paragraph: bool = True) -> list[dict]:
    body = {
        "paragraph_ids": [desk.paragraphs[key]] if with_paragraph else [],
        "line_pick": {"paragraph_id": desk.paragraphs[key], "line_ids": line_ids},
    }
    response = desk.client.post(f"/api/bundles/{desk.bundle_id}/recommendations", json=body, headers=OWNER)
    assert response.status_code == 200, response.text
    return response.json()["items"]


def test_a_line_pick_ranks_only_the_picked_lines(desk: Desk) -> None:
    line = _line_id(desk, "Write the displayed value on the record sheet.")

    whole, picked = _ask_lines(desk, "7.3", [line])

    assert whole["paragraph_id"] == picked["paragraph_id"] == desk.paragraphs["7.3"]
    assert whole["line_ids"] == [] and picked["line_ids"] == [line]
    # 문단 전체는 제목(시료 무게 재기)까지 견주어 단계 2.1이 글자 행 A 다음 후보지만, 고른 줄은 그 줄 글만 견주어 단계 제목이 후보에 없다
    whole_ids = [candidate["paragraph_id"] for candidate in whole["candidates"]]
    picked_ids = [candidate["paragraph_id"] for candidate in picked["candidates"]]
    assert whole_ids[:2] == [desk.tobe("Chapter 2/2.1/A"), desk.tobe("Chapter 2/2.1")]
    assert picked_ids[0] == desk.tobe("Chapter 2/2.1/A") and desk.tobe("Chapter 2/2.1") not in picked_ids


def test_lines_of_another_paragraph_are_dropped(desk: Desk) -> None:
    mine = _line_id(desk, "Write the displayed value on the record sheet.")
    other = _line_id(desk, "Wait until the display is stable.")

    assert _ask_lines(desk, "7.3", [other, mine], with_paragraph=False)[0]["line_ids"] == [mine]
    assert _ask_lines(desk, "7.3", [other], with_paragraph=False) == []


def test_picking_every_line_of_a_paragraph_ranks_like_the_paragraph(desk: Desk) -> None:
    lines = [line["id"] for line in desk.asis_lines if line["paragraph_id"] == desk.paragraphs["7.3"]]

    whole, picked = _ask_lines(desk, "7.3", lines)

    assert picked["line_ids"] == lines and picked["candidates"] == whole["candidates"]


def test_a_line_pick_without_lines_is_refused(desk: Desk) -> None:
    body = {"paragraph_ids": [], "line_pick": {"paragraph_id": desk.paragraphs["7.3"], "line_ids": []}}

    response = desk.client.post(f"/api/bundles/{desk.bundle_id}/recommendations", json=body, headers=OWNER)

    assert response.status_code == 422
