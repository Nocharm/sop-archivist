"""To-be 섹션 나무 API — 올릴 때 나무가 생기고(N4-R1 · AC1 · AC2), 묶음 언어로 읽고(R8 · AC5), 섹션의 줄을 읽고, 구성원만 연다.
규모 시험(최악 To-be 40문서 · 섹션 1,500개의 응답 시간과 크기)은 slow 표시."""

import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.sop import ingest
from app.sop.doc_meta import detect_language_layout
from app.sop.extract import worker
from app.sop.extract.docx_reader import read_docx
from app.sop.extract.types import ExtractLimits
from app.sop.models import Bundle, Document, TobeLine, TobeNode
from app.sop.segment import RULE_PARAGRAPH
from app.sop.tobe import HEAD_TEXT_CHARS, _cut_head, write_tobe_tree
from app.sop.tobe_tree import build_tobe_tree
from scripts.synthetic_tobe import TOBE_SOP_FILE_NAME, TOBE_WI_FILE_NAME, build_tobe_sop, build_tobe_wi
from scripts.synthetic_worst_tobe import WORST_TOBE_SECTIONS, build_worst_tobe_documents
from tests.access_helpers import add_grant, run_in_session
from tests.docx_factory import build_docx, make_style, p, tbl
from tests.sop_helpers import ADMIN, EDITOR, OUTSIDER, OWNER, add_member, create_bundle, get_bundle
from tests.test_sop_docx_reader import LIMITS
from tests.test_synthetic_tobe import SOP_PATHS, SOP_SECTION_PATHS, WI_PATHS

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
HEADING = make_style("Heading1", "heading 1", outline=0)
EN_ONLY_SOP = build_docx(
    p("1. Purpose", "Heading1") + p("Weigh the sample on Instrument X.") + p("1.1 Scope") + p("It applies to Plant A."),
    styles=HEADING,
)
LONG_LINE = "저울 " * 100
LONG_SOP = build_docx(p("1. 목적", "Heading1") + p(LONG_LINE) + p("둘째 줄."), styles=HEADING)


