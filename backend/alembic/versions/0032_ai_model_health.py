"""ai model health — who switched a chat model off, the on/off history, and the model a suggestion fell over from (user decision
2026-12-16: periodic check with automatic off/on, an admin can switch off a model in use, calls fall over to the next model).

ai_model_settings gains is_auto_off (true = the periodic check switched it off and may switch it back on; false = an admin did),
state_cause, state_at, state_by. ai_model_events is new: one row each time a model goes on or off. ai_suggestions and
change_summary_suggestions gain switched_from (the model that was asked first but did not answer; '' when the call did not fall over).

Only adds columns and a table. Every existing row keeps its values: a model that is off today reads as "switched off by an admin"
(is_auto_off false), which is what it was, so no existing row is changed or deleted and no user approval is needed (root CLAUDE.md).
Downgrade drops the table and the columns - the older code cannot hold them (a model the check switched off stays off, as an admin's).

Revision ID: 0032
Revises: 0031
Create Date: 2026-12-16 08:00:00.000000

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0032'
down_revision: str | Sequence[str] | None = '0031'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    with op.batch_alter_table('ai_model_settings', schema=None) as batch_op:
        batch_op.add_column(sa.Column('is_auto_off', sa.Boolean(), server_default=sa.false(), nullable=False))
        batch_op.add_column(sa.Column('state_cause', sa.String(length=20), nullable=True))
        batch_op.add_column(sa.Column('state_at', sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column('state_by', sa.String(length=100), nullable=True))
    op.create_table(
        'ai_model_events',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('model', sa.String(length=200), nullable=False),
        sa.Column('is_enabled', sa.Boolean(), nullable=False),
        sa.Column('is_auto', sa.Boolean(), nullable=False),
        sa.Column('login_id', sa.String(length=100), nullable=True),
        sa.Column('cause', sa.String(length=20), server_default='', nullable=False),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_ai_model_events')),
    )
    with op.batch_alter_table('ai_model_events', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_ai_model_events_at'), ['at'], unique=False)
    with op.batch_alter_table('ai_suggestions', schema=None) as batch_op:
        batch_op.add_column(sa.Column('switched_from', sa.String(length=200), server_default='', nullable=False))
    with op.batch_alter_table('change_summary_suggestions', schema=None) as batch_op:
        batch_op.add_column(sa.Column('switched_from', sa.String(length=200), server_default='', nullable=False))


def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('change_summary_suggestions', schema=None) as batch_op:
        batch_op.drop_column('switched_from')
    with op.batch_alter_table('ai_suggestions', schema=None) as batch_op:
        batch_op.drop_column('switched_from')
    with op.batch_alter_table('ai_model_events', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_ai_model_events_at'))
    op.drop_table('ai_model_events')
    with op.batch_alter_table('ai_model_settings', schema=None) as batch_op:
        batch_op.drop_column('state_by')
        batch_op.drop_column('state_at')
        batch_op.drop_column('state_cause')
        batch_op.drop_column('is_auto_off')
