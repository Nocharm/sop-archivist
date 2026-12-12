"""업데이트 기록 — CHANGELOG.md(+ docs/history/CHANGELOG-archive.md)를 읽어 정식 업데이트 · 개발 빌드 · 운영 배포를 한 줄로 세운다.

새로 적는 것은 없다: /release가 이미 쓰는 줄만 읽는다(## vX.Y.Z — 날짜 · - vX.Y.Z — 날짜: … · 운영 배포 YYYY-MM-DD · **범위**).
화면(관리 > Updates)은 이 결과를 그리기만 한다 — 운영 · 대기 · 접음 판정은 여기 한 곳.
"""

import re
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path
from typing import Literal

from app.settings import settings

EntryKind = Literal["unreleased", "release", "hotfix", "shelved"]
# 운영에서 본 자리 — production: 지금 운영 · deployed: 그 번호로 올렸었다 · shipped_with: 다른 번호와 함께 나감
# waiting: 지금 운영 뒤의 정식 업데이트(다음 배포에 실림) · not_deployed: 운영 기록 없음 · shelved: 접은 개발 줄 · in_development: 아직 dev
EntryStatus = Literal["production", "deployed", "shipped_with", "waiting", "not_deployed", "shelved", "in_development"]

ROOT_FILE = "CHANGELOG.md"
ARCHIVE_FILE = Path("docs") / "history" / "CHANGELOG-archive.md"
TOPIC_MAX = 6  # 한 업데이트의 주제 칩 수 — 넘치면 화면이 두 줄을 넘는다
TOPIC_CHARS = 48  # 주제 하나의 글자 수 상한(괄호를 뺀 뒤)

_VERSION = r"v\d+\.\d+\.\d+"
_BUILD_RE = re.compile(rf"^[ \t]*- ({_VERSION}) — (\d{{4}}-\d{{2}}-\d{{2}}): (.+)$", re.M)
_RELEASE_RE = re.compile(rf"^## ({_VERSION}) — (\d{{4}}-\d{{2}}-\d{{2}})")
_SHELVED_RE = re.compile(rf"^## ({_VERSION}) ~ ({_VERSION}) .*올리지 않음")
_DEPLOYED_RE = re.compile(r"운영 배포 (\d{4}-\d{2}-\d{2})")
_DEPLOYED_WITH_RE = re.compile(rf"따로 올리지 않고 ({_VERSION}) 배포에 함께")
_RANGE_LINE_RE = re.compile(r"^- \*\*범위\*\*:? ?(.+)$", re.M)
_RANGE_COUNT_RE = re.compile(r"v(\d+)\.(\d+)\.(\d+)~v(\d+)\.(\d+)\.(\d+)")
_LEAD_RE = re.compile(rf"^(?:운영 {_VERSION} 뒤의 [^—]*? — |{_VERSION} 뒤[^—]{{0,40}}? — |{_VERSION} 뒤 )")
_REQUEST_NOTE_RE = re.compile(r"\s*\([^()]*\d{4}-\d{2}-\d{2}\)$")  # 줄 끝 "(사용자 요청 2026-12-07)" — 제목에는 군더더기
_PAREN_RE = re.compile(r"\([^()]*\)")
_HANGUL_RE = re.compile(r"[가-힣]")


@dataclass(frozen=True)
class Build:
    version: str
    date: date
    title: str  # 줄 끝 한국어 요약(없으면 첫 문장)
    text: str  # 요약을 뺀 나머지


@dataclass
class UpdateEntry:
    kind: EntryKind
    version: str
    date: date
    deployed_on: date | None = None  # 이 번호로 운영에 올린 날
    deployed_with: str | None = None  # 따로 올리지 않고 함께 나간 번호
    summary: str = ""
    topics: list[str] = field(default_factory=list)
    build_count: int = 0
    builds: list[Build] = field(default_factory=list)  # 최신 먼저
    status: EntryStatus = "not_deployed"


