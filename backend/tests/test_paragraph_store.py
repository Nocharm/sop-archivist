"""문단 표(app.sop.paragraph_store) — 두 쪽 같은 행, 되살리기 · 대표 줄, 다시 읽기 · 쪽 바꾸기가 지우는 것(설계 2026-12-10 §4 · §7)."""

from dataclasses import asdict

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import ingest
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import DocLine, DocParagraph, Extraction, LineTable, Mapping, StructureEdit
from app.sop.paragraph_store import find_broken_paragraphs, load_parsed_document, load_side
from app.sop.paragraphs import build_head_context
from scripts.synthetic_tobe import TOBE_WI_FILE_NAME, build_tobe_wi
from tests.access_helpers import add_grant, run_in_session
from tests.golden.asis_cases import CASES
from tests.paragraph_cases import parse_bytes
from tests.sop_helpers import OWNER, create_bundle, get_bundle

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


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


def _upload(client: TestClient, bundle_id: int, data: bytes, side: str, name: str = TOBE_WI_FILE_NAME) -> dict:
    response = client.post(
        f"/api/bundles/{bundle_id}/documents", data={"side": side}, files={"file": (name, data, DOCX_TYPE)}, headers=OWNER,
    )
    assert response.status_code == 201, response.text
    return response.json()["document"]


def _rows(document_id: int) -> list[tuple[str, bool, int]]:
    """(줄 글, 숨김, 그 줄 문단의 차례) — 문서마다 같은지 견주는 꼴(id는 문서마다 다르다)."""

    async def _load(session: AsyncSession) -> list[tuple[str, bool, int]]:
        rows = await session.execute(
            select(DocLine.text, DocLine.hidden, DocParagraph.order_index)
            .join(DocParagraph, DocParagraph.id == DocLine.paragraph_id)
            .where(DocLine.document_id == document_id).order_by(DocLine.order_index)
        )
        return [tuple(row) for row in rows]

    return run_in_session(_load)


def _count(model: type, document_id: int) -> int:
    async def _load(session: AsyncSession) -> int:
        return await session.scalar(select(func.count()).select_from(model).where(model.document_id == document_id)) or 0

    return run_in_session(_load)


def _add_edit(document_id: int) -> None:
    async def _run(session: AsyncSession) -> None:
        session.add(StructureEdit(document_id=document_id, actor="qa.member", op="hide", payload={"line_ids": []}))
        await session.commit()

    run_in_session(_run)


def _add_mapping(bundle_id: int, document_id: int) -> None:
    """문서째 Deleted로 보낸 매핑 한 행 — 다시 읽기 · 쪽 바꾸기가 지우는지 본다."""

    async def _run(session: AsyncSession) -> None:
        session.add(Mapping(
            bundle_id=bundle_id, source_kind="document", source_id=document_id, target_kind="deleted", position=0,
            origin="human", created_by="qa.member", updated_by="qa.member",
        ))
        await session.commit()

    run_in_session(_run)


def test_same_docx_both_sides_same_rows(client: TestClient) -> None:
    # 실패로 볼 것 1(§2): 같은 docx는 어느 쪽에 올려도 줄 · 문단 · 숨김이 같다
    bundle = create_bundle(client)

    asis = _upload(client, bundle["id"], build_tobe_wi(), "asis")
    tobe = _upload(client, bundle["id"], build_tobe_wi(), "tobe")

    assert _rows(asis["id"]) == _rows(tobe["id"])
    assert len(_rows(asis["id"])) > 10
    assert asis["counts"] == tobe["counts"] == {"lines": _count(DocLine, asis["id"]), "paragraphs": _count(DocParagraph, asis["id"])}
    assert run_in_session(lambda session: find_broken_paragraphs(session, [asis["id"], tobe["id"]])) == []


