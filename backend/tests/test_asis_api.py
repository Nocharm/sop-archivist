"""As-is 읽기 API와 업로드 통합 — 업로드가 줄 · 묶음 · 표 읽기를 쓰고(N3-T2), /asis가 보이는 언어 · 잡음 · 그림을 가린다
(N3-AC2~AC4 · AC6), 문서 줄의 counts, 묶음 다시 맞추기(rebuild_groups)가 같은 열쇠의 id를 지킨다."""

from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import ingest
from app.sop.asis import MAX_HEADING_CHARS, find_heading_line, rebuild_groups
from app.sop.constants import FRONT_KEY
from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from app.sop.models import AsisGroup, AsisLine, AsisTable
from tests.access_helpers import add_grant, run_in_session
from tests.docx_factory import build_docx, make_list, numbered, p, tbl
from tests.golden.asis_cases import CASES
from tests.sop_helpers import ADMIN, OUTSIDER, OWNER, create_bundle

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
EN_DOCX = build_docx(
    p("7.1 Weigh the sample on Instrument X.") + p("Record the weight.") + p("7.2 Clean the balance in Plant A.")
)


@pytest.fixture(autouse=True)
def permissions(
    clean_bundles: None, clean_directory: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    add_grant("user", "qa.member", permission="bundle.create")


@pytest.fixture(autouse=True)
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    """추출을 자식 프로세스 없이 이 프로세스에서(보조 변환 없음) — 자식 프로세스 길은 문서 API 시험이 본다."""

    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


def _upload(client: TestClient, bundle_id: int, data: bytes | Callable[[], bytes], name: str, side: str = "asis") -> dict:
    content = data if isinstance(data, bytes) else data()
    response = client.post(
        f"/api/bundles/{bundle_id}/documents", data={"side": side}, files={"file": (name, content, DOCX_TYPE)},
        headers=OWNER,
    )
    assert response.status_code == 201, response.text
    return response.json()["document"]


def _get_asis(client: TestClient, bundle_id: int, *, hidden: bool = False, headers: dict[str, str] = OWNER) -> dict:
    response = client.get(f"/api/bundles/{bundle_id}/asis" + ("?with_hidden=1" if hidden else ""), headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def _groups(asis: dict, document_id: int) -> dict[str, list[dict]]:
    document = next(item for item in asis["documents"] if item["id"] == document_id)
    return {group["key"]: group["lines"] for group in document["groups"]}


def _texts(lines: list[dict]) -> list[str]:
    return [line["text"] for line in lines]


def test_upload_writes_lines_groups_and_tables_and_counts_them(client: TestClient) -> None:
    # N3-T2: 합성 docx → 줄 · 묶음 · 표 읽기, 문서 줄의 counts(N2-R7)
    bundle = create_bundle(client)

    document = _upload(client, bundle["id"], CASES["S_AC1"], "SYNTHETIC_SOP-QA-0101 AC1.docx")

    async def _load(session: AsyncSession) -> tuple[int, list[str], list[str]]:
        lines = list(await session.scalars(select(AsisLine).where(AsisLine.document_id == document["id"])))
        groups = await session.scalars(
            select(AsisGroup.key).where(AsisGroup.document_id == document["id"]).order_by(AsisGroup.order_index)
        )
        tables = await session.scalars(select(AsisTable.read_as).where(AsisTable.document_id == document["id"]))
        return len(lines), list(groups), list(tables)

    n_lines, keys, tables = run_in_session(_load)
    assert (n_lines, keys, tables) == (9, [FRONT_KEY, "7.4", "7.4.1", "7.4.2", "7.5"], ["rows"])
    assert document["counts"] == {"lines": 8, "groups": 5}
    listed = client.get(f"/api/bundles/{bundle['id']}/documents", headers=OWNER).json()["documents"]
    assert listed[0]["counts"] == {"lines": 8, "groups": 5}


def test_tables_carry_their_place_in_the_original(client: TestClient) -> None:
    # 표 머리 줄을 누르면 Preview가 원본의 그 표로 간다(사용자 요청 2026-12-06) — 자리는 마지막 추출의 표 xml_path
    bundle = create_bundle(client)
    _upload(client, bundle["id"], CASES["S_AC1"], "SYNTHETIC_SOP-QA-0101 AC1.docx")

    [document] = _get_asis(client, bundle["id"])["documents"]

    assert [table["xml_path"] for table in document["tables"]] == ["document/body/tbl[1]"]
    table_lines = [line for group in document["groups"] for line in group["lines"] if line.get("table_index") == 0]
    assert table_lines and all(line["xml_path"].startswith("document/body/tbl[1]/") for line in table_lines)


def test_asis_returns_every_document_with_groups_in_order(client: TestClient) -> None:
    bundle = create_bundle(client)
    document = _upload(client, bundle["id"], CASES["S_AC1"], "SYNTHETIC_SOP-QA-0101 AC1.docx")
    _upload(client, bundle["id"], EN_DOCX, "SYNTHETIC_WI-QA-0201 Balance.docx", side="tobe")

    asis = _get_asis(client, bundle["id"])

    assert [item["id"] for item in asis["documents"]] == [document["id"]]  # To-be는 싣지 않는다
    item = asis["documents"][0]
    assert (item["doc_no"], item["title"]) == ("SOP-QA-0101", "SYNTHETIC AC1")
    groups = item["groups"]
    assert [group["key"] for group in groups] == [FRONT_KEY, "7.4", "7.4.1", "7.4.2", "7.5"]
    # 머리 글은 번호를 뺀 보이는 첫 줄
    assert [group["heading_text"] for group in groups][1:3] == ["합성 세척 준비", "합성 노즐을 점검한다."]
    # 머리 글을 뽑은 줄 — 화면은 이 줄을 펼친 줄 목록에서 뺀다(1차 T1, 한 번만)
    assert all(group["heading_line_id"] == group["lines"][0]["id"] for group in groups[1:3])
    line = groups[2]["lines"][0]
    # 손질이 읽는 값(table_index · key_start · can_hide …)은 있을 때만 — can_hide는 숨겨도 묶음에 출력 언어 줄이 남을 때만 참으로 온다
    assert set(line) - {"can_hide"} == {"id", "kind", "lang", "text", "number", "icon_tokens", "block_seq", "xml_path"}
    assert line.get("can_hide", False) is (len(groups[2]["lines"]) > 1)
    assert (line["number"], line["kind"]) == ("7.4.1", "sentence")


def test_heading_line_is_left_unnamed_when_the_heading_cuts_it() -> None:
    # 머리 글이 줄을 다 담을 때만 그 줄 id — 잘린 긴 줄은 줄 목록에 남아 다 읽힌다
    short = AsisLine(id=11, text="SYNTHETIC title", number_hidden_len=0)
    long = AsisLine(id=12, text="SYNTHETIC " * 30, number_hidden_len=0)
    blank = AsisLine(id=13, text="  ", number_hidden_len=0)

    assert find_heading_line([blank, short]) == (11, "SYNTHETIC title")
    line_id, text = find_heading_line([long])
    assert (line_id, len(text)) == (None, MAX_HEADING_CHARS)
    assert find_heading_line([blank]) == (None, "")


def _build_numbered_interleaved() -> bytes:
    """사진 유추 재현(IMG_1992 · 1993, 1차 N1) — 영문 문단만 Word 자동 번호(1.1.1.1.)이고 바로 뒤 한글 문단은 번호 없는 번역, 그림 · 표 캡션 한 쌍씩."""
    levels = [("decimal", "%1."), ("decimal", "%1.%2."), ("decimal", "%1.%2.%3."), ("decimal", "%1.%2.%3.%4.")]
    body = "".join([
        numbered("SYNTHETIC Procedures", 1, 0), p("합성 절차"),
        numbered("SYNTHETIC Operation", 1, 1), p("합성 작동"),
        numbered("SYNTHETIC Start the instrument.", 1, 2), p("합성 기기를 켠다."),
        numbered("SYNTHETIC Set the values as in Table 1.", 1, 3), p("표 1과 같이 값을 맞춘다."),
        p("Figure 1 SYNTHETIC layout"), p("그림1 합성 배치"), p("Table 1 SYNTHETIC values"), p("표 1 합성 값"),
    ])
    return build_docx(body, numbering=make_list(1, levels, [1]))


@pytest.mark.parametrize("output_lang", ["ko", "en"])
def test_hidden_numbered_lines_still_send_their_number_for_the_preview(client: TestClient, output_lang: str) -> None:
    bundle = create_bundle(client, output_lang=output_lang)
    _upload(client, bundle["id"], _build_numbered_interleaved, "SYNTHETIC_SOP-QA-0190 Numbered.docx")

    [document] = _get_asis(client, bundle["id"])["documents"]
    [shown] = _get_asis(client, bundle["id"], hidden=True)["documents"]

    # 숨은 줄을 싣지 않아도 그 문단 번호는 온다 — Preview가 눈 단추와 상관없이 1.1.1.1.을 건다(1차 N1)
    numbers = {item["number"]: item["xml_path"] for item in document["hidden_numbers"]}
    if output_lang == "ko":
        assert numbers == {"1.": "document/body/p[1]", "1.1.": "document/body/p[3]", "1.1.1.": "document/body/p[5]", "1.1.1.1.": "document/body/p[7]"}
    else:
        assert numbers == {}  # 한글 줄은 번호가 없다
    assert "hidden_numbers" not in shown  # 숨은 줄을 실으면 줄 자신이 번호를 갖는다
    # Tree 쪽은 원본 그대로 — 번호 없는 한글 문단은 번호 없이, 네 마디 번호는 셋째 마디 묶음 안에(묶음 깊이 3)
    group = _groups(_get_asis(client, bundle["id"]), document["id"])["1.1.1"]
    assert [line["number"] for line in group if line["lang"] == "ko"] == ([None, None, None, None] if output_lang == "ko" else [])


def test_ac2_ko_bundle_shows_korean_and_neutral_and_english_only_documents_fall_back(client: TestClient) -> None:
    bundle = create_bundle(client, output_lang="ko")
    mixed = _upload(client, bundle["id"], CASES["S_INTERLEAVED"], "SYNTHETIC_SOP-QA-0101 Mixed.docx")
    english = _upload(client, bundle["id"], EN_DOCX, "SYNTHETIC_SOP-QA-0102 English.docx")

    asis = _get_asis(client, bundle["id"])

    mixed_lines = [line for lines in _groups(asis, mixed["id"]).values() for line in lines]
    assert {line["lang"] for line in mixed_lines} == {"ko", "neutral"}
    english_lines = [line for lines in _groups(asis, english["id"]).values() for line in lines]
    # 출력 언어 줄이 없는 문서는 다른 언어 줄이 보통 줄로 보인다 — 줄에 대신 보임 표시는 없다(1차 D6 · LG)
    assert {line["lang"] for line in english_lines} == {"en"}
    assert not any("lang_fallback" in line for line in mixed_lines + english_lines)
    # 같은 조건이 문서 경고(N2-R8)를 낸다
    assert [warning["kind"] for warning in english["warnings"]] == ["no_output_language_lines"]
    assert mixed["warnings"] == []


def test_ac3_toc_front_and_history_lines_are_left_out_unless_asked(client: TestClient) -> None:
    bundle = create_bundle(client)
    document = _upload(client, bundle["id"], CASES["S_BAND_NOISE"], "SYNTHETIC_SOP-QA-0101 Noise.docx")

    plain = _get_asis(client, bundle["id"])
    hidden = _get_asis(client, bundle["id"], hidden=True)

    shown = [text for lines in _groups(plain, document["id"]).values() for text in _texts(lines)]
    assert not any("........" in text or text in ("개정 이력", "New document", "목차") for text in shown)
    noise = next(item for item in hidden["documents"] if item["id"] == document["id"])["ungrouped_lines"]
    assert {line["noise_kind"] for line in noise} == {"toc", "front", "history"}
    assert all(line["hidden"] and line["part"] == "body" for line in noise)
    assert "ungrouped_lines" not in plain["documents"][0]


def test_with_hidden_adds_other_language_lines_in_document_order(client: TestClient) -> None:
    bundle = create_bundle(client, output_lang="ko")
    document = _upload(client, bundle["id"], CASES["S_INTERLEAVED"], "SYNTHETIC_SOP-QA-0101 Mixed.docx")

    groups = _groups(_get_asis(client, bundle["id"], hidden=True), document["id"])

    assert [(line["text"], line.get("hidden", False)) for line in groups["7.1"]] == [
        ("7.1. 합성 장비 세척 절차를 정한다.", False), ("This procedure defines the synthetic cleaning.", True),
    ]


def test_ac4_figures_and_captions_are_lines_but_not_content(client: TestClient) -> None:
    bundle = create_bundle(client)
    document = _upload(client, bundle["id"], CASES["S_INTERLEAVED"], "SYNTHETIC_SOP-QA-0101 Mixed.docx")

    item = _get_asis(client, bundle["id"])["documents"][0]

    group = next(group for group in item["groups"] if group["key"] == "7.4.3")
    kinds = [line["kind"] for line in group["lines"]]
    assert {"figure", "caption"} <= set(kinds)
    assert group["n_content_lines"] == sum(1 for kind in kinds if kind in ("heading", "sentence", "cell"))
    # 내용 줄이 아닌 줄만 표시를 단다 — 화면은 이 값으로 흐리게 보인다(판정을 다시 하지 않는다)
    assert [line["kind"] for line in group["lines"] if line.get("is_content") is False] == [
        kind for kind in kinds if kind in ("figure", "caption")
    ]
    assert group["n_content_lines"] == sum(1 for line in group["lines"] if "is_content" not in line)
    assert document["counts"]["lines"] == sum(group["n_content_lines"] for group in item["groups"])
    # 글 속 그림 둘은 줄의 토큰이다(이름은 N06)
    tokens = [token for group in item["groups"] for line in group["lines"] for token in line["icon_tokens"]]
    assert len(tokens) == 1 and tokens[0]["at"] == len("세척 전 안전 표시")  # ko 묶음에는 한글 줄의 아이콘 하나만 보인다


def test_ac6_separate_halves_make_five_groups_and_show_by_language(client: TestClient) -> None:
    korean = create_bundle(client, output_lang="ko")
    english = create_bundle(client, "SYNTHETIC en bundle", output_lang="en")
    ko_doc = _upload(client, korean["id"], CASES["S_SEPARATE"], "SYNTHETIC_SOP-QA-0101 Halves.docx")
    en_doc = _upload(client, english["id"], CASES["S_SEPARATE"], "SYNTHETIC_SOP-QA-0101 Halves.docx")

    ko_groups = _groups(_get_asis(client, korean["id"]), ko_doc["id"])
    en_groups = _groups(_get_asis(client, english["id"]), en_doc["id"])

    assert list(ko_groups) == list(en_groups) == [FRONT_KEY, "7.1", "7.2", "7.3", "7.4"]
    assert {line["lang"] for key in ("7.1", "7.2", "7.3") for line in ko_groups[key]} == {"ko"}
    assert {line["lang"] for line in ko_groups["7.4"]} == {"en"}  # 한글 줄이 없는 묶음은 영어 줄이 보통 줄로
    assert {line["lang"] for lines in list(en_groups.values())[1:] for line in lines} == {"en"}


def test_asis_is_for_members_only(client: TestClient) -> None:
    bundle = create_bundle(client)

    outsider = client.get(f"/api/bundles/{bundle['id']}/asis", headers=OUTSIDER)
    admin = client.get(f"/api/bundles/{bundle['id']}/asis", headers=ADMIN)

    assert (outsider.status_code, outsider.json()["detail"]["code"]) == (404, "bundle_not_found")
    assert admin.status_code == 404  # 원문 글이라 묶음을 고치지 않는 관리자에게는 열지 않는다
    assert _get_asis(client, bundle["id"]) == {"documents": []}


def test_rebuild_groups_keeps_ids_of_the_same_key_and_drops_lost_keys(client: TestClient) -> None:
    bundle = create_bundle(client)
    document = _upload(client, bundle["id"], CASES["S_AC1"], "SYNTHETIC_SOP-QA-0101 AC1.docx")

    async def _load(session: AsyncSession) -> dict[str, int]:
        rows = await session.execute(select(AsisGroup.key, AsisGroup.id).where(AsisGroup.document_id == document["id"]))
        return dict(rows.tuples().all())

    before = run_in_session(_load)

    async def _close_75(session: AsyncSession) -> None:
        # 7.5 제목 줄을 여는 번호가 없는 줄로 바꾸면(N16 손질 흉내) 7.5 묶음은 사라지고 그 줄은 7.4.2로 간다
        await session.execute(update(AsisLine).where(
            AsisLine.document_id == document["id"], AsisLine.opener == "7.5"
        ).values(opener=None))
        await rebuild_groups(session, document["id"])
        await session.commit()

    run_in_session(_close_75)
    after = run_in_session(_load)

    assert after == {key: group_id for key, group_id in before.items() if key != "7.5"}
    groups = _groups(_get_asis(client, bundle["id"]), document["id"])
    assert _texts(groups["7.4.2"])[-1] == "7.5 합성 마무리"


def test_page_header_and_footer_lines_are_ungrouped(client: TestClient) -> None:
    bundle = create_bundle(client, output_lang="en")
    data = build_docx(
        p("7.1 Weigh the sample.") + p("Record the weight."), headers=[tbl([["SOP-QA-0101", "3.0"]])],
        footers=[p("CONFIDENTIAL")],
    )
    document = _upload(client, bundle["id"], data, "SYNTHETIC_SOP-QA-0101 Header.docx")

    plain = _groups(_get_asis(client, bundle["id"]), document["id"])
    hidden = _get_asis(client, bundle["id"], hidden=True)["documents"][0]["ungrouped_lines"]

    assert plain == {"7.1": plain["7.1"]} and _texts(plain["7.1"]) == ["7.1 Weigh the sample.", "Record the weight."]
    assert [(line["part"], line["text"]) for line in hidden] == [
        ("header", "SOP-QA-0101"), ("header", "3.0"), ("footer", "CONFIDENTIAL"),
    ]


@pytest.mark.parametrize("output_lang", ["ko", "en"])
def test_a_mixed_short_table_shows_its_rows_in_either_bundle(client: TestClient, output_lang: str) -> None:
    bundle = create_bundle(client, output_lang=output_lang)
    data = build_docx(
        p("7.1 합성 무게를 잰다.") + p("7.1 Weigh the synthetic sample.")
        + tbl([["항목", "Item", "값"], ["무게", "Weight", "25 %"]])
    )
    document = _upload(client, bundle["id"], data, "SYNTHETIC_SOP-QA-0101 Mixed table.docx")

    lines = _groups(_get_asis(client, bundle["id"]), document["id"])["7.1"]

    expected = {"ko": ["항목 | 값", "무게 | 25 %"], "en": ["Item", "Weight | 25 %"]}[output_lang]
    assert [line["text"] for line in lines if line["kind"] == "cell"] == expected


def test_a_korean_body_with_an_english_footer_is_warned_in_an_english_bundle(client: TestClient) -> None:
    # 머리말 · 꼬리말은 묶음 밖이라 보기에 나오지 않는다 — 경고도 같은 줄만 센다(is_outside_flow)
    bundle = create_bundle(client, output_lang="en")
    data = build_docx(p("7.1 합성 무게를 잰다.") + p("결과를 적는다."), footers=[p("CONFIDENTIAL")])

    document = _upload(client, bundle["id"], data, "SYNTHETIC_SOP-QA-0101 Footer.docx")

    assert [warning["detail"] for warning in document["warnings"]] == [{"output_lang": "en", "shown_lang": "ko"}]