@dataclass
class UpdateLog:
    entries: list[UpdateEntry]  # 최신 먼저(번호순)
    production: str | None  # 운영에 올라간 마지막 번호
    tagged: str | None  # 마지막 정식 업데이트(태그)
    dev: str | None  # 가장 최근 개발 빌드


def _key(version: str) -> tuple[int, int, int]:
    major, minor, patch = (int(part) for part in version[1:].split("."))
    return major, minor, patch


def _plain(text: str) -> str:
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    return text.replace("**", "").replace("`", "").strip()


def _split_build_text(text: str) -> tuple[str, str]:
    """(제목, 나머지) — 줄 끝 ' — 한국어 요약'이 제목이다. 없으면 첫 문장."""
    head, sep, tail = text.rpartition(" — ")
    if sep and _HANGUL_RE.search(tail) and len(tail) <= 80:
        return _REQUEST_NOTE_RE.sub("", tail.strip()), head.strip()
    first = re.split(r"(?<=[.。])\s", text, maxsplit=1)[0]
    return (first if len(first) <= 120 else first[:119] + "…"), text


def read_topics(summary: str) -> list[str]:
    """범위 줄을 주제 몇 개로 — 앞머리(어느 번호 뒤 …)와 괄호를 떼고 첫 문장을 쉼표로 나눈다."""
    body = _LEAD_RE.sub("", summary, count=1)
    body = re.split(r"(?<=[.])\s", body, maxsplit=1)[0].rstrip(".")
    while _PAREN_RE.search(body):
        body = _PAREN_RE.sub("", body)
    topics = []
    for part in re.split(r", | — ", body):
        topic = re.sub(r"\s+", " ", part).strip(" ,—~")  # 괄호를 떼면 "(1)~(4)"가 "~"로 남는다
        if not topic:
            continue
        topics.append(topic if len(topic) <= TOPIC_CHARS else topic[: TOPIC_CHARS - 1] + "…")
    return topics[:TOPIC_MAX]


def _read_summary(section: str) -> str:
    found = _RANGE_LINE_RE.search(section)
    if found:
        return _plain(found.group(1))
    for line in section.split("\n")[1:]:
        stripped = line.strip()
        if stripped and not _BUILD_RE.match(line) and not stripped.startswith("- 배포 메모"):
            return _plain(stripped.removeprefix("- "))
    return ""


def _sections(text: str) -> list[str]:
    return [part for part in re.split(r"^(?=## )", text, flags=re.M) if part.startswith("## ")]


