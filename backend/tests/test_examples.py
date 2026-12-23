"""매핑 예시(N12-R1 · R2) — 저장과 같은 트랜잭션의 새로 고침(assigned · split · unassigned · Deleted, 되돌리면 함께 사라짐 · N12-T1)과
비슷한 예시 찾기(같은 언어 먼저 · 자기 답 빼기 · 묶음째 빼기 · N12-T2). 예시의 단위는 As-is 문단이고 To-be 쪽 라벨은 Step No.다."""

import asyncio
import threading
import time
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import SessionLocal
from app.sop import examples, ingest, recommend
from app.sop.examples import Example, build_example_index, find_examples, load_example_index
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.mappings import MappingSaveIn, save_mappings
from app.sop.models import Bundle, MappingExample
from tests.access_helpers import add_grant, run_in_session
from tests.sop_helpers import OWNER
from tests.test_recommend_api import Desk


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
def fresh_caches() -> Iterator[None]:
    recommend.clear_index_cache()
    examples.clear_example_index()
    yield
    recommend.clear_index_cache()
    examples.clear_example_index()


@pytest.fixture
def desk(client: TestClient) -> Desk:
    return Desk(client)


def _examples(bundle_id: int) -> list[MappingExample]:
    async def read(session: AsyncSession) -> list[MappingExample]:
        return list(await session.scalars(
            select(MappingExample).where(MappingExample.bundle_id == bundle_id).order_by(MappingExample.paragraph_id, MappingExample.id)
        ))

    return run_in_session(read)


def _lines(desk: Desk, key: str, lang: str = "en") -> list[int]:
    return [
        line["id"] for line in desk.asis_lines
        if line["paragraph_id"] == desk.paragraphs[key] and line["lang"] == lang and line["kind"] != "heading" and not line["hidden"]
    ]


def _save(desk: Desk, sources: list[dict], targets: list[dict]) -> None:
    revision = desk.client.get(f"/api/bundles/{desk.bundle_id}", headers=OWNER).json()["revision"]
    body = {"revision": revision, "ops": [{"op": "set", "sources": sources, "targets": targets}]}
    response = desk.client.post(f"/api/bundles/{desk.bundle_id}/mappings/save", json=body, headers=OWNER)
    assert response.status_code == 200, response.text


def _target(desk: Desk, path: str) -> dict:
    return {"kind": "paragraph", "id": desk.tobe(path)}


# --- N12-T1 refresh_examples ---


def test_an_assigned_paragraph_gives_one_example_per_target(desk: Desk) -> None:
    _save(desk, [{"kind": "paragraph", "id": desk.paragraphs["7.1"]}], [_target(desk, "Chapter 1/1.1")])
    _save(desk, [{"kind": "paragraph", "id": desk.paragraphs["7.3"]}], [_target(desk, "Chapter 2/2.1"), _target(desk, "Chapter 3")])

    found = _examples(desk.bundle_id)

    by_paragraph = {paragraph_id: [row for row in found if row.paragraph_id == paragraph_id] for paragraph_id in {row.paragraph_id for row in found}}
    assert set(by_paragraph) == {desk.paragraphs["7.1"], desk.paragraphs["7.3"]}
    (first,) = by_paragraph[desk.paragraphs["7.1"]]
    assert (first.source, first.lang, first.target_kind, first.tobe_kind) == ("bundle", "en", "paragraph", "WI")
    assert first.tobe_label == "Chapter 1, 1.1" and first.tobe_title  # Excel Step No. 꼴(format_step_no)
    assert "check the balance level" in first.asis_text and len(first.asis_text) <= examples.EXAMPLE_TEXT_MAX
    assert first.tobe_head and len(first.tobe_head) <= examples.EXAMPLE_HEAD_MAX
    assert [row.tobe_label for row in by_paragraph[desk.paragraphs["7.3"]]] == ["Chapter 2, 2.1", "Chapter 3"]  # 1:다는 대상마다 한 행


