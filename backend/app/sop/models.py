"""SOP 섹션 매핑 ORM 모델 — 묶음 · 구성원 · 쓰기 기록(0001), 문서 · 원본 · 추출 · 블록 · 표 · 그림(0002), As-is 줄 · 번호 묶음 ·
표 읽기(0003), To-be 마디 · 줄(0004), 매핑 · 사유 목록(0005), 공장 · 기기 값(0006), 템플릿 · 문서 템플릿 점수(0007),
아이콘 사전 · 묶음 아이콘 이름(0008), As-is 손질 기록 · 사람이 정한 묶음 열쇠(0009), AI 작업 · 제안 · 매핑 예시(0010),
정답표 가져오기 기록 · 추천 점검 숫자 · 씨앗 줄 글자(0011), To-be 구조 고침 기록 · 숨긴 마디(0013), 두 쪽 같은 줄 · 문단 · 표 읽기 ·
구조 조작 기록(0016 — 한 문단 모델).

모델을 바꾸면 Alembic 리비전이 필요하다. As-is 줄 · To-be 마디 · 매핑 등은 모듈마다 자기 리비전으로 더한다(제품 명세 §5.2).
"""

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
    true,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models import Base, _now
from app.sop.constants import (
    AI_JOB_KINDS,
    AI_JOB_STATUSES,
    AI_PRIORITY_USER,
    ASIS_EDIT_OPS,
    ASIS_LINE_KINDS,
    AXIS_KINDS,
    AXIS_RAW_MAX,
    AXIS_SOURCES,
    BLOCK_PARTS,
    DOC_KINDS,
    DOC_SIDES,
    DOC_STATUSES,
    EVAL_KINDS,
    EXAMPLE_SOURCES,
    GROUP_KEY_MAX,
    ICON_NAME_MAX,
    ICON_ORIGINS,
    ICON_STATUSES,
    KIND_SOURCES,
    LANGUAGE_LAYOUTS,
    LINE_KINDS,
    LINE_LANGS,
    MAPPING_ORIGINS,
    MAPPING_SOURCE_KINDS,
    MAPPING_TARGET_KINDS,
    MEMBER_ROLES,
    NUMBER_SOURCES,
    OUTPUT_LANGS,
    PARAGRAPH_LABEL_KINDS,
    PARAGRAPH_LABEL_MAX,
    SEED_LINE_LABEL_MAX,
    STRUCTURE_EDIT_OPS,
    TABLE_READ_AS,
    TEMPLATE_KINDS,
    TOBE_EDIT_OPS,
    TOBE_LEVELS,
    TOBE_LINE_KINDS,
    UNCHANGED_OVERRIDES,
)
from app.sop.noise import NOISE_KINDS


def _build_in_check(column: str, values: Sequence[str]) -> str:
    """`column IN ('a', 'b')` 조건식 — 코드 값 튜플이 CHECK 제약의 단일 소스가 되게 한다."""
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


class Bundle(Base):
    """묶음 — 한 번의 재구성 일. As-is 문서와 To-be 문서를 담고, 구성원과 `bundle.admin`만 연다."""

    __tablename__ = "bundles"
    __table_args__ = (CheckConstraint(_build_in_check("output_lang", OUTPUT_LANGS), name="output_lang"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    # BND-0013 꼴(bundle_code.format_bundle_code) — id가 정해진 뒤 같은 트랜잭션에서 채운다
    code: Mapped[str] = mapped_column(String(20), unique=True)
    title: Mapped[str] = mapped_column(String(200))
    # 만든 뒤에는 바꾸지 않는다(사용자 결정 U3) — 고치기 입력이 이 칸을 받지 않는다
    output_lang: Mapped[str] = mapped_column(String(2))
    # 묶음 사유(Justification) — 줄마다의 덧붙임은 매핑이 지닌다
    default_justification: Mapped[str] = mapped_column(Text, default="")
    # 정답표 씨앗 묶음 — `reference.manage`에게만 목록에 보인다
    is_seed: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    # 낙관적 동시성 — 묶음 아래의 쓰기마다 +1, 쓰기 요청은 읽은 값을 싣는다(errors.check_revision)
    revision: Mapped[int] = mapped_column(Integer, default=1)
    created_by: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)


class BundleMember(Base):
    """묶음 구성원 — (묶음, loginId)가 키, 역할은 owner | editor."""

    __tablename__ = "bundle_members"
    __table_args__ = (CheckConstraint(_build_in_check("role", MEMBER_ROLES), name="role"),)

    bundle_id: Mapped[int] = mapped_column(ForeignKey("bundles.id", ondelete="CASCADE"), primary_key=True)
    # "내 묶음" 조회는 (bundle_id, login_id) PK를 못 타서 login_id 단독 인덱스가 필요하다
    login_id: Mapped[str] = mapped_column(String(100), primary_key=True, index=True)
    role: Mapped[str] = mapped_column(String(10))
    added_by: Mapped[str] = mapped_column(String(100))
    added_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class BundleEvent(Base):
    """묶음 쓰기 기록 — 사람이 한 쓰기 한 번이 한 줄이고 되돌리기의 재료다. 원문 글은 담지 않는다(ID와 대상만)."""

    __tablename__ = "bundle_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    bundle_id: Mapped[int] = mapped_column(ForeignKey("bundles.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(40))
    actor: Mapped[str] = mapped_column(String(100))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
    payload: Mapped[dict] = mapped_column(JSON, default=dict)


# --- 문서 · 추출 (0002) ---