def parse_changelog(texts: list[str]) -> UpdateLog:
    """루트 CHANGELOG가 먼저 — 같은 번호가 두 파일에 있으면 앞의 것을 쓴다."""
    builds: dict[str, Build] = {}
    releases: dict[str, UpdateEntry] = {}
    shelved_ranges: list[tuple[str, str, str]] = []
    for text in texts:
        for match in _BUILD_RE.finditer(text):
            version = match.group(1)
            if version not in builds:
                title, rest = _split_build_text(_plain(match.group(3)))
                builds[version] = Build(version, date.fromisoformat(match.group(2)), title, rest)
        for section in _sections(text):
            heading = section.split("\n", 1)[0]
            shelved = _SHELVED_RE.match(heading)
            if shelved:
                shelved_ranges.append((shelved.group(1), shelved.group(2), _read_summary(section)))
                continue
            release = _RELEASE_RE.match(heading)
            if release is None or release.group(1) in releases:
                continue
            summary = _read_summary(section)
            deployed = _DEPLOYED_RE.search(section)
            deployed_with = _DEPLOYED_WITH_RE.search(section)
            releases[release.group(1)] = UpdateEntry(
                # 급한 수정 = 운영 줄의 PATCH를 main에서 바로(docs/deploy/release.md) — MINOR는 main에서 했어도 정식 업데이트
                kind="hotfix" if "main에서 바로" in summary and _key(release.group(1))[2] > 0 else "release",
                version=release.group(1),
                date=date.fromisoformat(release.group(2)),
                deployed_on=date.fromisoformat(deployed.group(1)) if deployed else None,
                deployed_with=deployed_with.group(1) if deployed_with else None,
                summary=summary,
                topics=read_topics(summary),
            )

    ordered = sorted(releases.values(), key=lambda entry: _key(entry.version))
    shelved_entries = []
    for start, end, summary in shelved_ranges:
        inside = [build for build in builds.values() if _key(start) <= _key(build.version) <= _key(end)]
        if not inside:
            continue
        for build in inside:
            del builds[build.version]
        inside.sort(key=lambda build: _key(build.version), reverse=True)
        shelved_entries.append(UpdateEntry(kind="shelved", version=inside[0].version, date=inside[0].date, summary=summary,
                                           topics=read_topics(summary), build_count=len(inside), builds=inside))

    unreleased: list[Build] = []
    for build in sorted(builds.values(), key=lambda build: _key(build.version), reverse=True):
        owner = next((entry for entry in ordered if _key(entry.version) >= _key(build.version)), None)
        if owner is None:
            unreleased.append(build)
        else:
            owner.builds.append(build)
    for entry in ordered:
        counted = _RANGE_COUNT_RE.search(entry.summary)
        if entry.builds:
            entry.build_count = len(entry.builds)
        elif counted and counted.group(1, 2) == counted.group(4, 5):
            entry.build_count = int(counted.group(6)) - int(counted.group(3)) + 1

    entries = ordered + shelved_entries
    if unreleased:
        entries.append(UpdateEntry(kind="unreleased", version=unreleased[0].version, date=unreleased[0].date,
                                   build_count=len(unreleased), builds=unreleased))
    entries.sort(key=lambda entry: _key(entry.version), reverse=True)
    deployed = [entry.version for entry in ordered if entry.deployed_on is not None and entry.deployed_with is None]
    production = max(deployed, key=_key) if deployed else None
    _fill_shipped_with(ordered, deployed)
    for entry in entries:
        entry.status = _read_status(entry, production)
    all_versions = [entry.version for entry in entries]
    return UpdateLog(
        entries=entries,
        production=production,
        tagged=ordered[-1].version if ordered else None,
        dev=max(all_versions, key=_key) if all_versions else None,
    )


def _fill_shipped_with(ordered: list[UpdateEntry], deployed: list[str]) -> None:
    """기록 없는 옛 번호 = 같은 MAJOR에서 그 위로 가장 가까운 운영 번호와 함께 나갔다(배포는 그때까지의 dev를 다 싣는다).
    MAJOR는 넘지 않는다 — v1 마지막(v1.6.50)은 운영에 안 올리고 v2로 다시 짰다."""
    for entry in ordered:
        if entry.deployed_on is not None or entry.deployed_with is not None:
            continue
        above = [version for version in deployed if _key(version) > _key(entry.version) and _key(version)[0] == _key(entry.version)[0]]
        if above:
            entry.deployed_with = min(above, key=_key)


def _read_status(entry: UpdateEntry, production: str | None) -> EntryStatus:
    if entry.kind == "unreleased":
        return "in_development"
    if entry.kind == "shelved":
        return "shelved"
    if entry.version == production:
        return "production"
    if entry.deployed_with is not None:
        return "shipped_with"
    if entry.deployed_on is not None:
        return "deployed"
    if production is None or _key(entry.version) > _key(production):
        return "waiting"
    return "not_deployed"


def resolve_changelog_root() -> Path:
    """compose는 APP_CHANGELOG_DIR=/changelog(저장소의 CHANGELOG.md · docs/history를 읽기 전용), 비면 저장소 루트(로컬)."""
    raw = settings.app_changelog_dir.strip()
    return Path(raw) if raw else Path(__file__).resolve().parents[2]


def read_update_log(root: Path) -> UpdateLog:
    texts = [path.read_text(encoding="utf-8", errors="replace") for path in (root / ROOT_FILE, root / ARCHIVE_FILE) if path.is_file()]
    return parse_changelog(texts)
