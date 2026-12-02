"""SOP 재구성 ORM 모델 — 묶음·문서·추출·단위·판단·새 문서 문장, AI 작업·제안·지침·임베딩 (모델을 바꾸면 Alembic 리비전이 필요하다)."""

from collections.abc import Sequence
from datetime import datetime
from uuid import uuid4

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    false,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models import Base, _now
from app.sop.bundle_code import format_bundle_code
from app.sop.constants import (
    AI_ADOPTIONS,
    AI_JOB_KINDS,
    AI_JOB_STATUSES,
    AI_PRIORITY_USER,
    AI_SUGGESTION_RESULTS,
    BUNDLE_STATUSES,
    MEMBER_ROLES,
    NUMBER_STYLES,
    NUMBERED,
    OUTLINE_KINDS,
    OUTLINE_ORIGINS,
    STATUSES,
)
from app.sop.segment import RULE_LEGACY


def _build_in_check(column: str, values: Sequence[str]) -> str:
    """`column IN ('a', 'b')` 조건식 — 코드 값 튜플이 CHECK 제약의 단일 소스가 되게 한다."""
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


# --- 묶음 ---


class Bundle(Base):
    """묶음 — 옛 SOP들과 새 문서들을 함께 다루는 작업 단위. 멤버만 열 수 있다."""

    __tablename__ = "bundles"
    __table_args__ = (CheckConstraint(_build_in_check("status", BUNDLE_STATUSES), name="status"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="in_progress")
    # 합성 데이터 묶음 표시 — 실제 SOP와 섞이지 않게 한다
    is_synthetic: Mapped[bool] = mapped_column(Boolean, default=False)
    # 의미 검토 확인 상태({SEMANTIC_CHECK_KEYS 키: 확인 정보})
    semantic_checks: Mapped[dict] = mapped_column(JSON, default=dict)
    # 낙관적 동시성 — 올리는 변경의 범위는 설계 §6.13
    revision: Mapped[int] = mapped_column(Integer, default=1)
    created_by: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)

    @property
    def code(self) -> str:
        """화면·API가 쓰는 순차 코드(BND-0013) — id에서 만든다."""
        return format_bundle_code(self.id)


class BundleMember(Base):
    """묶음 멤버 — (묶음, loginId)가 키, 역할은 author|reviewer."""

    __tablename__ = "bundle_members"
    __table_args__ = (CheckConstraint(_build_in_check("role", MEMBER_ROLES), name="role"),)

    bundle_id: Mapped[int] = mapped_column(ForeignKey("bundles.id", ondelete="CASCADE"), primary_key=True)
    # "내 묶음" 조회는 (bundle_id, login_id) PK를 못 타서 login_id 단독 인덱스가 필요하다
    login_id: Mapped[str] = mapped_column(String(100), primary_key=True, index=True)
    role: Mapped[str] = mapped_column(String(10))
    added_by: Mapped[str] = mapped_column(String(100))
    added_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class BundleEvent(Base):
    """묶음 변경 기록 — 멤버·상태·삭제 판단 같은 사람이 남긴 결정의 이력(원문 글자는 담지 않는다)."""

    __tablename__ = "bundle_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    bundle_id: Mapped[int] = mapped_column(ForeignKey("bundles.id", ondelete="CASCADE"), index=True)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
    actor: Mapped[str] = mapped_column(String(100))
    action: Mapped[str] = mapped_column(String(40))
    target_type: Mapped[str] = mapped_column(String(30), default="")
    target_ids: Mapped[list] = mapped_column(JSON, default=list)
    reason: Mapped[str] = mapped_column(Text, default="")
    # 바뀐 값의 전/후(이름·설명·시험용 표시, 멤버) — SOP 원문 글자는 담지 않는다. 지난 사건은 빈 객체
    detail: Mapped[dict] = mapped_column(JSON, default=dict)


class BundleDeletionRecord(Base):
    """묶음 삭제 기록 — 묶음이 지워져도 남아야 하므로 bundle_id는 FK가 아니다."""

    __tablename__ = "bundle_deletion_records"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    bundle_id: Mapped[int] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(String(200))
    actor: Mapped[str] = mapped_column(String(100))
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


# --- 새 문서(To-Be) 목록 ---