class Document(Base):
    """올린 문서 한 건 — 받지 않은 파일(rejected)과 추출이 끝나지 못한 파일(failed)도 까닭과 함께 행으로 남는다.

    같은 묶음의 같은 쪽에 같은 파일(sha256)은 한 번만 — 다른 쪽에 같은 파일은 받는다. 원본 바이트 · 추출은 ready만 있다.
    """

    __tablename__ = "documents"
    __table_args__ = (
        UniqueConstraint("bundle_id", "side", "sha256"),
        CheckConstraint(_build_in_check("side", DOC_SIDES), name="side"),
        CheckConstraint(_build_in_check("kind", DOC_KINDS), name="kind"),
        CheckConstraint(_build_in_check("status", DOC_STATUSES), name="status"),
        CheckConstraint(_build_in_check("lang_layout", LANGUAGE_LAYOUTS), name="lang_layout"),
        CheckConstraint(f"axis_source IS NULL OR {_build_in_check('axis_source', AXIS_SOURCES)}", name="axis_source"),
        CheckConstraint(_build_in_check("kind_source", KIND_SOURCES), name="kind_source"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    bundle_id: Mapped[int] = mapped_column(ForeignKey("bundles.id", ondelete="CASCADE"), index=True)
    side: Mapped[str] = mapped_column(String(4))
    # 첫 값은 파일 이름(WI- · SOP-)에서, 사람이 고친다 — To-be 종류 점수 짐작(N05)이 다시 정할 수 있다
    kind: Mapped[str] = mapped_column(String(5))
    doc_no: Mapped[str] = mapped_column(String(100), default="")
    version: Mapped[str] = mapped_column(String(50), default="")
    title: Mapped[str] = mapped_column(String(500), default="")
    file_name: Mapped[str] = mapped_column(String(255))
    size_bytes: Mapped[int] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(10))
    # rejected · failed의 까닭(추출기 거절 코드 · unsupported_file_type · too_large · timeout 등), ready면 None
    reject_code: Mapped[str | None] = mapped_column(String(40), default=None)
    # 화면에 칩으로 보이는 문서 경고 [{kind, detail}] — tracked_changes_accepted · no_output_language_lines
    warnings: Mapped[list] = mapped_column(JSON, default=list)
    # 언어 배치(doc_meta.detect_language_layout) — 추출하지 못한 문서는 None
    lang_layout: Mapped[str | None] = mapped_column(String(20), default=None)
    uploaded_by: Mapped[str] = mapped_column(String(100))
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # 공장 · 기기(N07) — axis_values의 id 목록(FK 없음 — 쓰인 값은 지울 수 없다), 빈 목록은 "공통"(거르지 않음). 판정은 axis.py 한 곳
    axis_plants: Mapped[list] = mapped_column(JSON, default=list, server_default=text("'[]'"))
    axis_instruments: Mapped[list] = mapped_column(JSON, default=list, server_default=text("'[]'"))
    # 어디서 왔는지(AXIS_SOURCES) — 아무것도 못 읽었으면 NULL, human이면 자동 읽기가 덮지 않는다
    axis_source: Mapped[str | None] = mapped_column(String(10), default=None)
    # 목록에 없는 To-be 표 값(날값) — 사람에게만 보이고 로그에 남기지 않는다
    axis_raw: Mapped[str | None] = mapped_column(String(AXIS_RAW_MAX), default=None)
    # 종류가 어디서 왔는지(KIND_SOURCES) — human이면 다시 짐작하지 않는다(N5-R5)
    kind_source: Mapped[str] = mapped_column(String(10), default="guess", server_default="guess")
    # 템플릿 사실(extract.template_read.TemplateFacts) — 점수 · 참고 값의 재료라 원본을 다시 읽지 않는다. 크므로 목록 조회가 끌고 오지 않게
    # 미뤄 읽는다(필요한 곳만 열을 골라 읽는다). 읽지 못한 문서 · 추출기 11 이전 문서는 None
    template_facts: Mapped[dict | None] = mapped_column(JSON, default=None, deferred=True)
    # 템플릿 점수(template_rules.score_template) {score, checks, style_share, odd_icons, basis} — 읽지 못한 문서는 None
    template_score: Mapped[dict | None] = mapped_column(JSON, default=None)
    # "To-be가 맞나요?"를 물었는지(N5-R6) — 답했거나 창을 닫았으면 true, 다시 묻지 않는다
    side_asked: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())


class DocumentFile(Base):
    """원본 파일 바이트 — 만든 뒤 바꾸지 않는다. 목록 조회가 바이트를 끌고 오지 않게 documents와 나눴다."""

    __tablename__ = "document_files"

    document_id: Mapped[int] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), primary_key=True)
    content: Mapped[bytes] = mapped_column(LargeBinary)


class Extraction(Base):
    """추출 한 회차 — 블록 · 표의 묶음. 추출기 버전을 남겨 다른 규칙으로 뽑은 추출을 가린다."""

    __tablename__ = "extractions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), index=True)
    extractor_version: Mapped[str] = mapped_column(String(20))
    # 보조 변환(MarkItDown) 결과 — ok | failed, 실패면 그 까닭(timeout · crashed · 예외 클래스 이름)
    aux_status: Mapped[str] = mapped_column(String(10))
    aux_detail: Mapped[str] = mapped_column(String(100), default="")
    # 추출기 경고 전부 [{kind, block_seq, detail}] — 병합 칸 · 자동 번호 · 누락 의심(missing_text) 등, 화면 칩이 아닌 재료
    warnings: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class DocTable(Base):
    """원문 표 — 칸 안의 표는 parent_table_id로 바깥 표를 가리킨다."""

    __tablename__ = "doc_tables"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    extraction_id: Mapped[int] = mapped_column(ForeignKey("extractions.id", ondelete="CASCADE"), index=True)
    table_index: Mapped[int] = mapped_column(Integer)
    parent_table_id: Mapped[int | None] = mapped_column(ForeignKey("doc_tables.id", ondelete="CASCADE"), default=None)
    part: Mapped[str] = mapped_column(String(10))
    xml_path: Mapped[str] = mapped_column(String(500))
    n_rows: Mapped[int] = mapped_column(Integer)
    n_cols: Mapped[int] = mapped_column(Integer)
    # 표 꼴 신호(extract.types.ExtractedTable.signals) — 없으면 NULL
    signals: Mapped[dict | None] = mapped_column(JSON(none_as_null=True), default=None)


class Block(Base):
    """원문 블록 — 문단 · 표 칸 · 그림 하나. text는 만든 뒤 바꾸지 않는다(원문 불변). seq는 추출 안에서 읽은 차례(0부터)."""

    __tablename__ = "blocks"
    __table_args__ = (UniqueConstraint("extraction_id", "seq"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    extraction_id: Mapped[int] = mapped_column(ForeignKey("extractions.id", ondelete="CASCADE"), index=True)
    seq: Mapped[int] = mapped_column(Integer)
    part: Mapped[str] = mapped_column(String(10))
    kind: Mapped[str] = mapped_column(String(12))
    text: Mapped[str] = mapped_column(Text)
    xml_path: Mapped[str] = mapped_column(String(500))
    page: Mapped[int | None] = mapped_column(Integer, default=None)
    # 쪽 번호를 어떻게 알았는지(rendered | manual | estimated) — 문서 전체에 하나
    page_basis: Mapped[str] = mapped_column(String(10))
    section_label: Mapped[str] = mapped_column(String(200), default="")
    heading_level: Mapped[int | None] = mapped_column(Integer, default=None)
    table_id: Mapped[int | None] = mapped_column(
        ForeignKey("doc_tables.id", ondelete="CASCADE"), index=True, default=None
    )
    row_index: Mapped[int | None] = mapped_column(Integer, default=None)
    col_index: Mapped[int | None] = mapped_column(Integer, default=None)
    grid_span: Mapped[int] = mapped_column(Integer, default=1)
    row_span: Mapped[int] = mapped_column(Integer, default=1)
    image_part: Mapped[str | None] = mapped_column(String(200), default=None)
    flags: Mapped[list] = mapped_column(JSON, default=list)
    # 블록 신호(extract.types.ExtractedBlock.signals) — 없으면 NULL
    signals: Mapped[dict | None] = mapped_column(JSON(none_as_null=True), default=None)


class DocImage(Base):
    """문서 안 그림 블록 하나의 그림 — 날값만(크기 EMU · 그림 바이트 MD5). 아이콘 판정은 N06 is_icon_size 한 곳에서 한다.

    도형 그림(DRAWING_IMAGE_PART)은 그림 파일이 없어 행이 없다. 같은 그림이 여러 번 나오면 블록마다 한 행이다.
    """

    __tablename__ = "doc_images"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), index=True)
    block_seq: Mapped[int] = mapped_column(Integer)
    image_part: Mapped[str] = mapped_column(String(200))
    # 아이콘 종류의 열쇠(N06) — 여러 문서에 걸쳐 찾는다
    md5: Mapped[str] = mapped_column(String(32), index=True)
    cx: Mapped[int | None] = mapped_column(Integer, default=None)
    cy: Mapped[int | None] = mapped_column(Integer, default=None)
    content_type: Mapped[str] = mapped_column(String(100))