def test_broken_paragraph_check_catches_a_split_run_and_an_empty_paragraph(client: TestClient) -> None:
    # 불변식 점검이 공허하게 통과하지 않음을 보인다 — 줄 하나를 뒤 문단으로 보내 앞 문단을 두 구간으로 쪼개면 잡고, 빈 문단도 잡는다
    bundle = create_bundle(client)
    document = _upload(client, bundle["id"], build_tobe_wi(), "tobe")
    view = _side(bundle["id"], "tobe")[0]
    first = view.paragraphs[0].id
    first_lines = [line.id for line in view.lines if line.paragraph_id == first]
    assert len(first_lines) >= 3

    async def _split(session: AsyncSession) -> None:
        await session.execute(update(DocLine).where(DocLine.id == first_lines[1]).values(paragraph_id=view.paragraphs[1].id))
        await session.commit()

    run_in_session(_split)
    assert run_in_session(find_broken_paragraphs) == [document["id"]]

    async def _empty(session: AsyncSession) -> None:
        await session.execute(update(DocLine).where(DocLine.paragraph_id == first).values(paragraph_id=view.paragraphs[1].id))
        await session.commit()

    run_in_session(_empty)
    assert run_in_session(find_broken_paragraphs) == [document["id"]]


def test_stored_rows_load_back_as_the_parse(client: TestClient) -> None:
    # 곁 칸까지 저장해 되살린 줄이 파서의 줄과 같다 — 조작(스텝 4)이 같은 문단 판정(build_head_context)을 다시 부를 수 있다
    bundle = create_bundle(client)
    data = build_tobe_wi()
    document = _upload(client, bundle["id"], data, "tobe")

    stored = run_in_session(lambda session: load_parsed_document(session, document["id"]))

    expected = parse_bytes(data, "ko")
    assert asdict(stored.parsed) == asdict(expected)
    for at in range(len(expected.lines)):
        assert build_head_context(stored.parsed.lines, stored.parsed.paragraphs, at) == build_head_context(
            expected.lines, expected.paragraphs, at
        )
    assert any(line.frame_row for line in stored.parsed.lines) and any(table.is_frame for table in stored.parsed.tables)


def _side(bundle_id: int, side: str = "asis") -> list:
    return run_in_session(lambda session: load_side(session, bundle_id, side))


def test_head_is_first_visible_line(client: TestClient) -> None:
    # Review Focus 2: 첫 줄이 숨으면 보이는 둘째 줄이 대표, 모두 숨으면 문단이 숨는다
    bundle = create_bundle(client)
    document = _upload(client, bundle["id"], CASES["S_AC1"](), "asis", "SYNTHETIC_SOP-QA-0101 AC1.docx")
    paragraph = next(
        item for item in _side(bundle["id"])[0].paragraphs
        if sum(1 for line in _side(bundle["id"])[0].lines if line.paragraph_id == item.id and not line.hidden) >= 2
    )
    lines = [line for line in _side(bundle["id"])[0].lines if line.paragraph_id == paragraph.id and not line.hidden]
    assert paragraph.head_line_id == lines[0].id and not paragraph.hidden

    def _hide(line_ids: list[int]):  # noqa: ANN202 -- run_in_session에 넘기는 짧은 함수
        async def _run(session: AsyncSession) -> None:
            await session.execute(update(DocLine).where(DocLine.id.in_(line_ids)).values(hidden=True))
            await session.commit()

        return _run

    run_in_session(_hide([lines[0].id]))
    after = next(item for item in _side(bundle["id"])[0].paragraphs if item.id == paragraph.id)
    assert (after.head_line_id, after.hidden) == (lines[1].id, False)
    assert next(line for line in _side(bundle["id"])[0].lines if line.id == lines[1].id).is_head

    run_in_session(_hide([line.id for line in _side(bundle["id"])[0].lines if line.paragraph_id == paragraph.id]))
    hidden = next(item for item in _side(bundle["id"])[0].paragraphs if item.id == paragraph.id)
    assert (hidden.hidden, hidden.n_lines) == (True, 0)
    assert hidden.head_line_id is not None  # 모두 숨어도 대표 줄(글이 있는 첫 줄)은 있다 — H 누르기로 보일 때 그 행이 문단 행이다
    assert document["id"] == hidden.document_id


