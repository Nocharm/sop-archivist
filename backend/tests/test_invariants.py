"""Source invariants that backend/CLAUDE.md used to state only in prose — one place per rule, recorded AI calls, no source text in logs.

Each failure message says how to fix the cause.
"""

import ast
import io
import re
import tokenize
from collections.abc import Callable, Iterable
from pathlib import Path
from typing import TYPE_CHECKING, Any

import pytest

if TYPE_CHECKING:
    from fastapi.testclient import TestClient

APP = Path(__file__).resolve().parents[1] / "app"

Predicate = Callable[[ast.AST], bool]


def _rel(path: Path) -> str:
    return path.relative_to(APP.parent).as_posix()


def _find(predicate: Predicate, paths: Iterable[Path], allowed: frozenset[str] = frozenset()) -> list[str]:
    """`file:line` of every node the predicate accepts, outside the allowed files."""
    return [
        f"{_rel(path)}:{getattr(node, 'lineno', 0)}"
        for path in sorted(paths)
        if _rel(path) not in allowed
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8")))
        if predicate(node)
    ]


def uses_isspace(node: ast.AST) -> bool:
    return isinstance(node, ast.Attribute) and node.attr == "isspace"


def uses_create_all(node: ast.AST) -> bool:
    return isinstance(node, ast.Attribute) and node.attr == "create_all"


def uses_call_ai(node: ast.AST) -> bool:
    if isinstance(node, ast.Name) and node.id == "call_ai":
        return True
    return isinstance(node, ast.ImportFrom) and any(alias.name == "call_ai" for alias in node.names)


def compute_holds_session(node: ast.AST) -> bool:
    if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) or node.name != "compute":
        return False
    params = [*node.args.posonlyargs, *node.args.args, *node.args.kwonlyargs]
    if any(p.arg == "session" or (p.annotation is not None and "Session" in ast.unparse(p.annotation)) for p in params):
        return True
    return any(isinstance(n, ast.Name) and n.id in {"SessionLocal", "get_session"} for n in ast.walk(node))


def touches_mappings(node: ast.AST) -> bool:
    """The Mapping model or the mapping write service imported, or the mappings table named in SQL text."""
    if isinstance(node, ast.ImportFrom):
        if node.module == "app.sop.mappings":
            return True
        return node.module == "app.sop.models" and any(alias.name == "Mapping" for alias in node.names)
    return isinstance(node, ast.Constant) and isinstance(node.value, str) and re.search(r"\b(?:into|update|from)\s+mappings\b", node.value, re.I) is not None


def imports_external_model_sdk(node: ast.AST) -> bool:
    """An external model vendor SDK imported (anthropic · openai)."""
    vendors = {"anthropic", "openai"}
    if isinstance(node, ast.Import):
        return any(alias.name.split(".")[0] in vendors for alias in node.names)
    return isinstance(node, ast.ImportFrom) and (node.module or "").split(".")[0] in vendors


def raises_http_exception(node: ast.AST) -> bool:
    return isinstance(node, ast.Call) and ast.unparse(node.func).endswith("HTTPException")


def logs_with_traceback(node: ast.AST) -> bool:
    return isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "exception"


def reads_tobe_nodes_directly(node: ast.AST) -> bool:
    """`select(TobeNode…)` · `select_from(TobeNode)` — a To-be node list read that skips tobe_live.select_live_nodes."""
    if not isinstance(node, ast.Call) or not node.args or ast.unparse(node.func).rsplit(".", 1)[-1] not in {"select", "select_from"}:
        return False
    root = node.args[0]
    while isinstance(root, ast.Attribute):
        root = root.value
    return isinstance(root, ast.Name) and root.id == "TobeNode"


def reads_retired_nodes(node: ast.AST) -> bool:
    """`TobeNode.retired_edit_id.is_not(None)` — a query that picks the nodes merged away (hidden) on purpose."""
    return (
        isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr in {"is_not", "isnot"}
        and ast.unparse(node.func.value).endswith("retired_edit_id")
    )


BARE_NOQA = re.compile(r"#\s*noqa(?::\s*[A-Z]+[0-9]+(?:\s*,\s*[A-Z]+[0-9]+)*)?\s*$")


def test_blank_char_judgment_lives_in_segment() -> None:
    # Splitting and text comparison stand on one blank-character rule: segment.is_blank_char / has_visible_char.
    allowed = frozenset({
        "app/sop/segment.py",
        "app/sop/filename.py",  # splits a file name into words; not line text
    })
    found = _find(uses_isspace, APP.rglob("*.py"), allowed)
    assert found == [], f"Use segment.is_blank_char / has_visible_char instead of str.isspace(): {found}"


