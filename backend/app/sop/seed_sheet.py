"""정답표 읽기(N13-R2 · R4, 순수) — 머리 찾기 `detect_sheet_layout`, 자료 줄 읽기 `read_answer_rows`, To-be 단계 글 읽기
`parse_tobe_step`, 1:다 칸 나누기 `pair_fragments`. DB를 모른다 — 판정마다 함수 하나다(G15).

정답표 네 꼴(01-evidence §3)은 첫 시트의 머리 줄 자리 · 열 이름이 서로 다르다. 머리 줄은 아래 이름표의 이름이 가장 많이 든 줄로 찾고,
같은 이름이 As-is · To-be 양쪽에 나오면 띠 줄(`As-is` · `To-be` …)이나 To-be 문서 열로 가른다. 특정 파일 꼴을 겨냥한 규칙은 두지 않는다.
정답표 글은 로그에 남기지 않는다(대외비 — 응답으로만 보인다).
"""

import re
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass, field

from openpyxl.utils import get_column_letter

from app.sop.paragraph_excel import read_cell_text
from app.sop.segment import DOCUMENT_NUMBER_BODY, is_blank_char

HEAD_SCAN_ROWS = 10  # 머리 줄을 찾는 첫 줄 수(01-evidence §3: 꼴 A~C 6행, 꼴 D 2행)
MIN_HEADER_NAMES = 4  # 머리 줄로 보는 이름 수 하한 — 머리 위 줄(제목 · 문서 목록)에도 이름이 한두 개 든다
PREVIEW_ROWS = 10  # 미리보기에 싣는 자료 줄 수
# 칸 글 상한(자) — 문서 · 단계 칸은 번호 몇 개(1:다도 수십 자)라 이보다 길면 정답표 칸이 아니다. 단계 문법 · 1:다 나누기가 칸 길이에
# 비례해 돌므로 긴 칸이 가져오기를 붙잡지 않게 자른다(잘린 To-be 칸의 줄은 To-be 못 찾음으로 센다)
MAX_CODE_CELL_CHARS = 500
MAX_TEXT_CELL_CHARS = 5000  # As-is 글 · 요약 · 사유 칸 — 줄 맞추기 글자 수의 상한(쓸 때는 매핑 칸 상한으로 다시 자른다)

# 역할 → 열 이름(우선순위 차례, 공백을 접고 소문자로 견준다). 01-evidence §3에 적힌 그대로 — 오타 `infromation` 포함
ROLE_NAMES: dict[str, tuple[str, ...]] = {
    "asis_doc": ("SOP No.", "SOP no.", "문서번호"),
    "asis_ver": ("Ver.", "ver."),
    "asis_step": ("Step No.", "SOP Step no.", "3수준 번호", "2수준 번호", "1수준 번호"),
    "asis_text": ("Simple Description", "Contents", "Description"),
    "tobe_doc": ("Doc No.", "Document No.", "신규 매핑"),
    "tobe_title": ("Title",),
    "tobe_step": ("Step No.", "Step no.", "Step"),
    "tobe_text": ("Contents",),
    "change": ("Change summary",),
    "justification": ("Justification", "Change Information and Justification", "Change infromation/Justification", "Comment"),
}
ROLES = tuple(ROLE_NAMES)
REQUIRED_ROLES = ("asis_doc", "tobe_doc", "tobe_step")  # 없으면 가져올 수 없다 — 미리보기 issues에 싣는다
ASIS_ROLES = frozenset({"asis_doc", "asis_ver", "asis_step", "asis_text"})
# 꼴 D의 As-is 번호 — 비지 않은 가장 깊은 칸을 쓴다(3수준 > 2수준 > 1수준)
STEP_LEVEL_NAMES = ("3수준 번호", "2수준 번호", "1수준 번호")
BAND_ASIS = ("as-is", "assessment of current sops (as-is)")
BAND_TOBE = ("to-be", "restructuring plan for sop and wi (to-be)")

_DOC_NUMBER = re.compile(DOCUMENT_NUMBER_BODY)


def normalize_head(value: object) -> str:
    """머리 글 견줄 꼴 — 빈 글자를 하나로 접고 소문자."""
    return " ".join(read_cell_text(value).split()).lower()


_ALL_NAMES = frozenset(normalize_head(name) for names in ROLE_NAMES.values() for name in names)


# --- 머리 찾기 (N13-R2) ---


