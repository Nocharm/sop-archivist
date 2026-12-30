"""매핑 서비스 — 묶음의 매핑 읽기(행 · As-is 문단 상태와 보낸 곳 카드 · 진행 수), 저장(set · add · clear · remove · edit · edit_row), 되돌리기,
묶음의 Justification 고유값 · 일괄 바꾸기, 문서를 지우거나 다시 읽을 때 그 매핑 지우기. 커밋은 라우터가 한다.

As-is 대상은 문서 · 문단 · 줄, To-be 대상은 문단 · Deleted다(한 문단 모델 §4.1). 물려받기와 문단 상태는 `mapping_rules`의
함수가 정하고(G15) 여기는 그 결과를 응답 꼴로 싣는다 — 화면은 이 값을 그릴 뿐 다시 풀지 않는다. 쓰기는 묶음 쓰기의 꼴을 따른다:
묶음 잠금 → revision 대조(409 revision_conflict) → 바꾸기 → revision + 1 → `bundle_events` 한 줄(`mappings.save` — 건드린 As-is
대상의 행 앞뒤 값, 원문 글은 없다). 그 한 줄이 되돌리기 한 번이다.
"""

from collections.abc import Collection, Iterable, Sequence
from collections.abc import Mapping as MappingOf
from dataclasses import dataclass
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import now
from app.routers.admin import KstDatetime
from app.sop.axis import count_undecided_asis
from app.sop.carry_rules import CarriedRow, DocumentLoss, find_broken_undo
from app.sop.change_summary import dump_segments, join_change_paragraphs
from app.sop.constants import (
    ASIS_SIDE,
    ASIS_SOURCE_KINDS,
    MAPPING_SOURCE_KINDS,
    MAPPING_TARGET_KINDS,
    MARK_ADDED,
    MARK_KINDS,
    PICK_CHANGE_SUMMARY,
    PICK_JUSTIFICATION,
    SOURCE_DOCUMENT,
    SOURCE_LINE,
    SOURCE_PARAGRAPH,
    SUMMARY_AI,
    SUMMARY_COMPARE,
    SUMMARY_EDITED,
    SUMMARY_MANUAL,
    SUMMARY_PICKLIST,
    TARGET_DELETED,
    TARGET_LINE,
    TARGET_PARAGRAPH,
    TOBE_SIDE,
)
from app.sop.errors import check_revision, raise_rule
from app.sop.events import record_event
from app.sop.examples import refresh_document_examples, refresh_examples
from app.sop.icon_dictionary import count_unnamed_icons
from app.sop.mapping_rules import (
    STATE_ASSIGNED,
    STATE_EMPTY,
    STATE_PARTIAL,
    STATE_SPLIT,
    STATE_UNASSIGNED,
    STATES_TO_DO,
    MappingRow,
    SourceKey,
    SourceRef,
    Target,
    TargetRemoval,
    find_target_removal,
    index_rows,
    read_paragraph_state,
    resolve_targets,
)
from app.sop.membership import lock_bundle
from app.sop.models import (
    Bundle,
    BundleEvent,
    BundleResetState,
    DocLine,
    DocParagraph,
    Document,
    Mapping,
    MappingRecheck,
)
from app.sop.paragraph_store import LinePlace, load_line_paragraphs, load_line_places
from app.sop.paragraphs import OBJECT_CONTENT_KINDS, is_content_line, is_object_kind
from app.sop.pick_lists import note_pick
from app.sop.rechecks import Recheck, RecheckOut, build_rechecks_out, load_rechecks, read_target_key
from app.sop.row_cards import CardContext, RowCardOut, make_card_context
from app.sop.row_groups import RowCard, build_row_cards, list_row_siblings
from app.sop.schemas import NO_NUL
from app.sop.sheet_model import ChangeSegment
from app.sop.step_levels import MAX_STEP_LEVEL
from app.sop.tobe_coverage import CoverageOut, ParagraphCoverage, list_paragraph_coverage, load_coverage
from app.sop.tobe_marks import (
    build_mark_segments,
    find_mark_paragraph,
    has_written_summary,
    is_asis_row,
    load_live_marks,
    load_mark_cards,
    load_marks,
)
from app.sop.unchanged import CompareInputs, RowCompareOut, UnchangedOut, UnchangedState, build_row_compare, compare_row, load_compare_inputs
from app.sop.unchanged_rules import STATE_CHANGED

READY_STATUS = "ready"
EVENT_SAVE = "mappings.save"
EVENT_UNDO = "mappings.undo"
EVENT_OBJECT_SEND = "objects.send"  # 표 · 그림 게이트 보내기(object_send.py) — 그 안의 저장은 게이트 되돌리기로만 되돌린다
# 문서 지우기 기록(documents.delete_document가 남긴다) — To-be 문서면 함께 지운 매핑의 As-is 대상을 `removed_sources`에 싣는다(D25)
EVENT_DOCUMENT_DELETE = "document.delete"
# 다시 읽기 기록(documents.reread_document) — To-be 문서면 지운 매핑의 As-is 대상을 문서 지우기와 같은 꼴(removed_sources)로 싣는다
EVENT_DOCUMENT_REREAD = "document.reread"
# 고친 파일로 바꾸기 · 이전 파일로 되돌리기 기록(document_replace) — 이을 새 문단이 없는 To-be로 보낸 매핑의 As-is 대상을 같은 꼴로 싣는다
EVENT_DOCUMENT_REPLACE = "document.replace"
EVENT_DOCUMENT_REVERT = "document.revert"
# 문단까지 처음으로 돌린 Bundle 초기화 · 그 되돌리기 기록(bundle_reset) — 매핑만 비운 초기화는 저장 기록뿐이다
EVENT_BUNDLE_RESET = "bundle.reset"
EVENT_BUNDLE_RESET_UNDO = "bundle.reset_undo"
# 줄 · 문단을 id를 지키며 다시 쓴 기록 — 추천 색인이 마지막 것을 보고 다시 짓는다(recommend._read_side_hash)
STRUCTURE_EVENTS = (EVENT_DOCUMENT_REREAD, EVENT_DOCUMENT_REPLACE, EVENT_DOCUMENT_REVERT, EVENT_BUNDLE_RESET, EVENT_BUNDLE_RESET_UNDO)
# 쪽 바꾸기 기록(side_question.answer_side_question, Move) — To-be 문서를 As-is로 옮기며 지운 매핑의 As-is 대상을 같은 꼴로 싣는다
EVENT_DOCUMENT_SIDE_ANSWER = "document.side_answer"
# 매핑 쓰기 · 문서 지우기 · 다시 읽기 기록의 payload["schema"] — 0016 앞의 기록(묶음 · 마디 id)은 이 값이 없어 되돌리기 · Target removed가
# 읽지 않는다. 0016이 문서 이하를 비우며 줄 · 문서 id를 처음부터 다시 쓰므로, 옛 기록의 ("line", 7)이 새 줄 7로 읽히지 않게 한다
MAPPING_EVENT_SCHEMA = 3
MAX_IN_PARAMS = 1000  # 한 IN 질의에 늘어놓는 id 수 — 지운 기록의 줄 id가 많아도 질의 매개변수 상한(sqlite · postgres) 아래로 나눠 묻는다
MAX_OPS = 10  # 한 저장의 op 수 — 화면은 누른 한 번에 op 하나를 보낸다(대상 수와 곱해도 질의 매개변수 상한 아래)
MAX_SOURCES = 2000  # op 하나의 As-is 대상 수 — 여러 개 고르기의 상한(최악 묶음의 문단 1,300개를 한 번에 고를 수 있게)
MAX_TARGETS = 20  # op 하나의 To-be 대상 수(1:다)
MAX_ALSO_CARDS = 200  # 한 행에 모인 To-be 가운데 함께 고칠 카드 수 — 한 As-is를 이보다 많은 곳에 보낸 묶음은 없다
MAX_PAIR_ROWS = 4_000  # pairs op 하나가 만드는 행(짝마다 출발 × 대상의 합) — 최악 묶음 1,300 문단을 1:2로 이어도 남는다. 넘으면 422 pair_rows_over
MAX_MARKS = 500  # mark op 하나의 To-be 문단 수 — 최악 묶음에서도 한 문서의 남은 것을 한 번에 싣거나 뺀다
MAX_EXTRA_CHARS = 1000
MAX_SUMMARY_CHARS = 32_000  # 넣는 Change summary의 글자 상한 — Excel 칸 하나의 한계(32,767) 아래. 긴 비교 글을 고쳐 다시 저장할 수 있게
MAX_UNDO_SCAN = 200  # 되돌릴 저장을 찾으려 훑는 내 저장 기록 수 — 이보다 오래된 것은 되돌리지 않는다

MappingId = Annotated[int, Field(ge=1, le=2_147_483_647)]
Revision = Annotated[int, Field(ge=1)]
ExtraText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=MAX_EXTRA_CHARS), NO_NUL]
SummaryText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=MAX_SUMMARY_CHARS), NO_NUL]
ReplacedText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_EXTRA_CHARS), NO_NUL]


# --- 요청 ---


class _StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")  # 모르는 칸은 422 — 오타가 조용히 무시되지 않게


class SourceIn(_StrictModel):
    kind: Literal["document", "paragraph", "line"]
    id: MappingId


class TargetIn(_StrictModel):
    """To-be 대상 — paragraph는 id(To-be 문단), line은 id(To-be 줄)가 있어야 하고, deleted는 없어야 한다(422 target_paragraph_required)."""

    kind: Literal["paragraph", "line", "deleted"]
    id: MappingId | None = None


Sources = Annotated[list[SourceIn], Field(min_length=1, max_length=MAX_SOURCES)]
Targets = Annotated[list[TargetIn], Field(min_length=1, max_length=MAX_TARGETS)]
Origin = Literal["human", "recommended", "ai"]


class SetOp(_StrictModel):
    """그 대상의 대상 목록을 이것으로 바꾼다 — 목록에 없는 행은 지우고, 이미 있던 대상의 행은 남긴다(사유 · 요약 보존)."""

    op: Literal["set"]
    sources: Sources
    targets: Targets
    justification_extra: ExtraText | None = None
    justification_base: ExtraText | None = None  # 이 묶음에서 쓴 글을 골랐으면(고친 것까지) 고르기 전의 글 — AI에서 온 글이었는지는 서버가 본다
    origin: Origin = "human"


class AddOp(_StrictModel):
    """대상을 더한다(1:다) — 이미 있는 대상은 그대로."""

    op: Literal["add"]
    sources: Sources
    targets: Targets
    justification_extra: ExtraText | None = None
    justification_base: ExtraText | None = None  # 이 묶음에서 쓴 글을 골랐으면(고친 것까지) 고르기 전의 글 — AI에서 온 글이었는지는 서버가 본다
    origin: Origin = "human"


class PairItem(_StrictModel):
    """짝 하나 — 출발 하나(2:1로 이으면 둘 이상)와 대상 하나(1:2로 이으면 둘 이상)."""

    sources: Annotated[list[SourceIn], Field(min_length=1, max_length=MAX_TARGETS)]
    targets: Targets


class PairOp(_StrictModel):
    """차례대로 짝지어 보내기(제품 명세 §2.3 "여럿:여럿 짝 보내기") — 짝마다 그 As-is의 대상을 바꾸거나(set)
    더한다(add). 사람이 창에서 정한 짝 그대로다(서버는 짝을 다시 정하지 않는다). 사유 · 출처는 모든 짝에 같다."""

    op: Literal["pairs"]
    mode: Literal["set", "add"]
    items: Annotated[list[PairItem], Field(min_length=1, max_length=MAX_SOURCES)]
    justification_extra: ExtraText | None = None
    justification_base: ExtraText | None = None  # SetOp와 같다
    origin: Origin = "human"


class ClearOp(_StrictModel):
    """그 대상 자신의 행을 지운다 — 그러면 위(문단 · 문서)에서 물려받는다."""

    op: Literal["clear"]
    sources: Sources


class RemoveOp(_StrictModel):
    """그 매핑 행들을 지운다 — 보낸 곳 카드의 ×(카드가 덮는 행 가운데 고른 것이 As-is 대상인 행)."""

    op: Literal["remove"]
    mapping_ids: Annotated[list[MappingId], Field(min_length=1, max_length=MAX_SOURCES)]


class EditOp(_StrictModel):
    """매핑 행 하나의 사유 · 뒤집은 값을 고친다 — 보낸 칸만. 화면의 카드는 edit_row를 쓴다(Excel 행 전체), 이 op는 사유 일괄 바꾸기의 것이다."""

    op: Literal["edit"]
    mapping_id: MappingId
    justification_extra: ExtraText | None = None
    unchanged_override: Literal["changed", "unchanged"] | None = None


class SummaryIn(_StrictModel):
    """넣을 Change summary — compare는 글을 보내지 않는다(서버가 비교 글 · 조각을 채운다). manual이 넣어 둔 글을 고친 것이면 서버가 edited로 적는다.
    빈 글이면 지운다."""

    source: Literal["compare", "ai", "picklist", "edited", "manual"]  # edited = AI 요약을 골라 고쳤다
    text: SummaryText = ""
    base: SummaryText | None = None  # 이 묶음에서 쓴 글을 골랐으면(고친 것까지) 고르기 전의 글 — 비교 · AI에서 온 글이었는지는 서버가 본다
    style: Literal["brief", "itemized", "standard"] | None = None
    lang: Literal["ko", "en"] | None = None

    @model_validator(mode="after")
    def check_shape(self) -> "SummaryIn":
        if self.source == SUMMARY_AI and (not self.text or self.style is None or self.lang is None):
            raise ValueError("ai change summary needs text, style and lang")
        if self.source == SUMMARY_EDITED and not self.text:
            raise ValueError("edited change summary needs text")
        if self.source == SUMMARY_COMPARE and self.text:
            raise ValueError("compare change summary is filled by the server")
        return self


class EditRowOp(_StrictModel):
    """Excel 행 하나(보낸 곳 카드)를 고친다 — mapping_id가 든 카드를 서버가 찾아 그 행을 덮는 매핑 행 전부(문서째 매핑은 뺌)에 같은 값을 쓴다.
    보낸 칸만. keep_change_summary는 ⚠의 [Keep as is] — 글은 그대로 두고 지금 글을 보고 둔 것으로 적는다.
    also_ids는 같은 행에 모인 다른 To-be의 카드 — 같은 값을 쓴다(한 행에 글은 하나, 사용자 결정 2026-12-30).
    only_blank는 빈 곳 채우기 — 두 글을 카드마다 · 칸마다 아직 비었을 때만 쓴다(화면이 본 뒤에 누가 쓴 글을 덮지 않게)."""

    op: Literal["edit_row"]
    mapping_id: MappingId
    also_ids: Annotated[list[MappingId], Field(max_length=MAX_ALSO_CARDS)] = []
    justification_extra: ExtraText | None = None
    justification_from: Literal["ai"] | None = None  # AI 사유 제안을 골랐다(고친 것까지) — Pick list 후보로 모으지 않는다
    justification_base: ExtraText | None = None  # SetOp와 같다
    unchanged_override: Literal["changed", "unchanged"] | None = None
    change_summary: SummaryIn | None = None
    keep_change_summary: bool = False
    only_blank: bool = False