def test_schema_comes_only_from_alembic() -> None:
    found = _find(uses_create_all, APP.rglob("*.py"))
    assert found == [], f"Tables come from Alembic revisions (`alembic revision --autogenerate`), not create_all: {found}"


def test_ai_calls_go_through_the_recorded_wrapper() -> None:
    # call_ai_recorded leaves one ai_usage_events row per call, failures included.
    found = _find(uses_call_ai, APP.rglob("*.py"), frozenset({"app/ai_client.py", "app/ai_usage.py"}))
    assert found == [], f"Call AI through app.ai_usage.call_ai_recorded, not call_ai: {found}"


def test_app_calls_no_external_model() -> None:
    # AI goes only to the in-house model (OpenAI-compatible HTTP in app/ai_client.py). The Claude relay for local tests is
    # scripts/claude_ai_proxy.py, outside the app, with anthropic only in requirements-dev.txt.
    found = _find(imports_external_model_sdk, APP.rglob("*.py"))
    assert found == [], f"Keep vendor model SDKs out of app/ — point AI_BASE_URL at scripts/claude_ai_proxy.py for local tests: {found}"


def test_ai_compute_holds_no_db_session() -> None:
    # load/compute/apply: compute runs the slow model call, so it must not hold a DB connection.
    found = _find(compute_holds_session, (APP / "sop" / "ai").rglob("*.py"))
    assert found == [], f"compute() takes immutable values from load(); open sessions only in load/apply: {found}"


def test_ai_handlers_never_write_mappings() -> None:
    # G9: mappings hold only what a person saved. AI results go to ai_suggestions; the person clicks to save (origin = ai).
    found = _find(touches_mappings, (APP / "sop" / "ai").rglob("*.py"))
    assert found == [], f"AI code writes suggestion rows only (ai_suggestions); read mappings through recommend/mapping_rules: {found}"


def test_no_seed_routes() -> None:
    # v3 step 1 dropped the reference mapping sheet (Seed) and the recommendation check; their routes must not come back.
    from app.main import app

    paths = [getattr(route, "path", "") for route in app.routes]
    found = [path for path in paths if "/seeds" in path or "/eval" in path]
    assert found == [], f"Seed and recommendation-check routes were removed (user decision 2026-12-10); drop these routes: {found}"


def test_business_rejections_use_raise_rule() -> None:
    # One error shape for the bundle API: detail={"code", ...context}, which the frontend maps to rule.<code> text.
    paths = [
        *(APP / "sop").rglob("*.py"), APP / "routers" / "bundles.py", APP / "routers" / "tobe.py",
        APP / "routers" / "mappings.py", APP / "routers" / "paragraphs.py",
    ]
    found = _find(raises_http_exception, paths, frozenset({"app/sop/errors.py"}))
    assert found == [], f"Raise SOP rejections with app.sop.errors.raise_rule(status, code, **context): {found}"


def test_sop_logs_carry_no_traceback() -> None:
    # A traceback prints local values, and under app/sop those are SOP source text, prompts and AI replies.
    found = _find(logs_with_traceback, (APP / "sop").rglob("*.py"))
    assert found == [], f"Log ids, counts, status codes and type(exc).__name__ with logger.error, not logger.exception: {found}"


def test_tobe_node_lists_skip_merged_nodes() -> None:
    """A node merged into the section before it (To-be structure edit, tobe_nodes.retired_edit_id) stays as a row so its
    mapping ids can come back on undo — every read that lists nodes as sections must hide it, through one function (G15).

    How to fix: start the query with `app.sop.tobe_live.select_live_nodes(TobeNode.id, …)` instead of `select(TobeNode…)`.
    Only the structure edit and its undo (app/sop/tobe_edit.py) and the re-read (app/sop/tobe_reread.py — it rebuilds every
    node of the document, hidden ones too, keeping their ids) read hidden nodes.
    """
    allowed = frozenset({"app/sop/tobe_live.py", "app/sop/tobe_edit.py", "app/sop/tobe_reread.py"})
    found = _find(reads_tobe_nodes_directly, APP.rglob("*.py"), allowed)
    assert found == [], f"Read To-be nodes through tobe_live.select_live_nodes(...), not select(TobeNode…): {found}"


