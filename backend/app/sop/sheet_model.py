"""Excel 시트 모델 — 시트마다 열 머리·폭과 줄마다 칸 글·줄 종류·흐림·기울임을 한 번 지어 xlsx와 미리보기 JSON이 함께 쓴다.

여기는 모델의 꼴과 첫 시트 9열의 머리 · 폭, 줄 · 시트 짓기 부품만 둔다. 시트의 줄을 채우는 것은 결과 Excel 모듈이 매핑을 읽어 한다.
32,767자 나누기는 excel_export.split_cell_text, xlsx 쓰기는 excel_export.build_workbook. 미리보기 전용 값(fit_widths·bands·column_keys,
줄의 unit_id·meta, 칸의 tone)은 화면만 읽고 xlsx에는 쓰지 않는다.
"""

from collections.abc import Collection, Iterable, Mapping, Sequence
from typing import Literal

from pydantic import BaseModel, Field

from app.sop.excel_export import clean_cell_text, split_cell_text

RowKind = Literal["status", "header", "group_start", "in_group", "doc", "section", "plain"]
CellTone = Literal["ok", "ai", "del", "un"]  # 상태 칩 색 — 확정·AI 제안·삭제(흐림)·미배정
SegmentKind = Literal["same", "del", "add"]  # Change summary 조각 — 같음 · 빠짐(빨강 취소선) · 더함(초록)
BandTone = Literal["asis", "tobe", "decision", "tracking"]

SHEET_RESTRUCTURING = "Restructuring"
# Restructuring — T/F 첨부 양식의 9열: As-is 넷 · To-be 다섯. 두 "Step No."는 띠(R_BANDS)가 가른다(띠는 화면만 — 파일은 머리 한 줄)
R_HEADERS = (
    "SOP No.", "Ver.", "Step No.", "Simple Description", "Doc No.", "Title", "Step No.", "Change summary", "Justification",
)
R_COLUMN_WIDTHS = (14, 8, 16, 44, 16, 32, 34, 26, 40)
R_DIVIDER_COLUMNS = (4, 5, 7)  # 왼쪽에 굵은 세로선을 긋는 열(1부터) — As-is Step No. 뒤 · To-be 앞 · To-be Step No. 앞(사용자 결정 2026-12-29)
# 미리보기 전용 — 아래 셋(R_PREVIEW_WIDTHS·R_BANDS·R_COLUMN_KEYS)은 시트 보기 화면만 읽는다. xlsx(excel_export)는 쓰지 않아 파일 모양은 그대로다.
# 폭에 맞춘 한 장의 열 비율 — 글 칸(Simple Description · Justification)에 폭을 몰아 준다
R_PREVIEW_WIDTHS = (64, 34, 76, 262, 84, 124, 142, 112, 170)
# 머리 위 열 무리 띠 — (라벨, 열 수, 색 갈래). 열 수의 합은 R_HEADERS 길이와 같다
R_BANDS = (("As-is", 4, "asis"), ("To-be", 5, "tobe"))
# 열의 뜻(R_HEADERS 순서) — 화면이 머리 글을 읽지 않고 열을 찾는다
R_COLUMN_KEYS = (
    "sop_no", "version", "step_no", "description", "doc_no", "title", "to_step_no", "change", "justification",
)
# 같은 묶음 안에서 윗행과 같으면 미리보기가 흐리게 그리는 칸(1부터) — As-is 넷과 Justification. To-be 칸은 행마다 제 값이다(N11-R2)
R_SHARED_COLUMNS = (1, 2, 3, 4, 9)
MAX_PREVIEW_ROWS = 500  # 시트마다 미리보기 줄 상한 — 파일에는 전체를 싣는다(2026-11-13 극단 자료에서 잰 값: 500줄이면 모양 확인에 넉넉하다)
_NO_WRAP_KINDS = ("status", "plain")  # 상태 줄·제목·이름 칸은 옆 칸으로 넘쳐 보이게 접지 않는다


class ChangeSegment(BaseModel):
    """Change summary 칸의 조각 하나(사용자 결정 2026-12-06) — 계산은 change_summary.build_change_segments 하나, xlsx는 서식 있는 글로,
    미리보기는 같은 색으로 그린다(화면은 계산하지 않는다)."""

    kind: SegmentKind
    text: str


