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
    allowed = frozenset({
        "app/ai_client.py",
        "app/ai_usage.py",
        # The periodic health check sends a fixed ping every few minutes per model. It is not a person's call: recording it would
        # inflate the usage screen (calls · tokens) and the model status dot, so it leaves no row (user decision 2026-12-16).
        "app/ai_health.py",
    })
    found = _find(uses_call_ai, APP.rglob("*.py"), allowed)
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


def test_every_write_route_has_a_feature() -> None:
    # 쓰기 라우트를 더하고 기능 표를 잊으면 Usage의 기능별 숫자 · 스위치에서 조용히 빠진다
    from fastapi.routing import APIRoute

    from app.activity.rules import EXCLUDED_ROUTES, FEATURES
    from app.main import app

    routes = {(method, route.path) for route in app.routes if isinstance(route, APIRoute) for method in route.methods}
    missing = sorted(key for key in routes if key[0] != "GET" and key not in FEATURES and key not in EXCLUDED_ROUTES)
    stale = sorted(key for key in FEATURES if key not in routes)
    assert missing == [], f"add (method, route) to FEATURES or EXCLUDED_ROUTES in app/activity/rules.py: {missing}"
    assert stale == [], f"stale FEATURES key — the route was renamed or removed; fix app/activity/rules.py: {stale}"


# 구성원이 아닌 `bundle.view`에게 열려도 되는, GET이 아닌 읽기 — 뜻으로 찾기는 질문을 본문으로 보내 POST다(쌓는 것은 임베딩뿐)
VIEW_READ_POSTS = frozenset({("POST", "/api/bundles/{bundle_id}/meaning-search")})


def _opens_to_bundle_view(call: object) -> bool:
    """require_bundle_role · require_document_role(view=True)가 만든 의존성인가 — 닫힌 변수 view를 읽는다."""
    code = getattr(call, "__code__", None)
    closure = getattr(call, "__closure__", None)
    if code is None or closure is None or "view" not in code.co_freevars:
        return False
    return dict(zip(code.co_freevars, (cell.cell_contents for cell in closure), strict=True))["view"] is True


def test_bundle_view_opens_only_read_routes() -> None:
    # `bundle.view`는 읽기만(사용자 결정 2026-12-14) — 쓰기 라우트에 view=True를 달면 구성원이 아닌 사람이 쓴다(v2.5.x 검토 T6).
    # 라우트마다 시험을 두는 대신 라우트 표 전체를 돈다
    from fastapi.routing import APIRoute
    from fastapi.dependencies.models import Dependant

    from app.main import app

    def walk(dependant: Dependant) -> list[object]:
        return [dependant.call, *(call for sub in dependant.dependencies for call in walk(sub))]

    opened = {
        (method, route.path)
        for route in app.routes if isinstance(route, APIRoute) and any(_opens_to_bundle_view(call) for call in walk(route.dependant))
        for method in route.methods
    }
    assert len(opened) > 10, "no view=True route found — _opens_to_bundle_view no longer reads require_bundle_role's closure; fix the probe"
    writes = sorted(key for key in opened if key[0] != "GET" and key not in VIEW_READ_POSTS)
    assert writes == [], f"bundle.view is read-only: drop view=True from these routes' role dependency, or add a real read to VIEW_READ_POSTS: {writes}"


def test_business_rejections_use_raise_rule() -> None:
    # One error shape for the bundle API: detail={"code", ...context}, which the frontend maps to rule.<code> text.
    paths = [
        *(APP / "sop").rglob("*.py"), APP / "routers" / "bundles.py",
        APP / "routers" / "mappings.py", APP / "routers" / "paragraphs.py",
    ]
    found = _find(raises_http_exception, paths, frozenset({"app/sop/errors.py"}))
    assert found == [], f"Raise SOP rejections with app.sop.errors.raise_rule(status, code, **context): {found}"


def test_sop_logs_carry_no_traceback() -> None:
    # A traceback prints local values, and under app/sop those are SOP source text, prompts and AI replies.
    found = _find(logs_with_traceback, (APP / "sop").rglob("*.py"))
    assert found == [], f"Log ids, counts, status codes and type(exc).__name__ with logger.error, not logger.exception: {found}"


