"""asis edits and human group keys — the As-is edit log (one row per edit, the undo material) and, per As-is line, the
human group key (key_start · key_pin), the dismissed order-break flag and the ids a split or joined line came from.

Adds a table and columns only (no existing row changes): existing lines get no human key (NULL = follow the automatic
key), break_dismissed false and edited_from NULL. asis_edits.op is one of the ASIS_EDIT_OPS values.

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-04 05:16:27.593478

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0009'
down_revision: str | Sequence[str] | None = '0008'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('asis_edits',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('document_id', sa.Integer(), nullable=False),
    sa.Column('actor', sa.String(length=100), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('op', sa.String(length=20), nullable=False),
    sa.Column('payload', sa.JSON(), nullable=False),
    sa.CheckConstraint("op IN ('key_start', 'key_pin', 'reset', 'split', 'join', 'lang', 'noise', 'read_as', 'excel_import', 'dismiss')", name=op.f('ck_asis_edits_op')),
    sa.ForeignKeyConstraint(['document_id'], ['documents.id'], name=op.f('fk_asis_edits_document_id_documents'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_asis_edits')),
    sqlite_autoincrement=True
    )
    with op.batch_alter_table('asis_edits', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_asis_edits_document_id'), ['document_id'], unique=False)

    with op.batch_alter_table('asis_lines', schema=None) as batch_op:
        batch_op.add_column(sa.Column('key_start', sa.String(length=100), nullable=True))
        batch_op.add_column(sa.Column('key_pin', sa.String(length=100), nullable=True))
        batch_op.add_column(sa.Column('break_dismissed', sa.Boolean(), server_default=sa.false(), nullable=False))
        batch_op.add_column(sa.Column('edited_from', sa.JSON(), nullable=True))



def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('asis_lines', schema=None) as batch_op:
        batch_op.drop_column('edited_from')
        batch_op.drop_column('break_dismissed')
        batch_op.drop_column('key_pin')
        batch_op.drop_column('key_start')

    with op.batch_alter_table('asis_edits', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_asis_edits_document_id'))

    op.drop_table('asis_edits')
