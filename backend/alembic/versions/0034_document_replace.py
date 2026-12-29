"""document replace — two new tables for "replace with an edited file" (user decision 2026-12-29).

mapping_rechecks: where a changed paragraph was sent before the file was replaced, with the texts written there. Not a mapping: a person
restores it or decides again. document_previous: one full previous state per document (the old file, and the document fields, structure and
mappings as gzip JSON), so a wrong upload can be taken back. It makes the database and its backups larger by about one file per replaced
document.

Only adds tables - no existing row is changed or deleted, so no user approval is needed (root CLAUDE.md). Downgrade drops both tables.

Revision ID: 0034
Revises: 0033
Create Date: 2026-12-29 15:00:00.000000

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0034'
down_revision: str | Sequence[str] | None = '0033'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        'mapping_rechecks',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('bundle_id', sa.Integer(), nullable=False),
        sa.Column('document_id', sa.Integer(), nullable=False),
        sa.Column('event_id', sa.Integer(), nullable=False),
        sa.Column('source_kind', sa.String(length=10), nullable=False),
        sa.Column('source_id', sa.Integer(), nullable=False),
        sa.Column('paragraph_id', sa.Integer(), nullable=True),
        sa.Column('before_lines', sa.JSON(), nullable=False),
        sa.Column('rows', sa.JSON(), nullable=False),
        sa.Column('created_by', sa.String(length=100), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("source_kind IN ('document', 'paragraph', 'line')", name=op.f('ck_mapping_rechecks_source_kind')),
        sa.ForeignKeyConstraint(['bundle_id'], ['bundles.id'], name=op.f('fk_mapping_rechecks_bundle_id_bundles'), ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['document_id'], ['documents.id'], name=op.f('fk_mapping_rechecks_document_id_documents'), ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_mapping_rechecks')),
        sqlite_autoincrement=True,
    )
    with op.batch_alter_table('mapping_rechecks', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_mapping_rechecks_bundle_id'), ['bundle_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_mapping_rechecks_document_id'), ['document_id'], unique=False)
    op.create_table(
        'document_previous',
        sa.Column('document_id', sa.Integer(), nullable=False),
        sa.Column('file_name', sa.String(length=255), nullable=False),
        sa.Column('content', sa.LargeBinary(), nullable=False),
        sa.Column('state', sa.LargeBinary(), nullable=False),
        sa.Column('replaced_by', sa.String(length=100), nullable=False),
        sa.Column('replaced_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['document_id'], ['documents.id'], name=op.f('fk_document_previous_document_id_documents'), ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('document_id', name=op.f('pk_document_previous')),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table('document_previous')
    with op.batch_alter_table('mapping_rechecks', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_mapping_rechecks_document_id'))
        batch_op.drop_index(batch_op.f('ix_mapping_rechecks_bundle_id'))
    op.drop_table('mapping_rechecks')