def test_no_side_specific_structure_modules() -> None:
    """One parser and one paragraph model serve both sides (spec 2026-12-10 unified paragraph model) — app/sop has no asis_*.py / tobe_*.py
    structure module. Only the line builder (asis_lines.py) and its span helpers (asis_spans.py) keep the old name; both are shared.

    How to fix: put the logic in a side-neutral module (paragraphs.py · paragraph_store.py · paragraph_edit.py) and branch on documents.side only
    where the two sides really differ (the mapping direction, not the structure).
    """
    kept = {
        "asis_lines.py", "asis_spans.py",
        # mapping direction, not structure — To-be paragraphs no As-is came to (spec 2026-12-11 tobe-only rows); they read paragraph_store's views
        "tobe_marks.py", "tobe_coverage.py", "tobe_only.py", "asis_rank.py",
    }
    found = sorted(
        path.name for pattern in ("asis_*.py", "tobe_*.py") for path in (APP / "sop").glob(pattern) if path.name not in kept
    )
    assert found == [], f"Side-specific structure modules came back; merge them into the shared paragraph modules: {found}"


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
    ],
)
def test_predicates_catch_the_bad_form_only(predicate: Predicate, bad: str, good: str) -> None:
    assert any(predicate(node) for node in ast.walk(ast.parse(bad)))
    assert not any(predicate(node) for node in ast.walk(ast.parse(good)))


def test_noqa_pattern_needs_text_after_the_codes() -> None:
    assert BARE_NOQA.search("x = 1  # noqa: F401")
    assert not BARE_NOQA.search("x = 1  # noqa: F401 -- fixture found by name")


def _list_refusal_returns(function: ast.FunctionDef | ast.AsyncFunctionDef) -> list[tuple[str, int]]:
    """The (code, line) pairs a `read_*_refusal` function returns as `return <status>, "<code>"` - they reach raise_rule as `*refusal`."""
    found: list[tuple[str, int]] = []
    for node in ast.walk(function):
        if isinstance(node, ast.Return) and isinstance(node.value, ast.Tuple) and len(node.value.elts) == 2:
            code = node.value.elts[1]
            if isinstance(code, ast.Constant) and isinstance(code.value, str):
                found.append((code.value, node.lineno))
    return found


def _list_rule_codes() -> dict[str, str]:
    """Every literal code passed to raise_rule under app/ -> the first `file:line` that raises it.

    A verdict function named `read_*_refusal` hands its code to `raise_rule(*refusal)`, so its returned codes count too.
    """
    codes: dict[str, str] = {}
    for path in sorted(APP.rglob("*.py")):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef) and node.name.startswith("read_") and node.name.endswith("_refusal"):
                for code, line in _list_refusal_returns(node):
                    codes.setdefault(code, f"{_rel(path)}:{line}")
                continue
            if not (isinstance(node, ast.Call) and ast.unparse(node.func).rsplit(".", 1)[-1] == "raise_rule"):
                continue
            if len(node.args) >= 2 and isinstance(node.args[1], ast.Constant) and isinstance(node.args[1].value, str):
                codes.setdefault(node.args[1].value, f"{_rel(path)}:{node.lineno}")
    return codes


def test_refusal_verdict_codes_are_collected() -> None:
    """The retry verdict returns its codes instead of raising them - the message check below must still see them."""
    assert {"ai_request_not_found", "ai_retry_not_yours", "ai_retry_nothing"} <= set(_list_rule_codes())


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


def test_every_usage_feature_has_a_label_in_both_languages() -> None:
    """Admin > Usage names a feature by usage.feature.<key>; a missing label shows the raw key in the chart and switches.

    How to fix: add `"usage.feature.<key>": "<short name>"` to both `en` and `ko` in frontend/src/lib/i18n-messages.ts in the
    same commit as the FEATURES entry in app/activity/rules.py.
    """
    from app.activity.rules import FEATURES

    source = (APP.parents[1] / "frontend" / "src" / "lib" / "i18n-messages.ts").read_text(encoding="utf-8")
    keys = sorted({feature.key for feature in FEATURES.values()})
    missing = [f"{lang} usage.feature.{key}" for lang in ("en", "ko") for key in keys if f"usage.feature.{key}" not in _read_message_keys(source, lang)]

    assert keys, "FEATURES is empty — the collector no longer matches app/activity/rules.py"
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
    # 근거 줄은 줄 id만, 줄 칸은 참거짓 판정만(사용자 결정 2026-12-15) — 겹침 값은 싣지 않는다
    assert set(CandidateOut.model_fields) == {"paragraph_id", "basis", "reason_line_ids", "can_send_lines", "reason_by_ai"}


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


def calls_content_line_without_context(node: ast.AST) -> bool:
    """is_content_line(...) without object_paragraph= — the verdict needs the line's paragraph kind (object or not)."""
    if not isinstance(node, ast.Call):
        return False
    name = node.func.attr if isinstance(node.func, ast.Attribute) else getattr(node.func, "id", "")
    return name == "is_content_line" and not any(keyword.arg == "object_paragraph" for keyword in node.keywords)


