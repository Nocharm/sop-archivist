"""SOP 섹션 매핑 ORM 모델 — 묶음 · 구성원 · 쓰기 기록 (모델을 바꾸면 Alembic 리비전이 필요하다).

문서 · As-is 줄 · To-be 마디 · 매핑 등은 모듈마다 자기 리비전으로 더한다(제품 명세 §5.2).
"""

from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import JSON, Boolean, CheckConstraint, DateTime, ForeignKey, Integer, String, Text, false
from sqlalchemy.orm import Mapped, mapped_column

from app.models import Base, _now
from app.sop.constants import MEMBER_ROLES, OUTPUT_LANGS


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
