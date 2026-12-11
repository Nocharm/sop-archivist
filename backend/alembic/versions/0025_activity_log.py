"""activity log — activity_events (one row per API request), activity_daily (old days folded per day · person · feature) and app_settings (key → JSON).

Only adds three tables; no existing row is changed or deleted, so no user approval is needed (root CLAUDE.md). activity_events has no FK to
bundles or employees on purpose: deleting a bundle must not erase its usage history. Downgrade drops the three tables.

Revision ID: 0025
Revises: 0024
Create Date: 2026-12-12 01:34:59.448755

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0025'
down_revision: str | Sequence[str] | None = '0024'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('activity_daily',
    sa.Column('day', sa.Date(), nullable=False),
    sa.Column('login_id', sa.String(length=100), nullable=False),
    sa.Column('feature', sa.String(length=50), nullable=False),
    sa.Column('requests', sa.Integer(), nullable=False),
    sa.Column('errors', sa.Integer(), nullable=False),
    sa.Column('slow', sa.Integer(), nullable=False),
    sa.PrimaryKeyConstraint('day', 'login_id', 'feature', name=op.f('pk_activity_daily'))
    )
    op.create_table('activity_events',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('login_id', sa.String(length=100), nullable=True),
    sa.Column('method', sa.String(length=10), nullable=False),
    sa.Column('route', sa.String(length=200), nullable=False),
    sa.Column('feature', sa.String(length=50), nullable=True),
    sa.Column('status', sa.Integer(), nullable=False),
    sa.Column('duration_ms', sa.Integer(), nullable=False),
    sa.Column('bundle_id', sa.Integer(), nullable=True),
    sa.Column('request_id', sa.String(length=16), nullable=False),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_activity_events'))
    )
    with op.batch_alter_table('activity_events', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_activity_events_at'), ['at'], unique=False)
        batch_op.create_index('ix_activity_events_bundle_id_at', ['bundle_id', 'at'], unique=False)
        batch_op.create_index('ix_activity_events_feature_at', ['feature', 'at'], unique=False)
        batch_op.create_index('ix_activity_events_login_id_at', ['login_id', 'at'], unique=False)

    op.create_table('app_settings',
    sa.Column('key', sa.String(length=100), nullable=False),
    sa.Column('value', sa.JSON(), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.PrimaryKeyConstraint('key', name=op.f('pk_app_settings'))
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table('app_settings')
    with op.batch_alter_table('activity_events', schema=None) as batch_op:
        batch_op.drop_index('ix_activity_events_login_id_at')
        batch_op.drop_index('ix_activity_events_feature_at')
        batch_op.drop_index('ix_activity_events_bundle_id_at')
        batch_op.drop_index(batch_op.f('ix_activity_events_at'))

    op.drop_table('activity_events')
    op.drop_table('activity_daily')