class TargetDoc(Base):
    """새 문서 — 묶음 안의 SOP 또는 WI. WI는 부모 SOP를 가리킬 수 있다."""

    __tablename__ = "target_docs"
    __table_args__ = (UniqueConstraint("bundle_id", "code"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    bundle_id: Mapped[int] = mapped_column(ForeignKey("bundles.id", ondelete="CASCADE"), index=True)
    code: Mapped[str] = mapped_column(String(100))
    title: Mapped[str] = mapped_column(String(500), default="")
    doc_type: Mapped[str] = mapped_column(String(3))
    # ondelete 미지정(NO ACTION) — RESTRICT는 즉시 검사라 묶음 CASCADE가 부모 SOP를 WI보다 먼저 지우면 실패한다
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("target_docs.id"), default=None)
    entrance: Mapped[str] = mapped_column(String(6))
    is_equipment_sop: Mapped[bool] = mapped_column(Boolean, default=False)
    order_index: Mapped[int] = mapped_column(Integer, default=0)
    # 사람이 순서를 직접 바꿨으면 자동 정렬이 덮어쓰지 않는다
    manual_order: Mapped[bool] = mapped_column(Boolean, default=False)


class OutlineStandardItem(Base):
    """SOP 표준 골격의 항목 — 새 SOP 문서가 복사해 가는 본. 위계는 키의 점으로 적는다(부모 = 마지막 점 앞)."""

    __tablename__ = "outline_standard_items"
    __table_args__ = (
        CheckConstraint(_build_in_check("kind", OUTLINE_KINDS), name="kind"),
        CheckConstraint(_build_in_check("default_style", NUMBER_STYLES), name="default_style"),
    )

    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    order_index: Mapped[int] = mapped_column(Integer)
    title_en: Mapped[str] = mapped_column(String(200))
    title_ko: Mapped[str] = mapped_column(String(200), default="")
    kind: Mapped[str] = mapped_column(String(16))
    is_required: Mapped[bool] = mapped_column(Boolean, default=True)
    default_style: Mapped[str] = mapped_column(String(8), default=NUMBERED)
    # 빈 글이면 하위 번호가 "부모.n", "Appendix"면 "Appendix n."
    child_prefix: Mapped[str] = mapped_column(String(40), default="")
    suggestions: Mapped[list] = mapped_column(JSON, default=list)  # 권장 이름(범주·절 이름)


class TargetDocOutlineItem(Base):
    """SOP 문서의 골격 사본 한 항목 — 문서를 만들 때 표준에서 복사하고, 그 뒤로는 표준이 바뀌어도 그대로다.

    새 문장의 자리(target_sentences.slot_key)와 N/A(target_doc_na_slots.slot_key)가 이 표의 key를 가리킨다(FK는 없다).
    """

    __tablename__ = "target_doc_outline_items"
    __table_args__ = (
        CheckConstraint(_build_in_check("kind", OUTLINE_KINDS), name="kind"),
        CheckConstraint(_build_in_check("default_style", NUMBER_STYLES), name="default_style"),
        CheckConstraint(_build_in_check("origin", OUTLINE_ORIGINS), name="origin"),
    )

    target_doc_id: Mapped[int] = mapped_column(ForeignKey("target_docs.id", ondelete="CASCADE"), primary_key=True)
    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    order_index: Mapped[int] = mapped_column(Integer)
    title_en: Mapped[str] = mapped_column(String(200))
    title_ko: Mapped[str] = mapped_column(String(200), default="")
    kind: Mapped[str] = mapped_column(String(16))
    is_required: Mapped[bool] = mapped_column(Boolean, default=True)
    default_style: Mapped[str] = mapped_column(String(8), default=NUMBERED)
    child_prefix: Mapped[str] = mapped_column(String(40), default="")
    origin: Mapped[str] = mapped_column(String(8), default="standard")
    is_removed: Mapped[bool] = mapped_column(Boolean, default=False)  # 표준에서 벗어나 뺀 항목 — 줄은 남기고 읽을 때 건너뛴다
    deviation_reason: Mapped[str | None] = mapped_column(Text, default=None)


class TargetDocNaSlot(Base):
    """SOP 일곱 칸 중 사람이 "해당 없음"으로 표시한 칸 — 사유와 표시한 사람을 남긴다."""

    __tablename__ = "target_doc_na_slots"

    target_doc_id: Mapped[int] = mapped_column(ForeignKey("target_docs.id", ondelete="CASCADE"), primary_key=True)
    slot_key: Mapped[str] = mapped_column(String(100), primary_key=True)
    reason: Mapped[str] = mapped_column(Text)
    set_by: Mapped[str] = mapped_column(String(100))
    set_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class WiStep(Base):
    """WI 단계(번호별 제목) — 단계 안의 문장은 target_sentences.wi_step이 가리킨다."""

    __tablename__ = "wi_steps"

    target_doc_id: Mapped[int] = mapped_column(ForeignKey("target_docs.id", ondelete="CASCADE"), primary_key=True)
    step_no: Mapped[int] = mapped_column(Integer, primary_key=True)
    title: Mapped[str] = mapped_column(String(500), default="")


# --- 문서·추출 ---


class Document(Base):
    """업로드한 문서 한 건. side=old(옛 SOP)|new(이미 있는 새 문서). 같은 묶음에 같은 파일 내용은 한 번만."""

    __tablename__ = "documents"
    __table_args__ = (UniqueConstraint("bundle_id", "sha256"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    bundle_id: Mapped[int] = mapped_column(ForeignKey("bundles.id", ondelete="CASCADE"), index=True)
    side: Mapped[str] = mapped_column(String(3))
    file_name: Mapped[str] = mapped_column(String(255))
    file_format: Mapped[str] = mapped_column(String(4))
    size_bytes: Mapped[int] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String(64))
    doc_code: Mapped[str] = mapped_column(String(100), default="")
    doc_version: Mapped[str] = mapped_column(String(50), default="")
    title: Mapped[str] = mapped_column(String(500), default="")
    language_layout: Mapped[str] = mapped_column(String(20), default="ko_en_interleaved")
    status: Mapped[str] = mapped_column(String(10))
    status_reason: Mapped[str] = mapped_column(String(40), default="")
    # 새 문서(side=new)가 가리키는 새 문서 목록 항목 — 목록 항목이 먼저 지워져도 문서는 남는다
    target_doc_id: Mapped[int | None] = mapped_column(
        ForeignKey("target_docs.id", ondelete="SET NULL"), unique=True, default=None
    )
    revision: Mapped[int] = mapped_column(Integer, default=1)
    uploaded_by: Mapped[str] = mapped_column(String(100))
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class DocumentFile(Base):
    """원본 파일 바이트 — 만든 뒤 바꾸지 않는다. 목록 조회가 바이트를 끌고 오지 않게 documents와 분리했다."""

    __tablename__ = "document_files"

    document_id: Mapped[int] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), primary_key=True)
    content: Mapped[bytes] = mapped_column(LargeBinary)


class Extraction(Base):
    """추출 한 회차 — 문서를 블록·표로 풀어낸 결과의 묶음. 추출기 버전을 남겨 재추출을 구분한다."""

    __tablename__ = "extractions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), index=True)
    extractor_version: Mapped[str] = mapped_column(String(20))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # 머리글·바닥글·각주 같은 보조 영역 추출 결과 상태
    aux_status: Mapped[str] = mapped_column(String(10))
    aux_detail: Mapped[str] = mapped_column(String(100), default="")
    # 쪼개기 규칙 번호(segment.RULE_*) — 이 추출의 단위를 만든 규칙이고, 단위를 다시 만드는 편집도 이것을 쓴다
    split_rule: Mapped[int] = mapped_column(Integer, default=RULE_LEGACY, server_default="1")