class SheetCell(BaseModel):
    """칸 하나 — 미리보기와 xlsx가 이 값만 보고 그린다(모양을 다시 판정하지 않는다)."""

    text: str = ""  # 보이는 글 그대로 — XML에 못 쓰는 문자는 이미 U+FFFD(clean_cell_text), 32,767자 이하
    head: bool = False  # 머리 칸(글이 있는 머리 줄 칸): 바탕 #2B2F36·흰 굵은 글자·아래 thick #202124. 머리 줄의 빈 채움 칸은 False
    faint: bool = False  # 같은 묶음에서 바로 윗줄과 같은 함께 쓰는 칸 — 흐린 글자 #9AA0A6
    italic: bool = False  # 주석 줄의 글 칸
    bold: bool = False
    numeric: bool = False  # 글이 정수인 칸(Row·건수) — xlsx에는 숫자로 쓴다
    indent: int = 0  # 칸 안 들여쓰기 단계(C 시트 글머리 기호 줄의 Item 칸 · 문단 Excel Text 칸) — xlsx 맞춤 indent, 미리보기는 단계만큼 안쪽 여백
    strike: bool = False  # 취소선(문단 Excel의 지운 줄 Text 칸, 흐림과 함께)
    # 글이 Excel 칸 한계(32,767 UTF-16)를 넘어 그 앞까지만 실었다 — xlsx · 미리보기가 칸 바탕으로 알린다(줄임표를 붙이지 않는다, 사용자 결정 2026-12-15)
    over_limit: bool = False
    tone: CellTone | None = None  # 미리보기 전용 — 색 칩으로 그리는 칸(A의 Status)의 색. 화면이 글자를 보고 색을 정하지 않는다
    # 서식 있는 글(Change summary) — 있으면 text는 조각 글을 이은 것과 같고, xlsx는 조각마다 글꼴을 입힌다(del 빨강 취소선 · add 초록)
    segments: list[ChangeSegment] | None = None


class TargetDoc(BaseModel):
    """To-be 문서 하나 — 화면의 Doc No. 칸이 번호를, 올리면 제목을 보인다."""

    document_id: int
    doc_no: str
    title: str
    paragraph_ids: list[int] = []  # 이 행이 그 문서에서 간 문단 — 글쓰기 창이 카드마다 어느 문서인지 찾는다


class StepPlace(BaseModel):
    """Step No. 필이 가리키는 To-be 하나와 고를 수 있는 단계(step_levels.py) — 화면은 이 글들을 그대로 선택지로 그린다."""

    card_id: int | None  # 단계를 바꿀 때 부르는 카드(op step_level) — 문서째 보낸 곳은 None
    document_id: int
    levels: list[str]  # 첫째가 전체 글
    level: int  # 지금 단계(levels 자리)
    rules: list[int]  # 한꺼번에 바꾸는 규칙(step_levels.STEP_RULES 차례)마다 설 단계


class TargetStep(BaseModel):
    """To-be Step No. 하나 — 화면이 필 하나로 그린다. 고른 단계의 글이 같은 문단 · 문서가 여럿이면 하나에 모은다."""

    text: str
    paragraph_ids: list[int]
    places: list[StepPlace] = []


class TargetGroup(BaseModel):
    """한 행의 To-be 묶음 — Step No.가 모두 같은 문서끼리(docs) 그 번호들(steps)과. Doc No. · Title · Step No. 세 칸이 묶음마다 같은 높이에 선다."""

    docs: list[TargetDoc]
    steps: list[TargetStep]


class RowPlace(BaseModel):
    """나뉜 행의 To-be 한 곳에 쓴 글 — RowMeta.groups의 같은 자리와 짝이다. 나뉜 칸(mixed_cols)만 싣고, 쓴 글 그대로라 Excel 칸의 괄호가 없다."""

    card_id: int | None  # 이 곳의 글을 고칠 카드 — 문서째 보낸 곳은 None
    texts: dict[int, str]  # 칸 자리(cells 0부터) → 글, 쓰지 않은 곳은 빈 글
    segments: dict[int, list[ChangeSegment]] = Field(default_factory=dict, exclude_if=lambda value: not value)  # 비교에서 넣은 글의 조각


