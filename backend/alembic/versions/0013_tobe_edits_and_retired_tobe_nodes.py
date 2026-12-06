"""tobe edits and retired tobe nodes — the To-be structure edit log (one row per edit, the undo material:
move_lines · promote · demote · relabel, 2026-12-06 spec) and, per To-be node, the edit that merged it into the previous
section (retired_edit_id — the node row stays so its mapping ids can come back on undo).

Adds a table and a nullable column only (no existing row changes, no data move): every existing node gets
retired_edit_id NULL (= shown). tobe_edits.op is one of the TOBE_EDIT_OPS values. retired_edit_id has no FK on purpose —
adding an FK column makes sqlite rebuild tobe_nodes, and the rebuild can cascade into tobe_lines and mappings.

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-06 12:01:52.284828

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0013'
down_revision: str | Sequence[str] | None = '0012'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('tobe_edits',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('document_id', sa.Integer(), nullable=False),
    sa.Column('actor', sa.String(length=100), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('op', sa.String(length=20), nullable=False),
    sa.Column('payload', sa.JSON(), nullable=False),
    sa.CheckConstraint("op IN ('move_lines', 'promote', 'demote', 'relabel')", name=op.f('ck_tobe_edits_op')),
    sa.ForeignKeyConstraint(['document_id'], ['documents.id'], name=op.f('fk_tobe_edits_document_id_documents'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_tobe_edits')),
    sqlite_autoincrement=True
    )
    with op.batch_alter_table('tobe_edits', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_tobe_edits_document_id'), ['document_id'], unique=False)

    with op.batch_alter_table('tobe_nodes', schema=None) as batch_op:
        batch_op.add_column(sa.Column('retired_edit_id', sa.Integer(), nullable=True))



def downgrade() -> None:
    """Downgrade schema."""
    # sqlite rebuilds tobe_nodes here, yet no cascade into tobe_lines/mappings: alembic/env.py runs on its own engine without the
    # app's PRAGMA foreign_keys=ON listener, so FKs are off (test_tobe_edit_downgrade_keeps_nodes_lines_and_mappings)
    with op.batch_alter_table('tobe_nodes', schema=None) as batch_op:
        batch_op.drop_column('retired_edit_id')

    with op.batch_alter_table('tobe_edits', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_tobe_edits_document_id'))

    op.drop_table('tobe_edits')