class MarkOp(_StrictModel):
    """To-be 문단을 Excel에 싣거나(added) 뺀다(no_row) — 화면은 문단만 보내고, 문단째인지 어느 새 줄인지는 서버가 정한다(새로 더함 설계 §8).
    되돌려 남은 것으로 보내는 것은 remove다."""

    op: Literal["mark"]
    mark: Literal["added", "no_row"]
    paragraph_ids: Annotated[list[MappingId], Field(min_length=1, max_length=MAX_MARKS)]


class StepLevelOp(_StrictModel):
    """결과 표 · Excel의 To-be Step No.를 그 단계로 줄여 쓴다(사용자 결정 2026-12-30) — 카드마다 덮는 행 전부에. 단계가 여럿이면 op를 단계마다 하나씩.
    보낸 곳과 글은 그대로다."""

    op: Literal["step_level"]
    mapping_ids: Annotated[list[MappingId], Field(min_length=1, max_length=MAX_SOURCES)]
    level: Annotated[int, Field(ge=0, le=MAX_STEP_LEVEL)]


class RestoreOp(_StrictModel):
    """다시 확인(Recheck)할 As-is를 이전에 보낸 그대로 되살린다 — 보낸 곳 · 사유 · Change summary(사용자 결정 2026-12-29). 무엇을 되살릴지는
    서버가 든 것(rechecks.py)이라 화면은 id만 보낸다."""

    op: Literal["restore"]
    recheck_ids: Annotated[list[MappingId], Field(min_length=1, max_length=MAX_SOURCES)]


