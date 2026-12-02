"""Add identity_stop_phrases (phrases the same-text suggestion skips — an admin list) with its first four phrases.

Revision ID: 0043
Revises: 0042
Create Date: 2026-12-02 23:40:00.000000

"""
from collections.abc import Sequence
from datetime import datetime, timedelta, timezone

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0043"
down_revision: str | Sequence[str] | None = "0042"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# 처음 문구 — 저장 꼴(identity_text.normalize_stop_phrase: 정규화한 글의 대소문자를 접은 것) 그대로 적는다. 리비전은 그때의 값을
# 박아 두어야 해서 앱 함수를 부르지 않는다(시험 test_0043_…이 지금 함수의 답과 같음을 본다)
FIRST_PHRASES = ("n/a", "해당 없음", "not applicable", "없음")
# 처음 문구가 든 때 — 리비전을 언제 돌려도 같은 값이게 이 목록을 만든 날(KST, app.clock과 같은 기준)로 박는다
_FIRST_AT = datetime(2026, 12, 2, tzinfo=timezone(timedelta(hours=9)))


def upgrade() -> None:
    """Upgrade schema."""
    # 새 표 하나와 그 표의 처음 행만 더한다 — 기존 표 · 행은 읽지도 바꾸지도 않는다
    phrases = op.create_table(
        "identity_stop_phrases",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("phrase", sa.String(length=200), nullable=False),
        sa.Column("created_by", sa.String(length=100), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_identity_stop_phrases")),
        sa.UniqueConstraint("phrase", name=op.f("uq_identity_stop_phrases_phrase")),
    )
    op.bulk_insert(
        phrases, [{"phrase": phrase, "created_by": "system", "created_at": _FIRST_AT} for phrase in FIRST_PHRASES]
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table("identity_stop_phrases")
