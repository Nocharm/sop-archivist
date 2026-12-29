"""bundle reset state — one new table for the staged "Reset bundle" (user decision 2026-12-29).

bundle_reset_states: one row per bundle with what a reset removed (all mappings, and the structure of the documents it rebuilt, as gzip JSON),
so the reset window can go back to before it. The next reset replaces the row.

Only adds a table - no existing row is changed or deleted, so no user approval is needed (root CLAUDE.md). Downgrade drops the table.

Revision ID: 0035
Revises: 0034
Create Date: 2026-12-29 18:30:00.000000

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0035'
down_revision: str | Sequence[str] | None = '0034'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        'bundle_reset_states',
        sa.Column('bundle_id', sa.Integer(), nullable=False),
        sa.Column('level', sa.String(length=10), nullable=False),
        sa.Column('event_id', sa.Integer(), nullable=False),
        sa.Column('state', sa.LargeBinary(), nullable=False),
        sa.Column('reset_by', sa.String(length=100), nullable=False),
        sa.Column('reset_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("level IN ('mappings', 'edits', 'all')", name=op.f('ck_bundle_reset_states_level')),
        sa.ForeignKeyConstraint(['bundle_id'], ['bundles.id'], name=op.f('fk_bundle_reset_states_bundle_id_bundles'), ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('bundle_id', name=op.f('pk_bundle_reset_states')),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table('bundle_reset_states')
