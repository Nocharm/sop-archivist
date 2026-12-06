"""템플릿 점수 규칙(N05) — 구조 항목 판정 · 점수와 참고 값 · 문서 종류 짐작 · 옛 꼴 물음 판정(순수 함수).

판정은 이 파일 한 곳이다(G15): 항목은 `check_template`, 점수 · 참고 값은 `score_template` · `build_ref_inputs` · `compute_template_refs`, 종류 짐작은
`guess_doc_kind`, 옛 꼴은 `is_old_format` · `should_ask_side`. 화면 · Excel · 남은 일은 서버가 계산한 값을 쓴다.
사실(facts)은 `extract.template_read.TemplateFacts` 꼴이고 DB에서 읽으면 튜플이 리스트가 된다 — 여기서는 순번으로만 읽는다.
항목 규칙은 공식 템플릿 구조(01-evidence §4)에서 왔고 템플릿 파일이 바꾸지 않는다. 관리자가 올린 템플릿은 스타일 이름 집합 · 작은 그림만 준다.
"""

import hashlib
import re
from collections import Counter
from collections.abc import Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

from app.sop.constants import TOBE_SIDE

KIND_SOP, KIND_WI, KIND_OTHER = "SOP", "WI", "other"
OLD_FORMAT_BELOW = 50  # 이 점수보다 낮은 To-be는 한 번 묻는다(U13) — 막지 않는다
CHAPTER_PASS_SHARE = 0.8  # Chapter 표 가운데 꼴을 채운 것의 비율 하한
REQUIRED_SECTION_MIN = 8  # SOP 9개 절 이름 가운데 찾아야 하는 수
SUMMARY_TABLE_SCAN = 3  # 변경 요약 표를 찾는 앞 표 수
TABLE_TEXT_JOINER = " | "  # "표 글" = 그 표의 칸 글을 이은 것
ICON_BASIS_CHARS = 16  # 아이콘 사전 지문 길이(16진수) — 사전이 바뀐 것만 알면 된다

WI_CHECKS = ("summary_table", "doc_info_table", "toc_table", "chapter_tables", "two_sets", "relationships_table")
SOP_CHECKS = ("summary_table", "required_sections", "scope_table", "definition_tables", "two_sets")
SOP_SECTION_NAMES = (
    "Purpose", "Scope", "Definitions", "Responsibilities", "General Requirements", "Procedures", "Document Relationships",
    "Attachments", "Appendices",
)
_PURPOSE_NAMES = frozenset({"purpose", "목적"})
_CHAPTER_HEAD_RE = re.compile(r"^Chapter\s*(\d+)\.?", re.IGNORECASE)
_STEP_TEXT_RE = re.compile(r"^(\d+)\.(\d+)\.?(\s|$)")
_LINE_LABEL_RE = re.compile(r"[A-Z](-\d+)?", re.IGNORECASE)
_LEADING_NUMBER_RE = re.compile(r"^\s*\d+(?:\.\d+)*\.?\s*")
# 파일 이름의 WI 표시 — 인계 글은 `\bWI-\d`다. `SYNTHETIC_tobe_WI-QA-0201`처럼 밑줄 뒤 · 부서 글자가 낀 번호(`WI-QA-0201`)도 WI다
_WI_NAME_RE = re.compile(r"(?<![A-Za-z0-9])WI-(?:\d|[A-Z]{1,6}-\d)|Work Instruction", re.IGNORECASE)


@dataclass(frozen=True)
class ActiveTemplate:
    """활성 템플릿 하나의 재료 — 참고 값(스타일 비율 · 템플릿 밖 아이콘)과 SOP 제목 문단 판정이 쓴다."""

    id: int
    kind: str  # SOP · WI · general
    profile_styles: frozenset[str]
    small_images: frozenset[str]


# --- 사실 읽기 도우미 ---


def _cell_text(cell: Mapping[str, Any]) -> str:
    return str(cell.get("text") or "")


def _build_table_text(table: Sequence[Sequence[Mapping[str, Any]]]) -> str:
    return TABLE_TEXT_JOINER.join(_cell_text(cell) for row in table for cell in row).lower()