class SourceTable(Base):
    """원문 표 — 중첩 표는 parent_table_id로 이어진다. is_layout은 레이아웃용 표(표마다 전환)."""

    __tablename__ = "source_tables"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    extraction_id: Mapped[int] = mapped_column(ForeignKey("extractions.id", ondelete="CASCADE"), index=True)
    table_index: Mapped[int] = mapped_column(Integer)
    parent_table_id: Mapped[int | None] = mapped_column(
        ForeignKey("source_tables.id", ondelete="CASCADE"), default=None
    )
    part: Mapped[str] = mapped_column(String(10))
    xml_path: Mapped[str] = mapped_column(String(500))
    n_rows: Mapped[int] = mapped_column(Integer)
    n_cols: Mapped[int] = mapped_column(Integer)
    is_layout: Mapped[bool] = mapped_column(Boolean, default=False)
    # 표 꼴 신호(extract.types.ExtractedTable.signals) — 신호가 없거나 추출기 5 전의 추출이면 NULL
    signals: Mapped[dict | None] = mapped_column(JSON(none_as_null=True), default=None)


class TableCounterpart(Base):
    """사람이 정한 영어 표의 짝 한글 표(11-23 명세 D2-R3) — 표마다 한 행. source_table_id가 NULL이면 "짝 없음"으로 정했다."""

    __tablename__ = "table_counterparts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    extraction_id: Mapped[int] = mapped_column(ForeignKey("extractions.id", ondelete="CASCADE"), index=True)
    table_id: Mapped[int] = mapped_column(ForeignKey("source_tables.id", ondelete="CASCADE"), unique=True)
    # SET NULL이 아니라 CASCADE — 짝 표가 사라지면 "짝 없음"으로 바뀌지 않고 정한 것이 없어진다(다시 점수로 고른다)
    source_table_id: Mapped[int | None] = mapped_column(
        ForeignKey("source_tables.id", ondelete="CASCADE"), index=True, default=None
    )
    decided_by: Mapped[str] = mapped_column(String(100))
    decided_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class SourceBlock(Base):
    """원문 블록 — 문단·표 칸·그림 하나. text는 만든 뒤 바꾸지 않는다(원문 불변)."""

    __tablename__ = "source_blocks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    extraction_id: Mapped[int] = mapped_column(ForeignKey("extractions.id", ondelete="CASCADE"), index=True)
    seq: Mapped[int] = mapped_column(Integer)
    part: Mapped[str] = mapped_column(String(10))
    kind: Mapped[str] = mapped_column(String(12))
    text: Mapped[str] = mapped_column(Text)
    xml_path: Mapped[str] = mapped_column(String(500))
    page: Mapped[int | None] = mapped_column(Integer, default=None)
    # 쪽 번호를 어떻게 알았는지(문서가 적은 값인지 추정인지) — 화면이 신뢰도를 다르게 보인다
    page_basis: Mapped[str] = mapped_column(String(10))
    section_label: Mapped[str] = mapped_column(String(200), default="")
    heading_level: Mapped[int | None] = mapped_column(Integer, default=None)
    table_id: Mapped[int | None] = mapped_column(
        ForeignKey("source_tables.id", ondelete="CASCADE"), index=True, default=None
    )
    row_index: Mapped[int | None] = mapped_column(Integer, default=None)
    col_index: Mapped[int | None] = mapped_column(Integer, default=None)
    grid_span: Mapped[int] = mapped_column(Integer, default=1)
    row_span: Mapped[int] = mapped_column(Integer, default=1)
    image_part: Mapped[str | None] = mapped_column(String(200), default=None)
    flags: Mapped[list] = mapped_column(JSON, default=list)
    # 블록 신호(extract.types.ExtractedBlock.signals) — 신호가 없거나 추출기 5 전의 추출이면 NULL
    signals: Mapped[dict | None] = mapped_column(JSON(none_as_null=True), default=None)


class ExtractionWarning(Base):
    """추출 경고 — needs_ack인 경고는 사람이 확인해야 다음 단계로 넘어간다."""

    __tablename__ = "extraction_warnings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    extraction_id: Mapped[int] = mapped_column(ForeignKey("extractions.id", ondelete="CASCADE"), index=True)
    # 0006에서 20 → 40 — 누락 의심이 잘렸다는 경고 "missing_text_truncated"(22자)가 들어가게
    kind: Mapped[str] = mapped_column(String(40))
    block_id: Mapped[int | None] = mapped_column(
        ForeignKey("source_blocks.id", ondelete="CASCADE"), index=True, default=None
    )
    detail: Mapped[dict] = mapped_column(JSON, default=dict)
    needs_ack: Mapped[bool] = mapped_column(Boolean)
    acked_by: Mapped[str | None] = mapped_column(String(100), default=None)
    acked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    ack_note: Mapped[str] = mapped_column(Text, default="")


# --- 단위·판단 ---