@pytest.fixture(autouse=True)
def permissions(
    clean_bundles: None, clean_directory: None, enforce: None, demo_access: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    """권한 판정을 켜고 dev.admin만 sysadmin으로 둔다 — qa.member에게 묶음 만들기를 준다."""
    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    add_grant("user", "qa.member", permission="bundle.create")


@pytest.fixture(autouse=True)
def inline_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    """추출을 자식 프로세스 없이 이 프로세스에서 돌린다 — 자식을 거치는 길은 시드 시험(test_seed_v2_demo)이 본다."""

    async def run_inline(data: bytes, file_format: str, limits: ExtractLimits, **_: object) -> worker.WorkerResult:
        return worker.run_extraction(data, file_format, limits)

    monkeypatch.setattr(ingest, "extract_in_subprocess", run_inline)


def _upload(
    client: TestClient, bundle_id: int, data: bytes, name: str = TOBE_WI_FILE_NAME, side: str = "tobe",
    headers: dict[str, str] = OWNER,
) -> dict:
    response = client.post(
        f"/api/bundles/{bundle_id}/documents", data={"side": side}, files={"file": (name, data, DOCX_TYPE)},
        headers=headers,
    )
    assert response.status_code == 201, response.text
    return response.json()["document"]


def _delete(client: TestClient, bundle_id: int, document_id: int) -> None:
    revision = get_bundle(client, bundle_id)["revision"]
    assert client.delete(f"/api/documents/{document_id}?revision={revision}", headers=OWNER).status_code == 200


def _tobe(client: TestClient, bundle_id: int, headers: dict[str, str] = OWNER) -> list[dict]:
    response = client.get(f"/api/bundles/{bundle_id}/tobe", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["documents"]


def _lines(client: TestClient, node_id: int, *, with_hidden: bool = False) -> dict:
    """펼친 글 — 기본은 보이는 줄만(화면이 숨은 줄 보기를 끈 때 그리는 것), with_hidden이면 응답 그대로."""
    response = client.get(f"/api/tobe-nodes/{node_id}/lines", headers=OWNER)
    assert response.status_code == 200, response.text
    body = response.json()
    return body if with_hidden else {**body, "lines": [line for line in body["lines"] if not line["hidden"]]}


def _count(model: type) -> int:
    async def _load(session: AsyncSession) -> int:
        return await session.scalar(select(func.count()).select_from(model)) or 0

    return run_in_session(_load)


# --- 올릴 때 나무가 생긴다 (N4-R1 · AC1 · AC2) ---


def test_uploading_a_tobe_wi_builds_its_tree_in_the_same_write(client: TestClient) -> None:
    bundle = create_bundle(client)

    document = _upload(client, bundle["id"], build_tobe_wi())

    assert (document["status"], document["kind"], document["counts"], document["warnings"]) == ("ready", "WI", {"nodes": 19}, [])
    [tree] = _tobe(client, bundle["id"])
    assert (tree["id"], tree["doc_no"], tree["version"], tree["kind"]) == (document["id"], "WI-QA-0201", "1.0", "WI")
    assert [node["path"] for node in tree["nodes"]] == WI_PATHS
    by_path = {node["path"]: node for node in tree["nodes"]}
    assert (by_path["ch3"]["is_section"], by_path["ch1"]["is_section"]) == (True, False)
    ids = {node["id"]: node["path"] for node in tree["nodes"]}
    assert [ids.get(by_path[path]["parent_id"]) for path in ("ch1", "ch1/1.1", "ch1/1.1/A/A-1", "ch3/B", "part:rel")] == [
        None, "ch1", "ch1/1.1/A", "ch3", None,
    ]
    assert [(by_path[path]["level"], by_path[path]["label"]) for path in ("ch2", "ch2/2.1", "ch1/1.1/A/A-1", "part:app1")] == [
        ("chapter", "Chapter 2"), ("step", "2.1"), ("line", "A-1"), ("part", "Appendix 1"),
    ]
    listed = client.get(f"/api/bundles/{bundle['id']}/documents", headers=OWNER).json()["documents"]
    assert [row["counts"] for row in listed] == [{"nodes": 19}]
    # 라벨이 곧 제목인 부분은 제목을 비워 보낸다 — 행에 "Document Information"이 두 번 서지 않게(원칙 1, 1차 T2). 제 제목이 있는 부록은 그대로
    assert [(by_path[path]["label"], by_path[path]["title"]) for path in ("part:docinfo", "part:flow", "part:app1")] == [
        ("Document Information", ""), ("Process Flow", ""), ("Appendix 1", "점검표"),
    ]


def test_uploading_a_tobe_sop_merges_its_two_sets(client: TestClient) -> None:
    bundle = create_bundle(client)

    document = _upload(client, bundle["id"], build_tobe_sop(), TOBE_SOP_FILE_NAME)

    [tree] = _tobe(client, bundle["id"])
    assert (document["counts"], document["kind"]) == ({"nodes": 18}, "SOP")
    assert [node["path"] for node in tree["nodes"]] == SOP_PATHS
    assert all(node["is_section"] and node["level"] in ("clause", "part") for node in tree["nodes"] if node["path"] in SOP_SECTION_PATHS)
    assert [node["level"] for node in tree["nodes"] if node["path"] not in SOP_SECTION_PATHS] == ["line", "line"]  # 부록 안 번호 묶음(G3)


def test_asis_and_refused_uploads_build_no_tree(client: TestClient) -> None:
    bundle = create_bundle(client)

    asis = _upload(client, bundle["id"], build_tobe_wi(), side="asis")
    refused = _upload(client, bundle["id"], b"not a zip", "SYNTHETIC_broken.docx")

    # As-is로 올리면 줄 · 묶음 수만 있고 마디는 없다
    assert (asis["status"], sorted(asis["counts"]), refused["status"], refused["counts"]) == ("ready", ["groups", "lines"], "rejected", None)
    assert _tobe(client, bundle["id"]) == [] and _count(TobeNode) == 0


def test_tree_warnings_join_the_document_warnings(client: TestClient) -> None:
    bundle = create_bundle(client)
    twice = build_docx(tbl([["Chapter 1. 준비"], ["가"]]) + p("사이 글") + tbl([["Chapter 1. 준비 다시"], ["나"]]))
    plain = build_docx(p("번호 없는 문서다.") + p("둘째 문단."))

    odd = build_docx(p("1. 목적", "Heading1") + p("0.5 M NaOH") + p("용액을 넣는다."), styles=HEADING)

    duplicate = _upload(client, bundle["id"], twice, "SYNTHETIC_WI-QA-0301.docx")
    flat = _upload(client, bundle["id"], plain, "SYNTHETIC_SOP-QA-0302.docx")
    suspicious = _upload(client, bundle["id"], odd, "SYNTHETIC_SOP-QA-0303.docx")

    assert duplicate["warnings"] == [{"kind": "duplicate_path", "detail": {"count": 1, "paths": ["ch1#2"]}}]
    assert flat["warnings"] == [{"kind": "no_sections", "detail": {}}]
    assert suspicious["warnings"] == [{"kind": "suspicious_section_number", "detail": {"count": 1, "paths": ["0.5"]}}]
    _delete(client, bundle["id"], suspicious["id"])
    trees = _tobe(client, bundle["id"])
    assert [[node["path"] for node in tree["nodes"]] for tree in trees] == [["ch1", "ch1#2"], ["part:doc"]]
    assert [node["label"] for node in trees[0]["nodes"]] == ["Chapter 1", "Chapter 1 #2"]
    assert (trees[1]["nodes"][0]["label"], trees[1]["nodes"][0]["n_lines"]) == ("Document", 2)


def test_deleting_the_document_removes_its_tree(client: TestClient) -> None:
    bundle = create_bundle(client)
    document = _upload(client, bundle["id"], build_tobe_wi())
    assert (_count(TobeNode), _count(TobeLine) > 0) == (19, True)

    revision = get_bundle(client, bundle["id"])["revision"]
    deleted = client.delete(f"/api/documents/{document['id']}?revision={revision}", headers=OWNER)

    assert deleted.status_code == 200 and (_count(TobeNode), _count(TobeLine)) == (0, 0)


# --- 묶음 언어로 읽기 (N4-R8 · AC5) ---


def test_titles_and_head_text_follow_the_bundle_language(client: TestClient) -> None:
    korean, english = create_bundle(client, "SYNTHETIC ko"), create_bundle(client, "SYNTHETIC en", output_lang="en")
    for bundle in (korean, english):
        _upload(client, bundle["id"], build_tobe_wi())

    ko = {node["path"]: node for node in _tobe(client, korean["id"])[0]["nodes"]}
    en = {node["path"]: node for node in _tobe(client, english["id"])[0]["nodes"]}

    assert [(ko[path]["title"], en[path]["title"]) for path in ("ch1", "ch1/1.1", "ch3", "part:app1")] == [
        ("준비", "Preparation"), ("저울 수평 확인", "Check the balance level"), ("정리", "Cleanup"), ("점검표", "Checklist"),
    ]
    assert not any(node["title_fallback"] for node in (*ko.values(), *en.values()))
    # 첫 줄과 줄 수는 그 마디의 글(아래 줄 마디까지, 다른 섹션은 빼고)에서 — 단계는 제 줄 1 + 줄 마디 셋
    assert (ko["ch1/1.1"]["n_lines"], ko["ch1/1.1"]["head_text"]) == (4, "Instrument X의 수평계를 본다.")
    assert (en["ch1/1.1"]["n_lines"], en["ch1/1.1"]["head_text"]) == (4, "Look at the level indicator of Instrument X.")
    assert (ko["ch1"]["n_lines"], ko["ch1"]["head_text"]) == (1, "보호구를 착용하고 저울 주변을 정리한다.")  # 단계는 다른 섹션이다
    assert (ko["ch3"]["n_lines"], en["ch3/B"]["head_text"]) == (4, "Discard the used wipe in the designated bin.")
    # 흐름도는 그림 줄뿐이라 첫 줄 글이 없다
    assert (ko["part:flow"]["n_lines"], ko["part:flow"]["head_text"]) == (1, "")
    # 문서 정보는 국문 세트 앞에 한 번만 있다 — 영어 묶음에서는 그 줄로 대신 보인다
    assert (ko["part:docinfo"]["n_lines"], en["part:docinfo"]["n_lines"]) == (19, 19)
    assert en["part:docinfo"]["head_text"] == "Governing SOP"


def test_a_document_with_one_language_set_falls_back_to_it(client: TestClient) -> None:
    korean, english = create_bundle(client, "SYNTHETIC ko"), create_bundle(client, "SYNTHETIC en", output_lang="en")
    for bundle in (korean, english):
        _upload(client, bundle["id"], EN_ONLY_SOP, "SYNTHETIC_SOP-QA-0401.docx")

    ko, en = _tobe(client, korean["id"])[0]["nodes"], _tobe(client, english["id"])[0]["nodes"]

    assert [(node["path"], node["title"], node["title_fallback"]) for node in ko] == [("1", "Purpose", True), ("1.1", "Scope", True)]
    assert [(node["title"], node["title_fallback"]) for node in en] == [("Purpose", False), ("Scope", False)]
    assert [(node["n_lines"], node["head_text"]) for node in ko] == [(1, "Weigh the sample on Instrument X."), (1, "It applies to Plant A.")]
    lines = _lines(client, ko[0]["id"], with_hidden=True)
    # 출력 언어 줄이 없는 섹션은 다른 언어 줄이 보통 줄로(hidden 아님) — 대신 보임 표시는 없다(1차 D6 · LG)
    assert [(line["text"], line["hidden"]) for line in lines["lines"]] == [("Weigh the sample on Instrument X.", False)]
    assert "lang_fallback" not in lines


def test_head_text_is_the_first_piece_before_a_line_break() -> None:
    # 칸 안 줄바꿈(추출기의 "\n") 앞 조각만 — 뒤가 더 있으면 " …", 첫 조각이 길면 잘라 "…"(넘김 A1)
    long_piece = "SYNTHETIC " * 20

    assert _cut_head("• (Merck) Set the balance.\n• (Sartorius) Press zero.") == "• (Merck) Set the balance. …"
    assert _cut_head("\n  \nOnly piece  here ") == "Only piece here"
    assert _cut_head(f"{long_piece}\nnext") == long_piece[:HEAD_TEXT_CHARS] + "…"
    assert _cut_head(" \n ") == ""


def test_head_text_is_cut_at_the_limit(client: TestClient) -> None:
    bundle = create_bundle(client)
    _upload(client, bundle["id"], LONG_SOP, "SYNTHETIC_SOP-QA-0402.docx")

    [node] = _tobe(client, bundle["id"])[0]["nodes"]

    assert (node["n_lines"], len(node["head_text"]), node["head_text"][-1]) == (2, HEAD_TEXT_CHARS + 1, "…")
    assert LONG_LINE.startswith(node["head_text"][:-1])


# --- 섹션의 줄 ---


def test_node_lines_are_the_section_text_in_the_bundle_language(client: TestClient) -> None:
    bundle = create_bundle(client)
    _upload(client, bundle["id"], build_tobe_wi())
    nodes = {node["path"]: node for node in _tobe(client, bundle["id"])[0]["nodes"]}

    step = _lines(client, nodes["ch1/1.1"]["id"])
    both = _lines(client, nodes["ch1/1.1"]["id"], with_hidden=True)
    chapter = _lines(client, nodes["ch1"]["id"])

    assert step["node_id"] == nodes["ch1/1.1"]["id"]
    assert [(line["lang"], line["kind"], line["text"]) for line in step["lines"]] == [
        ("ko", "cell", "Instrument X의 수평계를 본다."),
        ("ko", "cell", "수평 나사를 돌려 기포를 가운데에 맞춘다."),
        ("ko", "cell", "기포가 움직이지 않으면 관리자에게 알린다."),
        ("ko", "cell", "바람막이 문을 닫는다."),
    ]
    paths = {node["id"]: path for path, node in nodes.items()}
    assert [paths[line["node_id"]] for line in step["lines"]] == ["ch1/1.1", "ch1/1.1/A", "ch1/1.1/A/A-1", "ch1/1.1/B"]
    assert [(line["lang"], line["hidden"]) for line in both["lines"]] == [("ko", False)] * 4 + [("en", True)] * 4
    assert [line["text"] for line in chapter["lines"]] == ["보호구를 착용하고 저울 주변을 정리한다."]
    symbols = [line for line in _lines(client, nodes["part:docinfo"]["id"])["lines"] if line["icon_tokens"]]
    assert [(line["text"], line["icon_tokens"][0]["at"], len(line["icon_tokens"][0]["md5"])) for line in symbols] == [
        (": Quality/Process Precautions", 0, 32), (": Safety", 0, 32), (": Why", 0, 32),
    ]


@pytest.mark.parametrize("output_lang", ["ko", "en"])
def test_tree_line_counts_agree_with_the_lines_of_every_node(client: TestClient, output_lang: str) -> None:
    # 나무 응답의 줄 수 · 첫 줄(한 번에 더해 셈)과 줄 응답(build_section_text)이 마디마다 같은 글을 가리킨다
    bundle = create_bundle(client, output_lang=output_lang)
    _upload(client, bundle["id"], build_tobe_wi())
    _upload(client, bundle["id"], build_tobe_sop(), TOBE_SOP_FILE_NAME)

    for tree in _tobe(client, bundle["id"]):
        for node in tree["nodes"]:
            lines = _lines(client, node["id"])["lines"]
            texts = [" ".join(line["text"].split()) for line in lines if line["kind"] != "figure" and line["text"].strip()]
            assert node["n_lines"] == len(lines), node["path"]
            assert node["head_text"] == (texts[0] if texts else ""), node["path"]


# --- 구성원만 연다 ---


def test_only_members_read_the_tree_and_its_lines(client: TestClient) -> None:
    bundle = create_bundle(client)
    add_member(client, bundle["id"], "qa.lead")
    _upload(client, bundle["id"], build_tobe_wi())
    node_id = _tobe(client, bundle["id"], EDITOR)[0]["nodes"][0]["id"]

    tree = {name: client.get(f"/api/bundles/{bundle['id']}/tobe", headers=headers) for name, headers in (("outsider", OUTSIDER), ("admin", ADMIN))}
    lines = {
        name: client.get(f"/api/tobe-nodes/{node_id}/lines", headers=headers)
        for name, headers in (("editor", EDITOR), ("outsider", OUTSIDER), ("admin", ADMIN))
    }
    missing = client.get("/api/tobe-nodes/999999/lines", headers=OWNER)

    # 구성원이 아니면 있는 묶음 · 마디도 404다 — 원문 글이라 묶음을 고치지 않는 관리자(bundle.admin)에게도 열지 않는다
    assert {name: (r.status_code, r.json()["detail"]["code"]) for name, r in tree.items()} == {
        "outsider": (404, "bundle_not_found"), "admin": (404, "bundle_not_found"),
    }
    assert lines["editor"].status_code == 200
    assert [(lines[name].status_code, lines[name].json()["detail"]["code"]) for name in ("outsider", "admin")] == [
        (404, "tobe_node_not_found"), (404, "tobe_node_not_found"),
    ]
    assert (missing.status_code, missing.json()["detail"]["code"]) == (404, "tobe_node_not_found")
    assert client.get("/api/tobe-nodes/0/lines", headers=OWNER).status_code == 422


# --- 찾기용 묶음 줄 (사용자 요청 2026-12-06 — To-be 찾기가 줄 글까지) ---


def _search_lines(client: TestClient, bundle_id: int, headers: dict[str, str] = OWNER) -> list[dict]:
    response = client.get(f"/api/bundles/{bundle_id}/tobe/lines", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["lines"]


@pytest.mark.parametrize("output_lang", ["ko", "en"])
def test_bundle_lines_are_the_text_of_every_shown_node(client: TestClient, output_lang: str) -> None:
    # 마디마다 /tobe-nodes/{id}/lines와 같은 줄(같은 범위 · 같은 언어) — 줄 마디(A · B)는 나무에 보이지 않으니 따로 싣지 않는다
    bundle = create_bundle(client, output_lang=output_lang)
    _upload(client, bundle["id"], build_tobe_wi())
    _upload(client, bundle["id"], build_tobe_sop(), TOBE_SOP_FILE_NAME)

    found = _search_lines(client, bundle["id"])

    by_node: dict[int, list[tuple[int, str]]] = {}
    for line in found:
        by_node.setdefault(line["node_id"], []).append((line["line_id"], line["text"]))
    shown = [node for tree in _tobe(client, bundle["id"]) for node in tree["nodes"] if node["level"] != "line"]
    for node in shown:
        expected = [(line["id"], line["text"]) for line in _lines(client, node["id"])["lines"] if line["text"]]
        assert by_node.get(node["id"], []) == expected, node["path"]
    assert set(by_node) <= {node["id"] for node in shown}
    assert all(line["text"] for line in found)


def test_bundle_lines_follow_the_bundle_language_and_fall_back(client: TestClient) -> None:
    korean, english = create_bundle(client, "SYNTHETIC ko"), create_bundle(client, "SYNTHETIC en", output_lang="en")
    for bundle in (korean, english):
        _upload(client, bundle["id"], build_tobe_wi())
    only_en = create_bundle(client, "SYNTHETIC only en")
    _upload(client, only_en["id"], EN_ONLY_SOP, "SYNTHETIC_SOP-QA-0401.docx")

    def texts(bundle_id: int, path: str) -> list[str]:
        node_id = next(node["id"] for node in _tobe(client, bundle_id)[0]["nodes"] if node["path"] == path)
        return [line["text"] for line in _search_lines(client, bundle_id) if line["node_id"] == node_id]

    assert texts(korean["id"], "ch1/1.1")[0] == "Instrument X의 수평계를 본다."
    assert texts(english["id"], "ch1/1.1")[0] == "Look at the level indicator of Instrument X."
    # 출력 언어 줄이 없는 마디는 다른 언어 줄로(줄 읽기의 lang_fallback과 같은 규칙)
    assert texts(only_en["id"], "1") == ["Weigh the sample on Instrument X."]


def test_bundle_lines_skip_a_node_merged_into_the_section_before(client: TestClient) -> None:
    bundle = create_bundle(client)
    document = _upload(client, bundle["id"], build_tobe_sop(), TOBE_SOP_FILE_NAME)
    nodes = {node["path"]: node for node in _tobe(client, bundle["id"])[0]["nodes"]}
    merged = [line["line_id"] for line in _search_lines(client, bundle["id"]) if line["node_id"] == nodes["6.2"]["id"]]
    assert merged

    edited = client.post(
        f"/api/bundles/{bundle['id']}/tobe/edits",
        json={"revision": get_bundle(client, bundle["id"])["revision"], "document_id": document["id"], "op": "demote", "node_id": nodes["6.2"]["id"]},
        headers=OWNER,
    )
    assert edited.status_code == 200 and edited.json()["applied"], edited.text

    after = _search_lines(client, bundle["id"])
    # 숨긴 마디(tobe_live)는 싣지 않고, 그 줄은 합쳐진 앞 섹션의 글로 온다
    assert all(line["node_id"] != nodes["6.2"]["id"] for line in after)
    assert set(merged) <= {line["line_id"] for line in after if line["node_id"] == nodes["6.1"]["id"]}


def test_only_members_read_the_bundle_lines(client: TestClient) -> None:
    bundle = create_bundle(client)
    add_member(client, bundle["id"], "qa.lead")
    _upload(client, bundle["id"], build_tobe_wi())

    read = {
        name: client.get(f"/api/bundles/{bundle['id']}/tobe/lines", headers=headers)
        for name, headers in (("editor", EDITOR), ("outsider", OUTSIDER), ("admin", ADMIN))
    }

    # /tobe와 같다 — 구성원이 아니면 있는 묶음도 404, 원문 글이라 관리자(bundle.admin)에게도 열지 않는다
    assert read["editor"].status_code == 200 and read["editor"].json()["lines"]
    assert [(read[name].status_code, read[name].json()["detail"]["code"]) for name in ("outsider", "admin")] == [
        (404, "bundle_not_found"), (404, "bundle_not_found"),
    ]
    assert _search_lines(client, create_bundle(client, "SYNTHETIC empty")["id"]) == []


# --- 규모 (G17 최악 자료: To-be 40문서 · 섹션 1,500개) ---


@pytest.mark.slow
def test_worst_tobe_bundle_tree_response_time_and_size(client: TestClient) -> None:
    """기준은 정해지지 않았다 — 숫자를 재서 내고(-s로 본다), 한 자릿수 초를 넘는 퇴행만 막는다."""
    bundle = create_bundle(client)
    documents = build_worst_tobe_documents()

    async def _write(session: AsyncSession) -> None:
        # 업로드 흐름(자식 프로세스 40번) 대신 같은 추출 · 같은 나무 쓰기를 이 프로세스에서 — 재는 것은 읽기다
        for name, data in documents:
            result = read_docx(data, LIMITS)
            layout = detect_language_layout(
                result.blocks, has_language_halves=result.has_language_halves, rule=RULE_PARAGRAPH, split_lines=True
            )
            document = Document(
                bundle_id=bundle["id"], side="tobe", kind="WI" if "_WI-" in name else "SOP", file_name=name, size_bytes=len(data),
                sha256=name, status="ready", lang_layout=layout, uploaded_by="qa.member",
            )
            session.add(document)
            await session.flush()
            await write_tobe_tree(session, document, build_tobe_tree(result, layout))
        await session.commit()

    started = time.perf_counter()
    run_in_session(_write)
    written = time.perf_counter() - started

    timings = []
    for _ in range(3):
        started = time.perf_counter()
        response = client.get(f"/api/bundles/{bundle['id']}/tobe", headers=OWNER)
        timings.append(time.perf_counter() - started)
    trees = response.json()["documents"]
    n_nodes = sum(len(tree["nodes"]) for tree in trees)
    n_sections = sum(node["is_section"] for tree in trees for node in tree["nodes"])
    section = next(node for node in trees[0]["nodes"] if node["level"] == "step")
    started = time.perf_counter()
    lines = _lines(client, section["id"])
    line_time = time.perf_counter() - started
    started = time.perf_counter()
    search = client.get(f"/api/bundles/{bundle['id']}/tobe/lines", headers=OWNER)
    search_time = time.perf_counter() - started

    print(
        f"\nworst tobe: documents={len(trees)} nodes={n_nodes} sections={n_sections} lines={_count(TobeLine)} "
        f"write={written:.2f}s tobe_get={min(timings) * 1000:.0f}ms(min of 3, max {max(timings) * 1000:.0f}ms) "
        f"bytes={len(response.content)} lines_get={line_time * 1000:.0f}ms "
        f"search_lines_get={search_time * 1000:.0f}ms(bytes {len(search.content)})"
    )
    assert (len(trees), n_sections) == (40, WORST_TOBE_SECTIONS)
    assert len(lines["lines"]) == 4 and min(timings) < 5 and line_time < 2
    assert search.status_code == 200 and search_time < 5
    assert run_in_session(lambda session: session.get(Bundle, bundle["id"])) is not None