# --- As-is 줄 · 번호 묶음 · 표 읽기 (0003) ---


class AsisTable(Base):
    """As-is 문서의 표 하나를 읽는 방식 — 처음 값은 자동(asis_lines.pick_table_read_as), 사람이 N16에서 바꾼다."""

    __tablename__ = "asis_tables"
    __table_args__ = (
        UniqueConstraint("document_id", "table_index"),
        CheckConstraint(_build_in_check("read_as", TABLE_READ_AS), name="read_as"),
        CheckConstraint(_build_in_check("read_as_auto", TABLE_READ_AS), name="read_as_auto"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), index=True)
    table_index: Mapped[int] = mapped_column(Integer)  # 추출 안 표 순번(doc_tables.table_index)
    parent_index: Mapped[int | None] = mapped_column(Integer, default=None)  # 칸 안의 표면 바깥 표 순번
    depth: Mapped[int] = mapped_column(Integer)  # 1 = 바깥 표, 2 = 표 안의 표 …
    n_rows: Mapped[int] = mapped_column(Integer)
    n_cols: Mapped[int] = mapped_column(Integer)
    read_as: Mapped[str] = mapped_column(String(10))
    read_as_auto: Mapped[str] = mapped_column(String(10))  # 처음 자동 값 — "자동으로 되돌리기"(N16)


class AsisGroup(Base):
    """번호 묶음 — 같은 문서에서 묶음 열쇠(asis_groups.derive_group_keys)가 같은 줄들. 줄에서 셈한 결과라 rebuild_groups가 맞춘다.

    같은 (문서, 열쇠)의 묶음은 다시 셈해도 id를 그대로 둔다 — 매핑(N09)이 묶음 id를 가리킨다.
    """

    __tablename__ = "asis_groups"
    __table_args__ = (UniqueConstraint("document_id", "key"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), index=True)
    key: Mapped[str] = mapped_column(String(100))  # "7.4.1" · "(front)" · 사람이 연 글(N16)
    order_index: Mapped[int] = mapped_column(Integer)  # 문서 안 차례 — 그 열쇠가 처음 나온 자리
    # 묶음 첫 줄이 제목이거나 번호 줄이면 그 줄. 줄과 묶음이 서로 가리키는 고리를 만들지 않으려 FK를 두지 않는다 — 다시 셈할 때 고친다
    heading_line_id: Mapped[int | None] = mapped_column(Integer, default=None)
    # 묶음 출력 언어로 보이는 내용 줄 수 — 그림 · 캡션 · 잡음 · 표 자리 줄은 세지 않는다(asis_groups.is_content_line)
    n_content_lines: Mapped[int] = mapped_column(Integer, default=0)


class AsisLine(Base):
    """As-is 줄 하나 — v1 단위 만들기(규칙 2)를 옮긴 asis_lines.build_asis_line_rows의 결과. 글은 번호를 품은 원문 그대로다.

    다른 언어 줄과 잡음 줄도 담는다(바뀌지 않음 판정 · 2단계가 쓴다) — 보기와 Excel에서 빼는 것은 읽는 쪽이다.
    """

    __tablename__ = "asis_lines"
    __table_args__ = (
        CheckConstraint(_build_in_check("kind", ASIS_LINE_KINDS), name="kind"),
        CheckConstraint(_build_in_check("lang", LINE_LANGS), name="lang"),
        CheckConstraint(_build_in_check("number_source", NUMBER_SOURCES), name="number_source"),
        CheckConstraint(_build_in_check("noise_kind", NOISE_KINDS), name="noise_kind"),
        CheckConstraint(_build_in_check("part", BLOCK_PARTS), name="part"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), index=True)
    order_index: Mapped[int] = mapped_column(Integer)  # 문서 안 차례(0부터)
    part: Mapped[str] = mapped_column(String(10))  # 첫 블록의 부분(본문 · 머리말 · 꼬리말 …) — 머리말 · 꼬리말은 묶음에 들지 않는다
    kind: Mapped[str] = mapped_column(String(10))
    lang: Mapped[str] = mapped_column(String(7))
    text: Mapped[str] = mapped_column(Text)  # 번호 포함 원문
    number: Mapped[str | None] = mapped_column(String(40), default=None)  # 번호 칸 값("7.4.1.2", "•", "1)")
    number_hidden_len: Mapped[int] = mapped_column(Integer, default=0)  # 글 앞에서 번호 칸이 차지한 글자 수
    number_source: Mapped[str | None] = mapped_column(String(5), default=None)
    group_id: Mapped[int | None] = mapped_column(
        ForeignKey("asis_groups.id", ondelete="SET NULL"), index=True, default=None
    )
    is_noise: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    noise_kind: Mapped[str | None] = mapped_column(String(10), default=None)  # toc | front | history
    # Reference 절 아래 참조 줄(v1의 REF) — 언어는 그 줄의 언어 그대로 둔다
    is_ref: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    block_seq: Mapped[int] = mapped_column(Integer)  # 첫 블록 seq — 원본 보기(N9-R14)가 그 문단으로 간다
    xml_path: Mapped[str] = mapped_column(String(500), default="")  # 첫 블록의 문서 안 자리
    table_index: Mapped[int | None] = mapped_column(Integer, default=None)
    row_index: Mapped[int | None] = mapped_column(Integer, default=None)
    col_index: Mapped[int | None] = mapped_column(Integer, default=None)
    # 줄에 든 글 속 그림 [{at, md5}] — at은 줄 글 안 자리. 아이콘인지 · 이름은 N06이 정한다
    icon_tokens: Mapped[list] = mapped_column(JSON, default=list)
    spans: Mapped[list] = mapped_column(JSON, default=list)  # [[블록 seq, 시작, 끝], …] — 나누기 · 붙이기 · 원문 다시 읽기
    opener: Mapped[str | None] = mapped_column(String(100), default=None)  # 이 줄이 여는 묶음 열쇠(asis_groups.find_opener)
    # --- 사람 손질(N16, 0009) — 묶음 열쇠 셈(asis_groups.derive_group_keys)이 opener보다 먼저 본다 ---
    # NULL = 자동을 따름, "" = 여기서 묶음을 열지 않음, 글 = 이 열쇠로 묶음을 엶(다음 번호까지 이어받는다)
    key_start: Mapped[str | None] = mapped_column(String(GROUP_KEY_MAX), default=None)
    key_pin: Mapped[str | None] = mapped_column(String(GROUP_KEY_MAX), default=None)  # 이 줄만 이 묶음에(뒤로 번지지 않는다)
    # 이 줄의 차례 튐 ⚠를 사람이 껐다(asis_groups.find_order_breaks가 세지 않는다)
    break_dismissed: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    edited_from: Mapped[list | None] = mapped_column(JSON, default=None)  # 나누거나 붙인 줄의 원래 줄 id 목록


