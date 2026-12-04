"""seed clears — the As-is targets a person cleared in a seed bundle (B2). Clearing leaves no mapping row, so without this
a second answer-sheet import would bring the seed answer back; the import now treats these targets like targets with a human row.
One row per (bundle, source kind, source id); undoing the clear removes it.

Adds one table (no existing row changes).

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-04 11:53:08.255501

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0012'
down_revision: str | Sequence[str] | None = '0011'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('seed_clears',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('bundle_id', sa.Integer(), nullable=False),
    sa.Column('source_kind', sa.String(length=10), nullable=False),
    sa.Column('source_id', sa.Integer(), nullable=False),
    sa.Column('cleared_by', sa.String(length=100), nullable=False),
    sa.Column('cleared_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint("source_kind IN ('document', 'group', 'line')", name=op.f('ck_seed_clears_source_kind')),
    sa.ForeignKeyConstraint(['bundle_id'], ['bundles.id'], name=op.f('fk_seed_clears_bundle_id_bundles'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_seed_clears')),
    sa.UniqueConstraint('bundle_id', 'source_kind', 'source_id', name=op.f('uq_seed_clears_bundle_id'))
    )
    with op.batch_alter_table('seed_clears', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_seed_clears_bundle_id'), ['bundle_id'], unique=False)


def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('seed_clears', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_seed_clears_bundle_id'))

    op.drop_table('seed_clears')