class RowMeta(BaseModel):
    """Restructuring 자료 줄의 화면 정보 — 미리보기에만 싣고 파일에는 쓰지 않는다(N11-R8). 화면은 칸 글을 읽지 않고 이 값으로
    같은 문단의 줄과 흐린 칸을 맞춘다."""

    paragraph_id: int | None  # As-is 문단(doc_paragraphs.id) — To-be에만 있는 행은 None
    mapping_id: int | None  # 그 행의 대상을 준 매핑 행, 미배정 행은 None
    tobe_paragraph_id: int | None = None  # To-be에만 있는 행의 To-be 문단 — 눌러서 그 자리로 간다. As-is가 있는 행은 None
    card_id: int | None = None  # 두 칸을 고칠 때 부르는 매핑 행(edit_row · 비교 보기의 mapping_id) — 고칠 수 없는 행(미배정 · 문서째 매핑)은 None
    # 이 행이 덮는 카드 전부(card_id가 첫째) — 한 행에 To-be가 여럿이면 글을 모두에 쓴다. 고칠 수 없는 행은 빈 목록이라 키째 뺀다
    card_ids: list[int] = Field(default_factory=list, exclude_if=lambda value: not value)
    # To-be 세 칸의 묶음 — 화면은 이것으로 그리고(번호 표시 · 쉼표 없이) cells의 글은 Excel 칸 글이다. 미배정 · Deleted는 없다. 글 칸이 나뉜 행
    # (mixed_cols)은 To-be 한 곳마다 묶음 하나다(To-be 차례) — 자리를 모르는 곳(읽지 않은 문서)은 docs · steps가 비었다
    groups: list[TargetGroup] = Field(default_factory=list, exclude_if=lambda value: not value)
    edit_cols: list[int] = []  # 사람이 고칠 수 있는 칸(cells 자리 0부터) — Deleted는 Change summary가 없어 Justification만, card_id가 없으면 빈 목록
    fill_cols: list[int] = []  # "바뀌지 않은 행 채우기"가 채울 빈 칸(cells 자리 0부터, 판정 unchanged_rules.list_fill_fields)
    missing_cols: list[int] = []  # 써야 하는데 빈 칸(cells 자리 0부터) — 남은 일의 두 칸과 같은 판정(RowSource.lacks_*)이고, 고칠 수 없는 행은 빈 목록
    # To-be마다 글이 달라 나누어 그리는 칸(cells 자리 0부터, 판정 RowSource.mixed_fields — 쓴 곳과 빈 곳이 섞인 것도) — 표에서 바로 쓰면 글 하나가
    # 모두를 덮으니 화면은 글쓰기 창을 연다. 그 칸의 cells 글은 글 뒤에 To-be 이름을 붙인 Excel 글이고, 쓴 글은 places에 있다. 없으면 키째 뺀다
    mixed_cols: list[int] = Field(default_factory=list, exclude_if=lambda value: not value)
    places: list[RowPlace] = Field(default_factory=list, exclude_if=lambda value: not value)  # 나뉜 행만 — groups와 길이 · 차례가 같다
    shared_cols: list[int] = []  # 같은 묶음의 윗행과 같은 칸(cells 자리 0부터, R_SHARED_COLUMNS 가운데, find_shared_cols) — 화면이 병합된 듯 흐리게 그린다


def find_shared_cols(cells: Sequence[str], above: Sequence[str] | None, columns: Iterable[int]) -> list[int]:
    """바로 윗행과 글이 같은 칸(cells 자리 0부터, columns 가운데) — 미리보기가 윗칸과 병합된 듯 흐리게 그린다(파일에는 값이 그대로).
    above가 None이면(범위의 첫 행 — 결과 시트는 묶음마다 끊는다) 없다. 판정은 이 함수 하나다(G15 — 화면은 shared_cols만 그린다)."""
    if above is None:
        return []
    return [column for column in columns if cells[column] == above[column]]