@dataclass(frozen=True)
class SheetLayout:
    """정답표 꼴 — 열은 1부터(A=1). header_row가 None이면 머리 줄을 못 찾았다.

    columns는 역할 → 열. step_more는 As-is 번호의 덜 깊은 열들(꼴 D의 2수준 · 1수준, 앞 열이 비면 차례로 본다). headers는 머리 줄의
    열 → 글(화면이 Select 보기에 싣는다). band_row는 띠 줄을 믿어 양쪽을 갈랐으면 그 줄.
    """

    header_row: int | None
    columns: dict[str, int] = field(default_factory=dict)
    step_more: tuple[int, ...] = ()
    band_row: int | None = None
    headers: dict[int, str] = field(default_factory=dict)

    @property
    def data_start(self) -> int:
        return (self.header_row or 0) + 1

    def to_json(self) -> dict[str, object]:
        """응답 · 기록(seed_imports.layout) 꼴 — 열은 글자로."""
        return {
            "header_row": self.header_row,
            "columns": {role: get_column_letter(column) for role, column in self.columns.items()},
            "step_more": [get_column_letter(column) for column in self.step_more],
        }


def _count_names(values: Sequence[object]) -> int:
    return sum(1 for value in values if normalize_head(value) in _ALL_NAMES)


def _find_band_split(rows: Sequence[Sequence[object]], header_row: int) -> tuple[int | None, int | None]:
    """머리 줄 위의 띠 줄 — (띠 줄, To-be 띠가 시작하는 열). 띠가 둘 다 있는 줄만 믿는다."""
    for index in range(header_row - 1, 0, -1):
        values = rows[index - 1]
        heads = [normalize_head(value) for value in values]
        asis = [column for column, head in enumerate(heads, start=1) if head in BAND_ASIS]
        tobe = [column for column, head in enumerate(heads, start=1) if head in BAND_TOBE]
        if asis and tobe and asis[0] < tobe[0]:
            return index, tobe[0]
    return None, None


def _pick_role_column(role: str, heads: dict[int, str], split: int | None, used: Collection[int] = ()) -> int | None:
    """역할의 열 — 이름 우선순위 차례로, 그 이름이 든 첫 열(As-is 역할은 가르는 열의 왼쪽, To-be 역할은 오른쪽에서). 앞 역할이 가져간
    열(used)은 건너뛴다 — 가를 열이 없을 때 같은 이름(`Step No.`)이 두 역할에 겹치지 않게."""
    for name in ROLE_NAMES[role]:
        wanted = normalize_head(name)
        for column, head in heads.items():
            if head != wanted or column in used:
                continue
            if split is not None and (column < split) != (role in ASIS_ROLES):
                continue
            return column
    return None


def detect_sheet_layout(rows: Iterable[Sequence[object]]) -> SheetLayout:
    """첫 시트의 앞 HEAD_SCAN_ROWS줄(값)에서 머리 줄과 역할마다의 열을 찾는다.

    머리 줄은 이름표의 이름이 가장 많이 든 줄(MIN_HEADER_NAMES개 이상, 같으면 위의 줄). 양쪽 가르기는 띠 줄을 먼저 믿고, 없으면
    To-be 문서 열(`Doc No.` · `Document No.` · `신규 매핑`)의 왼쪽이 As-is다. `Title`은 To-be 문서 열보다 오른쪽만 본다.
    """
    head_rows = [list(values) for _, values in zip(range(HEAD_SCAN_ROWS), rows, strict=False)]
    counts = [_count_names(values) for values in head_rows]
    best = max(counts, default=0)
    if best < MIN_HEADER_NAMES:
        return SheetLayout(header_row=None)
    header_row = counts.index(best) + 1
    heads = {
        column: normalize_head(value)
        for column, value in enumerate(head_rows[header_row - 1], start=1)
        if normalize_head(value)
    }
    band_row, split = _find_band_split(head_rows, header_row)
    if split is None:
        split = _pick_role_column("tobe_doc", heads, None)
    columns: dict[str, int] = {}
    for role in ROLES:
        column = _pick_role_column(role, heads, split, set(columns.values()))
        if column is not None:
            columns[role] = column
    tobe_doc = columns.get("tobe_doc")
    if "tobe_title" in columns and tobe_doc is not None and columns["tobe_title"] <= tobe_doc:
        del columns["tobe_title"]
    levels = [column for name in STEP_LEVEL_NAMES if (column := _pick_role_column_by_name(name, heads)) is not None]
    step_more: tuple[int, ...] = ()
    if levels and columns.get("asis_step") == levels[0]:
        step_more = tuple(levels[1:])
    raw_heads = {column: read_cell_text(value) for column, value in enumerate(head_rows[header_row - 1], start=1) if read_cell_text(value)}
    return SheetLayout(header_row=header_row, columns=columns, step_more=step_more, band_row=band_row, headers=raw_heads)