class Unit(Base):
    """원문 블록 위의 범위 단위 — 문장·제목·그림·표·표 행·칸 문장. local_no는 추출 안에서 다시 쓰지 않는다."""

    __tablename__ = "units"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    extraction_id: Mapped[int] = mapped_column(ForeignKey("extractions.id", ondelete="CASCADE"), index=True)
    local_no: Mapped[int] = mapped_column(Integer)
    kind: Mapped[str] = mapped_column(String(14))
    spans: Mapped[list] = mapped_column(JSON)
    text: Mapped[str] = mapped_column(Text)
    lang: Mapped[str] = mapped_column(String(7))
    table_id: Mapped[int | None] = mapped_column(
        ForeignKey("source_tables.id", ondelete="CASCADE"), index=True, default=None
    )
    row_index: Mapped[int | None] = mapped_column(Integer, default=None)
    # 칸 문장이 따르는 표 단위 — 그 단위가 지워지면 그룹만 풀린다
    group_unit_id: Mapped[int | None] = mapped_column(
        ForeignKey("units.id", ondelete="SET NULL"), index=True, default=None
    )
    status: Mapped[str] = mapped_column(String(8), default="active")
    boundary_confirmed: Mapped[bool] = mapped_column(Boolean, default=False)
    # 정렬 키 — 첫 범위의 블록 seq와 블록 안 시작 위치(표 단위는 pos_start=-1)
    pos_seq: Mapped[int] = mapped_column(Integer)
    pos_start: Mapped[int] = mapped_column(Integer)
    # 문단 번호(numbering.py) — 읽은 값·출처(auto | typed | cell | pair)·text 앞에서 번호가 차지한 글자 수는 범위와 추출 신호에서 나온 값이고,
    # number_set만 사람이 고친다(NULL 고치지 않음, "" 번호 없음). 번호는 범위로 표시할 뿐 text에서 빼지 않는다.
    # pair는 번호 없는 바꾼 조항이 앞 다른 언어 조항에서 물려받은 번호다(F8b, 범위 없음)
    number_read: Mapped[str | None] = mapped_column(String(40), default=None)
    number_source: Mapped[str | None] = mapped_column(String(5), default=None)
    number_len: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    number_set: Mapped[str | None] = mapped_column(String(40), default=None)
    # 잡음 표시(noise.NOISE_KINDS) — 저절로 삭제된 줄(목차 · 본문 앞부분 · 개정 이력)이라 배정 줄·남은 수에서 빠지고 결과물에는 삭제 줄로 남는다.
    # 결정 행이 아니라 표시다(사람이 확정한 것처럼 꾸미지 않는다). 단위를 만들 때 붙이고, 편집 clear_noise · start_body가 바꾼다
    noise_kind: Mapped[str | None] = mapped_column(String(8), default=None)
    # 저절로 삭제된 줄에 사람이 적은 사유 — 빈 글이면 종류마다 정한 문구(output_labels). 표시를 비우면 함께 비운다
    noise_reason: Mapped[str] = mapped_column(Text, default="", server_default="")
    # 제목 스타일 줄을 문장으로 바꾼 문장 단위(F8b) — 처음 쪼개기(제목답지 않은 조항)와 편집 set_heading이 단다. 화면의 "제목으로
    # 되돌리기"·묶음 머리, 조항마다 1:1 짝(units._find_code_pairs), 번호 물려받기, 타자 번호를 처음부터 번호로 보기(numbering)가 읽는다
    from_heading: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    # 캡션 하나를 같이 쓰는 그림 묶음(F7 ⑥) — 그림 단위가 그 묶음의 첫 그림(캡션을 가진 그림)을 가리킨다. 첫 그림 자신과 묶이지 않은 그림은 NULL.
    # 편집 group_figures·ungroup_figures가 이 열만 바꾸고 unit_edits.figure_changes에 적어 되돌린다
    caption_figure_id: Mapped[int | None] = mapped_column(ForeignKey("units.id", ondelete="SET NULL"), default=None)
    # 짝 카드 안 순서(pair_order.py) — 편집 reorder_pair가 구성원마다 0부터 매기고 unit_edits.pair_seq_changes에 적어 되돌린다.
    # NULL이면 원문 순서. 구성원 모두가 값을 갖고 겹치지 않을 때만 따른다(짝이 바뀌어 남은 값은 무시된다). 원문 글자 자리는 그대로다
    pair_seq: Mapped[int | None] = mapped_column(Integer, default=None)
    # 벗긴 표 덩이 안 줄 순서(unwrap_order.py) — 편집 reorder_unwrapped가 덩이의 줄마다 0부터 매기고 unit_edits.unwrap_seq_changes에 적어 되돌린다.
    # 나누기 · 합치기의 조각은 옛 줄(합치기는 첫 줄)의 값을 물려받는다. NULL이면 원문 순서에서 바로 앞 줄의 값을 빌린다. 다시 표로 묶으면 비운다
    unwrap_seq: Mapped[int | None] = mapped_column(Integer, default=None)
    # 들여쓰기 차이(B8 항목 7) — 화면이 셈한 단계(번호 깊이 · 기호 단계 · 앞 줄 단계)에 더하는 값이다(상대 값이라 위 번호 줄이 옮기면 따라간다).
    # 편집 set_indents와 set_number(기호 고를 때 위로 맞춤)가 바꾸고 unit_edits.indent_changes에 적어 되돌린다. 나누기 · 합치기의 조각은 옛 줄의 값을 물려받는다
    indent_shift: Mapped[int] = mapped_column(Integer, default=0, server_default="0")