class SheetRow(BaseModel):
    """줄 하나 — 위 테두리는 kind로 정한다: group_start는 medium #5F6368, in_group은 thin #9AA0A6, 그 밖은 없음."""

    kind: RowKind
    wrap: bool  # 칸 글을 칸 폭 안에서 접는다(위 맞춤). False(상태 줄·plain 줄)면 접지 않아 옆 빈 칸으로 넘쳐 보인다
    cells: list[SheetCell]  # 늘 시트 열 수(widths)만큼 — 빈 칸도 싣는다
    # 아래는 미리보기 전용(Restructuring · Tracking의 자료 줄에만) — 화면이 칸 글을 읽지 않고 고른 줄·같은 무리·저절로 삭제된 줄을 맞춘다
    unit_id: int | None = None  # 이 줄의 옛 단위(이어진 줄 · 같은 단위의 둘째 To-be 행도 같은 값), 옛 문장 없는 신규 줄은 None
    meta: RowMeta | None = None  # Restructuring 자료 줄의 화면 정보(N11-R8)
    toc: bool = False  # 저절로 삭제된 줄(ARow.noise_kind) — 화면이 연달아 오는 줄을 한 줄로 접는다
    noise: str | None = None  # 그 종류(noise.NOISE_KINDS) — 접기는 종류가 바뀌면 끊는다
    # 지운 줄(문단 Excel 미리보기 전용 — 화면은 숨기고 고른 동안만 보인다)
    deleted: bool = False
    # 한 줄에 든 옛 단위 전부 — 문단 Excel의 이어진 줄, Restructuring의 짝(두 언어 한 행) · 표와 그 캡션. unit_id는 그 첫 단위, 한 단위 줄은 빈 목록
    unit_ids: list[int] = []


class SheetBand(BaseModel):
    """머리 위 열 무리 띠 한 칸 — 미리보기 전용."""

    label: str
    span: int  # 덮는 열 수
    tone: BandTone


LeadKind = Literal["title", "note", "section", "band", "labels", "document", "blank"]


class LeadCell(BaseModel):
    """결과표 위 줄의 칸 — column(1부터)에서 span칸을 합친다. tone은 띠 바탕(As-is · To-be)."""

    text: str
    column: int
    span: int = 1
    tone: BandTone | None = None


class LeadRow(BaseModel):
    kind: LeadKind
    cells: list[LeadCell] = []
    lines: int = 1  # 칸 폭에서 접히는 줄 수 — 합친 칸은 Excel이 줄 높이를 맞추지 않는다
    folds: bool = False  # 왼쪽 +/−로 접는 줄


class Sheet(BaseModel):
    name: str
    widths: list[int]
    rows: list[SheetRow]
    freeze: str | None  # "A3"(A·C — 1행 상태 줄·2행 머리를 고정), 그 밖 None
    filter_columns: int  # 2행 머리에 자동 필터를 거는 열 수 — Restructuring · Tracking은 9, 나머지 0
    image_png: str | None  # B 흐름도 PNG base64(파일과 같은 draw_flow_png), 그 밖 None
    image_row: int | None  # 그림을 놓는 줄(1부터)
    total_rows: int  # 자르기 전 줄 수
    truncated: bool  # 미리보기가 줄을 잘랐다 — 파일에는 전체가 있다
    # 실린 첫 자료 줄 앞에서 뺀 줄 수(머리 줄 다음부터 센다) — Assign 미리보기의 가운데 창만 0보다 크다.
    # 아래로 더 있는 줄 수는 total_rows - offset - len(rows)
    offset: int = 0
    # 아래 셋은 미리보기 전용 — xlsx는 widths만 쓴다
    fit_widths: list[int] | None = None  # 폭에 맞춘 한 장의 열 비율(Restructuring). None이면 화면이 widths를 비율로 쓴다
    bands: list[SheetBand] = []  # Restructuring의 As-is · To-be
    column_keys: list[str] | None = None  # 열의 뜻(R_COLUMN_KEYS · T_COLUMN_KEYS) — 그 밖의 시트는 None
    divider_columns: list[int] = []  # 왼쪽에 굵은 세로선을 긋는 열(1부터) — xlsx와 미리보기가 같은 자리에
    # 아래는 받는 파일 전용(export_layout.py) — 미리보기는 읽지 않는다
    lead: list[LeadRow] = []  # 머리 줄 위에 얹는 줄(문서 정보) — 고정 · 자동 거름은 그만큼 내려간다
    is_lead_folded: bool = False  # 접는 줄을 접은 채로 연다
    print_footer: str | None = None  # 있으면 인쇄 설정(A4 가로 · 폭 맞춤 · 머리 줄 반복 · 쪽 번호)과 바닥글 왼쪽 글


class WorkbookModel(BaseModel):
    file_name: str
    sheets: list[Sheet]


# --- 줄 · 시트 짓기 ---