class JustificationReplaceIn(_StrictModel):
    """Justification 일괄 바꾸기 — 그 묶음에서 사유가 from과 같은(앞뒤 공백만 무시) 행 전부를 to로. to가 빈 글이면 지운다."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    revision: Revision
    from_text: ReplacedText = Field(alias="from")
    to: ExtraText


class StepLevelsIn(_StrictModel):
    """묶음의 To-be Step No. 전부를 규칙 하나로 — 표에 다 실리지 않는 긴 묶음의 머리 단추가 부른다."""

    revision: Revision
    rule: Literal["full", "number", "up", "top"]  # step_levels.STEP_RULES


class FillUnchangedIn(_StrictModel):
    """바뀌지 않은 행 채우기 — 글이 같은 행의 빈 칸마다 넣을 글. 빈 글인 칸은 채우지 않는다."""

    revision: Revision
    change_summary: SummaryText = ""
    justification: ExtraText = ""

    @model_validator(mode="after")
    def check_some_text(self) -> "FillUnchangedIn":
        if not self.change_summary and not self.justification:
            raise ValueError("a text to fill is required")
        return self


MappingOp = Annotated[SetOp | AddOp | PairOp | ClearOp | RemoveOp | EditOp | EditRowOp | MarkOp | StepLevelOp | RestoreOp, Field(discriminator="op")]


class MappingSaveIn(_StrictModel):
    revision: Revision
    ops: Annotated[list[MappingOp], Field(min_length=1, max_length=MAX_OPS)]

    @model_validator(mode="after")
    def check_mark_alone(self) -> "MappingSaveIn":
        # 무엇을 표시할지(문단째 · 새 줄)는 저장 앞의 상태로 정한다 — 같은 저장의 다른 op가 그 상태를 바꾸면 어긋난 표시가 선다
        if len(self.ops) > 1 and any(isinstance(op, MarkOp) for op in self.ops):
            raise ValueError("a mark op comes alone")
        return self


class MappingUndoIn(_StrictModel):
    revision: Revision
    # 되돌리려는 저장(MappingWriteOut.event_id) — 그 뒤에 내 저장이 더 있거나 이미 되돌렸으면 다른 것을 되돌리지 않고 거절한다. 없으면 마지막 저장
    event_id: int | None = None


# --- 응답 ---


class TargetOut(BaseModel):
    kind: str  # paragraph | line | deleted
    paragraph_id: int | None  # To-be 문단(줄 대상이면 그 줄의 지금 문단) — Deleted면 null
    via: str  # 어느 대상의 행에서 왔나 — line | paragraph | document
    mapping_id: int
    line_id: int | None = None  # 줄 대상의 To-be 줄 — 그 밖에는 null


class MappingRowOut(BaseModel):
    id: int
    source_kind: str  # document | paragraph | line
    source_id: int
    target_kind: str  # paragraph | line | deleted
    target_paragraph_id: int | None
    target_line_id: int | None = None  # 줄 대상의 To-be 줄(0019)
    position: int
    justification_extra: str  # 사람 Justification 전체(사용자 결정 2026-12-06 — 문단 사유는 Excel Info에만)
    unchanged_override: str | None
    origin: str
    updated_by: str
    updated_at: KstDatetime
    # 바뀌지 않음(N10-R4) — 읽을 때 계산한다. Deleted 행은 null
    unchanged: UnchangedOut | None = None


class TargetRemovedOut(BaseModel):
    """보낸 곳의 To-be 문서가 지워지거나 다시 읽혀 할 일로 돌아온 까닭(D25) — 어느 문서를 언제 누가. 판정은 mapping_rules.find_target_removal."""

    document_name: str  # 지울 때의 문서 번호(없으면 제목 · 파일 이름) — 문서 행은 이미 없을 수 있다
    at: KstDatetime
    actor: str  # 지운 사람의 로그인 ID


class ParagraphStateOut(BaseModel):
    """As-is 문단 하나의 풀이 — 화면은 이 값을 그린다(다시 풀지 않는다).

    targets는 문단 머리의 대상(문단 자신의 행, 없으면 문서의 행). line_targets는 그 문단 안에 줄 자신의 행이 있을 때만 싣는 보이는
    내용 줄마다의 풀이다 — 없으면 모든 내용 줄이 targets와 같다. hidden은 줄이 모두 숨은 문단(진행 수에서 빠진다). target_removed는
    보낸 곳의 To-be 문서가 지워지거나 다시 읽혀 할 일로 돌아온 문단에만 있다(새로 보내면 사라진다).
    """

    id: int
    document_id: int
    state: str  # unassigned | assigned | split | partial | empty
    hidden: bool
    targets: list[TargetOut]
    line_targets: dict[int, list[TargetOut]] | None = None
    target_removed: TargetRemovedOut | None = None
    # 고친 파일로 바꾸며 글이 바뀌어 할 일로 돌아온 문단 — 이전에 보낸 곳과 바뀐 낱말. 새로 보내거나 되살리면 사라진다
    recheck: RecheckOut | None = None
    # 보낸 곳 카드 — Excel 행마다 하나(글이 사는 매핑 행을 나눠 가진 행은 한 카드). Change summary · Justification은 여기서 읽는다
    cards: list[RowCardOut] = Field(default_factory=list)


class DocumentTargetsOut(BaseModel):
    id: int
    targets: list[TargetOut]  # 문서째 보낸 대상(문서 자신의 행)


class ProgressOut(BaseModel):
    """진행 수 — 보이는 내용 줄이 있는 문단만 센다(empty와 숨은 문단은 빠진다, Review Focus 2)."""

    paragraphs: int
    assigned: int
    split: int
    partial: int
    unassigned: int


class MappingsOut(BaseModel):
    revision: int
    rows: list[MappingRowOut]
    documents: list[DocumentTargetsOut]
    paragraphs: list[ParagraphStateOut]
    progress: ProgressOut
    # 공장을 정하지 않은 As-is 문서 수(N7-R4) — 배정 화면 위쪽 알림. 막지 않는다
    axis_undecided_asis: int = 0
    # 이름 없는 아이콘 종류 수(N6-R5) — 배정 화면 위쪽 알림(판은 열 때 따로 읽는다). 막지 않는다
    unnamed_icons: int = 0
    coverage: CoverageOut  # To-be 문서마다 받은 문단 수와 표시한 문단(새로 더함 설계 §5) — 판정은 tobe_coverage


class MappingWriteOut(BaseModel):
    """저장 · 되돌리기의 응답 — 바뀐 행과, 그 쓰기가 닿은 문서 · 문단의 새 풀이."""

    revision: int
    # 바뀐 것이 없으면 false — 그때는 revision도 그대로이고 기록(되돌리기 한 번)도 남지 않는다
    changed: bool
    rows_changed: list[MappingRowOut]
    rows_deleted: list[int]
    documents: list[DocumentTargetsOut]
    paragraphs: list[ParagraphStateOut]
    # 그 쓰기가 닿은 문서 · 문단의 행마다 다시 계산한 바뀌지 않음(바뀐 행이 아니어도 견줄 줄이 달라졌을 수 있다) — 열쇠는 매핑 id
    unchanged: dict[int, UnchangedOut | None] = Field(default_factory=dict)
    coverage: CoverageOut
    event_id: int | None = None  # 이 저장의 기록 id — 되돌리기가 이 저장만 되돌리게 싣는다(MappingUndoIn). 바뀐 것이 없거나 되돌리기면 null
    marks_removed: int = 0  # As-is를 받아 "새로 더함"이 지워진 To-be 문단 수(뺀 것은 세지 않는다) — 화면이 알린다


class JustificationItemOut(BaseModel):
    """묶음에서 쓴 Justification 고유값 하나 — 같은 글은 앞뒤 공백만 무시하고 글자 그대로 견준다."""

    text: str
    rows: int  # 그 글을 가진 매핑 행 수
    # 그 행들이 덮는 문단 수(문단 행은 그 문단, 줄 행은 그 줄의 문단, 문서 행은 그 문서의 문단 전부, 실은 To-be 행은 그 To-be 문단)
    paragraphs: int


class JustificationListOut(BaseModel):
    items: list[JustificationItemOut]  # 글 차례(대소문자를 접은 차례, 같으면 글자 차례) — 정렬 · 거름은 화면이 한다
    revision: int


# --- 읽기: 행 · 풀이 · 진행 ---


def _build_row_out(row: Mapping, states: dict[int, UnchangedState | None] | None = None) -> MappingRowOut:
    state = (states or {}).get(row.id)
    return MappingRowOut(
        id=row.id, source_kind=row.source_kind, source_id=row.source_id, target_kind=row.target_kind,
        target_paragraph_id=row.target_paragraph_id, target_line_id=row.target_line_id, position=row.position,
        justification_extra=row.justification_extra, unchanged_override=row.unchanged_override, origin=row.origin,
        updated_by=row.updated_by, updated_at=row.updated_at,
        unchanged=state.to_out(row.unchanged_override, row.justification_extra) if state is not None else None,
    )


def _build_targets_out(targets: Iterable[Target]) -> list[TargetOut]:
    return [
        TargetOut(kind=t.kind, paragraph_id=t.paragraph_id, via=t.via, mapping_id=t.mapping_id, line_id=t.line_id) for t in targets
    ]


async def _load_rows(session: AsyncSession, bundle_ids: Collection[int]) -> list[Mapping]:
    """묶음들의 As-is 매핑 행 — To-be 문단에 건 표시(added · no_row)는 tobe_marks.load_marks로만 읽는다."""
    return list(await session.scalars(
        select(Mapping).where(Mapping.bundle_id.in_(bundle_ids), is_asis_row()).order_by(Mapping.id)
        .execution_options(populate_existing=True)
    ))


async def load_target_line_places(session: AsyncSession, rows: Iterable[MappingRow]) -> dict[int, LinePlace]:
    """줄 대상 행의 To-be 줄 → 그 줄의 지금 자리 — 행에는 문단이 없어 줄이 옮겨 가도 따라간다."""
    return await load_line_places(session, (row.target_line_id for row in rows if row.target_line_id is not None))


async def load_target_line_paragraphs(session: AsyncSession, rows: Iterable[MappingRow]) -> dict[int, int]:
    """줄 대상 행의 To-be 줄 → 그 줄의 지금 문단(resolve_targets의 line_paragraph)."""
    return {line_id: place.paragraph_id for line_id, place in (await load_target_line_places(session, rows)).items()}


@dataclass(frozen=True)
class _ParagraphView:
    id: int
    document_id: int
    bundle_id: int
    state: str
    hidden: bool
    targets: list[Target]
    line_targets: dict[int, list[Target]] | None
    content: list[int]  # 보이는 내용 줄(문서 차례) — 카드가 덮는 줄

    def list_resolved(self) -> list[tuple[int, list[Target]]]:
        """내용 줄마다의 풀이 — 줄 자신의 행이 없으면 모두 머리와 같다."""
        return list(self.line_targets.items()) if self.line_targets is not None else [(line_id, self.targets) for line_id in self.content]


async def _load_paragraph_views(
    session: AsyncSession, bundle_ids: Collection[int], rows: Sequence[Mapping], *,
    paragraph_ids: Collection[int] | None = None,
) -> list[_ParagraphView]:
    """묶음들의 As-is 문단마다 상태와 대상을 푼다(문서 · 문단 차례). paragraph_ids를 주면 그 문단만.

    내용 줄은 보이는 글 있는 제목 · 문장 · 칸 줄(paragraphs.is_content_line — 언어 · 잡음은 줄 숨김 하나로 이미 걸렀다). 줄 자신의
    행이 없는 문단은 머리 한 번으로 상태가 정해진다(내용 줄이 모두 머리와 같게 풀린다). 숨은 문단(줄이 모두 숨음)도 풀어 싣되 진행
    수에서는 뺀다.
    """
    if paragraph_ids is not None and not paragraph_ids:
        return []
    by_source = index_rows(rows)
    line_paragraph = await load_target_line_paragraphs(session, rows)
    query = (
        select(DocParagraph.id, DocParagraph.document_id, Document.bundle_id)
        .join(Document, Document.id == DocParagraph.document_id)
        .where(Document.bundle_id.in_(list(bundle_ids)), Document.side == ASIS_SIDE, Document.status == READY_STATUS)
        .order_by(Document.bundle_id, DocParagraph.document_id, DocParagraph.order_index, DocParagraph.id)
    )
    if paragraph_ids is not None:
        query = query.where(DocParagraph.id.in_(list(paragraph_ids)))
    paragraphs = (await session.execute(query)).all()
    if not paragraphs:
        return []
    document_ids = sorted({paragraph.document_id for paragraph in paragraphs})
    shown = set(await session.scalars(
        select(DocLine.paragraph_id).where(DocLine.document_id.in_(document_ids), DocLine.hidden.is_(False)).distinct()
    ))
    content_of: dict[int, list[int]] = {}
    # 숨김 · 종류는 질의로 먼저 거르고(줄이 수천 개여도 보이는 내용 후보만 읽는다 — 종류는 오브젝트까지 넓게), 판정은 is_content_line 하나가 한다
    for line in await session.execute(
        select(DocLine.id, DocLine.paragraph_id, DocLine.kind, DocLine.text, DocLine.hidden, DocParagraph.label_kind)
        .join(DocParagraph, DocParagraph.id == DocLine.paragraph_id)
        .where(DocLine.document_id.in_(document_ids), DocLine.hidden.is_(False), DocLine.kind.in_(OBJECT_CONTENT_KINDS))
        .order_by(DocLine.document_id, DocLine.order_index, DocLine.id)
    ):
        if is_content_line(line, object_paragraph=is_object_kind(line.label_kind)):
            content_of.setdefault(line.paragraph_id, []).append(line.id)
    views = []
    for paragraph in paragraphs:
        head = resolve_targets(
            SourceRef(line_id=None, paragraph_id=paragraph.id, document_id=paragraph.document_id), by_source, line_paragraph
        )
        content = content_of.get(paragraph.id, [])
        line_targets: dict[int, list[Target]] | None = None
        if any(by_source.get((SOURCE_LINE, line_id)) for line_id in content):
            line_targets = {
                line_id: resolve_targets(
                    SourceRef(line_id=line_id, paragraph_id=paragraph.id, document_id=paragraph.document_id), by_source, line_paragraph
                )
                for line_id in content
            }
            state = read_paragraph_state(list(line_targets.values()))
        else:
            # 줄 자신의 행이 없으면 내용 줄 n개가 모두 머리와 같게 풀린다 — 같은 목록 n개의 상태는 하나의 상태와 같다
            state = read_paragraph_state([head] if content else [])
        views.append(_ParagraphView(
            id=paragraph.id, document_id=paragraph.document_id, bundle_id=paragraph.bundle_id, state=state,
            hidden=paragraph.id not in shown, targets=head, line_targets=line_targets, content=content,
        ))
    return views


def _build_paragraph_out(
    view: _ParagraphView, cards: CardContext, removal: TargetRemoval | None = None, recheck: RecheckOut | None = None
) -> ParagraphStateOut:
    return ParagraphStateOut(
        id=view.id, document_id=view.document_id, state=view.state, hidden=view.hidden, targets=_build_targets_out(view.targets),
        line_targets=(
            None if view.line_targets is None
            else {line_id: _build_targets_out(targets) for line_id, targets in view.line_targets.items()}
        ),
        target_removed=(
            None if removal is None or recheck is not None  # 되살릴 곳이 있으면 그것이 까닭이다
            else TargetRemovedOut(document_name=removal.document_name, at=removal.at, actor=removal.actor)
        ),
        recheck=recheck,
        cards=cards.build_outs(cards.build_cards(view.list_resolved(), view.targets)),
    )


async def load_card_context(session: AsyncSession, bundle: Bundle, rows: Sequence[Mapping], judged: Sequence[Mapping]) -> CardContext:
    """카드를 지을 재료 — rows는 묶음의 매핑 행 전부, judged는 지을 카드가 덮는 행."""
    inputs = await load_compare_inputs(session, bundle.id, rows, judged)
    return make_card_context(rows, await load_target_line_places(session, rows), inputs, judged)


async def load_row_cards(session: AsyncSession, bundle: Bundle) -> tuple[list[Mapping], list[RowCard], CompareInputs]:
    """묶음의 (As-is 매핑 행, 카드 전부, 견줄 재료) — 바뀌지 않음은 판정하지 않는다(tobe_coverage.list_remaining이 카드마다 맺어 새 줄을 찾는다)."""
    rows = await _load_rows(session, [bundle.id])
    views = await _load_paragraph_views(session, [bundle.id], rows)
    inputs = await load_compare_inputs(session, bundle.id, rows, rows)
    places = await load_target_line_places(session, rows)
    source_kinds = {row.id: row.source_kind for row in rows}
    cards = [card for view in views for card in build_row_cards(view.list_resolved(), places, source_kinds, head=view.targets)]
    return rows, cards, inputs


def _is_current_schema(payload: dict[str, Any]) -> bool:
    return payload.get("schema") == MAPPING_EVENT_SCHEMA


async def _load_target_removals(session: AsyncSession, bundle_id: int) -> list[TargetRemoval]:
    """그 묶음에서 To-be 문서를 지우거나 다시 읽거나 As-is로 옮기며 매핑을 함께 지운 기록(오래된 것부터) — 묶음의 기록만 읽는다(bundle_id 색인).
    0016 앞의 기록(schema 없음)은 옛 id라 읽지 않는다."""
    events = await session.execute(
        select(BundleEvent.id, BundleEvent.at, BundleEvent.actor, BundleEvent.payload)
        .where(BundleEvent.bundle_id == bundle_id, BundleEvent.kind.in_(
            (EVENT_DOCUMENT_DELETE, EVENT_DOCUMENT_REREAD, EVENT_DOCUMENT_SIDE_ANSWER, EVENT_DOCUMENT_REPLACE)
        ))
        .order_by(BundleEvent.id)
    )
    return [
        TargetRemoval(
            event_id=event_id, keys=frozenset((kind, source_id) for kind, source_id in payload["removed_sources"]),
            document_name=payload.get("document_name", ""), at=at, actor=actor,
        )
        for event_id, at, actor, payload in events
        if payload.get("removed_sources") and _is_current_schema(payload)
    ]


async def _load_last_writes(
    session: AsyncSession, bundle_id: int, *, after_event_id: int, skip_undone: bool = False
) -> dict[SourceKey, int]:
    """그 기록 뒤의 매핑 쓰기(저장 · 되돌리기)가 대상마다 남긴 마지막 기록 id. 저장 기록을 통째로 읽어 쌓일수록 느리다 — 부르는 쪽이 필요할 때만
    부른다. skip_undone은 사람이 되돌린 저장과 그 되돌리기를 없던 것으로 본다 — 되살린 뒤 Ctrl+Z를 누르면 Recheck가 돌아온다."""
    writes = await session.execute(
        select(BundleEvent.id, BundleEvent.payload)
        .where(BundleEvent.bundle_id == bundle_id, BundleEvent.kind.in_((EVENT_SAVE, EVENT_UNDO)), BundleEvent.id > after_event_id)
        .order_by(BundleEvent.id)
    )
    # closed_by는 되돌린 것이 아니라 되돌릴 수 없게 닫은 저장이다(close_broken_undo) — 일어난 일로 센다
    return {
        (kind, source_id): event_id for event_id, payload in writes
        if not (skip_undone and ("event_id" in payload or (payload.get("undone") and not payload.get("closed_by"))))
        for kind, source_id in payload.get("sources", ())
    }


async def _find_target_removals(
    session: AsyncSession, bundle_id: int, views: Sequence[_ParagraphView], rows: Sequence[Mapping]
) -> dict[int, TargetRemoval]:
    """문단마다 Target removed 까닭(D25) — 판정은 find_target_removal 하나. 문단에 닿는 대상은 그 문단 · 그 문서 · 지운 기록에 있는 그 안 줄."""
    if not any(view.state in STATES_TO_DO for view in views):
        return {}  # 까닭은 할 일인 문단에만 있다 — 보통의 저장은 여기서 끝나 기록을 읽지 않는다
    by_source = index_rows(rows)
    # 행을 잃은 채인 대상이 있는 지우기만 — 다시 보낸 뒤에는 저장 기록을 읽을 까닭이 없다
    removals = [
        removal for removal in await _load_target_removals(session, bundle_id) if any(not by_source.get(key) for key in removal.keys)
    ]
    if not removals:
        return {}
    touched = await _load_last_writes(session, bundle_id, after_event_id=removals[0].event_id)
    line_ids = sorted({
        source_id for removal in removals for kind, source_id in removal.keys
        if kind == SOURCE_LINE and not by_source.get((kind, source_id)) and touched.get((kind, source_id), 0) < removal.event_id
    })
    lines_of: dict[int, list[int]] = {}
    for start in range(0, len(line_ids), MAX_IN_PARAMS):
        found = await session.execute(
            select(DocLine.id, DocLine.paragraph_id).where(DocLine.id.in_(line_ids[start:start + MAX_IN_PARAMS]))
        )
        for line_id, paragraph_id in found:
            lines_of.setdefault(paragraph_id, []).append(line_id)
    marks: dict[int, TargetRemoval] = {}
    for view in views:
        keys = [
            (SOURCE_PARAGRAPH, view.id), (SOURCE_DOCUMENT, view.document_id),
            *((SOURCE_LINE, line_id) for line_id in lines_of.get(view.id, ())),
        ]
        removal = find_target_removal(keys, view.state, removals, touched, by_source)
        if removal is not None:
            marks[view.id] = removal
    return marks


async def _find_rechecks(
    session: AsyncSession, bundle_id: int, views: Sequence[_ParagraphView], rows: Sequence[Mapping]
) -> dict[int, list[Recheck]]:
    """문단마다 살아 있는 다시 확인 — 문단에 닿는 대상(문단 · 그 문서 · 그 안 줄)마다 가장 나중 것. 판정은 Target removed와 같은
    find_target_removal이다."""
    if not any(view.state in STATES_TO_DO for view in views):
        return {}
    by_source = index_rows(rows)
    latest = {item.key: item for item in await load_rechecks(session, bundle_id) if not by_source.get(item.key)}
    if not latest:
        return {}
    touched = await _load_last_writes(
        session, bundle_id, after_event_id=min(item.event_id for item in latest.values()), skip_undone=True
    )
    line_paragraph = await _map_line_paragraphs(session, sorted(source_id for kind, source_id in latest if kind == SOURCE_LINE))
    keys_of: dict[int, list[SourceKey]] = {}
    for line_id, paragraph_id in line_paragraph.items():
        keys_of.setdefault(paragraph_id, []).append((SOURCE_LINE, line_id))
    found: dict[int, list[Recheck]] = {}
    for view in views:
        for key in [(SOURCE_DOCUMENT, view.document_id), (SOURCE_PARAGRAPH, view.id), *keys_of.get(view.id, ())]:
            item = latest.get(key)
            if item is None:
                continue
            removal = TargetRemoval(event_id=item.event_id, keys=frozenset({key}), document_name="", at=item.at, actor=item.actor)
            if find_target_removal([key], view.state, [removal], touched, by_source) is not None:
                found.setdefault(view.id, []).append(item)
    return found


async def _load_rechecks_out(
    session: AsyncSession, bundle_id: int, views: Sequence[_ParagraphView], rows: Sequence[Mapping]
) -> dict[int, RecheckOut]:
    found = await _find_rechecks(session, bundle_id, views, rows)
    line_ids = {row["target_line_id"] for items in found.values() for item in items for row in item.rows if row.get("target_line_id") is not None}
    return await build_rechecks_out(session, found, await load_line_paragraphs(session, line_ids))


async def _load_live_rechecks(session: AsyncSession, bundle_id: int) -> dict[int, list[Recheck]]:
    if await session.scalar(select(MappingRecheck.id).where(MappingRecheck.bundle_id == bundle_id).limit(1)) is None:
        return {}  # 파일을 바꾼 적 없는 묶음은 문단을 읽지 않는다
    rows = await _load_rows(session, [bundle_id])
    return await _find_rechecks(session, bundle_id, await _load_paragraph_views(session, [bundle_id], rows), rows)


async def list_live_recheck_ids(session: AsyncSession, bundle_id: int) -> set[int]:
    """아직 살아 있는 다시 확인 — 되살리기의 검사와, 파일을 다시 바꿀 때 새 구조로 옮길 것(document_replace)."""
    return {item.id for items in (await _load_live_rechecks(session, bundle_id)).values() for item in items}


async def count_recheck_paragraphs(session: AsyncSession, bundle_id: int) -> int:
    """다시 확인할 As-is 문단 수 — Bundle 초기화의 확인 창."""
    return len(await _load_live_rechecks(session, bundle_id))


async def count_document_rechecks(session: AsyncSession, bundle_id: int) -> dict[int, int]:
    """파일을 바꾼 문서마다 다시 확인할 As-is 문단 수 — 문서 줄의 알약."""
    counts: dict[int, int] = {}
    for items in (await _load_live_rechecks(session, bundle_id)).values():
        for document_id in {item.document_id for item in items}:
            counts[document_id] = counts.get(document_id, 0) + 1
    return counts


def _count_progress(views: Iterable[_ParagraphView]) -> ProgressOut:
    counts = {STATE_ASSIGNED: 0, STATE_SPLIT: 0, STATE_PARTIAL: 0, STATE_UNASSIGNED: 0}
    for view in views:
        if view.state != STATE_EMPTY and not view.hidden:
            counts[view.state] += 1
    return ProgressOut(
        paragraphs=sum(counts.values()), assigned=counts[STATE_ASSIGNED], split=counts[STATE_SPLIT],
        partial=counts[STATE_PARTIAL], unassigned=counts[STATE_UNASSIGNED],
    )


async def count_progress(session: AsyncSession, bundle_ids: Collection[int]) -> dict[int, ProgressOut]:
    """묶음마다 진행 수 — 목록과 개요가 쓴다. As-is 문단이 없는 묶음은 0이다."""
    if not bundle_ids:
        return {}
    wanted = list(bundle_ids)
    views = await _load_paragraph_views(session, wanted, await _load_rows(session, wanted))
    by_bundle: dict[int, list[_ParagraphView]] = {bundle_id: [] for bundle_id in wanted}
    for view in views:
        by_bundle[view.bundle_id].append(view)
    return {bundle_id: _count_progress(found) for bundle_id, found in by_bundle.items()}


async def _load_document_targets(
    session: AsyncSession, bundle_id: int, rows: Sequence[Mapping], *, document_ids: Collection[int] | None = None
) -> list[DocumentTargetsOut]:
    """As-is 문서마다 문서째 보낸 대상 — 문서 머리를 같은 판정(resolve_targets)으로 푼다."""
    if document_ids is not None and not document_ids:
        return []
    query = (
        select(Document.id)
        .where(Document.bundle_id == bundle_id, Document.side == ASIS_SIDE, Document.status == READY_STATUS)
        .order_by(Document.id)
    )
    if document_ids is not None:
        query = query.where(Document.id.in_(list(document_ids)))
    by_source = index_rows(rows)
    line_paragraph = await load_target_line_paragraphs(session, rows)
    return [
        DocumentTargetsOut(
            id=document_id,
            targets=_build_targets_out(
                resolve_targets(SourceRef(line_id=None, paragraph_id=None, document_id=document_id), by_source, line_paragraph)
            ),
        )
        for document_id in await session.scalars(query)
    ]


async def load_bundle_mappings(session: AsyncSession, bundle: Bundle) -> MappingsOut:
    """묶음의 매핑 전부(N9-R6) — 행, 문서 · 문단마다의 풀이, 진행 수."""
    rows = await _load_rows(session, [bundle.id])
    views = await _load_paragraph_views(session, [bundle.id], rows)
    cards = await load_card_context(session, bundle, rows, rows)
    removals = await _find_target_removals(session, bundle.id, views, rows)
    rechecks = await _load_rechecks_out(session, bundle.id, views, rows)
    return MappingsOut(
        revision=bundle.revision, rows=[_build_row_out(row, cards.states) for row in rows],
        documents=await _load_document_targets(session, bundle.id, rows),
        paragraphs=[_build_paragraph_out(view, cards, removals.get(view.id), rechecks.get(view.id)) for view in views], progress=_count_progress(views),
        axis_undecided_asis=await count_undecided_asis(session, bundle.id),
        unnamed_icons=await count_unnamed_icons(session, bundle), coverage=await load_coverage(session, bundle.id, rows),
    )


@dataclass(frozen=True)
class FoundCard:
    """매핑 행 하나로 찾은 카드와 그 재료."""

    card: RowCard
    context: CardContext
    paragraph_id: int  # 그 카드의 As-is 문단(실은 카드면 To-be 문단)
    siblings: tuple[RowCard, ...] = ()  # 한 행에 모이는 카드 전부(자신도) — 실은 카드는 비었다
    is_mark: bool = False  # 실은 To-be 카드 — 견줄 As-is가 없다


async def load_cards(session: AsyncSession, bundle: Bundle, mapping_ids: Collection[int]) -> dict[int, FoundCard]:
    """매핑 행마다 그 행이 든 카드 — 이 묶음의 행이 아니면 404 mapping_not_found, 문서째 매핑이거나 덮는 줄이 없는 행(줄마다 따로 보낸 문단의 문단
    행) · 뺀 표시면 422 row_not_editable. 비교 보기 · edit_row · AI 제안이 함께 쓴다."""
    rows = await _load_rows(session, [bundle.id])
    by_id = {row.id: row for row in rows}
    found: dict[int, FoundCard] = {}
    if not set(mapping_ids) <= set(by_id):
        mark_cards, mark_context = await load_mark_cards(session, bundle)
        for card in mark_cards:
            found.update({
                mapping_id: FoundCard(card=card, context=mark_context, paragraph_id=card.target.paragraph_id or 0, is_mark=True)
                for mapping_id in card.writable_ids
            })
        by_id.update(mark_context.rows_by_id)
    missing = sorted(set(mapping_ids) - set(by_id))
    if missing:
        raise_rule(404, "mapping_not_found", mapping_ids=missing[:10])
    wanted = [by_id[mapping_id] for mapping_id in dict.fromkeys(mapping_ids)]
    document_rows = [row.id for row in wanted if row.source_kind == SOURCE_DOCUMENT]
    if document_rows:
        raise_rule(422, "row_not_editable", mapping_ids=document_rows[:10])
    found.update(await _find_asis_cards(session, bundle, rows, wanted))
    lost = [row.id for row in wanted if row.id not in found]
    if lost:
        raise_rule(422, "row_not_editable", mapping_ids=lost[:10])
    return {row.id: found[row.id] for row in wanted}


async def _find_asis_cards(session: AsyncSession, bundle: Bundle, rows: Sequence[Mapping], wanted: Sequence[Mapping]) -> dict[int, FoundCard]:
    """wanted의 문단에 있는 카드를 글을 쓸 행마다 — 덮는 줄이 없는 행은 빠진다. rows는 묶음의 As-is 매핑 행 전부."""
    found: dict[int, FoundCard] = {}
    paragraph_ids = (await _find_affected(session, [(row.source_kind, row.source_id) for row in wanted]))[1]
    views = await _load_paragraph_views(session, [bundle.id], rows, paragraph_ids=paragraph_ids)
    judged = await _list_rows_in_scope(session, rows, set(), paragraph_ids)
    context = await load_card_context(session, bundle, rows, judged)
    for view in views:
        cards = context.build_cards(view.list_resolved(), view.targets)
        for card in cards:
            item = FoundCard(card=card, context=context, paragraph_id=view.id, siblings=tuple(list_row_siblings(card, cards)))
            found.update(dict.fromkeys(card.writable_ids, item))
    return found


async def load_mapping_compare(session: AsyncSession, bundle: Bundle, mapping_id: int) -> RowCompareOut:
    """매핑 행이 든 카드와 한 행에 모이는 카드 전부의 비교 보기(N10-R5, 사용자 결정 2026-12-30). 실은 To-be 카드는 견줄 As-is가 없어 422 row_not_editable."""
    found = (await load_cards(session, bundle, [mapping_id]))[mapping_id]
    if found.is_mark:
        raise_rule(422, "row_not_editable", mapping_ids=[mapping_id])
    context = found.context
    states = {card.id: (context.read_state(card), context.read_override(card)) for card in found.siblings}
    return build_row_compare(context.inputs, found.siblings, states, output_lang=bundle.output_lang)


# --- 쓰기: 저장 ---


# Change summary 칸과 빈 값(0020) — 스냅숏 · 견주기 · 되살리기 · 줄 나누기의 복사가 함께 읽는다. 0020 앞의 저장 기록에는 이 칸이 없어 빈 값으로 읽는다
_SUMMARY_DEFAULTS: dict[str, Any] = {
    "change_summary": "", "change_summary_source": "", "change_summary_style": "", "change_summary_lang": "", "change_summary_hash": "",
    "change_summary_by": "", "change_summary_at": None, "change_summary_segments": None,
}


# 사람이 그 행에 쓴 글에 딸린 칸 전부(0021의 사유 출처까지)와 고른 Step No. 단계(0037)
_WRITTEN_DEFAULTS: dict[str, Any] = {**_SUMMARY_DEFAULTS, "justification_derived": False, "step_level": 0}


def copy_written_fields(row: Mapping) -> dict[str, Any]:
    """사람이 그 행에 쓴 것(사유 · Change summary · 뒤집은 값) — 줄을 나눠 새로 생긴 조각의 행이 그대로 물려받는다."""
    return {
        "justification_extra": row.justification_extra, "unchanged_override": row.unchanged_override,
        **{name: getattr(row, name) for name in _WRITTEN_DEFAULTS},
    }


def _merge_written_fields(rows: Sequence[Mapping]) -> dict[str, Any]:
    """한 문단의 표시 여럿에서 물려받을 글 — 사람이 손댄 Change summary와 사유를 먼저 고른다(저절로 넣은 글에 사람의 글이 밀리지 않게)."""
    if not rows:
        return {}
    fields = copy_written_fields(next((row for row in rows if has_written_summary([row])), rows[0]))
    reason = next((row for row in rows if row.justification_extra), None)
    if reason is not None:
        fields.update(justification_extra=reason.justification_extra, justification_derived=reason.justification_derived)
    return fields


def _snapshot(row: Mapping) -> dict[str, Any]:
    """기록에 남기는 행의 값 — 되돌리기가 이 값으로 행을 되살린다. 사람이 넣은 글(사유 · Change summary)이 든다."""
    return {
        **{name: getattr(row, name) for name in _WRITTEN_DEFAULTS},
        "change_summary_at": row.change_summary_at.isoformat() if row.change_summary_at is not None else None,
        "id": row.id, "source_kind": row.source_kind, "source_id": row.source_id, "target_kind": row.target_kind,
        "target_paragraph_id": row.target_paragraph_id, "target_line_id": row.target_line_id, "position": row.position,
        "justification_extra": row.justification_extra, "unchanged_override": row.unchanged_override, "origin": row.origin,
        "created_by": row.created_by, "created_at": row.created_at.isoformat(),
    }


_COMPARED = (
    "id", "source_kind", "source_id", "target_kind", "target_paragraph_id", "target_line_id", "position", "justification_extra",
    "unchanged_override", "origin", "change_summary", "change_summary_source", "change_summary_style", "change_summary_lang",
    "change_summary_hash", "change_summary_segments", "justification_derived", "step_level",
)


def _pick_compared(snapshot: dict[str, Any]) -> tuple[Any, ...]:
    return tuple(snapshot.get(field, _WRITTEN_DEFAULTS.get(field)) for field in _COMPARED)


def _list_keys(sources: Iterable[SourceIn]) -> list[SourceKey]:
    return list(dict.fromkeys((source.kind, source.id) for source in sources))


async def _find_missing_sources(
    session: AsyncSession, bundle_id: int, keys: Collection[SourceKey]
) -> tuple[str, list[int]] | None:
    """이 묶음의 읽은 As-is 문서 것이 아닌 대상 — 처음 찾은 종류와 그 id들, 모두 있으면 None."""
    tables = {SOURCE_DOCUMENT: Document.id, SOURCE_PARAGRAPH: DocParagraph.id, SOURCE_LINE: DocLine.id}
    for kind, id_column in tables.items():
        wanted = {source_id for source_kind, source_id in keys if source_kind == kind}
        if not wanted:
            continue
        query = select(id_column).where(
            id_column.in_(wanted), Document.bundle_id == bundle_id, Document.side == ASIS_SIDE,
            Document.status == READY_STATUS,
        )
        if kind != SOURCE_DOCUMENT:
            owner = DocParagraph.document_id if kind == SOURCE_PARAGRAPH else DocLine.document_id
            query = query.join(Document, Document.id == owner)
        missing = wanted - set(await session.scalars(query))
        if missing:
            return kind, sorted(missing)
    return None


async def _check_sources(session: AsyncSession, bundle_id: int, keys: Collection[SourceKey]) -> None:
    """As-is 대상이 모두 이 묶음 것인지 — 아니면 422 source_not_in_bundle."""
    missing = await _find_missing_sources(session, bundle_id, keys)
    if missing is not None:
        raise_rule(422, "source_not_in_bundle", kind=missing[0], ids=missing[1][:10])


def _check_target_shape(targets: Sequence[TargetIn]) -> None:
    """대상 목록의 꼴 — paragraph · line은 id가 있어야 하고 Deleted는 없어야 하며(422 target_paragraph_required), Deleted는
    그 하나만이어야 한다(delete_with_target)."""
    for target in targets:
        if (target.kind != TARGET_DELETED) != (target.id is not None):
            raise_rule(422, "target_paragraph_required", kind=target.kind)
    if len(targets) > 1 and any(target.kind == TARGET_DELETED for target in targets):
        raise_rule(422, "delete_with_target")


def _is_ready_tobe(bundle_id: int) -> tuple[Any, ...]:
    """대상이 될 수 있는 문서 — 이 묶음의 읽은 To-be 문서(Document를 join한 질의에 붙인다). 저장 검사 · 되돌리기 검사가 같이 쓴다."""
    return Document.bundle_id == bundle_id, Document.side == TOBE_SIDE, Document.status == READY_STATUS


async def _check_target_paragraphs(session: AsyncSession, bundle_id: int, paragraph_ids: Collection[int]) -> None:
    """대상 문단이 이 묶음의 읽은 To-be 문서 문단인지(422 target_paragraph_not_in_bundle). 어느 level이든, 숨은 문단도 대상이다
    (숨김은 화면 · 추천에서 빼는 것이지 보내기를 막지 않는다)."""
    if not paragraph_ids:
        return
    found = set(await session.scalars(
        select(DocParagraph.id)
        .join(Document, Document.id == DocParagraph.document_id)
        .where(
            DocParagraph.id.in_(list(paragraph_ids)), *_is_ready_tobe(bundle_id),
        )
    ))
    missing = sorted(set(paragraph_ids) - found)
    if missing:
        raise_rule(422, "target_paragraph_not_in_bundle", paragraph_ids=missing[:10])


async def _check_target_lines(session: AsyncSession, bundle_id: int, line_ids: Collection[int]) -> None:
    """대상 줄이 이 묶음의 읽은 To-be 문서 줄이고(422 target_line_not_in_bundle) 보이며(target_line_hidden — 숨기면 매핑도 지우므로) 고를
    수 있는 줄인지(target_line_not_pickable — 내용 줄이거나 오브젝트 시작 줄, 읽기 API의 can_pick과 같은 paragraph_edit.can_pick_line) 본다
    (줄 단위 매핑 설계 §5.3 · §5.5)."""
    if not line_ids:
        return
    rows = {
        row.id: row
        for row in await session.execute(
            select(DocLine.id, DocLine.kind, DocLine.text, DocLine.hidden, DocParagraph.label_kind)
            .join(Document, Document.id == DocLine.document_id)
            .join(DocParagraph, DocParagraph.id == DocLine.paragraph_id)
            .where(
                DocLine.id.in_(list(line_ids)), *_is_ready_tobe(bundle_id),
            )
        )
    }
    missing = sorted(set(line_ids) - set(rows))
    if missing:
        raise_rule(422, "target_line_not_in_bundle", line_ids=missing[:10])
    hidden = sorted(line_id for line_id, row in rows.items() if row.hidden)
    if hidden:
        raise_rule(422, "target_line_hidden", line_ids=hidden[:10])
    from app.sop.paragraph_edit import can_pick_line, find_object_start_lines  # noqa: PLC0415 -- paragraph_edit가 mappings를 들여와 위에 두면 고리

    others = [line_id for line_id, row in rows.items() if not is_content_line(row, object_paragraph=is_object_kind(row.label_kind))]
    # 내용 줄이 아닌 줄(그림 · 캡션 · 표 자리)만 그 문서를 읽어 오브젝트 시작 줄인지 본다 — 보통 저장은 이 길을 타지 않는다
    starts = await find_object_start_lines(session, bundle_id, TOBE_SIDE, others) if others else set()
    refused = sorted(
        line_id for line_id in others
        if not can_pick_line(rows[line_id], is_content=False, object_kind="start" if line_id in starts else None)
    )
    if refused:
        raise_rule(422, "target_line_not_pickable", line_ids=refused[:10])


def _dedupe_targets(targets: Sequence[TargetIn]) -> list[tuple[str, int | None]]:
    return list(dict.fromkeys((target.kind, target.id) for target in targets))


def _read_row_target(row: Mapping) -> tuple[str, int | None]:
    """행의 대상 열쇠 — 요청의 (kind, id)와 같은 꼴(줄 대상이면 줄 id, 그 밖에는 문단 id)."""
    return row.target_kind, row.target_line_id if row.target_kind == TARGET_LINE else row.target_paragraph_id


def _is_derived_text(op: SetOp | AddOp | EditOp | EditRowOp, derived: Collection[str], *, was_derived: bool = False) -> bool:
    """쓰는 사유가 AI에서 온 글인가 — AI 제안을 골랐거나, 이 묶음에 AI 사유로 든 글을 다시 골랐거나(고친 것까지), 그런 글이 있던 행을 고쳤다."""
    if not op.justification_extra:
        return False
    return (
        was_derived or op.justification_extra in derived or getattr(op, "justification_base", None) in derived
        or getattr(op, "justification_from", None) == "ai"
    )


class _Writer:
    """저장 한 번의 일꾼 — 건드린 As-is 대상의 행을 들고 op를 차례로 적용한다. 지우기는 바로 flush한다(같은 대상을 지우고 다시
    넣을 때 유일 제약에 걸리지 않게). 더한 행도 op마다 flush한다(save_mappings) — 같은 요청의 다음 op가 그 행을 지울 수 있다."""

    def __init__(
        self, session: AsyncSession, bundle_id: int, actor: str, rows: dict[SourceKey, list[Mapping]], derived: Collection[str]
    ) -> None:
        self.session = session
        self.bundle_id = bundle_id
        self.actor = actor
        self.rows = rows
        self.derived = derived  # 이 요청의 글 가운데 이 묶음에 AI 사유로 든 것
        self.added: list[Mapping] = []  # 이 저장이 더한 행 — 새로 온 As-is를 이것으로 안다(apply_mapping_ops)

    async def _drop(self, key: SourceKey, doomed: Sequence[Mapping]) -> None:
        if not doomed:
            return
        for row in doomed:
            await self.session.delete(row)
        self.rows[key] = [row for row in self.rows.get(key, []) if row not in doomed]
        await self.session.flush()

    def _add(self, key: SourceKey, target: tuple[str, int | None], position: int, extra: str, origin: str, *, is_derived: bool) -> Mapping:
        is_line = target[0] == TARGET_LINE
        row = Mapping(
            bundle_id=self.bundle_id, source_kind=key[0], source_id=key[1], target_kind=target[0],
            target_paragraph_id=None if is_line else target[1], target_line_id=target[1] if is_line else None,
            position=position, justification_extra=extra, justification_derived=is_derived,
            unchanged_override=None, origin=origin, created_by=self.actor, updated_by=self.actor,
        )
        self.session.add(row)
        self.rows.setdefault(key, []).append(row)
        self.added.append(row)
        return row

    async def mark(self, op: MarkOp, plan: MappingOf[int, ParagraphCoverage]) -> set[int]:
        """To-be 문단마다 표시를 건다 — 받지 않은 문단은 문단째 한 행(있던 표시를 바꾼다), 받은 문단은 아직 표시하지 않은 새 줄마다 한 행. 사람이 쓴
        글은 있던 표시에서 물려받는다. 돌려주는 것은 To-be 글을 저절로 넣을 문단(실었고, 사람이 손댄 글이 없다)."""
        to_fill: set[int] = set()
        for paragraph_id in dict.fromkeys(op.paragraph_ids):
            item = plan[paragraph_id]
            key = (op.mark, paragraph_id)
            same = [row for row in item.marks if row.source_kind == op.mark]
            await self.remove(item.dead_marks)
            if item.is_received:
                written = same
                targets = [(TARGET_LINE, line_id) for line_id in item.new_lines]
            else:
                if len(item.marks) == 1 and same and same[0].target_paragraph_id is not None:
                    continue  # 이미 그렇게 표시했다
                # 줄 표시의 열쇠(source_id)는 줄이 옮겨 오기 전의 문단일 수 있다 — 있던 행의 열쇠로 지운다
                written = item.marks
                await self.remove(item.marks)
                targets = [(TARGET_PARAGRAPH, paragraph_id)]
            fields = _merge_written_fields(written)
            is_written = has_written_summary(written)
            start = max((row.position for row in self.rows.get(key, [])), default=-1) + 1
            for offset, target in enumerate(targets):
                row = self._add(key, target, start + offset, "", "human", is_derived=False)
                for name, value in fields.items():
                    setattr(row, name, value)
            if op.mark == MARK_ADDED and not is_written:
                to_fill.add(paragraph_id)
        await self.session.flush()
        return to_fill

    def _touch(self, row: Mapping) -> None:
        row.updated_by = self.actor
        row.updated_at = now()

    async def set_targets(self, op: SetOp) -> None:
        wanted = _dedupe_targets(op.targets)
        is_derived = _is_derived_text(op, self.derived)
        for key in _list_keys(op.sources):
            existing = self.rows.get(key, [])
            await self._drop(key, [row for row in existing if _read_row_target(row) not in wanted])
            kept = {_read_row_target(row): row for row in self.rows.get(key, [])}
            for position, target in enumerate(wanted):
                row = kept.get(target)
                if row is None:
                    self._add(key, target, position, op.justification_extra or "", op.origin, is_derived=is_derived)
                    continue
                changed = row.position != position or row.origin != op.origin
                row.position = position
                # 남는 행도 사람이 이번에 무엇을 눌러 골랐는지를 따른다(추천을 받아들인 수를 origin으로 센다)
                row.origin = op.origin
                if op.justification_extra is not None and row.justification_extra != op.justification_extra:
                    row.justification_derived = _is_derived_text(op, self.derived, was_derived=row.justification_derived)
                    row.justification_extra = op.justification_extra
                    changed = True
                if changed:
                    self._touch(row)

    def fill_restored(self, op: SetOp, restored: MappingOf[tuple[SourceKey, tuple[str, int | None]], dict[str, Any]]) -> None:
        """되살린 행에 이전에 쓴 글을 넣는다 — Change summary는 그때의 두 쪽 글 해시를 지녀 글이 바뀌었으면 기존 ⚠가 붙는다. 뒤집은
        "바뀌지 않음"은 바뀐 글에 맞는지 모르므로 되살리지 않는다."""
        for key in _list_keys(op.sources):
            for row in self.rows.get(key, []):
                found = restored.get((key, _read_row_target(row)))
                if found is None or row not in self.added:
                    continue
                row.justification_extra, row.origin = found["justification_extra"], found["origin"]
                for name, default in _WRITTEN_DEFAULTS.items():
                    setattr(row, name, found.get(name, default))
                row.change_summary_at = datetime.fromisoformat(at) if (at := found.get("change_summary_at")) else None

    def add_targets(self, op: AddOp) -> None:
        wanted = _dedupe_targets(op.targets)
        is_derived = _is_derived_text(op, self.derived)
        for key in _list_keys(op.sources):
            existing = self.rows.get(key, [])
            has = {_read_row_target(row) for row in existing}
            fresh = [target for target in wanted if target not in has]
            # Deleted는 그 대상의 하나뿐인 행이다 — 이미 Deleted인 대상에 문단을 더하거나, 문단이 있는 대상에 Deleted를 더하지 못한다
            is_lonely = any(kind == TARGET_DELETED for kind, _ in has | set(fresh))
            if fresh and is_lonely and len(has | set(fresh)) > 1:
                raise_rule(422, "delete_with_target")
            start = max((row.position for row in existing), default=-1) + 1
            for offset, target in enumerate(fresh):
                self._add(key, target, start + offset, op.justification_extra or "", op.origin, is_derived=is_derived)

    async def clear(self, op: ClearOp) -> None:
        """그 대상들의 행을 지운다."""
        for key in _list_keys(op.sources):
            await self._drop(key, list(self.rows.get(key, [])))

    async def remove(self, doomed: Sequence[Mapping]) -> None:
        """그 행들을 지운다(× — 앞 op가 이미 지운 행은 넘어간다)."""
        for key in dict.fromkeys((row.source_kind, row.source_id) for row in doomed):
            await self._drop(key, [row for row in self.rows.get(key, []) if row in doomed])

    def write_row(self, rows: Sequence[Mapping], values: dict[str, Any]) -> None:
        """Excel 행 하나의 값을 덮는 행 전부에 — 값이 그대로인 행은 건드리지 않는다(누가 · 언제 고쳤는지가 바뀌지 않게)."""
        compared = {name: value for name, value in values.items() if name in _COMPARED}
        for row in rows:
            if row not in self.rows.get((row.source_kind, row.source_id), []):
                continue  # 같은 요청의 앞 op가 그 행을 지웠다
            if all(getattr(row, name) == value for name, value in compared.items()):
                continue
            for name, value in values.items():
                setattr(row, name, value)
            self._touch(row)

    def edit(self, op: EditOp, row: Mapping) -> None:
        changes = op.model_dump(include=op.model_fields_set & {"justification_extra", "unchanged_override"})
        # 글 칸의 null은 "보내지 않음"과 같다(비우려면 빈 글) — 뒤집은 값의 null만 "판정으로 되돌림"이다
        changes = {
            field: value for field, value in changes.items() if value is not None or field == "unchanged_override"
        }
        if op.justification_extra is not None:
            changes["justification_derived"] = _is_derived_text(op, self.derived, was_derived=row.justification_derived)
        if any(getattr(row, field) != value for field, value in changes.items()):
            for field, value in changes.items():
                setattr(row, field, value)
            self._touch(row)


async def _load_source_rows(
    session: AsyncSession, bundle_id: int, keys: Collection[SourceKey]
) -> dict[SourceKey, list[Mapping]]:
    """그 As-is 대상들의 행(position 차례) — 행이 없는 대상도 빈 목록으로 싣는다. 표시의 열쇠(added · no_row, To-be 문단)도 같은 길이다."""
    found: list[Mapping] = []
    for kind in MAPPING_SOURCE_KINDS:
        ids = [source_id for source_kind, source_id in keys if source_kind == kind]
        for start in range(0, len(ids), MAX_IN_PARAMS):  # 초기화를 되돌릴 때는 묶음의 대상 전부다
            found.extend(await session.scalars(
                select(Mapping)
                .where(Mapping.bundle_id == bundle_id, Mapping.source_kind == kind, Mapping.source_id.in_(ids[start:start + MAX_IN_PARAMS]))
                .execution_options(populate_existing=True)
            ))
    return {key: [] for key in keys} | index_rows(found)


async def _load_rows_by_id(session: AsyncSession, bundle_id: int, mapping_ids: Collection[int]) -> dict[int, Mapping]:
    """그 매핑 행들 — 이 묶음에 없는 것이 있으면 404 mapping_not_found."""
    found: dict[int, Mapping] = {}
    ids = sorted(mapping_ids)
    for start in range(0, len(ids), MAX_IN_PARAMS):
        rows = await session.scalars(
            select(Mapping)
            .where(Mapping.bundle_id == bundle_id, Mapping.id.in_(ids[start:start + MAX_IN_PARAMS]))
            .execution_options(populate_existing=True)
        )
        found.update((row.id, row) for row in rows)
    missing = [mapping_id for mapping_id in ids if mapping_id not in found]
    if missing:
        raise_rule(404, "mapping_not_found", mapping_ids=missing[:10])
    return found


async def _find_affected(
    session: AsyncSession, keys: Collection[SourceKey]
) -> tuple[set[int], set[int]]:
    """그 As-is 대상에 쓰면 풀이가 달라질 수 있는 (문서, 문단) — 문서는 그 문서의 문단 전부, 줄은 그 줄의 문단."""
    document_ids = {source_id for kind, source_id in keys if kind == SOURCE_DOCUMENT}
    paragraph_ids = {source_id for kind, source_id in keys if kind == SOURCE_PARAGRAPH}
    line_ids = [source_id for kind, source_id in keys if kind == SOURCE_LINE]
    for start in range(0, len(line_ids), MAX_IN_PARAMS):
        paragraph_ids.update(await session.scalars(
            select(DocLine.paragraph_id).where(DocLine.id.in_(line_ids[start:start + MAX_IN_PARAMS])).distinct()
        ))
    if document_ids:
        paragraph_ids.update(await session.scalars(select(DocParagraph.id).where(DocParagraph.document_id.in_(document_ids))))
    return document_ids, paragraph_ids


async def list_affected_paragraphs(session: AsyncSession, keys: Collection[SourceKey]) -> set[int]:
    """그 As-is 대상에 닿는 문단(_find_affected의 문단 쪽) — 예시를 새로 고칠 문단을 고른다."""
    return (await _find_affected(session, keys))[1]



async def _build_write_out(
    session: AsyncSession, bundle: Bundle, keys: Collection[SourceKey], before: Sequence[dict[str, Any]],
    after_rows: Sequence[Mapping],
) -> MappingWriteOut:
    before_by_id = {snapshot["id"]: snapshot for snapshot in before}
    after_ids = {row.id for row in after_rows}
    changed = [
        row for row in after_rows
        if row.id not in before_by_id or _pick_compared(before_by_id[row.id]) != _pick_compared(_snapshot(row))
    ]
    document_ids, paragraph_ids = await _find_affected(session, keys)
    rows = await _load_rows(session, [bundle.id])
    views = await _load_paragraph_views(session, [bundle.id], rows, paragraph_ids=paragraph_ids)
    deleted = sorted(set(before_by_id) - after_ids)
    judged = await _list_rows_in_scope(session, rows, document_ids, paragraph_ids)
    cards = await load_card_context(session, bundle, rows, judged)
    states = cards.states
    removals = await _find_target_removals(session, bundle.id, views, rows)
    rechecks = await _load_rechecks_out(session, bundle.id, views, rows)
    return MappingWriteOut(
        revision=bundle.revision, changed=bool(changed or deleted),
        # 표시 행은 매핑 목록의 것이 아니다 — 화면은 coverage와 New 탭으로 읽는다
        rows_changed=[_build_row_out(row, states) for row in changed if row.source_kind in ASIS_SOURCE_KINDS],
        rows_deleted=[mapping_id for mapping_id in deleted if before_by_id[mapping_id]["source_kind"] in ASIS_SOURCE_KINDS],
        documents=await _load_document_targets(session, bundle.id, rows, document_ids=document_ids),
        paragraphs=[_build_paragraph_out(view, cards, removals.get(view.id), rechecks.get(view.id)) for view in views],
        unchanged={
            row.id: state.to_out(row.unchanged_override, row.justification_extra) if (state := states.get(row.id)) is not None else None
            for row in judged
        },
        coverage=await load_coverage(session, bundle.id, rows),
    )


async def _list_rows_in_scope(
    session: AsyncSession, rows: Sequence[Mapping], document_ids: Collection[int], paragraph_ids: Collection[int]
) -> list[Mapping]:
    """쓰기가 닿은 문서 · 문단에 걸친 행 — 그 문단 · 그 안 줄 · 그 문단의 문서가 As-is 대상인 행. 이 행들의 견줄 줄이 달라졌을 수 있다."""
    documents = set(document_ids)
    if paragraph_ids:
        documents.update(await session.scalars(
            select(DocParagraph.document_id).where(DocParagraph.id.in_(list(paragraph_ids))).distinct()
        ))
    line_ids = [row.source_id for row in rows if row.source_kind == SOURCE_LINE]
    lines_in: set[int] = set()
    if line_ids and paragraph_ids:
        for start in range(0, len(line_ids), MAX_IN_PARAMS):
            lines_in.update(await session.scalars(
                select(DocLine.id).where(
                    DocLine.id.in_(line_ids[start:start + MAX_IN_PARAMS]), DocLine.paragraph_id.in_(list(paragraph_ids))
                )
            ))
    return [
        row for row in rows
        if (row.source_kind == SOURCE_DOCUMENT and row.source_id in documents)
        or (row.source_kind == SOURCE_PARAGRAPH and row.source_id in paragraph_ids)
        or (row.source_kind == SOURCE_LINE and row.source_id in lines_in)
    ]


def _sort_rows(rows: dict[SourceKey, list[Mapping]]) -> list[Mapping]:
    return [row for key in rows for row in sorted(rows[key], key=lambda row: (row.position, row.id))]


async def save_mappings(session: AsyncSession, bundle: Bundle, body: MappingSaveIn, *, actor: str) -> MappingWriteOut:
    """매핑 저장(N9-R4) — 한 요청이 한 트랜잭션이고 되돌리기 한 번이다."""
    return await apply_mapping_ops(session, bundle, body.revision, body.ops, actor=actor)


SaveOp = SetOp | AddOp | ClearOp | RemoveOp | EditOp | EditRowOp | MarkOp | StepLevelOp
# 저장이 받는 op — restore · pairs는 맨 앞에서 set · add로 펼친다(_expand_restore_ops · _expand_pair_ops)
RequestOp = SaveOp | PairOp | RestoreOp


def _check_pair_op(op: PairOp) -> None:
    """한 As-is 대상은 짝 하나에만(같은 대상의 set이 둘이면 뒤가 앞을 지워 사람이 본 것과 달라진다) · 행 수 상한."""
    seen: set[SourceKey] = set()
    for item in op.items:
        for kind, source_id in ((source.kind, source.id) for source in item.sources):
            if (kind, source_id) in seen:
                raise_rule(422, "pair_source_repeated", source={"kind": kind, "id": source_id})
            seen.add((kind, source_id))
    rows = sum(len(item.sources) * len(_dedupe_targets(item.targets)) for item in op.items)
    if rows > MAX_PAIR_ROWS:
        raise_rule(422, "pair_rows_over", rows=rows, limit=MAX_PAIR_ROWS)


async def _expand_restore_ops(
    session: AsyncSession, bundle_id: int, ops: Sequence[RequestOp]
) -> tuple[list[RequestOp], dict[tuple[SourceKey, tuple[str, int | None]], dict[str, Any]]]:
    """restore를 대상마다 set으로 펼친다 — 뒤의 검사 · 쓰기 · 기록 · 되돌리기가 보통 보내기와 같다. 둘째 값은 (출발, 대상) → 되살릴 행의 값.
    없거나 그 사이 끝난 것이면 409 recheck_gone."""
    wanted = {recheck_id for op in ops if isinstance(op, RestoreOp) for recheck_id in op.recheck_ids}
    if not wanted:
        return list(ops), {}
    items = {item.id: item for item in await load_rechecks(session, bundle_id) if item.id in wanted}
    if set(items) != wanted or not wanted <= await list_live_recheck_ids(session, bundle_id):
        raise_rule(409, "recheck_gone")
    out: list[RequestOp] = []
    values: dict[tuple[SourceKey, tuple[str, int | None]], dict[str, Any]] = {}
    for op in ops:
        if not isinstance(op, RestoreOp):
            out.append(op)
            continue
        for item in (items[recheck_id] for recheck_id in dict.fromkeys(op.recheck_ids)):
            targets = list(dict.fromkeys(read_target_key(row) for row in item.rows))
            for row in item.rows:
                values.setdefault((item.key, read_target_key(row)), row)
            out.append(SetOp(
                op="set", sources=[SourceIn(kind=item.key[0], id=item.key[1])], targets=[TargetIn(kind=kind, id=target) for kind, target in targets],
            ))
    return out, values


def _expand_pair_ops(ops: Sequence[RequestOp]) -> tuple[list[SaveOp], set[int]]:
    """pairs를 짝마다 set · add로 펼친다 — 뒤의 검사 · 쓰기 · 기록이 그대로 돈다(저장 한 번 = 기록 한 줄 = 되돌리기 한 번). 둘째 값은
    flush를 건너뛸 자리 — 같은 pairs의 짝은 출발이 겹치지 않아 다음 짝이 앞 짝의 행을 건드리지 않으니 그 pairs의 마지막 짝에서 한 번만."""
    out: list[SaveOp] = []
    unflushed: set[int] = set()
    for op in ops:
        if not isinstance(op, PairOp):
            out.append(op)
            continue
        _check_pair_op(op)
        fields = {"justification_extra": op.justification_extra, "justification_base": op.justification_base, "origin": op.origin}
        for item in op.items:
            unflushed.add(len(out))
            if op.mode == "set":
                out.append(SetOp(op="set", sources=item.sources, targets=item.targets, **fields))
            else:
                out.append(AddOp(op="add", sources=item.sources, targets=item.targets, **fields))
        unflushed.discard(len(out) - 1)
    return out, unflushed


def _list_op_keys(op: SaveOp) -> list[SourceKey]:
    """op이 이름으로 가리킨 As-is 대상 — 행 id나 To-be 문단으로 부르는 op는 없다."""
    return [] if isinstance(op, RemoveOp | EditOp | EditRowOp | MarkOp | StepLevelOp) else _list_keys(op.sources)


def _build_compare_values(pieces: Sequence[ChangeSegment], text_hash: str, *, actor: str) -> dict[str, Any]:
    """서버가 채우는 Change summary 칸들 — 조각을 이은 글과 서식, 출처 compare."""
    return {
        "change_summary": "".join(piece.text for piece in pieces), "change_summary_source": SUMMARY_COMPARE, "change_summary_style": "",
        "change_summary_lang": "", "change_summary_hash": text_hash, "change_summary_by": actor, "change_summary_at": now(),
        "change_summary_segments": dump_segments(pieces),
    }


def _list_same_row(op: EditRowOp, cards: MappingOf[int, FoundCard]) -> list[Mapping]:
    """op이 고치는 카드와 그 카드들과 한 행에 모이는 카드의 매핑 행 전부 — 한 행에는 다른 To-be의 글이 이어져 보이니, 그 가운데 AI · 비교 글이 하나라도
    있으면 새로 쓴 글에도 원문이 남아 있을 수 있다. 글이 어디서 왔는지는 이 행들로 본다(Pick list 후보는 다른 묶음에도 보인다)."""
    found = [cards[card_id] for card_id in _list_card_ids(op)]
    return list({row.id: row for item in found for card in (item.siblings or (item.card,)) for row in item.context.list_rows(card)}.values())


def _read_saved_state(op: EditRowOp, context: CardContext, card: RowCard) -> str | None:
    """글을 넣어도 되는가를 볼 상태 — 같은 저장에서 "바뀜"으로 뒤집으면 바뀐 행이다(창의 표시는 누르는 대로 반영된다, 사용자 결정 2026-12-30).
    "바뀌지 않음"으로 뒤집는 저장은 뒤집기 전의 상태로 본다 — 넣어 둔 비교 글을 잃지 않게."""
    state = context.read_state(card)
    return STATE_CHANGED if state is not None and op.unchanged_override == STATE_CHANGED else state


def _build_compare_pieces(op: EditRowOp, found: FoundCard, cards: MappingOf[int, FoundCard], *, output_lang: str) -> list[ChangeSegment]:
    """비교에서 넣을 조각 — op이 함께 고치는 같은 행의 바뀐 카드는 모두 같은 글이다: 어느 곳에도 없는 줄과 곳마다의 바뀐 줄(unchanged.compare_row)."""
    context = found.context
    if found.is_mark:
        return build_mark_segments(context.inputs, found.card, output_lang=output_lang)
    written = {cards[card_id].card.id for card_id in _list_card_ids(op)}
    ids = [card.id for card in found.siblings if card.id in written and _read_saved_state(op, context, card) == STATE_CHANGED]
    return join_change_paragraphs(compare_row(context.inputs, found.siblings, output_lang=output_lang).list_changes(ids))


def _build_summary_values(
    op: EditRowOp, found: FoundCard, cards: MappingOf[int, FoundCard], derived: Collection[str], *, is_also: bool, output_lang: str, actor: str,
) -> dict[str, Any]:
    """edit_row의 Change summary 칸들 — 글 · 출처 · 해시 · 누가 · 언제. 글이 같은 행에는 사람이 쓴 글과 확인하고 청한 AI 글만 넣는다(사용자 결정
    2026-12-29 · 12-30) — 비교 글과 판정하지 않는 행(Deleted)은 422 change_summary_same. 함께 고치는 카드(is_also)가 글이 같으면 거절하지 않는다 — 비교 글은 카드마다
    바뀐 곳의 것이라 넣을 것이 없고, AI 글은 고친 글로 적는다."""
    card, context = found.card, found.context
    if op.keep_change_summary:
        return {"change_summary_hash": context.read_hash(card)}
    entered = op.change_summary
    if entered is None:
        return {}
    if entered.source != SUMMARY_COMPARE and not entered.text:
        return dict(_SUMMARY_DEFAULTS)
    state = _read_saved_state(op, context, card)
    if is_also and state is not None and state != STATE_CHANGED and entered.source in (SUMMARY_COMPARE, SUMMARY_AI):
        if entered.source == SUMMARY_COMPARE:
            return {}
        entered = entered.model_copy(update={"source": SUMMARY_EDITED})
    if state is None or (state != STATE_CHANGED and entered.source == SUMMARY_COMPARE):
        raise_rule(422, "change_summary_same")
    text, source = entered.text, entered.source
    style, lang = entered.style or "", entered.lang or ""
    if source == SUMMARY_COMPARE:
        pieces = _build_compare_pieces(op, found, cards, output_lang=output_lang)
        if not pieces:
            raise_rule(422, "change_summary_same")
        return _build_compare_values(pieces, context.read_hash(card), actor=actor)
    if source == SUMMARY_MANUAL:
        # 넣어 둔 글을 고쳤다 — 어디서 온 글인지는 남긴다. 함께 묶인 행마다 글이 다를 수 있어 전부 본다
        before = next((row for row in _list_same_row(op, cards) if row.change_summary and row.change_summary_source != SUMMARY_MANUAL), None)
        if before is not None:
            source, style, lang = SUMMARY_EDITED, before.change_summary_style, before.change_summary_lang
    if source in (SUMMARY_MANUAL, SUMMARY_PICKLIST) and (text in derived or entered.base in derived):
        source = SUMMARY_EDITED  # 이 묶음의 비교 · AI 글을 다시 골랐다(고친 것까지)
    return {
        "change_summary": text, "change_summary_source": source, "change_summary_style": style, "change_summary_lang": lang,
        "change_summary_hash": context.read_hash(card), "change_summary_by": actor, "change_summary_at": now(),
        "change_summary_segments": None,
    }


def _list_card_ids(op: EditRowOp) -> list[int]:
    return list(dict.fromkeys([op.mapping_id, *op.also_ids]))


def _drop_written_fields(op: EditRowOp, found: FoundCard) -> EditRowOp:
    """빈 곳 채우기(only_blank)에서 이미 글이 있는 칸을 뺀 op — 비었는지는 화면이 받는 카드의 no_*와 같은 판정이다."""
    card = found.context.build_out(found.card)
    filled = {"change_summary": not card.no_change_summary, "justification_extra": not card.no_justification}
    return op.model_copy(update={name: None for name, is_filled in filled.items() if is_filled})


def _build_row_values(
    op: EditRowOp, card_id: int, cards: MappingOf[int, FoundCard], derived: dict[str, set[str]], *, output_lang: str, actor: str
) -> dict[str, Any]:
    found = cards[card_id]
    if op.only_blank:
        op = _drop_written_fields(op, found)
    if found.is_mark and "unchanged_override" in op.model_fields_set:
        raise_rule(422, "row_not_editable", mapping_ids=[card_id])  # 견줄 As-is가 없어 뒤집을 판정도 없다
    values = _build_summary_values(
        op, found, cards, derived[PICK_CHANGE_SUMMARY], is_also=card_id != op.mapping_id, output_lang=output_lang, actor=actor
    )
    if op.justification_extra is not None:
        was_derived = any(row.justification_derived for row in _list_same_row(op, cards))
        values["justification_extra"] = op.justification_extra
        values["justification_derived"] = _is_derived_text(op, derived[PICK_JUSTIFICATION], was_derived=was_derived)
    if "unchanged_override" in op.model_fields_set:
        values["unchanged_override"] = op.unchanged_override
    return values


async def _find_derived_texts(session: AsyncSession, bundle_id: int, ops: Sequence[SaveOp]) -> dict[str, set[str]]:
    """이 요청의 글(과 고르기 전의 글) 가운데 이 묶음에 AI · 비교에서 온 글로 든 것, 칸마다 — 쓰기 앞의 행으로. 고르기 전의 글을 사람이 쓴 글로
    든 행이 없으면(그새 지우거나 고쳤다) 출처를 모르는 것이라 AI · 비교에서 온 것으로 친다."""
    texts: dict[str, set[str]] = {PICK_JUSTIFICATION: set(), PICK_CHANGE_SUMMARY: set()}
    bases: dict[str, set[str]] = {PICK_JUSTIFICATION: set(), PICK_CHANGE_SUMMARY: set()}
    for op in ops:
        if isinstance(op, RemoveOp | ClearOp | MarkOp | StepLevelOp):
            continue
        texts[PICK_JUSTIFICATION].add(op.justification_extra or "")
        bases[PICK_JUSTIFICATION].add(getattr(op, "justification_base", None) or "")
        if isinstance(op, EditRowOp) and op.change_summary is not None:
            texts[PICK_CHANGE_SUMMARY].add(op.change_summary.text)
            bases[PICK_CHANGE_SUMMARY].add(op.change_summary.base or "")
    sources = {
        PICK_JUSTIFICATION: (Mapping.justification_extra, Mapping.justification_derived.is_(True)),
        PICK_CHANGE_SUMMARY: (Mapping.change_summary, Mapping.change_summary_source.in_((SUMMARY_COMPARE, SUMMARY_AI, SUMMARY_EDITED))),
    }
    derived: dict[str, set[str]] = {}
    for field, (column, is_derived) in sources.items():
        wanted = (texts[field] | bases[field]) - {""}
        found = (await session.execute(
            select(column, is_derived).where(Mapping.bundle_id == bundle_id, column.in_(wanted)).distinct()
        )).all() if wanted else []
        by_hand = {text for text, flag in found if not flag}
        derived[field] = {text for text, flag in found if flag} | (bases[field] - by_hand - {""})
    return derived


def _list_written_texts(ops: Sequence[SaveOp], row_values: dict[int, list[tuple[RowCard, dict[str, Any]]]], rows: Iterable[Mapping]) -> dict[tuple[str, str], bool]:
    """Pick list에 적을 (칸, 글) → 새 후보로 더해도 되는가. 사람이 쓴 글만 더한다 — AI 글과 비교 글은 고친 것(edited)도 원문이 남아 있을 수 있는데
    후보는 다른 묶음에도 보인다. 출처는 화면이 보낸 것이 아니라 서버가 정해 행에 적은 것(rows — 쓴 뒤의 행)으로 본다. 나머지는 있던 문구의 수만 는다."""
    written = [(row.justification_extra, row.justification_derived) for row in rows]
    by_hand = {text for text, is_derived in written if not is_derived} - {text for text, is_derived in written if is_derived}
    texts: dict[tuple[str, str], bool] = {}
    for at, op in enumerate(ops):
        if isinstance(op, RemoveOp | ClearOp | MarkOp | StepLevelOp):
            continue
        values_of = [values for _, values in row_values.get(at, [])]
        if op.justification_extra and (at not in row_values or any("justification_extra" in values for values in values_of)):  # 채우기가 건너뛴 글은 뺀다
            texts[(PICK_JUSTIFICATION, op.justification_extra)] = op.justification_extra in by_hand
        for values in values_of:
            if values.get("change_summary_source") in (SUMMARY_PICKLIST, SUMMARY_MANUAL):
                key = (PICK_CHANGE_SUMMARY, values["change_summary"])
                texts[key] = texts.get(key, True) and values["change_summary_source"] == SUMMARY_MANUAL
    return texts


async def _plan_marks(session: AsyncSession, bundle: Bundle, ops: Sequence[SaveOp]) -> dict[int, ParagraphCoverage]:
    """mark op들이 부른 To-be 문단의 지금 — 이 묶음의 읽은 To-be 문단이 아니면 422 mark_not_tobe, 싣거나 뺄 것이 없으면(저절로 뺀 문단 · 새 줄이
    없는 받은 문단) 422 mark_nothing. 쓰기 앞의 상태로 한 번에 정한다(화면은 누른 한 번에 op 하나를 보낸다)."""
    wanted = {paragraph_id for op in ops if isinstance(op, MarkOp) for paragraph_id in op.paragraph_ids}
    if not wanted:
        return {}
    known = set(await session.scalars(
        select(DocParagraph.id).join(Document, Document.id == DocParagraph.document_id)
        .where(DocParagraph.id.in_(wanted), *_is_ready_tobe(bundle.id))
    ))
    if known != wanted:
        raise_rule(422, "mark_not_tobe", paragraph_ids=sorted(wanted - known)[:10])
    plan = {item.paragraph.id: item for item in await list_paragraph_coverage(session, bundle, wanted)}
    nothing = [
        paragraph_id for paragraph_id in sorted(wanted)
        if (item := plan.get(paragraph_id)) is None or (item.is_received and not item.new_lines)
    ]
    if nothing:
        raise_rule(422, "mark_nothing", paragraph_ids=nothing[:10])
    return plan


async def _fill_mark_texts(session: AsyncSession, bundle: Bundle, paragraph_ids: Collection[int], *, actor: str) -> None:
    """방금 실은 문단의 카드마다 To-be 글을 Change summary로 넣는다(출처 compare) — 카드가 덮는 행 모두 같은 값."""
    cards, context = await load_mark_cards(session, bundle)
    for card in cards:
        if card.target.paragraph_id not in paragraph_ids:
            continue
        pieces = build_mark_segments(context.inputs, card, output_lang=bundle.output_lang)
        values = _build_compare_values(pieces, context.read_hash(card), actor=actor) if pieces else _SUMMARY_DEFAULTS
        for row in context.list_rows(card):
            for name, value in values.items():
                setattr(row, name, value)


async def _find_marks_at(session: AsyncSession, bundle_id: int, ops: Sequence[SaveOp]) -> tuple[dict[int, int], dict[int, list[Mapping]]]:
    """set · add가 보내는 곳에 걸린 표시 — (To-be 줄 → 지금 문단, 문단 → 그 표시 행들). 표시가 없는 묶음이면 줄도 읽지 않는다."""
    marks = await load_marks(session, bundle_id)
    targets = [target for op in ops if isinstance(op, SetOp | AddOp) for target in op.targets]
    if not marks or not targets:
        return {}, {}
    line_ids = {target.id for target in targets if target.kind == TARGET_LINE and target.id is not None}
    line_ids.update(mark.target_line_id for mark in marks if mark.target_line_id is not None)
    line_paragraph = await load_line_paragraphs(session, line_ids)
    sent = {target.id if target.kind == TARGET_PARAGRAPH else line_paragraph.get(target.id or 0) for target in targets}
    found: dict[int, list[Mapping]] = {}
    for mark in marks:
        paragraph_id = find_mark_paragraph(mark, line_paragraph)
        if paragraph_id is not None and paragraph_id in sent:
            found.setdefault(paragraph_id, []).append(mark)
    return line_paragraph, found


async def apply_mapping_ops(
    session: AsyncSession, bundle: Bundle, revision: int, requested: Sequence[RequestOp], *, actor: str
) -> MappingWriteOut:
    """저장 길 하나(N9-R4) — 화면의 저장(save_mappings)이 탄다. 묶음 잠금 → revision 대조 →
    op 적용 → revision + 1 → 기록 한 줄(되돌리기 한 번) → 바뀐 문단의 예시 새로 고침(같은 트랜잭션)."""
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, revision, bundle.revision)
    requested, restored = await _expand_restore_ops(session, bundle.id, requested)
    ops, unflushed = _expand_pair_ops(requested)
    cards = await load_cards(session, bundle, [
        card_id for op in ops if isinstance(op, EditRowOp | StepLevelOp)
        for card_id in (_list_card_ids(op) if isinstance(op, EditRowOp) else op.mapping_ids)
    ])
    derived = await _find_derived_texts(session, bundle.id, ops)
    row_values = {  # 쓰기 앞의 글로 한 번에 정한다 — 화면은 누른 한 번에 op 하나를 보낸다
        at: [
            (cards[card_id].card, _build_row_values(op, card_id, cards, derived, output_lang=bundle.output_lang, actor=actor))
            for card_id in _list_card_ids(op)
        ]
        for at, op in enumerate(ops) if isinstance(op, EditRowOp)
    }
    wanted = {op.mapping_id for op in ops if isinstance(op, EditOp)}
    wanted.update(mapping_id for op in ops if isinstance(op, RemoveOp) for mapping_id in op.mapping_ids)
    wanted.update(mapping_id for found in cards.values() for mapping_id in found.card.writable_ids)
    edited = await _load_rows_by_id(session, bundle.id, wanted)
    keys = list(dict.fromkeys(key for op in ops for key in _list_op_keys(op)))
    await _check_sources(session, bundle.id, keys)
    paragraph_ids: set[int] = set()
    line_ids: set[int] = set()
    for op in ops:
        if isinstance(op, SetOp | AddOp):
            _check_target_shape(op.targets)
            paragraph_ids.update(target.id for target in op.targets if target.id is not None and target.kind == TARGET_PARAGRAPH)
            line_ids.update(target.id for target in op.targets if target.id is not None and target.kind == TARGET_LINE)
    await _check_target_paragraphs(session, bundle.id, paragraph_ids)
    await _check_target_lines(session, bundle.id, line_ids)

    plan = await _plan_marks(session, bundle, ops)
    line_paragraph, marks_at = await _find_marks_at(session, bundle.id, ops)
    all_keys = list(dict.fromkeys([
        *keys, *((row.source_kind, row.source_id) for row in edited.values()),
        *((op.mark, paragraph_id) for op in ops if isinstance(op, MarkOp) for paragraph_id in op.paragraph_ids),
        *((row.source_kind, row.source_id) for item in plan.values() for row in (*item.marks, *item.dead_marks)),
        *((row.source_kind, row.source_id) for found in marks_at.values() for row in found),
    ]))
    rows = await _load_source_rows(session, bundle.id, all_keys)
    before = [_snapshot(row) for row in _sort_rows(rows)]
    writer = _Writer(session, bundle.id, actor, rows, derived[PICK_JUSTIFICATION])
    marks_removed = 0
    for at, op in enumerate(ops):
        writer.added.clear()
        if isinstance(op, SetOp):
            await writer.set_targets(op)
            writer.fill_restored(op, restored)
        elif isinstance(op, AddOp):
            writer.add_targets(op)
        elif isinstance(op, ClearOp):
            await writer.clear(op)
        elif isinstance(op, RemoveOp):
            await writer.remove([edited[mapping_id] for mapping_id in op.mapping_ids])
        elif isinstance(op, EditRowOp):
            for card, values in row_values[at]:
                writer.write_row([edited[mapping_id] for mapping_id in card.writable_ids], values)
        elif isinstance(op, StepLevelOp):
            for card in {cards[card_id].card.id: cards[card_id].card for card_id in op.mapping_ids}.values():
                writer.write_row([edited[mapping_id] for mapping_id in card.writable_ids], {"step_level": op.level})
        elif isinstance(op, MarkOp):
            to_fill = await writer.mark(op, plan)
            if to_fill:
                await _fill_mark_texts(session, bundle, to_fill, actor=actor)
        else:
            # 같은 요청의 앞 op가 그 행을 지웠으면 고칠 것이 없다
            row = edited[op.mapping_id]
            if row in rows.get((row.source_kind, row.source_id), []):
                writer.edit(op, row)
        # op마다 DB에 쓴다 — 같은 대상을 건드리는 다음 op가 방금 더한 행을 지우려면 그 행이 이미 저장돼 있어야 한다(pairs의 짝 사이는 건너뛴다)
        if at not in unflushed:
            await session.flush()
        if marks_at and isinstance(op, SetOp | AddOp):
            # As-is가 새로 온 문단은 이제 To-be에만 있는 것이 아니다 — 표시와 거기 쓴 글을 같은 저장에서 지운다(되돌리기 한 번에 함께 돌아온다)
            arrived = {
                row.target_paragraph_id if row.target_kind == TARGET_PARAGRAPH else line_paragraph.get(row.target_line_id or 0)
                for row in writer.added
            }
            for paragraph_id in [paragraph_id for paragraph_id in marks_at if paragraph_id in arrived]:
                doomed = marks_at.pop(paragraph_id)
                marks_removed += any(row.source_kind == MARK_ADDED for row in doomed)
                await writer.remove(doomed)
    after_rows = _sort_rows(rows)
    after = [_snapshot(row) for row in after_rows]
    if [_pick_compared(snapshot) for snapshot in before] == [_pick_compared(snapshot) for snapshot in after]:
        # 바뀐 것이 없다(같은 대상을 또 보냄) — revision도 기록도 그대로 둔다. 빈 저장이 되돌리기 한 번을 먹지 않게
        return await _build_write_out(session, bundle, all_keys, before, after_rows)
    for (field, text), may_add in _list_written_texts(ops, row_values, after_rows).items():
        await note_pick(session, field, text, output_lang=bundle.output_lang, actor=actor, may_add=may_add)
    bundle.revision += 1
    saved = record_event(
        session, bundle_id=bundle.id, actor=actor, kind=EVENT_SAVE,
        payload={
            "sources": [list(key) for key in all_keys], "before": before, "after": after, "undone": False,
            "schema": MAPPING_EVENT_SCHEMA,
        },
    )
    await session.flush()
    await _refresh_touched_examples(session, bundle.id, all_keys)
    out = await _build_write_out(session, bundle, all_keys, before, after_rows)
    return out.model_copy(update={"marks_removed": marks_removed, "event_id": saved.id})


async def _refresh_touched_examples(session: AsyncSession, bundle_id: int, keys: Collection[SourceKey]) -> None:
    """쓰기가 닿은 문단의 예시를 같은 트랜잭션에서 새로 고친다(N12-R1) — 문서째 쓰기는 그 문서의 문단 전부."""
    _, paragraph_ids = await _find_affected(session, keys)
    await refresh_examples(session, bundle_id, paragraph_ids)


# --- Justification 고유값 · 일괄 바꾸기 (사용자 결정 2026-12-06) ---


def normalize_justification(text: str) -> str:
    """같은 Justification인가를 가르는 꼴 — 앞뒤 공백만 뗀다(글자 그대로 견준다, 가운데 빈 글자 · 대소문자는 다른 글)."""
    return text.strip()


async def _map_line_paragraphs(session: AsyncSession, line_ids: Sequence[int]) -> dict[int, int]:
    """줄 id → 문단 id — 줄이 많아도 IN 매개변수 상한 아래로 나눠 묻는다."""
    found: dict[int, int] = {}
    for start in range(0, len(line_ids), MAX_IN_PARAMS):
        rows = await session.execute(
            select(DocLine.id, DocLine.paragraph_id).where(DocLine.id.in_(line_ids[start:start + MAX_IN_PARAMS]))
        )
        found.update({line_id: paragraph_id for line_id, paragraph_id in rows})
    return found


async def _load_written_rows(session: AsyncSession, bundle_id: int) -> list[Mapping]:
    """사람이 사유를 쓰는 행 전부 — As-is 매핑과 To-be 표시(Excel의 "-" 행에도 사유 칸이 있다)."""
    return [*await _load_rows(session, [bundle_id]), *await load_live_marks(session, bundle_id)]


async def list_justifications(session: AsyncSession, bundle: Bundle) -> JustificationListOut:
    """묶음 행들의 Justification 고유값(빈 글 제외) — 글마다 행 수와 덮는 As-is 문단 수. 같은 글 판정은 normalize_justification 하나."""
    rows = [row for row in await _load_written_rows(session, bundle.id) if normalize_justification(row.justification_extra)]
    line_paragraphs = await _map_line_paragraphs(session, sorted({row.source_id for row in rows if row.source_kind == SOURCE_LINE}))
    document_ids = sorted({row.source_id for row in rows if row.source_kind == SOURCE_DOCUMENT})
    document_paragraphs: dict[int, set[int]] = {}
    if document_ids:
        for paragraph_id, document_id in await session.execute(
            select(DocParagraph.id, DocParagraph.document_id).where(DocParagraph.document_id.in_(document_ids))
        ):
            document_paragraphs.setdefault(document_id, set()).add(paragraph_id)
    counts: dict[str, int] = {}
    covered: dict[str, set[int]] = {}
    for row in rows:
        text = normalize_justification(row.justification_extra)
        counts[text] = counts.get(text, 0) + 1
        paragraphs = covered.setdefault(text, set())
        if row.source_kind == SOURCE_PARAGRAPH:
            paragraphs.add(row.source_id)
        elif row.source_kind == SOURCE_LINE and row.source_id in line_paragraphs:
            paragraphs.add(line_paragraphs[row.source_id])
        elif row.source_kind == SOURCE_DOCUMENT:
            paragraphs.update(document_paragraphs.get(row.source_id, ()))
        elif row.source_kind in MARK_KINDS:
            paragraphs.add(row.source_id)
    return JustificationListOut(
        items=[
            JustificationItemOut(text=text, rows=counts[text], paragraphs=len(covered[text]))
            for text in sorted(counts, key=lambda text: (text.casefold(), text))
        ],
        revision=bundle.revision,
    )


async def replace_justification(
    session: AsyncSession, bundle: Bundle, body: JustificationReplaceIn, *, actor: str
) -> MappingWriteOut:
    """사유가 from과 같은 행 전부를 to로(빈 글이면 지우기) — 매핑 저장 길(apply_mapping_ops) 한 번이라 revision 하나 · 되돌리기 한 번이다.
    그런 행이 없으면 404 justification_not_found(목록이 낡았다 — 다시 읽으면 된다). from과 to가 같으면 바뀐 것이 없는 저장이다."""
    check_revision("bundle", bundle.id, body.revision, bundle.revision)  # 낡은 목록이면 409가 먼저(잠금 뒤 저장 길이 한 번 더 본다)
    wanted = normalize_justification(body.from_text)
    rows = [row for row in await _load_written_rows(session, bundle.id) if normalize_justification(row.justification_extra) == wanted]
    if not rows:
        raise_rule(404, "justification_not_found")
    ops = [EditOp(op="edit", mapping_id=row.id, justification_extra=body.to) for row in rows]
    return await apply_mapping_ops(session, bundle, body.revision, ops, actor=actor)


async def fill_unchanged(
    session: AsyncSession, bundle: Bundle, body: FillUnchangedIn, blanks: MappingOf[int, Sequence[str]], *, actor: str
) -> MappingWriteOut:
    """글이 같은 행의 빈 칸을 한꺼번에 채운다(사용자 결정 2026-12-29) — 이미 쓴 칸 · 바뀐 행 · Deleted · 문서째 매핑은 그대로. 매핑 저장 길 한 번이라
    되돌리기 한 번이다. blanks는 카드마다 채울 빈 칸으로, 결과 표의 행으로 센다(export.find_fillable_cards). 채울 행이 없으면 404 fill_nothing."""
    check_revision("bundle", bundle.id, body.revision, bundle.revision)
    texts = {PICK_CHANGE_SUMMARY: body.change_summary, PICK_JUSTIFICATION: body.justification}
    ops: list[EditRowOp] = []
    for card_id, blank in blanks.items():
        fields = [name for name in blank if texts[name]]
        if fields:
            ops.append(EditRowOp(
                op="edit_row", mapping_id=card_id,
                change_summary=SummaryIn(source=SUMMARY_MANUAL, text=body.change_summary) if PICK_CHANGE_SUMMARY in fields else None,
                justification_extra=body.justification if PICK_JUSTIFICATION in fields else None,
            ))
    if not ops:
        raise_rule(404, "fill_nothing")
    return await apply_mapping_ops(session, bundle, body.revision, ops, actor=actor)


async def set_step_levels(session: AsyncSession, bundle: Bundle, body: StepLevelsIn, levels: MappingOf[int, int], *, actor: str) -> MappingWriteOut:
    """묶음의 Step No. 전부를 한 규칙으로 — 매핑 저장 길 한 번이라 되돌리기 한 번이다. levels는 카드마다 설 단계(export.list_rule_cards)."""
    check_revision("bundle", bundle.id, body.revision, bundle.revision)
    by_level: dict[int, list[int]] = {}
    for card_id, level in levels.items():
        by_level.setdefault(level, []).append(card_id)
    ops = [
        StepLevelOp(op="step_level", mapping_ids=card_ids[start:start + MAX_SOURCES], level=level)
        for level, card_ids in by_level.items() for start in range(0, len(card_ids), MAX_SOURCES)
    ]
    if not ops:  # 문서째 보낸 행뿐이다
        raise_rule(422, "row_not_editable", mapping_ids=[])
    return await apply_mapping_ops(session, bundle, body.revision, ops, actor=actor)


# --- 쓰기: 되돌리기 ---


async def find_last_save(session: AsyncSession, bundle_id: int, actor: str) -> BundleEvent | None:
    """부른 사람의 아직 되돌리지 않은 마지막 저장 — JSON 칸을 DB마다 다르게 묻지 않으려 최근 것부터 읽어 고른다. 0016 앞의 저장(schema
    없음 — 묶음 · 마디 id)은 되돌릴 행이 이미 없어 건너뛴다."""
    events = await session.scalars(
        select(BundleEvent)
        .where(BundleEvent.bundle_id == bundle_id, BundleEvent.actor == actor, BundleEvent.kind == EVENT_SAVE)
        .order_by(BundleEvent.id.desc())
        .limit(MAX_UNDO_SCAN)
        .execution_options(populate_existing=True)
    )
    return next((event for event in events if not event.payload.get("undone") and _is_current_schema(event.payload)), None)


async def _has_lost_references(session: AsyncSession, bundle_id: int, snapshots: Sequence[dict[str, Any]]) -> bool:
    """되살릴 행이 가리키는 As-is 대상이나 To-be 문단 · 줄이 그 사이 지워졌거나 더는 이 묶음의 읽은 To-be가 아닌가(문서를 지우거나 다시 읽음,
    "Is this To-be?"에 Move — id는 그대로 As-is가 된다, 검토 M1). 저장 검사(_check_target_paragraphs · _check_target_lines)와 같은 조건이다."""
    keys = {(snapshot["source_kind"], snapshot["source_id"]) for snapshot in snapshots}
    if await _find_missing_sources(session, bundle_id, keys) is not None:
        return True
    paragraph_ids = {snapshot["target_paragraph_id"] for snapshot in snapshots if snapshot["target_paragraph_id"] is not None}
    if paragraph_ids:
        alive = await session.scalar(
            select(func.count(DocParagraph.id))
            .join(Document, Document.id == DocParagraph.document_id)
            .where(DocParagraph.id.in_(paragraph_ids), *_is_ready_tobe(bundle_id))
        )
        if alive != len(paragraph_ids):
            return True
    line_ids = {snapshot["target_line_id"] for snapshot in snapshots if snapshot.get("target_line_id") is not None}
    if line_ids:  # 붙이기 · 표 다시 읽기로 사라졌거나 숨은 줄(숨은 줄에는 매핑이 없어야 한다 — 숨기기가 지운다)
        alive = await session.scalar(
            select(func.count(DocLine.id))
            .join(Document, Document.id == DocLine.document_id)
            .where(DocLine.id.in_(line_ids), DocLine.hidden.is_(False), *_is_ready_tobe(bundle_id))
        )
        return alive != len(line_ids)
    return False


async def _is_object_send_save(session: AsyncSession, bundle_id: int, actor: str, save_event_id: int) -> bool:
    """그 저장이 아직 되돌리지 않은 게이트 보내기 안의 것인가 — 매핑만 되돌리면 오브젝트만 남고 그 게이트는 다시 되돌리지 못한다(검토 F5)."""
    events = await session.scalars(
        select(BundleEvent)
        .where(BundleEvent.bundle_id == bundle_id, BundleEvent.actor == actor, BundleEvent.kind == EVENT_OBJECT_SEND)
        .order_by(BundleEvent.id.desc()).limit(MAX_UNDO_SCAN)
    )
    return any(event.payload.get("save_event_id") == save_event_id and not event.payload.get("undone") for event in events)


async def undo_mappings(
    session: AsyncSession, bundle: Bundle, *, revision: int, actor: str, event_id: int | None = None, inside_object_send: bool = False
) -> MappingWriteOut:
    """부른 사람의 마지막 저장을 되돌린다(N9-R5) — 그 저장이 건드린 As-is 대상의 행을 저장 앞의 값으로 되살린다.

    그 대상의 지금 행이 그 저장이 남긴 값과 다르면(다른 사람이 그 뒤에 고쳤다) 409 undo_conflict. 그 저장이 게이트 보내기 안의 것이면
    409 undo_conflict(object_send) — 게이트 되돌리기(undo_object_send, inside_object_send=True)가 오브젝트와 함께 되돌린다. 되돌린 저장에는 표시를 남겨
    두 번 되돌리지 않는다 — 다음 되돌리기는 그 앞의 저장으로 간다. 다시 하기는 없다.
    """
    await lock_bundle(session, bundle)
    check_revision("bundle", bundle.id, revision, bundle.revision)
    event = await find_last_save(session, bundle.id, actor)
    if event is None:
        raise_rule(422, "nothing_to_undo")
    if event_id is not None and event.id != event_id:
        raise_rule(409, "undo_conflict", reason="other_save", event_id=event.id)  # 그 저장은 이미 되돌렸거나 뒤에 내 저장이 더 있다
    if not inside_object_send and await _is_object_send_save(session, bundle.id, actor, event.id):
        raise_rule(409, "undo_conflict", reason="object_send", event_id=event.id)  # 화면은 게이트 되돌리기(POST /object-sends/undo)로 넘긴다
    payload = event.payload
    keys: list[SourceKey] = [(kind, source_id) for kind, source_id in payload["sources"]]
    rows = await _load_source_rows(session, bundle.id, keys)
    current = [_snapshot(row) for row in _sort_rows(rows)]
    if sorted(map(_pick_compared, current)) != sorted(map(_pick_compared, payload["after"])):
        raise_rule(409, "undo_conflict", event_id=event.id)
    before: list[dict[str, Any]] = payload["before"]
    # 0017 앞의 저장은 N/A 행을 품을 수 있다 — 그 대상 종류는 없어져 되살리지 못한다
    is_gone_kind = any(snapshot["target_kind"] not in MAPPING_TARGET_KINDS for snapshot in before)
    if is_gone_kind or await _has_lost_references(session, bundle.id, before):
        raise_rule(409, "undo_conflict", event_id=event.id)
    for found in rows.values():
        for row in found:
            await session.delete(row)
    await session.flush()
    restored = [restore_mapping(bundle.id, snapshot, actor=actor) for snapshot in before]
    session.add_all(restored)
    event.payload = {**payload, "undone": True}
    if payload.get("reset"):  # 초기화를 Ctrl+Z로 되돌렸다 — 초기화 창에서 한 번 더 되돌릴 것이 없다
        await session.execute(delete(BundleResetState).where(BundleResetState.bundle_id == bundle.id, BundleResetState.event_id == event.id))
    bundle.revision += 1
    record_event(
        session, bundle_id=bundle.id, actor=actor, kind=EVENT_UNDO,
        payload={"event_id": event.id, "sources": payload["sources"], "rows": len(before), "schema": MAPPING_EVENT_SCHEMA},
    )
    await session.flush()
    await _refresh_touched_examples(session, bundle.id, keys)
    return await _build_write_out(session, bundle, keys, current, restored)


# --- 문서를 지우거나 다시 읽을 때 ---


def _build_source_filter(model: type[Mapping], document_id: int) -> Any:
    """As-is 대상이 그 문서 · 그 문서의 문단 · 줄인 행."""
    return or_(
        and_(model.source_kind == SOURCE_DOCUMENT, model.source_id == document_id),
        and_(
            model.source_kind == SOURCE_PARAGRAPH,
            model.source_id.in_(select(DocParagraph.id).where(DocParagraph.document_id == document_id)),
        ),
        and_(
            model.source_kind == SOURCE_LINE,
            model.source_id.in_(select(DocLine.id).where(DocLine.document_id == document_id)),
        ),
    )


def _build_document_filter(document_id: int) -> Any:
    """그 문서를 가리키는 매핑 — As-is 쪽(문서 · 그 문서의 문단 · 줄)과 To-be 쪽(그 문서의 문단 · 줄로 간 행)."""
    return or_(
        _build_source_filter(Mapping, document_id),
        Mapping.target_paragraph_id.in_(select(DocParagraph.id).where(DocParagraph.document_id == document_id)),
        Mapping.target_line_id.in_(select(DocLine.id).where(DocLine.document_id == document_id)),
    )


async def count_document_mappings(session: AsyncSession, document: Document) -> int:
    """문서를 지우거나 쪽을 바꾸면 함께 지워지는 매핑 수(N2-R10). 다시 읽기는 남는 행이 있어 따로 센다(documents.plan_reread)."""
    return await session.scalar(
        select(func.count()).select_from(Mapping)
        .where(Mapping.bundle_id == document.bundle_id, _build_document_filter(document.id))
    ) or 0


async def delete_document_mappings(session: AsyncSession, document: Document, *, closed_by: str) -> set[SourceKey]:
    """그 문서를 가리키는 매핑을 지운다 — As-is 쪽 대상은 FK가 아니라 DB가 따라 지우지 않는다(To-be 문단으로 간 행은 FK CASCADE도
    있지만 지운 대상을 기록에 남기려 여기서 먼저 지운다).

    지운 행이 닿던 As-is 문단의 예시도 새로 고친다. 지운 행의 As-is 대상을 돌려준다 — To-be 문서면 지우기 · 쪽 바꾸기 기록이 Target
    removed 까닭(D25)의 재료로 싣는다. 되돌릴 수 없게 된 저장은 되돌리기 차례에서 뺀다(closed_by는 그 까닭인 기록 종류) — 줄 · 문단이
    아직 있을 때 부른다.
    """
    keys = {
        (row.source_kind, row.source_id)
        for row in await session.execute(
            select(Mapping.source_kind, Mapping.source_id)
            .where(Mapping.bundle_id == document.bundle_id, _build_document_filter(document.id))
        )
    }
    await session.execute(
        delete(Mapping).where(Mapping.bundle_id == document.bundle_id, _build_document_filter(document.id))
    )
    if keys:
        await session.flush()
        await _refresh_touched_examples(session, document.bundle_id, keys)
    loss = DocumentLoss(
        keys=frozenset({*keys, (SOURCE_DOCUMENT, document.id)}),
        paragraph_ids=frozenset(await session.scalars(select(DocParagraph.id).where(DocParagraph.document_id == document.id))),
        line_ids=frozenset(await session.scalars(select(DocLine.id).where(DocLine.document_id == document.id))),
    )
    await close_broken_undo(session, document, loss, closed_by=closed_by)
    return keys


async def list_document_rows(session: AsyncSession, document: Document) -> list[CarriedRow]:
    """그 문서를 가리키는 매핑 행(표시까지) — 다시 읽기가 남는지 가르는 재료(carry_rules.split_rows)."""
    is_line, is_paragraph = Mapping.source_kind == SOURCE_LINE, Mapping.source_kind == SOURCE_PARAGRAPH
    return [
        CarriedRow(*row)
        for row in await session.execute(
            select(
                Mapping.id, Mapping.source_kind, Mapping.source_id, Mapping.target_kind, Mapping.target_paragraph_id, Mapping.target_line_id,
                DocLine.paragraph_id, func.coalesce(DocLine.document_id, DocParagraph.document_id),
            )
            .join(DocLine, and_(is_line, DocLine.id == Mapping.source_id), isouter=True)
            .join(DocParagraph, and_(is_paragraph, DocParagraph.id == Mapping.source_id), isouter=True)
            .where(Mapping.bundle_id == document.bundle_id, _build_document_filter(document.id)).order_by(Mapping.id)
        )
    ]


async def delete_mapping_rows(session: AsyncSession, mapping_ids: Sequence[int]) -> None:
    """다시 읽기에서 남지 않는 행을 지운다 — 예시는 줄 · 문단을 다시 쓴 뒤 refresh_reread_examples가 한 번에 맞춘다."""
    for start in range(0, len(mapping_ids), MAX_IN_PARAMS):
        await session.execute(delete(Mapping).where(Mapping.id.in_(mapping_ids[start:start + MAX_IN_PARAMS])))


async def close_broken_undo(session: AsyncSession, document: Document, loss: DocumentLoss, *, closed_by: str) -> None:
    """문서를 다시 읽거나 지우거나 쪽을 바꿔 되돌릴 수 없게 된 저장 · 표 그림 보내기를 되돌리기 차례에서 뺀다(모든 사람의 것) — 그대로
    두면 그 기록이 맨 앞에서 늘 409라 그 앞의 멀쩡한 저장까지 되돌리지 못한다. 되돌린 기록과 같은 표시(undone)에 까닭(closed_by)을 더한다."""
    events = {
        event.id: event
        for event in await session.scalars(
            select(BundleEvent)
            .where(BundleEvent.bundle_id == document.bundle_id, BundleEvent.kind.in_((EVENT_SAVE, EVENT_OBJECT_SEND)))
            .execution_options(populate_existing=True)
        )
        if not event.payload.get("undone") and (event.kind == EVENT_OBJECT_SEND or _is_current_schema(event.payload))
    }
    saves = {event_id: event.payload for event_id, event in events.items() if event.kind == EVENT_SAVE}
    sends = {event_id: event.payload for event_id, event in events.items() if event.kind == EVENT_OBJECT_SEND}
    for event_id in find_broken_undo(saves, sends, document.id, loss):
        events[event_id].payload = {**events[event_id].payload, "undone": True, "closed_by": closed_by}


async def refresh_reread_examples(
    session: AsyncSession, document: Document, rows: Iterable[CarriedRow], old_paragraph_ids: Collection[int]
) -> None:
    """다시 읽은 뒤 AI 순위 예시를 맞춘다(N12-R1) — As-is 문서면 그 문서의 문단 전부와 사라진 문단, To-be 문서면 그 문서로 갔던 매핑의
    As-is 문단(남은 행도 — 예시에 To-be 라벨 · 첫 줄이 든다)."""
    if document.side == ASIS_SIDE:
        await refresh_document_examples(session, document.bundle_id, document.id, old_paragraph_ids)
        return
    await refresh_source_examples(session, document.bundle_id, {(row.source_kind, row.source_id) for row in rows})


async def refresh_source_examples(session: AsyncSession, bundle_id: int, keys: Collection[SourceKey]) -> None:
    """그 As-is 대상들이 닿는 문단의 예시를 새로 고친다."""
    if keys:
        await _refresh_touched_examples(session, bundle_id, keys)


# --- 행 스냅숏 (옛 As-is · To-be 손질이 매핑 이동을 기록하고 되돌린다 — 스텝 4가 문단 조작으로 바꾼다) ---


def snapshot_mapping(row: Mapping) -> dict[str, Any]:
    """기록에 남기는 행의 값 — 저장 기록(mappings.save)과 같은 꼴이라 두 되돌리기가 같은 값을 견준다."""
    return _snapshot(row)


async def list_source_snapshots(session: AsyncSession, bundle_id: int, keys: Collection[SourceKey]) -> list[dict[str, Any]]:
    """그 As-is 대상들의 지금 행 스냅숏 — To-be 합치기가 고친 직후 그 대상들의 모습을 남기고, 되돌리기가 그사이 바뀌었는지 견준다."""
    return [_snapshot(row) for row in _sort_rows(await _load_source_rows(session, bundle_id, keys))]


def is_same_mapping(left: dict[str, Any], right: dict[str, Any]) -> bool:
    """두 스냅숏이 같은 행 값인가 — 되돌리기 전에 그 행이 그사이 바뀌지 않았는지 본다."""
    return _pick_compared(left) == _pick_compared(right)


def restore_mapping(bundle_id: int, snapshot: dict[str, Any], *, actor: str, source_id: int | None = None) -> Mapping:
    """스냅숏의 행을 제 id로 되살린다(세션에 더하는 것은 부르는 쪽). source_id를 주면 그 대상으로 — 다시 생긴 대상의 id가 달라졌을 때."""
    return Mapping(
        id=snapshot["id"], bundle_id=bundle_id, source_kind=snapshot["source_kind"],
        source_id=snapshot["source_id"] if source_id is None else source_id, target_kind=snapshot["target_kind"],
        target_paragraph_id=snapshot["target_paragraph_id"], target_line_id=snapshot.get("target_line_id"),
        position=snapshot["position"], justification_extra=snapshot["justification_extra"],
        unchanged_override=snapshot["unchanged_override"], origin=snapshot["origin"],
        created_by=snapshot["created_by"], created_at=datetime.fromisoformat(snapshot["created_at"]), updated_by=actor,
        **{name: snapshot.get(name, default) for name, default in _WRITTEN_DEFAULTS.items() if name != "change_summary_at"},
        change_summary_at=datetime.fromisoformat(at) if (at := snapshot.get("change_summary_at")) else None,
    )