class AsisEdit(Base):
    """As-is 손질 기록 한 줄 — 문서마다 쌓이고, 되돌리기는 마지막 줄을 거꾸로 적용한 뒤 그 줄을 지운다(asis_edit.undo_edit).

    payload에는 줄 id와 바꾸기 전 · 뒤 값, 매핑 이동만 담는다(원문 글은 담지 않는다 — 글은 범위로 다시 읽는다). 문서의 마지막 id가
    그 문서 쓰기의 base_edit_id이고 문단 Excel의 대조 값이다 — sqlite가 지운 id를 다시 쓰지 않게 한다(postgres처럼).
    """

    __tablename__ = "asis_edits"
    __table_args__ = (
        CheckConstraint(_build_in_check("op", ASIS_EDIT_OPS), name="op"),
        {"sqlite_autoincrement": True},
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), index=True)
    actor: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    op: Mapped[str] = mapped_column(String(20))
    payload: Mapped[dict] = mapped_column(JSON, default=dict)


# --- To-be 섹션 나무 (0004) ---


class TobeNode(Base):
    """To-be 문서 나무의 마디 — 문서가 Ready가 되는 트랜잭션에서 만들고(tobe_tree.build_tobe_tree), 그 뒤로는 구조 고침
    `tobe_edit.py`만 고친다(2026-12-06 명세 — 경계 · 새 섹션 · 합치기 · 번호 제목).

    국문 · 영문 두 세트에서 경로가 같으면 한 마디다 — 제목은 언어 칸에 따로, 줄은 tobe_lines에 언어와 함께.
    앞 섹션에 합친 마디는 지우지 않고 retired_edit_id로 숨긴다 — 읽는 곳은 `tobe_live.select_live_nodes` 하나를 거친다.
    """

    __tablename__ = "tobe_nodes"
    __table_args__ = (
        UniqueConstraint("document_id", "path"),
        CheckConstraint(_build_in_check("level", TOBE_LEVELS), name="level"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), index=True)
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("tobe_nodes.id", ondelete="CASCADE"), index=True, default=None)
    # 문서 안에서 하나뿐인 경로 — WI `ch2/2.1/B`, SOP `6.1.2`, 몸통 밖 부분 `part:docinfo`. 같은 언어에 두 번 나오면 `#2`가 붙는다
    path: Mapped[str] = mapped_column(String(200))
    level: Mapped[str] = mapped_column(String(10))
    # 문서에 적힌 그 마디만의 이름 — `Chapter 2` · `2.1` · `B` · `6.1.2` · `Appendix 1`(화면 꼴은 tobe_tree.format_node_label)
    label: Mapped[str] = mapped_column(String(60))
    # 번호 마디들 — Chapter [2], 단계 [2, 1], 줄 ["A", 1], 조항 [6, 1, 2], 부록 [1], 그 밖의 부분 []
    number_parts: Mapped[list] = mapped_column(JSON, default=list)
    title_ko: Mapped[str] = mapped_column(String(500), default="")
    title_en: Mapped[str] = mapped_column(String(500), default="")
    order_index: Mapped[int] = mapped_column(Integer)  # 문서 안 나무 차례(윗마디 다음에 아랫마디)
    # 1단계 배정의 기본 깊이인가 — WI는 단계 · 단계 없는 Chapter · 부분, SOP는 조항 전부와 부분. 줄의 섹션은 find_section_node
    is_section: Mapped[bool] = mapped_column(Boolean)
    # 이 마디를 앞 섹션에 합쳐 숨긴 고침(tobe_edits.id) — NULL이면 보이는 마디. 행을 지우지 않는 까닭: 매핑 FK가 CASCADE라 지우면
    # 매핑이 함께 사라지고, 되돌리기가 같은 id를 되살려야 한다. FK를 두지 않는다 — sqlite에서 FK 열을 더하면 표를 다시 짓는데(batch),
    # 그때 이 표를 가리키는 줄 · 매핑이 CASCADE로 지워질 수 있다. 되돌리기가 먼저 NULL로 돌린 뒤 그 고침 행을 지운다
    retired_edit_id: Mapped[int | None] = mapped_column(Integer, default=None)