def make_row(
    kind: RowKind,
    texts: Sequence[str],
    *,
    bold: Collection[int] = (),
    italic: Collection[int] = (),
    numeric: Collection[int] = (),
    indents: Mapping[int, int] | None = None,
    segments: Mapping[int, Sequence[ChangeSegment]] | None = None,
) -> SheetRow:
    """칸 글 목록으로 한 줄 — 글은 여기서 한 번 clean_cell_text를 거친다. 모양 집합은 1부터 센 열 번호다.

    머리 모양은 글이 있는 머리 줄 칸에만(B의 두 칸짜리 Item·Value 머리가 뒤 열까지 칠하지 않게), 상태·plain 줄은 접지 않는다.
    indents는 열 번호(1부터) → 들여쓰기 단계다. segments는 열 번호 → 서식 있는 조각(빈 목록이면 서식 없음) — 그 칸의 글은 조각 글을 이은
    것으로 바꾼다(texts의 값은 쓰지 않는다).
    """
    cells = []
    for column, raw in enumerate(texts, start=1):
        pieces = [
            ChangeSegment(kind=piece.kind, text=clean_cell_text(piece.text)) for piece in (segments or {}).get(column, ())
        ]
        # 조각 칸(Change summary)은 change_summary가 이미 상한에서 자른다. 평문은 여기서 한계 앞까지 — 넘는 글이 xlsx 쓰기를 깨지 않게
        chunks = [""] if pieces else split_cell_text(clean_cell_text(raw))
        text = "".join(piece.text for piece in pieces) if pieces else chunks[0]
        cells.append(
            SheetCell(
                text=text, head=kind == "header" and bool(text), bold=column in bold, italic=column in italic,
                numeric=column in numeric and bool(text), indent=(indents or {}).get(column, 0) if text else 0,
                segments=pieces or None, over_limit=len(chunks) > 1,
            )
        )
    return SheetRow(kind=kind, wrap=kind not in _NO_WRAP_KINDS, cells=cells)


def make_sheet(
    name: str,
    widths: Sequence[int],
    rows: list[SheetRow],
    *,
    freeze: str | None = None,
    filter_columns: int = 0,
    fit_widths: Sequence[int] | None = None,
    bands: Sequence[SheetBand] = (),
    column_keys: Sequence[str] | None = None,
    divider_columns: Sequence[int] = (),
) -> Sheet:
    return Sheet(
        name=name, widths=list(widths), rows=rows, freeze=freeze, filter_columns=filter_columns, image_png=None,
        image_row=None, total_rows=len(rows), truncated=False,
        fit_widths=list(fit_widths) if fit_widths is not None else None, bands=list(bands),
        column_keys=list(column_keys) if column_keys is not None else None, divider_columns=list(divider_columns),
    )


def limit_preview(model: WorkbookModel, max_rows: int = MAX_PREVIEW_ROWS) -> WorkbookModel:
    """미리보기용 — 시트마다 앞 max_rows줄만 싣고 truncated를 켠다. total_rows는 파일의 줄 수 그대로다."""
    sheets = [
        sheet.model_copy(update={"rows": sheet.rows[:max_rows], "truncated": True}) if len(sheet.rows) > max_rows else sheet
        for sheet in model.sheets
    ]
    return model.model_copy(update={"sheets": sheets})