def _pick_role_column_by_name(name: str, heads: dict[int, str]) -> int | None:
    wanted = normalize_head(name)
    return next((column for column, head in heads.items() if head == wanted), None)


def list_layout_issues(layout: SheetLayout) -> list[str]:
    """가져오기 전에 사람이 봐야 할 것 — no_header, missing:<역할>(꼭 있어야 하는 역할), duplicate:<열>(두 역할이 한 열)."""
    if layout.header_row is None:
        return ["no_header"]
    issues = [f"missing:{role}" for role in REQUIRED_ROLES if role not in layout.columns]
    used: dict[int, str] = {}
    for role, column in layout.columns.items():
        if column in used:
            issues.append(f"duplicate:{get_column_letter(column)}")
        used.setdefault(column, role)
    return issues


# --- 자료 줄 (N13-R2) ---


@dataclass(frozen=True)
class AnswerRow:
    """정답표 자료 줄 하나 — 칸 글 그대로(앞뒤 빈 글자만 뗌). doc_no는 As-is 문서 칸에서 뽑은 문서 번호(대문자, 빈 글자 뗌)."""

    row_number: int
    doc_no: str
    asis_step: str
    asis_text: str
    tobe_doc: str
    tobe_step: str
    change: str
    justification: str
    tobe_too_long: bool = False  # To-be 문서 · 단계 칸이 MAX_CODE_CELL_CHARS보다 길어 잘랐다 — 그 줄은 To-be를 맞추지 않는다


def extract_doc_no(text: str) -> str | None:
    """칸 글에서 문서 번호 꼴(segment.DOCUMENT_NUMBER_BODY)을 뽑는다 — 대문자, 빈 글자를 뗀 꼴. 없으면 None."""
    found = _DOC_NUMBER.search("".join(text.split()).upper())
    return found.group(0) if found is not None else None


def read_answer_rows(rows: Iterable[Sequence[object]], layout: SheetLayout) -> list[AnswerRow]:
    """머리 다음 줄부터 자료 줄 — As-is 문서와 글이 모두 빈 줄은 건너뛰고, 문서 칸에 글이 있는데 문서 번호 꼴이 아니면(합계 줄 등)
    건너뛴다. 문서 칸이 비고 글이 있는 줄은 바로 앞 자료 줄의 문서를 이어받는다(병합한 문서 칸 — 읽으면 첫 줄만 값이 있다).

    rows는 시트의 1행부터의 값이다(header_row까지는 읽고 버린다)."""
    if layout.header_row is None:
        return []

    def cell(values: Sequence[object], role: str) -> str:
        column = layout.columns.get(role)
        if column is None or column - 1 >= len(values):
            return ""
        return read_cell_text(values[column - 1])

    def code(text: str) -> str:
        return text[:MAX_CODE_CELL_CHARS]

    found: list[AnswerRow] = []
    carried: str | None = None
    for row_number, values in enumerate(rows, start=1):
        if row_number <= layout.header_row:
            continue
        doc_text, text = code(cell(values, "asis_doc")), cell(values, "asis_text")[:MAX_TEXT_CELL_CHARS]
        if not doc_text and not text:
            continue
        if doc_text:
            carried = extract_doc_no(doc_text)
        if carried is None:
            continue
        step = code(cell(values, "asis_step"))
        for column in layout.step_more:
            if step:
                break
            step = code(read_cell_text(values[column - 1])) if column - 1 < len(values) else ""
        tobe_doc, tobe_step = cell(values, "tobe_doc"), cell(values, "tobe_step")
        found.append(AnswerRow(
            row_number=row_number, doc_no=carried, asis_step=step, asis_text=text, tobe_doc=code(tobe_doc),
            tobe_step=code(tobe_step), change=cell(values, "change")[:MAX_TEXT_CELL_CHARS],
            justification=cell(values, "justification")[:MAX_TEXT_CELL_CHARS],
            tobe_too_long=max(len(tobe_doc), len(tobe_step)) > MAX_CODE_CELL_CHARS,
        ))
    return found


# --- To-be 단계 글 (N13-R4) ---