def _has_all(text: str, *words: str) -> bool:
    return all(word.lower() in text for word in words)


def _list_tables(facts: Mapping[str, Any]) -> list[Sequence[Sequence[Mapping[str, Any]]]]:
    return list(facts.get("tables") or [])


def _any_table(table_texts: Iterable[str], *words: str) -> bool:
    return any(_has_all(text, *words) for text in table_texts)


def _strip_number(text: str) -> str:
    """앞 번호(`6.` · `6.1` · `1.0`)와 끝 점 · 공백을 뗀 제목."""
    return _LEADING_NUMBER_RE.sub("", text).rstrip(". \t").strip()


# --- 항목 판정 (N5-R3) ---


def check_template(facts: Mapping[str, Any], kind: str, *, sop_styles: Collection[str] = ()) -> dict[str, bool]:
    """구조 항목마다 통과했는지 — WI 6항목 · SOP 5항목, 그 밖의 종류는 빈 dict(점수 없음). 글 비교는 대소문자를 무시한다.

    sop_styles는 활성 SOP 템플릿의 `profile_styles`다 — SOP의 "제목 문단"(표 밖이면서 번호 · 템플릿 스타일 · heading 스타일)을 고른다.
    """
    if kind not in (KIND_SOP, KIND_WI):
        return {}
    tables = _list_tables(facts)
    table_texts = [_build_table_text(table) for table in tables]
    summary = _any_table(table_texts[:SUMMARY_TABLE_SCAN], "Summary of Changes", "Section No")
    if kind == KIND_WI:
        chapters = _find_chapter_tables(tables)
        numbers = Counter(number for number, _ in chapters)
        return {
            "summary_table": summary,
            "doc_info_table": _any_table(table_texts, "Governing SOP", "Applicability", "Key Symbol"),
            "toc_table": _any_table(table_texts, "Language", "Chapter"),
            "chapter_tables": bool(chapters)
            and sum(1 for _, table in chapters if _is_chapter_shaped(table)) >= CHAPTER_PASS_SHARE * len(chapters),
            "two_sets": bool(numbers) and all(count >= 2 for count in numbers.values()),
            "relationships_table": any(
                "document relationships" in text or "associated documents" in text for text in table_texts
            ),
        }
    titles = _list_title_paragraphs(facts, sop_styles)
    return {
        "summary_table": summary,
        "required_sections": _has_required_sections(titles),
        "scope_table": _any_table(table_texts, "Site", "Building", "Functional Unit"),
        "definition_tables": _any_table(table_texts, "Term", "Definition") and _any_table(table_texts, "Role", "Responsib"),
        "two_sets": sum(1 for title in titles if _strip_number(title).lower() in _PURPOSE_NAMES) >= 2,
    }


def _find_chapter_tables(
    tables: Iterable[Sequence[Sequence[Mapping[str, Any]]]],
) -> list[tuple[int, Sequence[Sequence[Mapping[str, Any]]]]]:
    """Chapter 표(첫 행 첫 칸이 `Chapter <n>`)와 그 번호."""
    found = []
    for table in tables:
        if not table or not table[0]:
            continue
        match = _CHAPTER_HEAD_RE.match(_cell_text(table[0][0]).strip())
        if match is not None:
            found.append((int(match.group(1)), table))
    return found


def _is_chapter_shaped(table: Sequence[Sequence[Mapping[str, Any]]]) -> bool:
    """Chapter 표 꼴 — 둘째 행 이후 첫 칸에 단계 번호(자동 번호이거나 `n.m`)가 있고, 어느 행의 첫 칸 글 전체가 줄 글자(`A` · `A-1`)다."""
    firsts = [row[0] for row in table if row]
    has_step = any(
        bool(cell.get("has_num")) or _STEP_TEXT_RE.match(_cell_text(cell).strip()) is not None for cell in firsts[1:]
    )
    has_line = any(_LINE_LABEL_RE.fullmatch(_cell_text(cell).strip()) is not None for cell in firsts)
    return has_step and has_line