def test_a_split_paragraph_gives_the_text_that_went_to_each_target(desk: Desk) -> None:
    moved = _lines(desk, "7.1")[-1]  # "Turn the leveling feet …"
    _save(desk, [{"kind": "paragraph", "id": desk.paragraphs["7.1"]}], [_target(desk, "Chapter 1/1.1")])
    _save(desk, [{"kind": "line", "id": moved}], [_target(desk, "Chapter 2/2.1")])

    found = _examples(desk.bundle_id)

    assert {row.tobe_label: row.asis_text for row in found}.keys() == {"Chapter 1, 1.1", "Chapter 2, 2.1"}
    to_2_1 = next(row for row in found if row.tobe_label == "Chapter 2, 2.1")
    assert "leveling feet" in to_2_1.asis_text and "level indicator" not in to_2_1.asis_text
    to_1_1 = next(row for row in found if row.tobe_label == "Chapter 1, 1.1")
    assert "level indicator" in to_1_1.asis_text and "leveling feet" not in to_1_1.asis_text


def test_unassigned_and_partial_paragraphs_give_nothing_and_deleted_has_no_tobe_side(desk: Desk) -> None:
    lines = _lines(desk, "7.2")
    _save(desk, [{"kind": "line", "id": lines[0]}], [_target(desk, "Chapter 1/1.2")])  # 7.2는 partial(한 줄만 보냄)
    _save(desk, [{"kind": "paragraph", "id": desk.paragraphs["7.5"]}], [{"kind": "deleted"}])

    found = _examples(desk.bundle_id)

    assert [(row.paragraph_id, row.target_kind, row.tobe_kind, row.tobe_label, row.tobe_title) for row in found] == [
        (desk.paragraphs["7.5"], "deleted", None, "", ""),
    ]


def test_examples_count_line_target_as_paragraph(desk: Desk) -> None:
    # 줄 단위 매핑(설계 §5.6) — 같은 To-be 문단의 줄 둘로 보내도 예시는 그 문단 하나(예시 표는 줄을 받지 않는다)
    step = desk.tobe("Chapter 1/1.1")
    documents = desk.client.get(f"/api/bundles/{desk.bundle_id}/paragraphs", params={"side": "tobe"}, headers=OWNER).json()["documents"]
    picked = [line["id"] for document in documents for line in document["lines"] if line["paragraph_id"] == step and line["is_content"] and not line["hidden"]][:2]
    assert len(picked) == 2
    _save(desk, [{"kind": "paragraph", "id": desk.paragraphs["7.1"]}], [{"kind": "line", "id": line_id} for line_id in picked])

    found = _examples(desk.bundle_id)

    assert [(row.paragraph_id, row.target_kind, row.tobe_label) for row in found] == [(desk.paragraphs["7.1"], "paragraph", "Chapter 1, 1.1")]


def test_clearing_and_undo_refresh_the_examples(desk: Desk) -> None:
    _save(desk, [{"kind": "paragraph", "id": desk.paragraphs["7.1"]}], [_target(desk, "Chapter 1/1.1")])
    assert len(_examples(desk.bundle_id)) == 1

    revision = desk.client.get(f"/api/bundles/{desk.bundle_id}", headers=OWNER).json()["revision"]
    undone = desk.client.post(f"/api/bundles/{desk.bundle_id}/mappings/undo", json={"revision": revision}, headers=OWNER)
    assert undone.status_code == 200, undone.text
    assert _examples(desk.bundle_id) == []

    _save(desk, [{"kind": "document", "id": desk.asis}], [_target(desk, "Chapter 3")])  # 문서째 — 문단 모두가 물려받는다
    assert {row.paragraph_id for row in _examples(desk.bundle_id)} >= {desk.paragraphs[key] for key in ("7.1", "7.2", "7.3", "7.4", "7.5")}


def test_examples_go_back_with_the_save_transaction(desk: Desk) -> None:
    async def save_then_roll_back(session: AsyncSession) -> int:
        bundle = await session.get(Bundle, desk.bundle_id)
        assert bundle is not None
        body = MappingSaveIn.model_validate({
            "revision": bundle.revision,
            "ops": [{"op": "set", "sources": [{"kind": "paragraph", "id": desk.paragraphs["7.1"]}], "targets": [_target(desk, "Chapter 1/1.1")]}],
        })
        await save_mappings(session, bundle, body, actor="qa.member")
        inside = await session.scalar(select(func.count()).select_from(MappingExample).where(MappingExample.bundle_id == desk.bundle_id))
        await session.rollback()
        return inside or 0

    assert run_in_session(save_then_roll_back) == 1
    assert _examples(desk.bundle_id) == []