STEP_DELETED = "deleted"
STEP_NA = "na"
STEP_UNPARSED = "unparsed"
STEP_KINDS = ("step", "chapter", "line", "appendix", "clause", STEP_DELETED, STEP_NA, STEP_UNPARSED)
DELETED_WORDS = frozenset({"deleted", "delete", "-"})  # `-`는 꼴 C의 삭제 표기 — 다른 꼴에는 단계 칸 `-`가 없다
NA_WORDS = frozenset({"n/a", "na", ""})

_LABEL = r"[A-Z](?:-\d+)?"
_LABELS = rf"{_LABEL}(?:\s*,\s*{_LABEL})*"
_CHAPTER = r"(?:Chapter|Ch\.?)"
# 01-evidence §3 표 문법(대소문자 무시) — 1 줄 (Chapter n[, n.m]), 2 Chapter n (n.m), 3 Chapter n[ - 나머지], 4 부록, 5 SOP 조항
_RULE_LINES = re.compile(rf"({_LABELS})\s*\(\s*{_CHAPTER}\s*(\d+)(?:\s*,\s*(\d+\.\d+))?\s*\)", re.IGNORECASE)
_RULE_CHAPTER_STEP = re.compile(rf"{_CHAPTER}\s*(\d+)\s*\(\s*(\d+\.\d+)\s*\)", re.IGNORECASE)
_RULE_CHAPTER = re.compile(rf"{_CHAPTER}\s*(\d+)(?:\s*[-,]\s*(.+))?", re.IGNORECASE)
_REST_STEP = re.compile(rf"(\d+\.\d+)(?:\s*[-,]\s*({_LABELS}))?", re.IGNORECASE)
_REST_LABELS = re.compile(_LABELS, re.IGNORECASE)
_RULE_APPENDIX = re.compile(r"(?:Appendix|Attachment)\s*(\d+)\b.*", re.IGNORECASE)
_RULE_CLAUSE = re.compile(r"(\d+(?:\.\d+)*)\.?")
# 실제 정답표에 쓰이는 꼴(합성 예): 단계 뒤 줄 글자 `3.1.B`, 조항 뒤 제목 `3. Definitions`, 조항 여럿 `3.1, 4.2`
_RULE_STEP_LABEL = re.compile(rf"(\d+\.\d+)\.({_LABEL})", re.IGNORECASE)
_RULE_CLAUSES = re.compile(r"\d+(?:\.\d+)*\.?(?:\s*[,\s]\s*\d+(?:\.\d+)*\.?)+")
_RULE_CLAUSE_TITLE = re.compile(r"(\d+(?:\.\d+)*)\.?\s+\D.*")
_NUMBER_MARKER = re.compile(r"(\d+)\s*\)")  # 1:다 칸의 `1)` · `2)` 표시
_DASHES = str.maketrans({"–": "-", "—": "-", "‐": "-", "‑": "-"})


@dataclass(frozen=True)
class StepRef:
    """To-be 단계 칸 조각 하나의 뜻 — kind는 STEP_KINDS. line은 줄 글자(labels)와 Chapter(단계가 있으면 step도)."""

    kind: str
    chapter: int | None = None
    step: str | None = None  # "1.1"
    labels: tuple[str, ...] = ()
    clause: str | None = None  # "6.1.2"
    appendix: int | None = None

    @property
    def label_text(self) -> str:
        """매핑 seed_line_label에 남기는 줄 글자 — `B` · `B, C` · `C-5`."""
        return ", ".join(self.labels)


def normalize_step_text(text: str) -> str:
    """견줄 꼴 — 대시 모양을 `-`로, 빈 글자를 하나로 접고, 앞뒤를 뗀다."""
    return " ".join(text.translate(_DASHES).split())


def _split_labels(text: str) -> tuple[str, ...]:
    return tuple(part.strip().upper() for part in text.split(",") if part.strip())


def _parse_chapter_rest(chapter: int, rest: str | None) -> StepRef | None:
    if not rest:
        return StepRef("chapter", chapter=chapter)
    if (step := _REST_STEP.fullmatch(rest)) is not None:
        labels = _split_labels(step.group(2)) if step.group(2) else ()
        return StepRef("line" if labels else "step", chapter=chapter, step=step.group(1), labels=labels)
    if _REST_LABELS.fullmatch(rest):
        return StepRef("line", chapter=chapter, labels=_split_labels(rest))
    return None


