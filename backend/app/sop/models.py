"""SOP 섹션 매핑 ORM 모델 — 묶음 · 구성원 · 쓰기 기록(0001), 문서 · 원본 · 추출 · 블록 · 표 · 그림(0002), To-be 마디 · 줄(0004).

모델을 바꾸면 Alembic 리비전이 필요하다. As-is 줄 · To-be 마디 · 매핑 등은 모듈마다 자기 리비전으로 더한다(제품 명세 §5.2).
"""

from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
    false,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models import Base, _now
from app.sop.constants import (
    DOC_KINDS,
    DOC_SIDES,
    DOC_STATUSES,
    LANGUAGE_LAYOUTS,
    MEMBER_ROLES,
    OUTPUT_LANGS,
    TOBE_LEVELS,
    TOBE_LINE_KINDS,
)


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


# --- To-be 섹션 나무 (0004) ---


class TobeNode(Base):
    """To-be 문서 나무의 마디 — 문서가 Ready가 되는 트랜잭션에서 한 번 만들고 고치지 않는다(tobe_tree.build_tobe_tree).

    국문 · 영문 두 세트에서 경로가 같으면 한 마디다 — 제목은 언어 칸에 따로, 줄은 tobe_lines에 언어와 함께.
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
