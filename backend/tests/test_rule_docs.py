"""CLAUDE.md files name only code that exists — a renamed function must not leave its old name in the instructions every session reads."""

import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
DOCS = ("CLAUDE.md", "backend/CLAUDE.md", "frontend/CLAUDE.md")
SOURCES = (
    ("backend", ("app", "tests", "scripts", "alembic"), {".py"}),
    ("frontend", ("src", "scripts"), {".ts", ".tsx", ".mjs", ".css"}),
    (".", ("ci", "nginx", "scripts", ".claude/hooks"), {".sh", ".conf"}),
)
CONFIGS = (
    "docker-compose.yml", ".env.example", ".gitlab-ci.yml", "backend/Dockerfile", "backend/ruff.toml", "frontend/Dockerfile",
    "frontend/package.json", "frontend/tsconfig.json", "frontend/next.config.ts", "frontend/eslint.config.mjs",
)
# Names that live outside the repository, each with the reason.
OUTSIDE = {"x86_64": "CPU architecture", "PostgreSQL": "product name", "dbviewer_ro": "database role created on the server"}
WORD = re.compile(r"[A-Za-z_][A-Za-z0-9_]{5,}")
DOC_WORD = re.compile(WORD.pattern + r"(?![A-Za-z0-9_*])")  # `sheet_*` is a family of names, not one name


def _is_identifier(word: str) -> bool:
    return "_" in word or re.search(r"[a-z][A-Z]", word) is not None


def list_missing_names(text: str, known: set[str]) -> list[str]:
    """Identifiers inside backticks that no source file contains."""
    words = {word for code in re.findall(r"`([^`\n]+)`", text) for word in DOC_WORD.findall(code)}
    return sorted(word for word in words if _is_identifier(word) and word not in known and word not in OUTSIDE)


@pytest.fixture(scope="module")
def known_names() -> set[str]:
    names: set[str] = set()
    paths = [ROOT / name for name in CONFIGS]
    for base, folders, suffixes in SOURCES:
        for folder in folders:
            paths += [p for p in (ROOT / base / folder).rglob("*") if p.suffix in suffixes and p != Path(__file__).resolve()]
    for path in paths:
        names.update(WORD.findall(path.read_text(encoding="utf-8")))
        names.update(WORD.findall(path.name))
    return names


@pytest.mark.parametrize("doc", DOCS)
def test_rule_docs_name_existing_code(doc: str, known_names: set[str]) -> None:
    missing = list_missing_names((ROOT / doc).read_text(encoding="utf-8"), known_names)
    assert missing == [], f"{doc} names code that no longer exists: {missing}. Fix: write the current name, drop the sentence if the code is gone, or add the name to OUTSIDE with a reason if it lives outside the scanned files"


def test_missing_names_are_found_and_plain_words_pass() -> None:
    text = "`resolve_targets` and `old_verdict(line)` and `buildThing` and `sheet_group_*` in `docs/plan.md`, not code_outside_ticks"
    assert list_missing_names(text, {"resolve_targets"}) == ["buildThing", "old_verdict"]