def test_content_line_calls_pass_the_paragraph_kind() -> None:
    # 내용 줄 판정은 paragraphs.is_content_line 하나 — 오브젝트 문단(표 · 그림)이면 캡션 · 자리 줄도 내용이라(설계 2026-12-10 §5.6)
    # 부르는 곳마다 그 줄 문단의 종류를 넘긴다. 시험이 지나지 않는 길(드문 분기)에서 인자가 빠져 TypeError가 나지 않게 소스로 본다
    found = _find(calls_content_line_without_context, APP.rglob("*.py"))
    assert found == [], (
        f"is_content_line called without object_paragraph= at {found}. How to fix: pass "
        "object_paragraph=is_object_kind(<that line's paragraph label_kind>) — join DocParagraph.label_kind into the line query "
        "if the rows only carry lines."
    )


def _reads_mappings(node: ast.AST) -> bool:
    """select(Mapping …) · select(Mapping.x, …) · select(…).select_from(Mapping)."""
    if not isinstance(node, ast.Call):
        return False
    name = node.func.attr if isinstance(node.func, ast.Attribute) else getattr(node.func, "id", "")
    if name not in {"select", "select_from"}:
        return False
    return any(isinstance(found, ast.Name) and found.id == "Mapping" for arg in node.args for found in ast.walk(arg))


# mappings 표를 읽는 곳 — As-is 행만 보는 곳은 tobe_marks.is_asis_row()(또는 source_kind 조건)로 거르고, 표시("added" · "no_row")까지 보는
# 곳은 그래야 하는 까닭이 있다(지우기 · 되살리기 · 사람이 쓴 글 모으기)
MAPPING_READERS = {
    # As-is 행만
    ("app/sop/mappings.py", "_load_rows"),
    ("app/sop/recommend.py", "_load_mapping_rows"),
    ("app/sop/examples.py", "_plan_rows"),
    ("app/sop/exact_match.py", "find_bundle_exact_matches"),
    ("app/sop/object_send.py", "_list_line_rows_to_clear"),
    ("app/sop/export.py", "_read_snapshot"),
    ("app/sop/paragraph_edit.py", "_load_line_rows"),
    # 표시까지 — 표시를 읽는 곳 · id나 열쇠로 집은 행 · 문서와 묶음에 딸린 행 전부
    ("app/sop/tobe_marks.py", "load_marks"),
    ("app/sop/tobe_marks.py", "load_live_marks"),
    ("app/sop/mappings.py", "_load_source_rows"),
    ("app/sop/bundle_reset.py", "_load_all_rows"),
    ("app/sop/mappings.py", "_load_rows_by_id"),
    ("app/sop/mappings.py", "count_document_mappings"),
    ("app/sop/mappings.py", "delete_document_mappings"),
    ("app/sop/mappings.py", "list_document_rows"),
    ("app/sop/bundles.py", "build_bundle_out"),
    ("app/sop/change_summary_ai.py", "_load_bundle_texts"),
    # 표시까지 — 파일을 바꾸거나 되돌리면 그 문서에 닿는 행을 표시까지 옮기고 되살린다
    ("app/sop/document_replace.py", "_load_rows_of"),
    ("app/sop/document_replace.py", "_plan_revert"),
    # 표시까지 — 문단 조작은 사라지는 문단 · 줄의 표시도 지우고 되살린다
    ("app/sop/paragraph_edit.py", "_load_line_targets"),
    ("app/sop/paragraph_edit.py", "_drop_paragraph"),
    ("app/sop/paragraph_edit.py", "_apply_visibility"),
    ("app/sop/paragraph_edit.py", "refresh_edit_examples"),
    ("app/sop/paragraph_edit.py", "build_object_preview"),
    ("app/sop/paragraph_edit.py", "_check_undo_mappings"),
    ("app/sop/paragraph_edit.py", "_check_rehidden_mappings"),
    ("app/sop/paragraph_edit.py", "_reverse_edit"),
    ("app/sop/pick_suggest.py", "_load_target_titles"),  # 부른 카드의 행만 — 새로 더함의 제목도 쓴다
}


def test_mapping_readers_know_marks() -> None:
    found: set[tuple[str, str]] = set()
    for path in APP.rglob("*.py"):
        for function in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if isinstance(function, (ast.FunctionDef, ast.AsyncFunctionDef)) and any(_reads_mappings(node) for node in ast.walk(function)):
                found.add((_rel(path), function.name))
    assert found == MAPPING_READERS, (
        f"functions reading the mappings table changed: new {sorted(found - MAPPING_READERS)}, gone {sorted(MAPPING_READERS - found)}. "
        "The table also holds marks on To-be paragraphs (source_kind 'added' / 'no_row'). How to fix: if the new read wants As-is rows "
        "only, add tobe_marks.is_asis_row() to its WHERE, then list it in MAPPING_READERS."
    )
