"""참조 줄(REF) 찾기 — v1 `refs.py`(태그 v1-final)에서 As-is 줄 만들기(`asis_lines.build_asis_line_rows`)가 쓰는 순수 함수만 옮겼다.

Reference 절 아래의 글 줄을 참조 줄로 표시한다(v1 요청서 12, 사용자 확인 2026-11-19). v1의 EQUIS 조회 · 참조 표시 표 · 제안 읽기는
걷었다(00-common §4) — 옛 모델 · sqlalchemy · `app.equis` 의존이 없다.
"""

import re
from collections.abc import Sequence
from dataclasses import dataclass

from app.sop.noise import list_heading_names, read_toc_reasons
from app.sop.segment import (
    CAPTION_OF_FLAG,
    CLAUSE_NUMBER_FLAG,
    DOCUMENT_NUMBER_BODY,
    BlockView,
    TableView,
    has_visible_char,
    is_heading_like,
)

REF_LANG = "ref"
# Reference 절 아래에서 쪼개기가 REF로 확정하는 줄의 종류
SENTENCE_KINDS = ("sentence", "cell_sentence")

# Reference 절 제목 이름 — 번호를 뺀 제목 글(괄호 · 빗금으로 나뉜 조각 하나)이 이것과 같으면 그 절이다. 대소문자 · 빈칸은 무시(사용자 확인 2026-11-19)
_REF_SECTION_NAME = re.compile(
    r"references?|reference documents?|related documents?|associated documents?|work instructions?"
    r"|참고 ?문헌|참고 ?문서|참조(?: ?문서)?|관련 ?문서|참고 ?자료"
    # 서식도 참조 절에 둔다(사용자 결정 2026-11-26)
    r"|(?:related )?forms?|(?:관련 ?)?(?:서식|양식)",
    re.IGNORECASE,
)

_NUMBER = rf"{DOCUMENT_NUMBER_BODY}(?![A-Za-z0-9])"
# 줄 맨 앞의 번호만 제안한다 — 글머리 기호나 항목 번호는 건너뛴다. 문장 가운데의 번호는 사람이 직접 표시한다
_LEADING_NUMBER = re.compile(rf"\s*(?:[-–•·*▪◦]\s*|\(?\d{{1,3}}[.)]\s*|\d+(?:\.\d+)+\s+)?({_NUMBER})")


def find_leading_number(text: str) -> str | None:
    """줄이 문서 번호로 시작하면 그 번호 — 참조 줄 제안의 근거."""
    found = _LEADING_NUMBER.match(text)
    return found.group(1) if found else None


# 한 조각 안의 이름 나열 구분 — "References and Forms" · "참고 문서 및 서식". 나뉜 조각이 모두 이름이어야 한다
_NAME_LIST_SEP = re.compile(r"\s+and\s+|\s*[&,]\s*|\s*및\s*", re.IGNORECASE)


def _is_ref_name(part: str) -> bool:
    """조각이 이름 하나이거나, 나열 구분으로 나눈 조각이 모두 이름인가(일부만 이름이면 아니다 — "Forms and equipment")."""
    pieces = [piece for piece in _NAME_LIST_SEP.split(part) if piece]
    return bool(pieces) and all(_REF_SECTION_NAME.fullmatch(piece) for piece in pieces)


def is_ref_section_heading(text: str) -> bool:
    """제목이 Reference 절을 여는가 — 절 번호를 떼고, 괄호 · 빗금으로 나뉜 조각("참고 문헌 (References)") 하나라도 이름과 같으면."""
    return any(_is_ref_name(part) for part in list_heading_names(text))


@dataclass(frozen=True)
class SectionLine:
    """Reference 절 찾기가 읽는 단위 하나(문서 순서) — level은 제목의 단계(모르면 None)."""

    kind: str
    text: str
    lang: str
    level: int | None
    is_body: bool
    is_noise: bool


