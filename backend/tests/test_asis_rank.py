"""남은 To-be 문단에 맞는 As-is 찾기(GET /bundles/{id}/to-be-only/{paragraph_id}/asis) — 글자 순위와 저장된 벡터의 뜻 순위를 섞는다."""

import numpy as np
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.settings import settings
from app.sop import ingest, meaning
from app.sop.asis_rank import mix_ranks
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.meaning_rules import pack_vector
from app.sop.models import DocLine, Document, LineVector
from tests.access_helpers import add_grant, run_in_session
from tests.docx_factory import build_docx, p
from tests.golden.asis_cases import STYLES, h
from tests.sop_helpers import OUTSIDER
from tests.tobe_only_helpers import MarkDesk


@pytest.fixture(autouse=True)
def permissions(clean_bundles: None, clean_directory: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    add_grant("user", "qa.member", permission="bundle.create")


@pytest.fixture(autouse=True)
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


@pytest.fixture()
def no_embedding(monkeypatch: pytest.MonkeyPatch) -> list[int]:
    """임베딩 서버는 설정돼 있지만 부르면 안 된다 — 부른 수를 센다."""
    calls: list[int] = []

    async def count(*_: object, **__: object) -> np.ndarray:
        calls.append(1)
        raise meaning.EmbedServerDown

    monkeypatch.setattr(meaning, "embed_texts", count)
    monkeypatch.setattr(settings, "embed_enabled", True)
    monkeypatch.setattr(settings, "embed_base_url", "http://embed.test")
    monkeypatch.setattr(settings, "embed_model", "fake-embed")
    meaning._memory.matrices.clear()
    return calls


# --- 섞기 ---


def test_first_of_both_comes_first() -> None:
    assert mix_ranks([1, 2, 3], [1, 3, 2])[0] == (1, "text")


def test_one_side_is_enough_and_the_better_side_names_it() -> None:
    assert dict(mix_ranks([1, 2], [3, 2])) == {1: "text", 2: "text", 3: "meaning"}
    assert dict(mix_ranks([1, 2], [2, 3]))[2] == "meaning"


def test_without_meaning_the_text_order_stays_and_five_at_most() -> None:
    assert mix_ranks([9, 8, 7, 6, 5, 4], []) == [(9, "text"), (8, "text"), (7, "text"), (6, "text"), (5, "text")]


def test_a_paragraph_without_a_vector_keeps_its_text_place() -> None:
    """벡터가 아직 없는 것은 뜻이 먼 것이 아니다 — 색인 중이거나 벡터를 만들지 못한 줄뿐인 문단이 밀려나지 않는다."""
    assert mix_ranks([99, 1, 2, 3, 4, 5], [1, 2, 3, 4, 5])[0] == (99, "text")


def test_ties_put_text_first() -> None:
    assert mix_ranks([1], [2]) == [(1, "text"), (2, "meaning")]


# --- API ---


ASIS = [
    ("1. Purpose", ["This procedure covers the buffer tank."]),
    ("2. Cleaning", ["Rinse the buffer tank with purified water.", "Record the rinse in the logbook."]),
    ("3. Disposal", ["Broken items go to the red bin."]),
    ("4. Training", ["Operators read this document every year."]),
]
TOBE = [
    ("1. Purpose", ["Scope of the tank."]),
    ("2. Tank rinse", ["Rinse the buffer tank twice with purified water."]),
    ("3. Glass waste", ["Put shattered flasks into the sharps container."]),
]


def build(sections: list[tuple[str, list[str]]]) -> bytes:
    return build_docx("".join(h(title) + "".join(p(line) for line in lines) for title, lines in sections), styles=STYLES)


def make_desk(client: TestClient) -> MarkDesk:
    return MarkDesk(client, asis=build(ASIS), tobe=build(TOBE))


def find(desk: MarkDesk, label: str) -> tuple[list[tuple[str, str]], bool]:
    """(As-is label, 근거)들과 뜻을 썼는지."""
    found = desk.get(f"/to-be-only/{desk.paragraph(label)}/asis")
    labels = {item["id"]: item["label"] for item in desk.desk.read(desk.asis)["paragraphs"]}
    return [(labels[item["paragraph_id"]], item["basis"]) for item in found["items"]], found["used_meaning"]


def store_vectors(desk: MarkDesk, vectors: dict[str, list[float]], *, skip: tuple[str, ...] = ()) -> None:
    """그 글로 시작하는 줄의 벡터를 심는다 — 나머지 줄은 모두 같은 먼 방향. skip이 든 줄은 벡터가 아직 없다."""

    async def _store(session: AsyncSession) -> None:
        rows = (await session.execute(
            select(DocLine.text, DocLine.number_hidden_len).join(Document, Document.id == DocLine.document_id)
            .where(Document.bundle_id == desk.bundle_id)
        )).all()
        seen: set[str] = set()
        for text, number_len in rows:
            key, body = meaning._read_text(text, number_len)
            if not key or key in seen or any(part in text for part in skip):
                continue
            seen.add(key)
            vector = next((value for start, value in vectors.items() if text.startswith(start)), [0.0, 0.0, 1.0])
            session.add(LineVector(bundle_id=desk.bundle_id, model="fake-embed", text_hash=key, vector=pack_vector(np.asarray(vector, dtype=np.float32))))
        await session.commit()

    run_in_session(_store)


def test_text_only_without_vectors(client: TestClient, no_embedding: list[int]) -> None:
    desk = make_desk(client)

    items, used_meaning = find(desk, "2")

    assert items[0] == ("2", "text") and {basis for _, basis in items} == {"text"}
    assert (used_meaning, no_embedding) == (False, [])


def test_stored_vectors_find_what_shares_no_words(client: TestClient, no_embedding: list[int]) -> None:
    desk = make_desk(client)
    store_vectors(desk, {"Put shattered": [1.0, 0.0, 0.0], "Broken items": [0.95, 0.31, 0.0]})

    items, used_meaning = find(desk, "3")

    assert ("3", "meaning") in items[:2]
    assert (used_meaning, no_embedding) == (True, [])


def test_the_best_text_match_stays_while_its_vectors_are_missing(client: TestClient, no_embedding: list[int]) -> None:
    sections = [(f"{at}. Part {at}", [f"Rinse item number {at} of the purified set."]) for at in range(1, 8)]
    desk = MarkDesk(client, asis=build([*sections, ("8. Washing", ["Rinse the buffer tank twice using purified water."])]), tobe=build(TOBE))
    store_vectors(desk, {"Rinse": [1.0, 0.0, 0.0]}, skip=("Washing", "twice using"))

    items, used_meaning = find(desk, "2")

    assert used_meaning and items[0] == ("8", "text")


def test_captions_do_not_raise_a_paragraph_by_meaning(client: TestClient, no_embedding: list[int]) -> None:
    """추천 점수 글과 같은 줄만 견준다(is_content_line) — 보통 문단의 캡션은 내용이 아니다."""
    desk = make_desk(client)
    store_vectors(desk, {"Put shattered": [1.0, 0.0, 0.0], "Broken items": [1.0, 0.0, 0.0]})
    line_id = desk.line("Broken items", "asis")

    async def make_caption(session: AsyncSession) -> None:
        (await session.get_one(DocLine, line_id)).kind = "caption"
        await session.commit()

    assert ("3", "meaning") in find(desk, "3")[0][:2]
    run_in_session(make_caption)

    assert find(desk, "3")[0][0] != ("3", "meaning")


def test_vectors_are_not_read_when_the_feature_is_off(client: TestClient, no_embedding: list[int], monkeypatch: pytest.MonkeyPatch) -> None:
    desk = make_desk(client)
    store_vectors(desk, {"Put shattered": [1.0, 0.0, 0.0], "Broken items": [1.0, 0.0, 0.0]})
    monkeypatch.setattr(settings, "embed_enabled", False)

    assert find(desk, "3")[1] is False


def test_hidden_asis_is_not_a_candidate(client: TestClient) -> None:
    desk = make_desk(client)
    document = desk.desk.read(desk.asis)
    hidden = desk.paragraph("2", "asis")
    before = find(desk, "2")[0]
    desk.desk.edit("hide", [line["id"] for line in document["lines"] if line["paragraph_id"] == hidden], doc=desk.asis)

    assert "2" in [label for label, _ in before]
    assert "2" not in [label for label, _ in find(desk, "2")[0]]


def test_received_paragraph_searches_with_its_new_lines_only(client: TestClient) -> None:
    tobe = [("1. Tank rinse", ["Rinse the buffer tank with purified water.", "Operators read the safety sheet every year."])]
    desk = MarkDesk(client, asis=build(ASIS), tobe=build(tobe))
    assert find(desk, "1")[0][0][0] == "2"
    desk.send("2", "1")

    assert find(desk, "1")[0][0][0] == "4"


def test_a_paragraph_that_does_not_remain_is_refused(client: TestClient) -> None:
    desk = make_desk(client)
    desk.mark("added", "2")

    for paragraph_id in (desk.paragraph("2"), desk.paragraph("2", "asis"), 999_999):
        response = desk.client.get(f"/api/bundles/{desk.bundle_id}/to-be-only/{paragraph_id}/asis", headers={"X-Dev-User": "qa.member"})
        assert (response.status_code, response.json()["detail"]["code"]) == (422, "mark_nothing"), response.text


def test_outsiders_cannot_ask(client: TestClient) -> None:
    desk = make_desk(client)
    path = f"/api/bundles/{desk.bundle_id}/to-be-only/{desk.paragraph('2')}/asis"

    assert desk.client.get(path, headers=OUTSIDER).status_code in (403, 404)