def test_deleting_the_tobe_document_takes_its_examples(desk: Desk) -> None:
    _save(desk, [{"kind": "paragraph", "id": desk.paragraphs["7.1"]}], [_target(desk, "Chapter 1/1.1")])
    _save(desk, [{"kind": "paragraph", "id": desk.paragraphs["7.5"]}], [{"kind": "deleted"}])
    revision = desk.client.get(f"/api/bundles/{desk.bundle_id}", headers=OWNER).json()["revision"]

    deleted = desk.client.delete(f"/api/documents/{desk.wi}?revision={revision}", headers=OWNER)

    assert deleted.status_code in (200, 204), deleted.text
    assert [row.target_kind for row in _examples(desk.bundle_id)] == ["deleted"]


# --- N12-T2 find_examples ---


def _example(example_id: int, text: str, lang: str, *, paragraph_id: int, bundle_id: int = 1) -> Example:
    return Example(
        id=example_id, bundle_id=bundle_id, paragraph_id=paragraph_id, lang=lang, asis_text=text, target_kind="paragraph", tobe_kind="WI",
        tobe_label=f"Chapter {example_id}", tobe_title="",
    )


def test_same_language_first_then_the_other_language_fills() -> None:
    index = build_example_index((4, 4), [
        _example(1, "zero the balance and wait", "en", paragraph_id=11),
        _example(2, "zero the balance", "ko", paragraph_id=12),
        _example(3, "clean the pan", "en", paragraph_id=13),
        _example(4, "영점을 맞춘다", "ko", paragraph_id=14),
    ])

    found = find_examples(index, "zero the balance", "en", k=3)

    assert [example.id for example in found][0] == 1  # 같은 언어가 먼저 — 다른 언어의 같은 글(2)보다
    assert [example.id for example in found] == [1, 3, 2]  # 같은 언어 둘(겹침 있는 것만) 뒤 다른 언어로 채움
    assert [example.id for example in find_examples(index, "zero the balance", "en", k=1)] == [1]
    assert all(example.id != 4 for example in found)  # 겹치는 글자가 없는 예시(0점)는 내지 않는다


def test_own_paragraph_and_whole_bundle_are_left_out() -> None:
    index = build_example_index((3, 3), [
        _example(1, "weigh the sample on the pan", "en", paragraph_id=21, bundle_id=1),
        _example(2, "weigh the sample", "en", paragraph_id=22, bundle_id=1),
        _example(3, "weigh the sample container", "en", paragraph_id=31, bundle_id=2),
    ])

    assert 2 not in [example.id for example in find_examples(index, "weigh the sample", "en", exclude_paragraph_id=22)]
    assert find_examples(index, "", "en") == [] and find_examples(index, "weigh", "en", k=0) == []


def test_the_index_is_cached_until_a_row_changes(desk: Desk, monkeypatch: pytest.MonkeyPatch) -> None:
    builds: list[int] = []
    real = examples.build_example_index

    def spy(*args: object) -> object:
        builds.append(1)
        return real(*args)  # type: ignore[arg-type]

    monkeypatch.setattr(examples, "build_example_index", spy)
    run_in_session(load_example_index)
    run_in_session(load_example_index)
    assert len(builds) == 1

    _save(desk, [{"kind": "paragraph", "id": desk.paragraphs["7.1"]}], [_target(desk, "Chapter 1/1.1")])
    index = run_in_session(lambda session: load_example_index(session, wait=True))

    assert len(builds) == 2 and len(index.examples) == 1
    own = desk.paragraphs["7.1"]
    text = index.examples[0].asis_text
    assert find_examples(index, text, "en", exclude_paragraph_id=own) == []  # 자기 답은 보지 않는다
    assert [example.paragraph_id for example in find_examples(index, text, "en")] == [own]


