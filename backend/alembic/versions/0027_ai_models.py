"""ai models — ai_model_settings (per-model enable, rows only for models an admin touched) and ai_feature_models (one chat
model per AI feature), plus ai_usage_events.latency_ms with an index on (model, occurred_at) for per-model status, and the producing model on ai_suggestions / change_summary_suggestions.

Only adds tables and nullable or defaulted columns; no existing row is changed or deleted, so no user approval is needed (root
CLAUDE.md). The model list itself stays in env (AI_ENDPOINTS) — no URL or token goes into these tables. Downgrade drops them.

Revision ID: 0027
Revises: 0026
Create Date: 2026-12-14 07:01:04.543438

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0027'
down_revision: str | Sequence[str] | None = '0026'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('ai_feature_models',
    sa.Column('feature', sa.String(length=50), nullable=False),
    sa.Column('model', sa.String(length=200), nullable=False),
    sa.Column('updated_by', sa.String(length=100), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint("feature IN ('section_rank', 'change_summary', 'grant_ai')", name=op.f('ck_ai_feature_models_feature')),
    sa.PrimaryKeyConstraint('feature', name=op.f('pk_ai_feature_models'))
    )
    op.create_table('ai_model_settings',
    sa.Column('model', sa.String(length=200), nullable=False),
    sa.Column('is_enabled', sa.Boolean(), server_default=sa.true(), nullable=False),
    sa.Column('updated_by', sa.String(length=100), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.PrimaryKeyConstraint('model', name=op.f('pk_ai_model_settings'))
    )
    with op.batch_alter_table('ai_suggestions', schema=None) as batch_op:
        batch_op.add_column(sa.Column('model', sa.String(length=200), server_default='', nullable=False))

    with op.batch_alter_table('ai_usage_events', schema=None) as batch_op:
        batch_op.add_column(sa.Column('latency_ms', sa.Integer(), nullable=True))
        batch_op.create_index('ix_ai_usage_events_model_occurred_at', ['model', 'occurred_at'], unique=False)

    with op.batch_alter_table('change_summary_suggestions', schema=None) as batch_op:
        batch_op.add_column(sa.Column('model', sa.String(length=200), server_default='', nullable=False))



def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('change_summary_suggestions', schema=None) as batch_op:
        batch_op.drop_column('model')

    with op.batch_alter_table('ai_usage_events', schema=None) as batch_op:
        batch_op.drop_index('ix_ai_usage_events_model_occurred_at')
        batch_op.drop_column('latency_ms')

    with op.batch_alter_table('ai_suggestions', schema=None) as batch_op:
        batch_op.drop_column('model')

    op.drop_table('ai_model_settings')
    op.drop_table('ai_feature_models')