def parse_step_fragment(text: str) -> list[StepRef]:
    """조각 하나(1:다로 나누기 전이면 칸 글 전체) → StepRef 목록. 조항 여럿(`3.1, 4.2`)만 둘 이상을 낸다."""
    body = normalize_step_text(text).rstrip()
    lowered = body.lower()
    if lowered in DELETED_WORDS:
        return [StepRef(STEP_DELETED)]
    if lowered in NA_WORDS:
        return [StepRef(STEP_NA)]
    if (found := _RULE_LINES.fullmatch(body.rstrip("."))) is not None:
        chapter = int(found.group(2))
        return [StepRef("line", chapter=chapter, step=found.group(3), labels=_split_labels(found.group(1)))]
    if (found := _RULE_CHAPTER_STEP.fullmatch(body.rstrip("."))) is not None:
        return [StepRef("step", chapter=int(found.group(1)), step=found.group(2))]
    if (found := _RULE_CHAPTER.fullmatch(body.rstrip("."))) is not None:
        parsed = _parse_chapter_rest(int(found.group(1)), found.group(2))
        return [parsed] if parsed is not None else [StepRef(STEP_UNPARSED)]
    if (found := _RULE_APPENDIX.fullmatch(body)) is not None:
        return [StepRef("appendix", appendix=int(found.group(1)))]
    if (found := _RULE_CLAUSE.fullmatch(body)) is not None:
        return [StepRef("clause", clause=found.group(1))]
    if (found := _RULE_STEP_LABEL.fullmatch(body.rstrip("."))) is not None:
        step = found.group(1)
        return [StepRef("line", chapter=int(step.split(".")[0]), step=step, labels=(found.group(2).upper(),))]
    if _RULE_CLAUSES.fullmatch(body):
        return [StepRef("clause", clause=part.rstrip(".")) for part in re.split(r"[,\s]+", body) if part.rstrip(".")]
    if (found := _RULE_CLAUSE_TITLE.fullmatch(body)) is not None:
        return [StepRef("clause", clause=found.group(1))]
    return [StepRef(STEP_UNPARSED)]


def split_numbered(text: str) -> list[str]:
    """`1) … 2) …` 번호 목록 칸을 조각으로 — 칸이 `1)`로 시작할 때만 나눈다. 괄호 안의 `2)`(`A (Chapter 2)`)는 표시가 아니다
    (괄호 깊이가 0이고 다음 차례 번호이고 앞이 칸 처음이나 빈 글자일 때만 표시). 나누지 않으면 칸 글 하나."""
    body = text.strip()
    first = _NUMBER_MARKER.match(body)
    if first is None or first.group(1) != "1":
        return [body]
    fragments: list[str] = []
    expected, depth, start, index = 1, 0, None, 0
    while index < len(body):
        char = body[index]
        # 자리에서 바로 맞춘다(잘라 낸 사본을 만들지 않는다) — 칸 길이에 비례해 돈다
        marker = _NUMBER_MARKER.match(body, index) if depth == 0 and (index == 0 or is_blank_char(body[index - 1])) else None
        if marker is not None and int(marker.group(1)) == expected:
            if start is not None:
                fragments.append(body[start:index].strip())
            expected += 1
            index = marker.end()  # pos로 맞춘 끝은 칸 안의 자리다
            start = index
            continue
        if char == "(":
            depth += 1
        elif char == ")" and depth > 0:
            depth -= 1
        index += 1
    if start is not None:
        fragments.append(body[start:].strip())
    return [fragment for fragment in fragments if fragment] or [body]


def pair_fragments(doc_text: str, step_text: str) -> list[tuple[str, str]]:
    """1:다 칸 짝짓기 — 문서 칸과 단계 칸의 조각 수가 같으면 차례로, 다르면 문서 칸 첫 조각에 단계 조각을 모두 붙인다."""
    docs, steps = split_numbered(doc_text), split_numbered(step_text)
    if len(docs) == len(steps):
        return list(zip(docs, steps, strict=True))
    return [(docs[0], step) for step in steps]


def parse_tobe_step(text: str) -> list[StepRef]:
    """To-be 단계 칸 글 → StepRef 목록(N13-R4) — `1)` · `2)`로 나뉜 칸은 조각마다 읽는다. 문서 칸과의 짝짓기는 pair_fragments."""
    return [ref for fragment in split_numbered(text) for ref in parse_step_fragment(fragment)]


def is_deleted_word(text: str) -> bool:
    """문서 칸 · 단계 칸 하나가 삭제 표기인가(`Deleted` · `Delete` · `-`, 대소문자 무시)."""
    return normalize_step_text(text).lower() in DELETED_WORDS


def is_na_word(text: str) -> bool:
    """문서 칸 · 단계 칸 하나가 범위 밖 표기인가(`N/A` · `NA` · 빈 칸)."""
    return normalize_step_text(text).lower() in NA_WORDS