class TobeLine(Base):
    """To-be 마디 바로 아래의 줄 — 아랫마디의 줄은 들지 않는다(아래까지 모은 글은 tobe_tree.build_section_text)."""

    __tablename__ = "tobe_lines"
    __table_args__ = (
        CheckConstraint(_build_in_check("lang", OUTPUT_LANGS), name="lang"),
        CheckConstraint(_build_in_check("kind", TOBE_LINE_KINDS), name="kind"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    node_id: Mapped[int] = mapped_column(ForeignKey("tobe_nodes.id", ondelete="CASCADE"), index=True)
    # 그 줄이 든 세트의 언어 — 줄 글의 글자가 아니라 세트로 정한다(국문 세트의 영어 약어 줄도 ko)
    lang: Mapped[str] = mapped_column(String(2))
    kind: Mapped[str] = mapped_column(String(10))
    text: Mapped[str] = mapped_column(Text)
    order_index: Mapped[int] = mapped_column(Integer)  # 문서 안 차례(마디를 가로질러 하나로 센다)
    block_seq: Mapped[int] = mapped_column(Integer)  # 이 줄이 나온 추출 블록
    # 이 줄에 든 그림 [{at, md5}] — at은 text 안 자리(그림 줄은 0). 아이콘 판정 · 이름은 N06이 한다(N3-R2와 같은 꼴)
    icon_tokens: Mapped[list] = mapped_column(JSON, default=list)


class TobeEdit(Base):
    """To-be 구조 고침 기록 한 줄 — 문서마다 쌓이고, 되돌리기는 마지막 줄을 거꾸로 적용한 뒤 그 줄을 지운다(tobe_edit.undo_edit).

    payload에는 줄 · 마디 id와 바꾸기 전 값, 옮긴 매핑 행만 담는다(원문 글은 담지 않는다). 문서의 마지막 id가 그 문서 쓰기의
    base_edit_id다 — sqlite가 지운 id를 다시 쓰지 않게 한다(postgres처럼, 새 마디 경로 `edit:<id>`도 겹치지 않게).
    """

    __tablename__ = "tobe_edits"
    __table_args__ = (
        CheckConstraint(_build_in_check("op", TOBE_EDIT_OPS), name="op"),
        {"sqlite_autoincrement": True},
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), index=True)
    actor: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    op: Mapped[str] = mapped_column(String(20))
    payload: Mapped[dict] = mapped_column(JSON, default=dict)


# --- 한 문단 모델 (0016) — 두 쪽이 같은 표를 쓴다(설계 2026-12-10 §4.1). 쪽은 documents.side만 가른다 ---


class DocParagraph(Base):
    """문단 — 문서 안에서 이어진 줄 구간이고 비지 않는다(불변식, test_invariants). 파서(paragraphs.parse_document)가 업로드 · 다시 읽기에서
    짓고, 그 뒤로는 문단 조작(스텝 4)만 고친다. 대표 줄 · 제목 · 숨김은 저장하지 않고 읽을 때 셈한다(paragraph_store)."""

    __tablename__ = "doc_paragraphs"
    __table_args__ = (CheckConstraint(_build_in_check("label_kind", PARAGRAPH_LABEL_KINDS), name="label_kind"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), index=True)
    order_index: Mapped[int] = mapped_column(Integer)  # 문서 안 차례(0부터) — 조작이 문단을 끼우면 뒤 문단을 다시 센다(유일 제약을 두지 않는 까닭)
    level: Mapped[int] = mapped_column(Integer)  # 1부터 — 번호 꼴에서 정한다(조항 마디 수 · Chapter 1 · step 2 · 글자 3 …)
    label: Mapped[str] = mapped_column(String(PARAGRAPH_LABEL_MAX), default="")  # 대표 줄에서 읽은 번호 글("6.1.2" · "Chapter 2" · "B"), 없으면 ""
    label_kind: Mapped[str] = mapped_column(String(14))


class DocLine(Base):
    """줄 하나 — 파서의 줄(paragraphs.ParsedLine)을 칸 그대로 담는다. 곁 칸(style · heading_level · frame_row · wi_part · noise_kind ·
    before_body · in_restarted_list)은 문단 판정(paragraphs.build_head_context)의 재료라, 조작이 DB에서 ParsedLine을 되살려 같은
    판정을 다시 부른다. 글은 번호를 품은 원문 그대로다."""

    __tablename__ = "doc_lines"
    __table_args__ = (
        CheckConstraint(_build_in_check("kind", LINE_KINDS), name="kind"),
        CheckConstraint(_build_in_check("lang", LINE_LANGS), name="lang"),
        CheckConstraint(_build_in_check("number_source", NUMBER_SOURCES), name="number_source"),
        CheckConstraint(_build_in_check("noise_kind", NOISE_KINDS), name="noise_kind"),
        CheckConstraint(_build_in_check("part", BLOCK_PARTS), name="part"),
        Index("ix_doc_lines_document_id_order_index", "document_id", "order_index"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"))
    # 줄이 든 문단 — ondelete를 두지 않는다(NO ACTION): 줄이 남은 문단을 지우는 쓰기는 버그라 DB가 막고, 문서 지우기는 줄 · 문단이 같은
    # 문장에서 함께 지워져 문장 끝 검사에 걸리지 않는다
    paragraph_id: Mapped[int] = mapped_column(ForeignKey("doc_paragraphs.id"), index=True)
    order_index: Mapped[int] = mapped_column(Integer)  # 문서 안 차례(0부터)
    part: Mapped[str] = mapped_column(String(10))
    kind: Mapped[str] = mapped_column(String(10))
    lang: Mapped[str] = mapped_column(String(7))  # 속의 값 — 화면 꼬리표 없음(원칙 4)
    text: Mapped[str] = mapped_column(Text)
    number: Mapped[str | None] = mapped_column(String(40), default=None)  # 번호 칸 값("7.4.1.2", "•", "1)")
    number_hidden_len: Mapped[int] = mapped_column(Integer, default=0)  # 글 앞에서 번호 칸이 차지한 글자 수
    number_source: Mapped[str | None] = mapped_column(String(5), default=None)
    hidden: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())  # 보임 / 숨김 둘뿐 — 까닭은 없다(§1 요점 3)
    is_ref: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    block_seq: Mapped[int] = mapped_column(Integer)  # 첫 블록 seq — 원본 보기가 그 문단으로 간다
    xml_path: Mapped[str] = mapped_column(String(500), default="")
    table_index: Mapped[int | None] = mapped_column(Integer, default=None)
    row_index: Mapped[int | None] = mapped_column(Integer, default=None)
    col_index: Mapped[int | None] = mapped_column(Integer, default=None)
    icon_tokens: Mapped[list] = mapped_column(JSON, default=list)  # [{at, md5}] — 아이콘인지 · 이름은 N06
    spans: Mapped[list] = mapped_column(JSON, default=list)  # [[블록 seq, 시작, 끝], …] — 나누기 · 붙이기 · 원문 다시 읽기
    edited_from: Mapped[list | None] = mapped_column(JSON, default=None)  # 나누거나 붙인 줄의 원래 줄 id 목록
    # --- 곁 칸(문단 판정의 재료, paragraphs.ParsedLine과 같은 이름) ---
    style: Mapped[str] = mapped_column(String(255), default="", server_default="")  # 첫 블록의 문단 스타일 이름
    heading_level: Mapped[int | None] = mapped_column(Integer, default=None)  # 첫 블록의 개요 수준
    frame_row: Mapped[str | None] = mapped_column(Text, default=None)  # WI 틀 표의 줄이면 그 행 첫 칸 글(칸 안 표 · 첫 칸 없는 행은 "")
    wi_part: Mapped[str | None] = mapped_column(String(40), default=None)  # WI 앞쪽 표 첫 줄이면 그 부분 제목
    noise_kind: Mapped[str | None] = mapped_column(String(10), default=None)  # toc | front | history — 문단을 열지 않는 까닭
    before_body: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())  # 본문 첫 번호 줄 앞(order_guard)
    in_restarted_list: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())  # 다시 매긴 줄 앞 번호 목록(G3)