def find_ref_section_lines(lines: Sequence[SectionLine], *, interleaved: bool, separate: bool) -> list[int]:
    """Reference 절 아래에서 REF로 확정할 글 줄(문장 · 칸 문장)의 자리 — 쪼갤 때 쓴다(요청서 12, 사용자 확인 2026-11-19).

    절은 이름이 맞는 본문 제목에서 시작해 같거나 높은 단계의 다음 제목 전까지다(단계를 모르는 제목은 1단계로 본다). 한/영 따로
    문서는 절반마다 절이 있어 이름이 맞는 제목을 모두 쓴다. 머리말 · 꼬리말과 목차 줄은 보지 않는다.
    문서 번호로 시작하는 줄은 늘 REF다. 번호가 없는 줄은 한/영 짝이 없을 때만 REF다(EQUIS에 없는 참고 문서 "ISO 9001:2015") —
    짝이 있는 문장("제조사 설명서를 참고한다." / "Refer to the manual.")은 보통 문장으로 둔다. 짝은 연달아 배치면 바로 다음 줄이
    다른 언어인 것, 따로 배치면 절들의 한글 줄과 영어 줄을 차례로 맞춘 것이다. 한 언어 문서는 짝이 없다.
    """
    numbered: list[int] = []
    prose: list[int] = []
    level: int | None = None
    for index, line in enumerate(lines):
        if not line.is_body or line.is_noise:
            continue
        if line.kind == "heading":
            own = line.level or 1
            if is_ref_section_heading(line.text):
                level = own
            elif level is not None and own <= level:
                level = None
        elif level is not None and line.kind in SENTENCE_KINDS:
            (numbered if find_leading_number(line.text) else prose).append(index)
    paired = _find_prose_partners(lines, prose, interleaved=interleaved, separate=separate)
    return sorted([*numbered, *(index for index in prose if index not in paired)])


def list_ref_section_blocks(blocks: Sequence[BlockView], tables: Sequence[TableView]) -> list[BlockView]:
    """Reference 절 아래일 수 있는 블록(문서 순서, 절 제목과 닫는 제목 포함) — 규칙 2가 참조 줄을 찾을 때 규칙 1로 먼저 쪼개 볼 것만.

    넉넉히 고른다: 절 이름인 제목 블록(벗긴 띠 표의 칸 포함)이면 열고, 쪼갠 뒤에도 제목일 것이 확실한 같거나 높은 단계의 제목
    블록에서만 닫는다. 그래서 이 블록들의 초안에 find_ref_section_lines를 돌린 답은 문서 전체에 돌린 답과 같다.
    """
    bands = {table.id for table in tables if table.is_layout and table.is_band}
    picked: list[BlockView] = []
    level: int | None = None
    heading_run: list[BlockView] = []  # 바로 앞에 이어진 제목 블록 — 앞 조항이 문장으로 바뀌면 번호 없는 제목도 따라 바뀐다(F8b)
    for block in blocks:
        is_heading = block.kind not in ("table_cell", "figure") and (
            block.heading_level is not None or CLAUSE_NUMBER_FLAG in block.flags
        )
        is_band = block.table_id in bands
        own = 1 if is_band else block.heading_level or 1
        opens = (is_heading or is_band) and any(
            is_ref_section_heading(line) for line in (block.text, *block.text.split("\n"))
        )
        if opens:
            if level is None:
                picked.extend(heading_run)
            level = own if level is None else min(level, own)
        if level is not None:
            picked.append(block)
        if (
            level is not None and not opens and is_heading and not heading_run and own <= level and block.part == "body"
            and not read_toc_reasons(block) and not any(flag.startswith(CAPTION_OF_FLAG) for flag in block.flags)
            and has_visible_char(block.text)
            and all(is_heading_like(line) for line in (block.text, *block.text.split("\n")))
        ):
            level = None  # 닫는 제목은 이미 골랐다
            heading_run = []
        elif is_heading:
            heading_run.append(block)
        else:
            heading_run = []
    return picked


def _find_prose_partners(
    lines: Sequence[SectionLine], prose: Sequence[int], *, interleaved: bool, separate: bool
) -> set[int]:
    """번호 없는 줄 가운데 한/영 짝이 있는 줄의 자리."""
    paired: set[int] = set()
    if interleaved:
        # 한글 줄마다 바로 다음 줄, 없으면 바로 앞 줄이 짝 없는 영어 줄이면 짝 — 앞의 번호 없는 영어 줄("ISO 9001")을 먼저 데려가지 않게
        prose_set = set(prose)
        for index in prose:
            if lines[index].lang != "ko":
                continue
            partner = next(
                (other for other in (index + 1, index - 1)
                 if other in prose_set and other not in paired and lines[other].lang == "en"),
                None,
            )
            if partner is not None:
                paired.update((index, partner))
    elif separate:
        korean = [index for index in prose if lines[index].lang == "ko"]
        english = [index for index in prose if lines[index].lang == "en"]
        for left, right in zip(korean, english, strict=False):
            paired.update((left, right))
    return paired