def _list_title_paragraphs(facts: Mapping[str, Any], sop_styles: Collection[str]) -> list[str]:
    """SOP 제목 문단의 글 — 표 밖이면서 번호가 있거나, 스타일이 SOP 템플릿 스타일이거나, 스타일 이름이 heading으로 시작한다."""
    styles = {style.lower() for style in sop_styles}
    titles = []
    for style, text, has_num, in_table in facts.get("paras") or []:
        name = str(style or "").lower()
        if not in_table and (has_num or name in styles or name.startswith("heading")):
            titles.append(str(text or ""))
    return titles


def _match_section(title: str, name: str) -> bool:
    """제목 끝(끝 점 · 공백을 뗀 뒤)이 그 이름이거나, 앞 번호를 떼면 그 이름이다."""
    lowered = name.lower()
    return title.rstrip(". \t").lower().endswith(lowered) or _strip_number(title).lower() == lowered


def _has_required_sections(titles: Sequence[str]) -> bool:
    """9개 절 이름 가운데 8개 이상을 찾고, 처음 나온 자리가 이름의 차례와 같다."""
    first_at: list[int] = []
    for name in SOP_SECTION_NAMES:
        at = next((index for index, title in enumerate(titles) if _match_section(title, name)), None)
        if at is not None:
            first_at.append(at)
    return len(first_at) >= REQUIRED_SECTION_MIN and first_at == sorted(first_at)


# --- 점수와 참고 값 (N5-R4) ---


def pick_sop_styles(active: Iterable[ActiveTemplate]) -> frozenset[str]:
    """활성 SOP 템플릿의 스타일 이름 집합 — SOP 제목 문단 판정의 재료(없으면 빈 집합)."""
    return next((template.profile_styles for template in active if template.kind == KIND_SOP), frozenset())


def _list_scored_templates(active: Iterable[ActiveTemplate]) -> list[ActiveTemplate]:
    """참고 값이 견주는 활성 템플릿 — SOP · WI(General은 스타일이 SOP와 같은 접두라 넣지 않는다)."""
    return [template for template in active if template.kind in (KIND_SOP, KIND_WI)]


def build_template_basis(active: Iterable[ActiveTemplate]) -> list[int]:
    """참고 값을 계산한 활성 템플릿 id들 — 다르면 묶음 화면을 열 때 참고 값을 다시 매긴다(N5-R8)."""
    return sorted(template.id for template in _list_scored_templates(active))


REF_KEYS = ("style_share", "odd_icons", "basis", "icon_basis")  # 템플릿 · 아이콘 사전이 바뀌면 다시 매기는 칸 — 점수 · 항목 결과는 무관하다


def build_icon_basis(dictionary: Collection[str]) -> str:
    """참고 값을 계산한 아이콘 사전(N06)의 지문 — 사전이 바뀌면 템플릿 밖 아이콘 수를 다시 매긴다. 사전이 비면 ""(옛 점수와 같다)."""
    if not dictionary:
        return ""
    return hashlib.sha256("\n".join(sorted(dictionary)).encode()).hexdigest()[:ICON_BASIS_CHARS]


def build_ref_inputs(facts: Mapping[str, Any]) -> dict[str, Any]:
    """참고 값의 재료만 추린 것 — 비지 않은 문단의 스타일별 수(소문자)와 작은 그림 MD5. 업로드 때 점수에 함께 저장해, 템플릿이 바뀐 뒤
    다시 매길 때 큰 사실(template_facts)을 읽지 않는다(N5-R8)."""
    counts: Counter[str] = Counter(
        str(style or "").lower() for style, text, _, _ in facts.get("paras") or [] if str(text or "").strip()
    )
    return {"style_counts": dict(counts), "small_images": sorted({str(md5) for md5 in facts.get("small_images") or []})}