class LineTable(Base):
    """문서의 표 하나를 읽는 방식 — 처음 값은 자동(asis_lines.pick_table_read_as), 사람이 표 읽기 조작으로 바꾼다. WI 틀 표(is_frame)는
    표 읽기 메뉴가 없다."""

    __tablename__ = "line_tables"
    __table_args__ = (
        UniqueConstraint("document_id", "table_index"),
        CheckConstraint(_build_in_check("read_as", TABLE_READ_AS), name="read_as"),
        CheckConstraint(_build_in_check("read_as_auto", TABLE_READ_AS), name="read_as_auto"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), index=True)
    table_index: Mapped[int] = mapped_column(Integer)  # 추출 안 표 순번(doc_tables.table_index)
    parent_index: Mapped[int | None] = mapped_column(Integer, default=None)  # 칸 안의 표면 바깥 표 순번
    depth: Mapped[int] = mapped_column(Integer)  # 1 = 바깥 표, 2 = 표 안의 표 …
    n_rows: Mapped[int] = mapped_column(Integer)
    n_cols: Mapped[int] = mapped_column(Integer)
    read_as: Mapped[str] = mapped_column(String(10))
    read_as_auto: Mapped[str] = mapped_column(String(10))  # 처음 자동 값
    is_frame: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())


class StructureEdit(Base):
    """구조 조작 기록 한 줄(두 쪽 같다) — 문서마다 쌓이고, 되돌리기는 마지막 줄을 거꾸로 적용한 뒤 그 줄을 지운다(스텝 4).

    payload에는 줄 · 문단 id와 앞 값, 지운 매핑 스냅숏만 담는다(원문 글은 담지 않는다). 문서의 마지막 id가 그 문서 쓰기의 대조 값이다 —
    sqlite가 지운 id를 다시 쓰지 않게 한다(postgres처럼). 다시 읽기는 그 문서의 기록을 모두 지운다.
    """

    __tablename__ = "structure_edits"
    __table_args__ = (
        CheckConstraint(_build_in_check("op", STRUCTURE_EDIT_OPS), name="op"),
        {"sqlite_autoincrement": True},
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), index=True)
    actor: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    op: Mapped[str] = mapped_column(String(20))
    payload: Mapped[dict] = mapped_column(JSON, default=dict)


# --- 매핑 · 사유 목록 (0005) ---

_NO_TARGET_PARAGRAPH = text("target_paragraph_id IS NULL")  # Deleted · N/A 행 — To-be 문단이 없다


class Mapping(Base):
    """사람이 확정한 "As-is 대상 → To-be 대상" 한 행 — 한 As-is 대상이 여러 행을 가질 수 있다(1:다, position 차례).

    As-is 대상(source)은 문서 · 문단 · 줄 가운데 하나이고 FK가 아니다 — 그 대상을 지우는 서비스가 매핑도 지운다
    (mappings.delete_document_mappings). To-be 대상은 문단(FK, 문단이 지워지면 함께) · Deleted · N/A. 줄이 무엇을 물려받는지는
    mapping_rules.resolve_targets가 정한다. 사람의 저장만 쓴다(G9) — 추천 · AI는 origin으로 무엇을 눌러 받았는지만 남는다.
    """

    __tablename__ = "mappings"
    __table_args__ = (
        UniqueConstraint("bundle_id", "source_kind", "source_id", "target_kind", "target_paragraph_id"),
        # NULL은 유일 제약에서 서로 다른 값이라 위 제약이 Deleted · N/A 행을 막지 못한다 — 문단 없는 행은 대상마다 하나만
        Index(
            "uq_mappings_source_without_paragraph", "bundle_id", "source_kind", "source_id", unique=True,
            sqlite_where=_NO_TARGET_PARAGRAPH, postgresql_where=_NO_TARGET_PARAGRAPH,
        ),
        CheckConstraint(_build_in_check("source_kind", MAPPING_SOURCE_KINDS), name="source_kind"),
        CheckConstraint(_build_in_check("target_kind", MAPPING_TARGET_KINDS), name="target_kind"),
        # paragraph이면 To-be 문단이 있고, 아니면 없다
        CheckConstraint("(target_kind = 'paragraph') = (target_paragraph_id IS NOT NULL)", name="target_paragraph"),
        CheckConstraint(_build_in_check("origin", MAPPING_ORIGINS), name="origin"),
        CheckConstraint(_build_in_check("unchanged_override", UNCHANGED_OVERRIDES), name="unchanged_override"),
        # sqlite는 지운 행의 id를 다시 쓴다 — 되돌리기가 지운 행을 제 id로 되살리므로(mappings.undo_mappings) postgres처럼 다시 쓰지 않게 한다
        {"sqlite_autoincrement": True},
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    bundle_id: Mapped[int] = mapped_column(ForeignKey("bundles.id", ondelete="CASCADE"), index=True)
    source_kind: Mapped[str] = mapped_column(String(10))
    source_id: Mapped[int] = mapped_column(Integer)  # documents.id · doc_paragraphs.id · doc_lines.id — FK 없음
    target_kind: Mapped[str] = mapped_column(String(10))
    target_paragraph_id: Mapped[int | None] = mapped_column(
        ForeignKey("doc_paragraphs.id", ondelete="CASCADE"), index=True, default=None
    )
    position: Mapped[int] = mapped_column(Integer, default=0)  # 한 As-is 대상 안 차례(0부터)
    justification_extra: Mapped[str] = mapped_column(Text, default="")  # 묶음 사유에 덧붙이는 글(0~1,000자)
    change_summary: Mapped[str] = mapped_column(Text, default="")  # 0~2,000자 — N10이 쓴다
    unchanged_override: Mapped[str | None] = mapped_column(String(10), default=None)  # N10이 쓴다
    origin: Mapped[str] = mapped_column(String(12))
    # 정답표 씨앗(N13)이 섹션으로 올리기 전의 줄 글자(`B` · `B, C` · `C-5`) — 1단계는 쓰지 않고 2단계(N15)가 읽는다. 사람 행은 빈 글
    seed_line_label: Mapped[str] = mapped_column(String(SEED_LINE_LABEL_MAX), default="", server_default="")
    created_by: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_by: Mapped[str] = mapped_column(String(100))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)