def test_reread_rebuilds_and_keeps_the_document_mapping(client: TestClient) -> None:
    bundle = create_bundle(client)
    document = _upload(client, bundle["id"], CASES["S_AC1"](), "asis", "SYNTHETIC_SOP-QA-0101 AC1.docx")
    before = _rows(document["id"])
    tables = _count(LineTable, document["id"])
    _add_mapping(bundle["id"], document["id"])
    _add_edit(document["id"])

    impact = client.get(f"/api/documents/{document['id']}/reread-impact", headers=OWNER).json()
    revision = get_bundle(client, bundle["id"])["revision"]
    stale = client.post(f"/api/documents/{document['id']}/reread", json={"revision": revision - 1}, headers=OWNER)
    out = client.post(f"/api/documents/{document['id']}/reread", json={"revision": revision}, headers=OWNER)

    assert impact == {"mappings_kept": 1, "mappings_removed": 0, "edits": 1}
    assert (stale.status_code, stale.json()["detail"]["code"]) == (409, "revision_conflict")
    assert out.status_code == 200, out.text
    body = out.json()
    assert (body["mappings_kept"], body["mappings_removed"], body["edits_removed"], body["bundle_revision"]) == (1, 0, 1, revision + 1)
    assert body["document"]["counts"] == document["counts"]
    assert _rows(document["id"]) == before
    assert (_count(StructureEdit, document["id"]), _count(LineTable, document["id"])) == (0, tables)
    assert client.get(f"/api/documents/{document['id']}/impact", headers=OWNER).json() == {"mappings": 1, "edits": 0}


def _read_ids(document_id: int) -> tuple[list[int], list[int]]:
    async def _load(session: AsyncSession) -> tuple[list[int], list[int]]:
        paragraphs = list(await session.scalars(select(DocParagraph.id).where(DocParagraph.document_id == document_id)))
        lines = list(await session.scalars(select(DocLine.id).where(DocLine.document_id == document_id)))
        return paragraphs, lines

    return run_in_session(_load)


def test_reread_keeps_the_ids_of_what_comes_out_the_same_and_never_reuses_the_rest(client: TestClient) -> None:
    # 똑같이 나온 줄 · 문단은 옛 id를 지킨다(매핑 · 기록이 그 id를 가리킨다). 달라진 문단의 옛 id를 다시 쓰면 기록의 옛 id가 새 문단을
    # 가리키므로 늘 새 id다 — 두 표는 sqlite_autoincrement
    bundle = create_bundle(client)
    document = _upload(client, bundle["id"], CASES["S_AC1"](), "asis", "SYNTHETIC_SOP-QA-0101 AC1.docx")
    before = _rows(document["id"])
    old_paragraphs, old_lines = _read_ids(document["id"])

    async def _split(session: AsyncSession) -> set[int]:
        """줄이 둘 이상인 첫 문단의 마지막 줄을 새 문단으로 — 두 문단 모두 새 파싱과 달라진다."""
        lines = list(await session.scalars(select(DocLine).where(DocLine.document_id == document["id"]).order_by(DocLine.order_index)))
        last = next(a for a, b in zip(lines[1:], lines[2:], strict=False) if a.paragraph_id == lines[lines.index(a) - 1].paragraph_id != b.paragraph_id)
        host = last.paragraph_id
        made = DocParagraph(document_id=document["id"], order_index=99, level=1, label="", label_kind="none")
        session.add(made)
        await session.flush()
        last.paragraph_id = made.id
        await session.commit()
        return {host, made.id}

    changed = run_in_session(_split)
    out = client.post(
        f"/api/documents/{document['id']}/reread", json={"revision": get_bundle(client, bundle["id"])["revision"]}, headers=OWNER,
    )

    assert out.status_code == 200, out.text
    new_paragraphs, new_lines = _read_ids(document["id"])
    assert _rows(document["id"]) == before
    assert sorted(new_lines) == sorted(old_lines)
    assert set(old_paragraphs) - set(new_paragraphs) == changed & set(old_paragraphs)
    assert [paragraph_id for paragraph_id in new_paragraphs if paragraph_id not in old_paragraphs] == [max(changed) + 1]