def compute_template_refs(
    inputs: Mapping[str, Any], active: Sequence[ActiveTemplate], dictionary: Collection[str] = frozenset()
) -> tuple[float | None, int | None]:
    """(스타일 비율, 템플릿 밖 아이콘 종류 수) — 재료는 build_ref_inputs의 값. 활성 SOP · WI 템플릿이 없으면 둘 다 None. 점수에는 넣지 않는다(참고).
    dictionary는 아이콘 사전(N06)의 MD5 — 사전에 있는 종류는 템플릿 밖이어도 세지 않는다."""
    scored = _list_scored_templates(active)
    if not scored:
        return None, None
    styles = {style.lower() for template in scored for style in template.profile_styles}
    counts: Mapping[str, int] = inputs.get("style_counts") or {}
    filled = sum(counts.values())
    share = round(sum(n for style, n in counts.items() if style in styles) / filled, 3) if filled else None
    known = {md5 for template in scored for md5 in template.small_images} | set(dictionary)
    odd = len(set(inputs.get("small_images") or []) - known)
    return share, odd


def compute_score(checks: Mapping[str, bool]) -> int | None:
    """구조 항목 통과 수 / 항목 수 × 100(반올림) — 항목이 없으면(other · General) None. 문서 점수와 템플릿 자기 점검이 같이 쓴다."""
    return round(100 * sum(checks.values()) / len(checks)) if checks else None


def score_template(
    facts: Mapping[str, Any], kind: str, active: Sequence[ActiveTemplate], dictionary: Collection[str] = frozenset()
) -> dict[str, Any]:
    """점수(구조 항목 통과 수 / 항목 수 × 100, 반올림)와 항목 결과 · 참고 값. 그 밖의 종류는 점수 None."""
    checks = check_template(facts, kind, sop_styles=pick_sop_styles(active))
    score = compute_score(checks)
    inputs = build_ref_inputs(facts)
    share, odd = compute_template_refs(inputs, active, dictionary)
    return {
        "score": score, "checks": checks, "style_share": share, "odd_icons": odd, "basis": build_template_basis(active),
        "icon_basis": build_icon_basis(dictionary), "ref_inputs": inputs,
    }


def build_profile_styles(facts: Mapping[str, Any]) -> list[str]:
    """템플릿 문단이 실제로 쓰는 사용자 정의 스타일 이름 — 정의만 있고 쓰지 않는 잡음 스타일은 뺀다(N5-R2)."""
    used = {str(style) for style, _, _, _ in facts.get("paras") or [] if style}
    return [str(style) for style in facts.get("styles") or [] if style in used]


# --- 종류 짐작 (N5-R5) · 옛 꼴 (N5-R6) ---


def guess_doc_kind(file_name: str, facts: Mapping[str, Any] | None, *, sop_styles: Collection[str] = ()) -> str:
    """To-be 문서 종류 — 파일 이름에 WI 번호나 `Work Instruction`이 있으면 WI, 아니면 WI · SOP 점수를 견준다.

    WI 점수가 더 크면 WI, SOP 점수가 0보다 크고 WI 이상이면 SOP, 그 밖(사실이 없는 문서 포함)은 other.
    """
    if _WI_NAME_RE.search(file_name) is not None:
        return KIND_WI
    if facts is None:
        return KIND_OTHER
    wi, sop = (check_template(facts, kind, sop_styles=sop_styles) for kind in (KIND_WI, KIND_SOP))
    wi_score, sop_score = sum(wi.values()) / len(wi), sum(sop.values()) / len(sop)
    if wi_score > sop_score:
        return KIND_WI
    return KIND_SOP if sop_score > 0 else KIND_OTHER


def is_old_format(score: int | None) -> bool:
    """옛 꼴 점수인가 — 점수가 있고 OLD_FORMAT_BELOW보다 낮다(Old format? 칩 · 남은 일 · Excel 경고가 이 판정 하나를 쓴다)."""
    return score is not None and score < OLD_FORMAT_BELOW


def should_ask_side(*, side: str, status: str, score: int | None, side_asked: bool) -> bool:
    """올린 문서에 "To-be가 맞나요?"를 물을지 — 읽은 To-be가 옛 꼴 점수이고 아직 묻지 않았다(U13, 한 번만)."""
    return side == TOBE_SIDE and status == "ready" and is_old_format(score) and not side_asked