class UnitEdit(Base):
    """쪼개기 편집 이력 — 되돌리기·다시 하기가 이 기록을 거꾸로/앞으로 적용한다."""

    __tablename__ = "unit_edits"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), index=True)
    seq: Mapped[int] = mapped_column(Integer)
    op: Mapped[str] = mapped_column(String(24))
    payload: Mapped[dict] = mapped_column(JSON)
    created_unit_ids: Mapped[list] = mapped_column(JSON, default=list)
    retired_unit_ids: Mapped[list] = mapped_column(JSON, default=list)
    regrouped: Mapped[dict] = mapped_column(JSON, default=dict)
    lang_changes: Mapped[dict] = mapped_column(JSON, default=dict)
    layout_changes: Mapped[dict] = mapped_column(JSON, default=dict)
    # 번호 고침(set_number) — {"units": {단위: [전, 후 number_set]}, "sections": [[첫 블록 seq, 끝 seq, 전, 후 절 이름]]}. 다른 편집은 NULL
    number_changes: Mapped[dict | None] = mapped_column(JSON(none_as_null=True), default=None)
    # 단위 → [지금 잡음 표시, 바꿀 잡음 표시] — 삭제 취소(clear_noise) · 여기부터 본문(start_body)과 그 되돌리기
    noise_changes: Mapped[dict] = mapped_column(JSON, default=dict)
    # 단위 → [지금 사유, 바꿀 사유] — 사유 쓰기(set_noise_reason)와 표시를 비우는 편집, 그 되돌리기. 표시와 따로 바뀌어 noise_changes에 합치지 않는다
    noise_reason_changes: Mapped[dict] = mapped_column(JSON, default=dict)
    # 그림 단위 → [지금 caption_figure_id, 바꿀 caption_figure_id] — 그림 묶기·풀기(group_figures·ungroup_figures)와 그 되돌리기
    figure_changes: Mapped[dict] = mapped_column(JSON, default=dict)
    # 단위 → [지금 pair_seq, 바꿀 pair_seq] — 짝 카드 안 순서 바꾸기(reorder_pair)와 그 되돌리기
    pair_seq_changes: Mapped[dict] = mapped_column(JSON, default=dict)
    # 단위 → [지금 unwrap_seq, 바꿀 unwrap_seq] — 벗긴 표 줄 순서 바꾸기(reorder_unwrapped) · 다시 표로의 비우기와 그 되돌리기
    unwrap_seq_changes: Mapped[dict] = mapped_column(JSON, default=dict)
    # 단위 → [지금 indent_shift, 바꿀 indent_shift] — 들여쓰기(set_indents · set_number의 위로 맞춤)와 그 되돌리기
    indent_changes: Mapped[dict] = mapped_column(JSON, default=dict)
    state: Mapped[str] = mapped_column(String(8), default="applied")
    actor: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class DecisionStep(Base):
    """Assign 되돌리기 한 단계 — 판단 저장 전후의 바뀐 행 스냅숏(snapshot) 또는 Split 편집 기록 가리키기(unit_edit)."""

    __tablename__ = "decision_steps"
    __table_args__ = (Index("ix_decision_steps_session", "bundle_id", "actor", "session_key", "seq"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    bundle_id: Mapped[int] = mapped_column(ForeignKey("bundles.id", ondelete="CASCADE"))
    actor: Mapped[str] = mapped_column(String(100))
    # 화면 세션(탭)마다 기록이 따로다
    session_key: Mapped[str] = mapped_column(String(64))
    seq: Mapped[int] = mapped_column(Integer)
    op: Mapped[str] = mapped_column(String(24))
    kind: Mapped[str] = mapped_column(String(10))
    state: Mapped[str] = mapped_column(String(8), default="applied")
    # 여러 요청으로 나뉜 한 동작(같은 글자 일괄 확정)을 한 단계로 합치는 키
    step_key: Mapped[str | None] = mapped_column(String(64), default=None)
    focus: Mapped[dict] = mapped_column(JSON, default=dict)
    unit_ids: Mapped[list] = mapped_column(JSON, default=list)
    scope_label: Mapped[str | None] = mapped_column(String(200), default=None)
    before: Mapped[dict] = mapped_column(JSON, default=dict)
    after: Mapped[dict] = mapped_column(JSON, default=dict)
    document_id: Mapped[int | None] = mapped_column(
        ForeignKey("documents.id", ondelete="CASCADE"), index=True, default=None
    )
    unit_edit_id: Mapped[int | None] = mapped_column(
        ForeignKey("unit_edits.id", ondelete="SET NULL"), index=True, default=None
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class UnitPair(Base):
    """한/영 짝 — 같은 뜻의 두 언어 단위 묶음. 한쪽 최대 단위 수는 MAX_PAIR_SIDE."""

    __tablename__ = "unit_pairs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(10))
    source: Mapped[str] = mapped_column(String(5))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # 이 짝을 만든 AI 제안 — 제안이 지워져도 짝은 남는다(SET NULL이 이 칸을 찾으므로 인덱스)
    suggestion_id: Mapped[int | None] = mapped_column(
        ForeignKey("ai_suggestions.id", ondelete="SET NULL"), index=True, default=None
    )


class UnitPairMember(Base):
    """짝에 든 단위 — 한 단위는 하나의 짝에만 들어간다(unit_id 유일)."""

    __tablename__ = "unit_pair_members"

    pair_id: Mapped[int] = mapped_column(ForeignKey("unit_pairs.id", ondelete="CASCADE"), primary_key=True)
    unit_id: Mapped[int] = mapped_column(ForeignKey("units.id", ondelete="CASCADE"), primary_key=True, unique=True)


class UnitDecision(Base):
    """옛 문서 단위의 처분과 상태 — 단위마다 정확히 한 행. disposition은 무엇을 하는지, status는 사람이 정했는지."""

    __tablename__ = "unit_decisions"
    __table_args__ = (CheckConstraint(_build_in_check("status", STATUSES), name="status"),)

    unit_id: Mapped[int] = mapped_column(ForeignKey("units.id", ondelete="CASCADE"), primary_key=True)
    bundle_id: Mapped[int] = mapped_column(ForeignKey("bundles.id", ondelete="CASCADE"), index=True)
    disposition: Mapped[str] = mapped_column(String(14), default="unassigned")
    move_target_code: Mapped[str] = mapped_column(String(100), default="")
    reason: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(12), default="unassigned")
    hold_reason: Mapped[str] = mapped_column(Text, default="")
    confirmed_by: Mapped[str | None] = mapped_column(String(100), default=None)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    # 이 처분을 채운 AI 제안 — 채택 여부를 사람이 저장할 때 이 제안에 기록한다(SET NULL이 이 칸을 찾으므로 인덱스)
    suggestion_id: Mapped[int | None] = mapped_column(
        ForeignKey("ai_suggestions.id", ondelete="SET NULL"), index=True, default=None
    )
    revision: Mapped[int] = mapped_column(Integer, default=1)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)


class UnitDecisionHistory(Base):
    """판단이 바뀌기 직전 모습의 스냅숏 — 되돌아보기용."""

    __tablename__ = "unit_decision_history"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    unit_id: Mapped[int] = mapped_column(ForeignKey("units.id", ondelete="CASCADE"), index=True)
    snapshot: Mapped[dict] = mapped_column(JSON)
    cause: Mapped[str] = mapped_column(String(10))
    actor: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


# --- 새 문서 문장 ---


class TargetSentence(Base):
    """새 문서 안의 문장·표·그림 한 건. confirmed_text는 사람이 확정한 글, ai_text는 AI 제안(확정과 분리)."""

    __tablename__ = "target_sentences"
    __table_args__ = (
        CheckConstraint(_build_in_check("status", STATUSES), name="status"),
        CheckConstraint(_build_in_check("number_style", NUMBER_STYLES), name="number_style"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    bundle_id: Mapped[int] = mapped_column(ForeignKey("bundles.id", ondelete="CASCADE"), index=True)
    # ondelete 미지정(NO ACTION) — RESTRICT는 즉시 검사라 묶음 CASCADE가 새 문서를 문장보다 먼저 지우면 실패한다
    target_doc_id: Mapped[int] = mapped_column(ForeignKey("target_docs.id"), index=True)
    slot_key: Mapped[str | None] = mapped_column(String(100), default=None)
    wi_step: Mapped[int | None] = mapped_column(Integer, default=None)
    wi_part: Mapped[str | None] = mapped_column(String(11), default=None)
    section_path: Mapped[str] = mapped_column(Text, default="")
    order_index: Mapped[int] = mapped_column(Integer, default=0)
    # 칸 안 들여쓰기 깊이(0 = 맨 바깥) — 사람이 정한 값 그대로 두고, 결과물 번호를 셀 때 앞줄 깊이 + 1로 눌러 읽는다
    indent_level: Mapped[int] = mapped_column(Integer, default=0)
    # 번호 표시(NUMBER_STYLES) — 생략·주석 줄은 번호를 받지 않는다. 표 칸 새 문장은 이 값 대신 표의 값을 따른다
    number_style: Mapped[str] = mapped_column(String(8), default=NUMBERED)
    lang: Mapped[str] = mapped_column(String(7))
    kind: Mapped[str] = mapped_column(String(12))  # TARGET_KINDS — 가장 긴 값 slot_heading(12자)
    confirmed_text: Mapped[str] = mapped_column(Text, default="")
    ai_text: Mapped[str] = mapped_column(Text, default="")
    change_type: Mapped[str | None] = mapped_column(String(20), default=None)
    origin: Mapped[str] = mapped_column(String(11))
    # 이미 있는 새 문서(side=new)에서 가져온 단위
    new_unit_id: Mapped[int | None] = mapped_column(
        ForeignKey("units.id", ondelete="CASCADE"), index=True, default=None
    )
    # 번역 새 문장이 번역한 옛 단위 — TargetSource(관계 묶음의 근거)와 따로 둬서 번역이 묶음·닫힘 검사를 흔들지 않는다
    translation_source_unit_id: Mapped[int | None] = mapped_column(
        ForeignKey("units.id", ondelete="CASCADE"), index=True, default=None
    )
    parent_target_id: Mapped[int | None] = mapped_column(
        ForeignKey("target_sentences.id", ondelete="CASCADE"), index=True, default=None
    )
    cell_row: Mapped[int | None] = mapped_column(Integer, default=None)
    cell_col: Mapped[int | None] = mapped_column(Integer, default=None)
    # 표 문장의 칸 격자 — none_as_null로 비어 있으면 JSON null이 아니라 SQL NULL로 저장한다
    grid: Mapped[dict | None] = mapped_column(JSON(none_as_null=True), default=None)
    status: Mapped[str] = mapped_column(String(12))
    hold_reason: Mapped[str] = mapped_column(Text, default="")
    # 사람이 적는 메모(Remark) — 출처가 없는 새 문장(입구 2 신규)은 단위 판단이 없어 메모를 여기 담는다
    remark: Mapped[str] = mapped_column(Text, default="")
    warnings: Mapped[list] = mapped_column(JSON, default=list)
    confirmed_by: Mapped[str | None] = mapped_column(String(100), default=None)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    # 이 문장을 채운 AI 제안 — 제안이 지워져도 문장은 남는다(SET NULL이 이 칸을 찾으므로 인덱스)
    suggestion_id: Mapped[int | None] = mapped_column(
        ForeignKey("ai_suggestions.id", ondelete="SET NULL"), index=True, default=None
    )
    revision: Mapped[int] = mapped_column(Integer, default=1)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)


class TargetSource(Base):
    """새 문장이 근거로 삼은 옛 단위 — seq는 문장 안의 출처 순서."""

    __tablename__ = "target_sources"

    target_id: Mapped[int] = mapped_column(ForeignKey("target_sentences.id", ondelete="CASCADE"), primary_key=True)
    # 복합 PK의 둘째 열이라 단위 쪽 삭제 캐스케이드·역조회가 PK를 못 탄다
    unit_id: Mapped[int] = mapped_column(ForeignKey("units.id", ondelete="CASCADE"), primary_key=True, index=True)
    seq: Mapped[int] = mapped_column(Integer)


class TargetHiddenSection(Base):
    """사람이 숨긴 New 문서 구역(F9) — 제목 단위 하나가 한 행이고, 그 제목 아래(다음 같은 · 높은 수준 제목 전까지) 문장을 읽을 때 거른다.

    새 문장 · 이음은 지우지 않는다(풀면 원래대로). 범위는 저장하지 않고 읽을 때 지금 단위로 셈한다(hidden_sections.py) —
    제목 단위가 편집으로 은퇴하면 그 행은 읽지 않는다(숨김이 풀린 셈).
    """

    __tablename__ = "target_hidden_sections"
    __table_args__ = (UniqueConstraint("document_id", "heading_unit_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    # 유일 제약의 첫 열이라 문서 쪽 조회 · 삭제 캐스케이드가 그 인덱스를 탄다
    document_id: Mapped[int] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"))
    heading_unit_id: Mapped[int] = mapped_column(ForeignKey("units.id", ondelete="CASCADE"), index=True)
    created_by: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class IdentityStopPhrase(Base):
    """같은 글 제안에서 빼는 문구 하나(F6, 사용자 결정 D6) — 관리자가 더하고 빼는 전역 목록이다(묶음과 무관).

    phrase는 저장 꼴(identity_text.normalize_stop_phrase — 정규화한 글의 대소문자를 접은 것)이라 같은 문구는 한 번만 든다.
    """

    __tablename__ = "identity_stop_phrases"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    phrase: Mapped[str] = mapped_column(String(200), unique=True)
    created_by: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class TargetTextHistory(Base):
    """확정 글이 바뀌기 직전 글 — 누가 언제 바꿨는지와 함께 남긴다."""

    __tablename__ = "target_text_history"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    target_id: Mapped[int] = mapped_column(ForeignKey("target_sentences.id", ondelete="CASCADE"), index=True)
    previous_text: Mapped[str] = mapped_column(Text)
    changed_by: Mapped[str] = mapped_column(String(100))
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


# --- AI 층 ---


class GuidelineVersion(Base):
    """AI 지침 한 버전 — 키마다 활성은 하나(부분 유일 인덱스), 지난 버전은 이력으로 남는다. 묶음과 무관한 전역 표."""

    __tablename__ = "guideline_versions"
    __table_args__ = (
        UniqueConstraint("key", "version"),
        # 활성 행만 키당 하나 — 비활성 이력은 제한이 없다. sqlite·Postgres 둘 다 부분 인덱스를 받는다
        Index(
            "uq_guideline_active",
            "key",
            unique=True,
            sqlite_where=text("is_active"),
            postgresql_where=text("is_active"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    key: Mapped[str] = mapped_column(String(40))
    version: Mapped[int] = mapped_column(Integer)
    content: Mapped[str] = mapped_column(Text)
    note: Mapped[str] = mapped_column(Text, default="")
    is_active: Mapped[bool] = mapped_column(Boolean, default=False)
    created_by: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    activated_by: Mapped[str | None] = mapped_column(String(100), default=None)
    activated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)


def generate_request_id() -> str:
    """요청 한 번을 가리키는 값 — 작업 id는 flush 뒤에야 생겨 요청 쪽에서 미리 만든다."""
    return uuid4().hex


class AiJob(Base):
    """AI 작업 — 요청이 쌓는 큐 한 줄. 실행기가 queued 중 (priority, id) 순으로 다음 작업을 꺼낸다."""

    __tablename__ = "ai_jobs"
    __table_args__ = (
        CheckConstraint(_build_in_check("kind", AI_JOB_KINDS), name="kind"),
        CheckConstraint(_build_in_check("status", AI_JOB_STATUSES), name="status"),
        Index("ix_ai_jobs_status_priority_id", "status", "priority", "id"),
        # 최근 작업 목록이 묶음마다 하루 안에 끝난 작업을 찾는다(대기·실행 중은 위 (status, priority, id)가 찾는다)
        Index("ix_ai_jobs_bundle_id_finished_at", "bundle_id", "finished_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    bundle_id: Mapped[int] = mapped_column(ForeignKey("bundles.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(12))
    status: Mapped[str] = mapped_column(String(10))
    # 문서가 지워져도 작업 기록은 남는다
    document_id: Mapped[int | None] = mapped_column(
        ForeignKey("documents.id", ondelete="SET NULL"), index=True, default=None
    )
    unit_ids: Mapped[list] = mapped_column(JSON, default=list)
    target_ids: Mapped[list] = mapped_column(JSON, default=list)
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
    # 작업이 읽은 입력의 상태(revision·글자 해시 등) — 적용 때 낡았는지 다시 확인하는 기준
    input_snapshot: Mapped[dict] = mapped_column(JSON, default=dict)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    # 실패 코드(원문·서버 메시지 없이 정해진 짧은 코드만)
    error: Mapped[str] = mapped_column(String(40), default="")
    requested_by: Mapped[str] = mapped_column(String(100))
    # 요청 한 번이 쌓은 작업들의 묶음 값 — 화면이 "n / N"으로 묶어 보인다. 입구 2 계획 작업이 쌓는 변경 종류 작업은
    # 계획 작업의 값을 잇는다. 0012 이전 행은 'job-<id>'로 채워 저마다 한 요청이다
    request_id: Mapped[str] = mapped_column(String(32), index=True, default=generate_request_id)
    # 꺼내는 순서(AI_PRIORITY_*, 작을수록 먼저)와 미리 돌리기 표시 — 0019 이전 행은 사람 요청(1)·False다
    priority: Mapped[int] = mapped_column(SmallInteger, default=AI_PRIORITY_USER)
    background: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)


class AiSuggestion(Base):
    """AI 제안 — 작업 한 건이 낸 결과 한 덩어리. 적용 여부(result)와 사람의 채택 결과(adoption)를 따로 남긴다."""

    __tablename__ = "ai_suggestions"
    __table_args__ = (
        CheckConstraint(_build_in_check("result", AI_SUGGESTION_RESULTS), name="result"),
        # adoption이 NULL(아직 사람이 안 정함)이면 CHECK는 통과한다
        CheckConstraint(_build_in_check("adoption", AI_ADOPTIONS), name="adoption"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    job_id: Mapped[int] = mapped_column(ForeignKey("ai_jobs.id", ondelete="CASCADE"), index=True)
    bundle_id: Mapped[int] = mapped_column(ForeignKey("bundles.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(12))
    document_id: Mapped[int | None] = mapped_column(
        ForeignKey("documents.id", ondelete="SET NULL"), index=True, default=None
    )
    content: Mapped[dict] = mapped_column(JSON)
    warnings: Mapped[list] = mapped_column(JSON, default=list)
    result: Mapped[str] = mapped_column(String(8))
    input_refs: Mapped[dict] = mapped_column(JSON, default=dict)
    # 제안을 만들 때 쓴 지침 버전({키: 버전}) — 어느 지침이 어떤 결과를 냈는지 되짚는다
    guideline_versions: Mapped[dict] = mapped_column(JSON, default=dict)
    model: Mapped[str] = mapped_column(String(200), default="")
    adoption: Mapped[str | None] = mapped_column(String(8), default=None)
    adopted_by: Mapped[str | None] = mapped_column(String(100), default=None)
    adopted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class EmbeddingCache(Base):
    """임베딩 캐시 — (모델, 글 해시)가 키. 같은 글을 같은 모델로 다시 보내지 않는다(글 자체는 담지 않는다)."""

    __tablename__ = "embedding_cache"

    model: Mapped[str] = mapped_column(String(200), primary_key=True)
    text_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    dim: Mapped[int] = mapped_column(Integer)
    vector: Mapped[bytes] = mapped_column(LargeBinary)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class UnitRef(Base):
    """참조 줄(REF) 표시 — 사람이 그 단위의 문서 번호 영역을 확인했거나("confirmed") 참조가 아니라고 한("rejected") 기록.

    제안은 담지 않는다(읽을 때 글에서 찾는다, `refs.read_ref_state`). 단위가 REF인지는 `Unit.lang`이 말한다 — 되돌리기가
    언어만 되돌리므로 이 행은 번호와 사람의 뜻만 기억한다.
    """

    __tablename__ = "unit_refs"

    unit_id: Mapped[int] = mapped_column(ForeignKey("units.id", ondelete="CASCADE"), primary_key=True)
    state: Mapped[str] = mapped_column(String(9))  # confirmed | rejected
    # 다듬은 문서 번호(대문자) — 그 단위의 글 안에 있는 글자다. rejected면 빈 값일 수 있다
    number: Mapped[str] = mapped_column(String(100), default="")
    # REF가 되기 전의 언어 — "참조 아님"으로 되돌릴 때 쓴다
    prev_lang: Mapped[str] = mapped_column(String(7), default="")
    decided_by: Mapped[str] = mapped_column(String(100))
    decided_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class CaptionRef(Base):
    """원문 글 안의 표·그림 참조 하나 — 자리는 블록 좌표라 단위 편집이 지나가도 옮길 일이 없다(그 자리를 덮는 활성 단위가 참조 문장)."""

    __tablename__ = "caption_refs"
    __table_args__ = (
        CheckConstraint(_build_in_check("kind", ("table", "figure")), name="kind"),
        CheckConstraint(_build_in_check("state", ("linked", "detached")), name="state"),
        CheckConstraint(_build_in_check("origin", ("auto", "human")), name="origin"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    extraction_id: Mapped[int] = mapped_column(ForeignKey("extractions.id", ondelete="CASCADE"), index=True)
    block_id: Mapped[int] = mapped_column(ForeignKey("source_blocks.id", ondelete="CASCADE"), index=True)
    # 블록 안 토큰 범위 — 번호 참조는 숫자 글자, 자리 참조는 구 전체
    start: Mapped[int] = mapped_column(Integer)
    end: Mapped[int] = mapped_column(Integer)
    kind: Mapped[str] = mapped_column(String(6))  # table | figure
    number: Mapped[int | None] = mapped_column(Integer, default=None)  # 원문 번호 — 자리 참조는 None
    # 표 참조의 대상 표, 그림 참조의 대상 그림 블록 — 둘 다 None이면 대상 없이 연결만 있다
    target_table_id: Mapped[int | None] = mapped_column(
        ForeignKey("source_tables.id", ondelete="CASCADE"), default=None, index=True
    )
    target_block_id: Mapped[int | None] = mapped_column(
        ForeignKey("source_blocks.id", ondelete="CASCADE"), default=None, index=True
    )
    state: Mapped[str] = mapped_column(String(8), default="linked")  # linked | detached
    origin: Mapped[str] = mapped_column(String(5), default="auto")  # auto | human


# --- EQUIS 조회 ---


class EquisLookup(Base):
    """EQUIS 조회 결과 — 다듬은 문서 번호마다 한 행이고 묶음들이 함께 쓴다.

    facts는 문서의 사실만 담는다. 판정은 줄의 쪽과 올린 판에 따라 달라 읽을 때 계산한다(설계 §8.1).
    state는 마지막으로 끝난 조회의 결과다. 다시 묻는 중인지는 requested_at이 fetched_at보다 새로운지로 안다.
    """

    __tablename__ = "equis_lookups"

    doc_number: Mapped[str] = mapped_column(String(100), primary_key=True)
    state: Mapped[str] = mapped_column(String(11))  # pending | found | not_found | unavailable
    # {"doc": DocFacts | None, "trail": [번호…], "ambiguous": [번호…]} — 조회가 실패해도 지우지 않는다
    facts: Mapped[dict | None] = mapped_column(JSON(none_as_null=True), default=None)
    requested_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    fetched_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