def test_merged_node_titles_have_one_read_path() -> None:
    """A merged (hidden) node's title shows at read time inside the live section it went into (1차 C4) — one function reads it,
    tobe_live.select_merged_titles, so every reader (unchanged · recommend · Batch · section lines · examples) sees the same lines (G15).

    How to fix: pass `merged_titles=await select_merged_titles(session, document_ids)` to tobe_tree.build_section_text (or
    tobe_tree.merge_title_lines) instead of querying hidden nodes. Only tobe_live.py and the structure edit / re-read pick hidden nodes.
    """
    allowed = frozenset({"app/sop/tobe_live.py", "app/sop/tobe_edit.py", "app/sop/tobe_reread.py"})
    found = _find(reads_retired_nodes, APP.rglob("*.py"), allowed)
    assert found == [], f"Read merged node titles through tobe_live.select_merged_titles, not retired_edit_id.is_not(None): {found}"
    tree = ast.parse((APP / "sop" / "tobe_live.py").read_text(encoding="utf-8"))
    title_readers = sorted(
        function.name
        for function in ast.walk(tree)
        if isinstance(function, ast.FunctionDef | ast.AsyncFunctionDef)
        and any(
            isinstance(node, ast.Attribute) and node.attr in {"title_ko", "title_en"} and ast.unparse(node.value) == "TobeNode"
            for node in ast.walk(function)
        )
    )
    assert title_readers == ["select_merged_titles"], f"In tobe_live.py only select_merged_titles reads node titles: {title_readers}"


def test_noqa_comments_give_a_reason() -> None:
    found = []
    for path in sorted(APP.rglob("*.py")):
        tokens = tokenize.generate_tokens(io.StringIO(path.read_text(encoding="utf-8")).readline)
        found += [f"{_rel(path)}:{tok.start[0]}" for tok in tokens if tok.type == tokenize.COMMENT and BARE_NOQA.search(tok.string)]
    assert found == [], f"Write `# noqa: CODE -- why the rule does not apply here`: {found}"


@pytest.mark.parametrize(
    ("predicate", "bad", "good"),
    [
        (uses_isspace, "ok = ch.isspace()", "ok = is_blank_char(ch)"),
        (uses_create_all, "Base.metadata.create_all(engine)", "command.upgrade(config, 'head')"),
        (uses_call_ai, "from app.ai_client import call_ai", "from app.ai_usage import call_ai_recorded"),
        (compute_holds_session, "async def compute(self, job, loaded, session): ...", "async def compute(self, job, loaded): ..."),
        (compute_holds_session, "async def compute(self, job, loaded):\n    async with SessionLocal() as s: ...", "async def load(self): SessionLocal()"),
        (touches_mappings, "from app.sop.models import AiSuggestion, Mapping", "from app.sop.models import AiSuggestion"),
        (touches_mappings, "from app.sop.mappings import save_mappings", "from collections.abc import Mapping"),
        (touches_mappings, "text('INSERT INTO mappings (id) VALUES (1)')", "text('INSERT INTO ai_suggestions (id) VALUES (1)')"),
        (imports_external_model_sdk, "from anthropic import AsyncAnthropic", "from app.ai_client import call_ai"),
        (imports_external_model_sdk, "import openai.types", "import operator"),
        (raises_http_exception, "raise HTTPException(409, 'taken')", "raise_rule(409, 'taken')"),
        (logs_with_traceback, "logger.exception('job failed')", "logger.error('job failed: %s', type(exc).__name__)"),
        (reads_tobe_nodes_directly, "select(TobeNode.id, TobeNode.level)", "select_live_nodes(TobeNode.id, TobeNode.level)"),
        (reads_tobe_nodes_directly, "select(func.count()).select_from(TobeNode)", "select(TobeLine.node_id).join(TobeNode)"),
        (reads_retired_nodes, "q.where(TobeNode.retired_edit_id.is_not(None))", "q.where(TobeNode.retired_edit_id.is_(None))"),
    ],
)
def test_predicates_catch_the_bad_form_only(predicate: Predicate, bad: str, good: str) -> None:
    assert any(predicate(node) for node in ast.walk(ast.parse(bad)))
    assert not any(predicate(node) for node in ast.walk(ast.parse(good)))


def test_noqa_pattern_needs_text_after_the_codes() -> None:
    assert BARE_NOQA.search("x = 1  # noqa: F401")
    assert not BARE_NOQA.search("x = 1  # noqa: F401 -- fixture found by name")


def _list_rule_codes() -> dict[str, str]:
    """Every literal code passed to raise_rule under app/ -> the first `file:line` that raises it."""
    codes: dict[str, str] = {}
    for path in sorted(APP.rglob("*.py")):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if not (isinstance(node, ast.Call) and ast.unparse(node.func).rsplit(".", 1)[-1] == "raise_rule"):
                continue
            if len(node.args) >= 2 and isinstance(node.args[1], ast.Constant) and isinstance(node.args[1].value, str):
                codes.setdefault(node.args[1].value, f"{_rel(path)}:{node.lineno}")
    return codes


def _read_message_keys(source: str, name: str) -> set[str]:
    """Keys of the `const <name> … = { … };` block of frontend i18n-messages.ts."""
    block = re.search(rf"^const {name}\b[^\n]*= \{{\n(.*?)^\}};", source, re.MULTILINE | re.DOTALL)
    assert block, f"`const {name} = {{ … }};` not found in i18n-messages.ts — update this test's pattern with it"
    return set(re.findall(r'^  "([^"]+)":', block.group(1), re.MULTILINE))


