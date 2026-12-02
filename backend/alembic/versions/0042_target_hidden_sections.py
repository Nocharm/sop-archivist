"""Add target_hidden_sections (a New document section a person hid — one row per heading unit).

Revision ID: 0042
Revises: 0041
Create Date: 2026-12-02 15:24:16.108302

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0042"
down_revision: str | Sequence[str] | None = "0041"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    # 새 표 하나만 더한다 — 기존 행은 읽지도 바꾸지도 않는다(숨김 행이 없는 묶음은 숨긴 것이 없다)
    op.create_table(
        "target_hidden_sections",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("document_id", sa.Integer(), nullable=False),
        sa.Column("heading_unit_id", sa.Integer(), nullable=False),
        sa.Column("created_by", sa.String(length=100), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["document_id"], ["documents.id"], name=op.f("fk_target_hidden_sections_document_id_documents"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["heading_unit_id"], ["units.id"], name=op.f("fk_target_hidden_sections_heading_unit_id_units"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_target_hidden_sections")),
        sa.UniqueConstraint("document_id", "heading_unit_id", name=op.f("uq_target_hidden_sections_document_id")),
    )
    with op.batch_alter_table("target_hidden_sections", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_target_hidden_sections_heading_unit_id"), ["heading_unit_id"], unique=False)


def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table("target_hidden_sections", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_target_hidden_sections_heading_unit_id"))
    op.drop_table("target_hidden_sections")