class JustificationPhrase(Base):
    """덧붙인 사유의 목록 — 전사 공용. 저장 때 새 글이면 행이 생기고 있던 글이면 use_count가 는다(mappings.note_phrase).

    글은 빈 글자를 접은 꼴(identity_text.fold_blanks)로 담아 그대로 유일하다. 사람이 쓴 사유이고 원문이 아니다.
    """

    __tablename__ = "justification_phrases"
    __table_args__ = (CheckConstraint(_build_in_check("lang", OUTPUT_LANGS), name="lang"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    text: Mapped[str] = mapped_column(String(1000), unique=True)
    lang: Mapped[str] = mapped_column(String(2))  # 처음 쓴 묶음의 출력 언어
    use_count: Mapped[int] = mapped_column(Integer, default=1)
    last_used_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
    created_by: Mapped[str] = mapped_column(String(100))
    # 관리자가 끄면 고르는 목록에서 빠진다(행과 쓰인 수는 남는다)
    active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())


# --- 공장 · 기기 값 (0006) ---


class AxisValue(Base):
    """공장 · 기기 값 목록 — 관리자가 넣는다(reference.manage). 별칭은 표 · 제목에 적히는 다른 꼴이다. 쓰인 값은 지울 수 없고 끌 수만 있다."""

    __tablename__ = "axis_values"
    __table_args__ = (
        UniqueConstraint("kind", "name"),
        CheckConstraint(_build_in_check("kind", AXIS_KINDS), name="kind"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    kind: Mapped[str] = mapped_column(String(10))
    name: Mapped[str] = mapped_column(String(200))
    aliases: Mapped[list] = mapped_column(JSON, default=list)
    # 끄면 새로 고르는 목록에서 빠지고 자동 읽기도 맞추지 않는다(이미 고른 문서는 그대로)
    active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    created_by: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


# --- 공식 템플릿 (0007) ---


class Template(Base):
    """관리자가 올린 공식 템플릿(SOP · WI · General) — 종류마다 가장 최근 것이 활성이고 옛 것은 남는다. 파일은 DB에만 둔다(G11).

    점수는 템플릿이 없어도 매긴다(항목 규칙은 코드에). 템플릿은 스타일 이름 집합 · 작은 그림 · 자기 점검만 준다(N5-R2).
    """

    __tablename__ = "templates"
    __table_args__ = (CheckConstraint(_build_in_check("kind", TEMPLATE_KINDS), name="kind"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    kind: Mapped[str] = mapped_column(String(10), index=True)
    file_name: Mapped[str] = mapped_column(String(255))
    size_bytes: Mapped[int] = mapped_column(Integer)
    content: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)  # 원본 바이트 — 작은 그림 바이트를 여기서 꺼낸다
    # 템플릿 문단이 실제로 쓰는 사용자 정의 스타일 이름(쓰지 않는 잡음 스타일은 뺀다)
    profile_styles: Mapped[list] = mapped_column(JSON, default=list)
    # 작은 그림 [{md5, part, content_type}] — 아이콘 사전(N06)의 씨앗
    small_images: Mapped[list] = mapped_column(JSON, default=list)
    # 자기 점검(template_rules.check_template) {항목: 통과} — General은 빈 dict
    self_check: Mapped[dict] = mapped_column(JSON, default=dict)
    uploaded_by: Mapped[str] = mapped_column(String(100))
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


# --- 아이콘 사전 · 묶음 아이콘 이름 (0008) ---


class IconKind(Base):
    """아이콘 종류 하나(그림 바이트의 MD5) — 사전(active)이면 모든 묶음에서 이름이 자동으로 붙는다(N6-R2).

    공식 템플릿을 올리면 작은 그림이 후보(candidate, origin template)로 들어오고, 관리자가 이름을 적어 올리면 active가 된다.
    묶음에서 붙인 이름을 관리자가 올리면 origin admin. 후보에서 뺀 종류는 dismissed로 남겨 다시 후보로 나오지 않게 한다.
    """

    __tablename__ = "icon_kinds"
    __table_args__ = (
        CheckConstraint(_build_in_check("origin", ICON_ORIGINS), name="origin"),
        CheckConstraint(_build_in_check("status", ICON_STATUSES), name="status"),
    )

    md5: Mapped[str] = mapped_column(String(32), primary_key=True)
    name_ko: Mapped[str] = mapped_column(String(ICON_NAME_MAX), default="")
    name_en: Mapped[str] = mapped_column(String(ICON_NAME_MAX), default="")
    origin: Mapped[str] = mapped_column(String(10))
    status: Mapped[str] = mapped_column(String(10), index=True)
    # 그림 바이트(ICON_SAMPLE_MAX_BYTES 이하일 때만) — 관리 화면이 묶음 문서 없이 그림을 보인다
    sample: Mapped[bytes | None] = mapped_column(LargeBinary, default=None, deferred=True)
    content_type: Mapped[str] = mapped_column(String(100), default="")
    created_by: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class BundleIconName(Base):
    """묶음에서 아이콘 종류에 붙인 이름 — 사전 이름보다 먼저다(N6-R4). 출력 언어 하나만 적어도 된다."""

    __tablename__ = "bundle_icon_names"

    bundle_id: Mapped[int] = mapped_column(ForeignKey("bundles.id", ondelete="CASCADE"), primary_key=True)
    # 다른 묶음의 이름 제안(N6-R4 ③)과 관리 후보가 MD5로 찾는다
    md5: Mapped[str] = mapped_column(String(32), primary_key=True, index=True)
    name_ko: Mapped[str] = mapped_column(String(ICON_NAME_MAX), default="")
    name_en: Mapped[str] = mapped_column(String(ICON_NAME_MAX), default="")
    named_by: Mapped[str] = mapped_column(String(100))
    named_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


# --- AI 작업 · 제안 · 매핑 예시 (0010) ---


def generate_request_id() -> str:
    """요청 한 번을 가리키는 값 — 작업 id는 flush 뒤에야 생겨 요청 쪽에서 미리 만든다(상단 바가 "n / N"으로 묶는다)."""
    return uuid4().hex


class AiJob(Base):
    """AI 작업 — 요청이 쌓는 큐 한 줄. 실행기(ai.runner)가 queued 중 (priority, id) 차례로 꺼내 load → compute → apply를 돌린다.

    대상은 As-is 문단 id 목록(paragraph_ids, 한 작업에 10개까지)이고 종류별 인자는 payload(section_rank는 사람이 고른 To-be 문서 거름).
    실패 코드(error)는 정해진 짧은 값만 — 원문 · 서버 메시지는 담지 않는다.
    """

    __tablename__ = "ai_jobs"
    __table_args__ = (
        CheckConstraint(_build_in_check("kind", AI_JOB_KINDS), name="kind"),
        CheckConstraint(_build_in_check("status", AI_JOB_STATUSES), name="status"),
        Index("ix_ai_jobs_status_priority_id", "status", "priority", "id"),
        # 상단 바 목록이 묶음마다 하루 안에 끝난 작업을 찾는다(대기 · 실행 중은 위 (status, priority, id)가 찾는다)
        Index("ix_ai_jobs_bundle_id_finished_at", "bundle_id", "finished_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    bundle_id: Mapped[int] = mapped_column(ForeignKey("bundles.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(10))
    paragraph_ids: Mapped[list] = mapped_column(JSON, default=list)  # doc_paragraphs.id — FK 없음(문서를 다시 읽으면 문단이 사라진다)
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    error: Mapped[str] = mapped_column(String(40), default="")
    requested_by: Mapped[str] = mapped_column(String(100))
    request_id: Mapped[str] = mapped_column(String(32), index=True, default=generate_request_id)
    priority: Mapped[int] = mapped_column(SmallInteger, default=AI_PRIORITY_USER)
    background: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)


class AiSuggestion(Base):
    """AI 순위 제안 — As-is 문단 하나에 한 행(마지막 것). 매핑이 아니다(G9): 화면은 추천 후보 차례에만 쓰고 사람이 눌러야 저장된다.

    input_hash는 작업이 읽은 입력(문단 점수 글 · 후보 (To-be 문단, 글 해시)의 집합 · 예시 내용의 집합)의 sha256 — 추천을 물을 때 같은 값일 때만 쓴다.
    ranking은 그 문단 후보 가운데 To-be 문단 id 3개까지(차례가 순위). 점수 · AI의 설명 글은 담지 않는다(D5).
    """

    __tablename__ = "ai_suggestions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    bundle_id: Mapped[int] = mapped_column(ForeignKey("bundles.id", ondelete="CASCADE"), index=True)
    paragraph_id: Mapped[int] = mapped_column(ForeignKey("doc_paragraphs.id", ondelete="CASCADE"), unique=True)
    # 작업 행을 지워도 제안은 남는다(작업 목록은 기록일 뿐)
    job_id: Mapped[int | None] = mapped_column(ForeignKey("ai_jobs.id", ondelete="SET NULL"), index=True, default=None)
    ranking: Mapped[list] = mapped_column(JSON, default=list)
    deleted_likely: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    input_hash: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class MappingExample(Base):
    """매핑 예시 — 확정 매핑 한 대상을 AI 순위의 본보기(few-shot)로 쓰는 글(N12-R1). 매핑 저장과 같은 트랜잭션에서 바뀐 번호 묶음만
    새로 고친다(examples.refresh_examples). 사내 모델에만 가고 화면 · 로그에는 나가지 않는다(D5 · G10).

    paragraph_id는 지울 때 찾는 열쇠다(As-is 문단, FK 없음 — 문단이 지워져도 refresh가 행을 걷는다). To-be 쪽 칸은 Deleted · N/A 예시에서 비고
    tobe_kind는 NULL이다.
    """

    __tablename__ = "mapping_examples"
    __table_args__ = (
        CheckConstraint(_build_in_check("source", EXAMPLE_SOURCES), name="source"),
        CheckConstraint(_build_in_check("lang", OUTPUT_LANGS), name="lang"),
        CheckConstraint(_build_in_check("target_kind", MAPPING_TARGET_KINDS), name="target_kind"),
        CheckConstraint(f"tobe_kind IS NULL OR {_build_in_check('tobe_kind', DOC_KINDS)}", name="tobe_kind"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    source: Mapped[str] = mapped_column(String(10))
    bundle_id: Mapped[int] = mapped_column(ForeignKey("bundles.id", ondelete="CASCADE"), index=True)
    paragraph_id: Mapped[int] = mapped_column(Integer, index=True)
    lang: Mapped[str] = mapped_column(String(2))
    asis_text: Mapped[str] = mapped_column(Text)  # 문단 점수 글(section_rank.build_paragraph_score_text) — 1,000자 상한
    target_kind: Mapped[str] = mapped_column(String(10))
    tobe_kind: Mapped[str | None] = mapped_column(String(5), default=None)
    tobe_label: Mapped[str] = mapped_column(String(100), default="")  # export_rows.format_step_no
    tobe_title: Mapped[str] = mapped_column(String(500), default="")
    tobe_head: Mapped[str] = mapped_column(Text, default="")  # 섹션 글의 첫 줄들 — 300자 상한
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


# --- 쓰지 않는 표(정답표 씨앗 · 추천 점검, 0011 · 0012) — 코드는 들어냈고 마이그레이션 0016이 표를 버린다. 그때까지 모델만 둔다 ---


class SeedImport(Base):
    """더 쓰지 않는다 — 정답표 가져오기 기록(0016이 버린다)."""

    __tablename__ = "seed_imports"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    bundle_id: Mapped[int] = mapped_column(ForeignKey("bundles.id", ondelete="CASCADE"), index=True)
    file_name: Mapped[str] = mapped_column(String(255))
    sha256: Mapped[str] = mapped_column(String(64))
    layout: Mapped[dict] = mapped_column(JSON, default=dict)  # {header_row, columns{역할: 열 글자}}
    rows: Mapped[int] = mapped_column(Integer, default=0)  # 읽은 자료 줄(머리 위 줄 · 합계 줄은 빼고)
    matched: Mapped[int] = mapped_column(Integer, default=0)
    deleted: Mapped[int] = mapped_column(Integer, default=0)
    na: Mapped[int] = mapped_column(Integer, default=0)
    unmatched_doc: Mapped[int] = mapped_column(Integer, default=0)
    unmatched_asis: Mapped[int] = mapped_column(Integer, default=0)
    unmatched_tobe: Mapped[int] = mapped_column(Integer, default=0)
    relaxed: Mapped[int] = mapped_column(Integer, default=0)  # 맞춘 줄 가운데 앞 마디(조항 · Chapter)로 올려 맞춘 줄
    imported_by: Mapped[str] = mapped_column(String(100))
    imported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class SeedClear(Base):
    """더 쓰지 않는다 — 씨앗 묶음에서 사람이 지운 As-is 대상 표(0016이 버린다)."""

    __tablename__ = "seed_clears"
    __table_args__ = (
        UniqueConstraint("bundle_id", "source_kind", "source_id"),
        # 옛 값 그대로 — 0016이 표를 비웠고 3.5가 표를 버린다(새 MAPPING_SOURCE_KINDS로 바꾸면 리비전이 하나 더 든다)
        CheckConstraint(_build_in_check("source_kind", ("document", "group", "line")), name="source_kind"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    bundle_id: Mapped[int] = mapped_column(ForeignKey("bundles.id", ondelete="CASCADE"), index=True)
    source_kind: Mapped[str] = mapped_column(String(10))
    source_id: Mapped[int] = mapped_column(Integer)  # documents.id · asis_groups.id · asis_lines.id — FK 없음
    cleared_by: Mapped[str] = mapped_column(String(100))
    cleared_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class EvalRun(Base):
    """더 쓰지 않는다 — 추천 점검 숫자 표(0016이 버린다)."""

    __tablename__ = "eval_runs"
    __table_args__ = (CheckConstraint(_build_in_check("kind", EVAL_KINDS), name="kind"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    bundle_id: Mapped[int] = mapped_column(ForeignKey("bundles.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(4))
    n: Mapped[int] = mapped_column(Integer, default=0)
    top1: Mapped[int] = mapped_column(Integer, default=0)
    top3: Mapped[int] = mapped_column(Integer, default=0)
    doc1: Mapped[int] = mapped_column(Integer, default=0)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    run_by: Mapped[str] = mapped_column(String(100))