def test_every_rule_code_has_a_message_in_both_languages() -> None:
    """A rejection the screen cannot name falls back to the bare status text ("Conflict", "Forbidden").

    How to fix: add `"rule.<code>": "<sentence>"` to both `en` and `ko` in frontend/src/lib/i18n-messages.ts in the same
    commit as the raise_rule call (context values are available as {name} in the sentence).
    """
    codes = _list_rule_codes()
    source = (APP.parents[1] / "frontend" / "src" / "lib" / "i18n-messages.ts").read_text(encoding="utf-8")
    missing = [
        f"{lang} rule.{code} (raised at {where})"
        for lang in ("en", "ko")
        for code, where in sorted(codes.items())
        if f"rule.{code}" not in _read_message_keys(source, lang)
    ]

    assert codes, "no raise_rule call found under app/ — the collector no longer matches how rejections are raised"
    assert missing == [], f"Add these messages to frontend/src/lib/i18n-messages.ts: {missing}"


# Words a field name would use for a closeness number — a suggestion read tells the reason by name (basis) only
SCORE_WORDS = ("score", "similarity", "distance", "confidence", "cosine", "rank", "weight")


def test_suggestion_reads_carry_no_score() -> None:
    """추천 읽기(섹션 추천 N08)의 응답에는 점수 · 순위 숫자 칸이 없다 — 근거는 이름(basis)으로만, 순위는 목록 차례로 낸다(G8 · N8-AC4).

    How to fix: drop the score-like field from the response model and keep the number inside the server (order the
    candidates before the response is built). A new suggestion read model goes into the list below.
    """
    from app.sop.recommend import AiStateOut, CandidateOut, RecommendationsOut, RecommendItemOut

    models = (RecommendationsOut, RecommendItemOut, CandidateOut, AiStateOut)
    leaked = [
        f"{model.__name__}.{name}"
        for model in models
        for name in model.model_fields
        if any(word in name.lower() for word in SCORE_WORDS)
    ]

    assert leaked == []
    assert set(CandidateOut.model_fields) == {"paragraph_id", "basis"}


# --- 저장된 문단 불변식(설계 2026-12-10 §4.1) ---

_PARAGRAPH_DOCS = ("S_AC1", "S_INTERLEAVED", "S_SEPARATE", "S_STEP_TABLE", "S_COVER_SPEC_APPENDIX", "S_BAND_NOISE")


def test_stored_paragraphs_contiguous_nonempty(
    client: "TestClient", clean_bundles: None, clean_directory: None, enforce: None, demo_access: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # 문단은 이어진 줄 구간이고 비지 않는다 — 합성 As-is 사례 · To-be WI · SOP를 두 쪽에 올린 뒤 이 DB의 모든 문서를 본다.
    # 어기면 paragraph_store.write_parsed나 그 문서를 고친 조작이 문단을 쪼개거나 비운 것이다(줄을 옮긴 뒤 빈 문단은 같은 쓰기에서 지운다)
    from app.sop import ingest
    from app.sop.extract import worker
    from app.sop.paragraph_store import find_broken_paragraphs
    from scripts.synthetic_tobe import TOBE_SOP_FILE_NAME, TOBE_WI_FILE_NAME, build_tobe_sop, build_tobe_wi
    from tests.access_helpers import add_grant, run_in_session
    from tests.golden.asis_cases import CASES
    from tests.sop_helpers import OWNER, create_bundle

    monkeypatch.setattr("app.settings.settings.app_sysadmins", "dev.admin")
    monkeypatch.setattr(ingest, "extract_in_subprocess", _run_extraction_inline(worker))
    add_grant("user", "qa.member", permission="bundle.create")
    bundle_id = create_bundle(client)["id"]
    uploads = [(CASES[key](), f"SYNTHETIC_{key}.docx") for key in _PARAGRAPH_DOCS]
    uploads += [(build_tobe_wi(), TOBE_WI_FILE_NAME), (build_tobe_sop(), TOBE_SOP_FILE_NAME)]
    for data, name in uploads:
        for side in ("asis", "tobe"):
            response = client.post(
                f"/api/bundles/{bundle_id}/documents", data={"side": side},
                files={"file": (name, data, "application/octet-stream")}, headers=OWNER,
            )
            assert response.status_code == 201, response.text

    assert run_in_session(find_broken_paragraphs) == []


def _run_extraction_inline(worker: Any) -> Callable[..., Any]:
    async def run_inline(data: bytes, file_format: str, limits: Any, **_: object) -> Any:
        return worker.run_extraction(data, file_format, limits)

    return run_inline