@pytest.mark.slow  # 벽시계로 잰다
def test_a_stale_index_answers_at_once_and_is_rebuilt_in_the_background(desk: Desk, monkeypatch: pytest.MonkeyPatch) -> None:
    # 추천 요청은 예시 색인 짓기를 기다리지 않는다(G16) — 짓기가 0.5초 걸려도 지난 색인으로 바로 답하고 뒤에서 짓는다
    real = examples.build_example_index

    def slow(*args: object) -> object:
        time.sleep(0.5)
        return real(*args)  # type: ignore[arg-type]

    async def go() -> tuple[float, int, int, int]:
        async with SessionLocal() as session:
            first = await load_example_index(session)
        monkeypatch.setattr(examples, "build_example_index", slow)
        async with SessionLocal() as session:
            session.add(MappingExample(
                source="bundle", bundle_id=desk.bundle_id, paragraph_id=desk.paragraphs["7.1"], lang="en", asis_text="zero the balance",
                target_kind="deleted",
            ))
            await session.commit()
        started = time.perf_counter()
        async with SessionLocal() as session:
            stale = await load_example_index(session)
        took = time.perf_counter() - started
        await examples.wait_for_rebuild()
        async with SessionLocal() as session:
            fresh = await load_example_index(session)
        return took, len(first.examples), len(stale.examples), len(fresh.examples)

    took, first, stale, fresh = asyncio.run(go())

    assert took < 0.3, took
    assert (first, stale, fresh) == (0, 0, 1)


def test_a_slow_older_build_does_not_replace_a_newer_index(desk: Desk, monkeypatch: pytest.MonkeyPatch) -> None:
    # 두 짓기가 겹쳤을 때 늦게 끝난 옛 짓기가 더 새 색인을 덮으면 안 된다
    real = examples.build_example_index
    release = threading.Event()
    calls: list[int] = []

    def gated(*args: object) -> object:
        calls.append(1)
        if len(calls) == 1:
            release.wait(5)  # 첫(옛) 짓기만 붙잡아 둔다
        return real(*args)  # type: ignore[arg-type]

    async def go() -> tuple[int, int]:
        monkeypatch.setattr(examples, "build_example_index", gated)
        async with SessionLocal() as older, SessionLocal() as newer:
            slow = asyncio.create_task(examples._build_index_now(older, await examples._read_index_key(older)))
            while not calls:
                await asyncio.sleep(0.01)  # 옛 짓기가 예시를 읽고 스레드에서 멈출 때까지
            async with SessionLocal() as writer:
                writer.add(MappingExample(
                    source="bundle", bundle_id=desk.bundle_id, paragraph_id=desk.paragraphs["7.1"], lang="en", asis_text="zero the balance",
                    target_kind="deleted",
                ))
                await writer.commit()
            await examples._build_index_now(newer, await examples._read_index_key(newer))
            release.set()
            await slow
        async with SessionLocal() as session:
            current = await load_example_index(session)
        return len(current.examples), current.key[1]

    assert asyncio.run(go()) == (1, 1)


def test_saving_again_keeps_unchanged_example_rows(desk: Desk) -> None:
    _save(desk, [{"kind": "paragraph", "id": desk.paragraphs["7.1"]}], [_target(desk, "Chapter 1/1.1")])
    _save(desk, [{"kind": "paragraph", "id": desk.paragraphs["7.2"]}], [_target(desk, "Chapter 1/1.2")])
    before = {row.paragraph_id: row.id for row in _examples(desk.bundle_id)}

    _save(desk, [{"kind": "document", "id": desk.asis}], [_target(desk, "Chapter 3")])  # 문서째 — 7.1 · 7.2는 제 행이 있어 그대로
    after = {row.paragraph_id: row.id for row in _examples(desk.bundle_id)}

    assert after[desk.paragraphs["7.1"]] == before[desk.paragraphs["7.1"]] and after[desk.paragraphs["7.2"]] == before[desk.paragraphs["7.2"]]
    assert len(after) > 2  # 물려받은 문단들은 새 행


def test_the_one_off_script_rebuilds_every_bundle(desk: Desk) -> None:
    from scripts.rebuild_examples import rebuild_all

    _save(desk, [{"kind": "paragraph", "id": desk.paragraphs["7.1"]}], [_target(desk, "Chapter 1/1.1")])

    async def wipe(session: AsyncSession) -> None:
        await session.execute(MappingExample.__table__.delete())
        await session.commit()

    run_in_session(wipe)
    assert _examples(desk.bundle_id) == []

    assert asyncio.run(rebuild_all()) == (1, 1)
    assert [row.tobe_label for row in _examples(desk.bundle_id)] == ["Chapter 1, 1.1"]