def test_reread_clears_what_people_added_to_a_kept_row(client: TestClient) -> None:
    # id를 지키는 행이라도 사람이 붙인 이름 · 손질 흔적은 새로 지은 행처럼 비운다
    bundle = create_bundle(client)
    document = _upload(client, bundle["id"], CASES["S_AC1"](), "asis", "SYNTHETIC_SOP-QA-0101 AC1.docx")

    async def _touch(session: AsyncSession) -> None:
        await session.execute(update(DocParagraph).where(DocParagraph.document_id == document["id"]).values(name="Mine", level=5))
        await session.execute(update(DocLine).where(DocLine.document_id == document["id"]).values(edited_from=[1], hidden=True))
        await session.commit()

    async def _read(session: AsyncSession) -> tuple[set, set, set, set]:
        paragraphs = list(await session.scalars(select(DocParagraph).where(DocParagraph.document_id == document["id"])))
        lines = list(await session.scalars(select(DocLine).where(DocLine.document_id == document["id"])))
        return {item.name for item in paragraphs}, {item.level for item in paragraphs}, {str(item.edited_from) for item in lines}, {item.hidden for item in lines}

    before = run_in_session(_read)
    run_in_session(_touch)
    out = client.post(
        f"/api/documents/{document['id']}/reread", json={"revision": get_bundle(client, bundle["id"])["revision"]}, headers=OWNER,
    )

    assert out.status_code == 200, out.text
    assert run_in_session(_read) == before


def test_reread_refuses_an_old_extraction(client: TestClient) -> None:
    bundle = create_bundle(client)
    document = _upload(client, bundle["id"], CASES["S_AC1"](), "asis", "SYNTHETIC_SOP-QA-0101 AC1.docx")

    async def _age(session: AsyncSession) -> None:
        await session.execute(update(Extraction).where(Extraction.document_id == document["id"]).values(extractor_version="10"))
        await session.commit()

    run_in_session(_age)
    refused = client.post(
        f"/api/documents/{document['id']}/reread", json={"revision": get_bundle(client, bundle["id"])["revision"]}, headers=OWNER,
    )

    assert (refused.status_code, refused.json()["detail"]["code"]) == (409, "reread_old_extraction")


def test_move_side_keeps_lines_clears_mappings_and_edits(client: TestClient) -> None:
    bundle = create_bundle(client)
    document = _upload(client, bundle["id"], build_tobe_wi(), "tobe")
    before = _rows(document["id"])
    _add_edit(document["id"])
    _add_mapping(bundle["id"], document["id"])

    out = client.post(
        f"/api/documents/{document['id']}/side-answer",
        json={"revision": get_bundle(client, bundle["id"])["revision"], "answer": "move"}, headers=OWNER,
    )

    assert out.status_code == 200, out.text
    assert out.json()["document"]["side"] == "asis"
    assert _rows(document["id"]) == before  # 다시 파싱하지 않는다 — 두 쪽이 같은 줄 · 문단이다
    assert _count(StructureEdit, document["id"]) == 0  # 조작 기록은 지운다 — To-be 때의 조작을 되돌리면 To-be 대상 매핑이 As-is 문단을 가리킨다
    assert client.get(f"/api/documents/{document['id']}/impact", headers=OWNER).json()["mappings"] == 0