def limit_window(
    sheet: Sheet, head_rows: int, around_unit_id: int | None, max_rows: int = MAX_PREVIEW_ROWS, *, around_paragraph_id: int | None = None
) -> Sheet:
    """Assign 미리보기의 창 — 머리 줄 head_rows개는 늘 싣고, 자료 줄은 around_unit_id(또는 around_paragraph_id — Restructuring 행의
    meta.paragraph_id, 배정 화면 바닥 시트 D23)의 첫 줄을 가운데로 max_rows줄까지. 찾지 못하면 앞에서부터.

    Restructuring 미리보기와 문단 Excel 미리보기가 같은 계약(truncated · offset)을 쓴다 — 화면의 다시 받기 규칙이 하나다.
    """
    body = sheet.rows[head_rows:]
    room = max_rows - head_rows
    if len(body) <= room:
        return sheet

    def is_around(row: SheetRow) -> bool:
        if around_unit_id is not None and around_unit_id in (row.unit_id, *row.unit_ids):
            return True
        return around_paragraph_id is not None and row.meta is not None and row.meta.paragraph_id == around_paragraph_id

    centre = next((index for index, row in enumerate(body) if is_around(row)), 0)
    start = min(max(centre - room // 2, 0), len(body) - room)
    rows = [*sheet.rows[:head_rows], *body[start:start + room]]
    return sheet.model_copy(update={"rows": rows, "truncated": True, "offset": start})


# --- 미리보기 응답(Export 미리보기 · 배정 바닥 시트의 Result preview와 As-is 문단 탭이 같은 꼴) ---


class PreviewRowOut(BaseModel):
    cells: list[str]
    meta: RowMeta | None  # Restructuring 자료 행 · 문단 시트 행만 — 화면만 읽는다
    # 서식 있는 칸(Change summary) — 칸 자리(cells 0부터) → 조각. 그 칸의 cells 글은 조각 글을 이은 것과 같다. 화면은 같은 색으로 그린다.
    # 바뀐 행만 싣는다 — 빈 값이면 응답에서 키째 뺀다(같음 · 미배정 행이 수천 줄이어도 응답이 부풀지 않게, 화면 타입은 선택 칸)
    segments: dict[int, list[ChangeSegment]] = Field(default_factory=dict, exclude_if=lambda value: not value)
    # 칸 안 들여쓰기 단계(문단 시트의 Text 칸 — SheetCell.indent) — 0이 아닌 칸만, 없으면 키째 뺀다
    indents: dict[int, int] = Field(default_factory=dict, exclude_if=lambda value: not value)
    # Excel 칸 한계에서 잘린 칸(SheetCell.over_limit) — 칸 자리(cells 0부터), 없으면 키째 뺀다. 화면은 칸 바탕으로 알린다
    over_limit: list[int] = Field(default_factory=list, exclude_if=lambda value: not value)


class PreviewSheetOut(BaseModel):
    name: str
    headers: list[str]
    rows: list[PreviewRowOut]  # 머리 줄 없이 앞 MAX_PREVIEW_ROWS행(around_paragraph이면 그 문단 첫 행을 가운데로 한 창)
    total: int  # 파일의 자료 행 수
    widths: list[int]  # 열 비율(미리보기 폭)
    bands: list[SheetBand]  # 머리 위 띠(Restructuring의 As-is · To-be) — 화면만
    column_keys: list[str] | None
    divider_cols: list[int] = Field(default_factory=list, exclude_if=lambda value: not value)  # 왼쪽 세로선 칸(cells 자리 0부터)
    file_widths: list[int] = Field(default_factory=list, exclude_if=lambda value: not value)  # 파일의 칸 폭(Excel 글자 수) — widths가 화면 비율인 시트만. "Excel 모양" 창이 쓴다


def build_preview_sheet(sheet: Sheet, max_rows: int, around_paragraph_id: int | None) -> PreviewSheetOut:
    """시트 모델 → 미리보기 응답 — 머리 줄 하나 + 자료 max_rows행(around_paragraph_id면 그 문단의 첫 행을 가운데로 한 창)."""
    header, body = sheet.rows[0], sheet.rows[1:]
    if around_paragraph_id is not None:
        # 머리 줄 하나 + 자료 max_rows행 — 그 문단의 첫 행을 가운데로(없으면 앞에서부터, 문단이 meta에 없는 시트도 앞에서부터)
        body = limit_window(sheet, head_rows=1, around_unit_id=None, max_rows=max_rows + 1, around_paragraph_id=around_paragraph_id).rows[1:]
    return PreviewSheetOut(
        name=sheet.name, headers=[cell.text for cell in header.cells],
        rows=[
            PreviewRowOut(
                cells=[cell.text for cell in row.cells], meta=row.meta,
                segments={index: cell.segments for index, cell in enumerate(row.cells) if cell.segments},
                indents={index: cell.indent for index, cell in enumerate(row.cells) if cell.indent},
                over_limit=[index for index, cell in enumerate(row.cells) if cell.over_limit],
            )
            for row in body[:max_rows]
        ],
        total=len(sheet.rows) - 1, widths=list(sheet.fit_widths or sheet.widths), bands=sheet.bands, column_keys=sheet.column_keys,
        divider_cols=[column - 1 for column in sheet.divider_columns],
        file_widths=list(sheet.widths) if sheet.fit_widths is not None else [],
    )
