"""asis lines, groups and tables — As-is lines built by the v1 splitter (rule 2) with number columns, noise and reference
marks, the number groups they fall in (first three number parts, one document-order stream), and how each table is read.

Adds tables only (no existing row changes). asis_groups.heading_line_id has no FK on purpose — lines point at groups, and
the group key pass rewrites the heading line, so a cycle of constraints would only get in the way.

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-04 01:23:55.632069

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = '0003'
down_revision: str | Sequence[str] | None = '0002'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('asis_groups',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('document_id', sa.Integer(), nullable=False),
    sa.Column('key', sa.String(length=100), nullable=False),
    sa.Column('order_index', sa.Integer(), nullable=False),
    sa.Column('heading_line_id', sa.Integer(), nullable=True),
    sa.Column('n_content_lines', sa.Integer(), nullable=False),
    sa.ForeignKeyConstraint(['document_id'], ['documents.id'], name=op.f('fk_asis_groups_document_id_documents'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_asis_groups')),
    sa.UniqueConstraint('document_id', 'key', name=op.f('uq_asis_groups_document_id'))
    )
    with op.batch_alter_table('asis_groups', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_asis_groups_document_id'), ['document_id'], unique=False)

    op.create_table('asis_tables',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('document_id', sa.Integer(), nullable=False),
    sa.Column('table_index', sa.Integer(), nullable=False),
    sa.Column('parent_index', sa.Integer(), nullable=True),
    sa.Column('depth', sa.Integer(), nullable=False),
    sa.Column('n_rows', sa.Integer(), nullable=False),
    sa.Column('n_cols', sa.Integer(), nullable=False),
    sa.Column('read_as', sa.String(length=10), nullable=False),
    sa.Column('read_as_auto', sa.String(length=10), nullable=False),
    sa.CheckConstraint("read_as IN ('paragraphs', 'rows', 'heading')", name=op.f('ck_asis_tables_read_as')),
    sa.CheckConstraint("read_as_auto IN ('paragraphs', 'rows', 'heading')", name=op.f('ck_asis_tables_read_as_auto')),
    sa.ForeignKeyConstraint(['document_id'], ['documents.id'], name=op.f('fk_asis_tables_document_id_documents'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_asis_tables')),
    sa.UniqueConstraint('document_id', 'table_index', name=op.f('uq_asis_tables_document_id'))
    )
    with op.batch_alter_table('asis_tables', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_asis_tables_document_id'), ['document_id'], unique=False)

    op.create_table('asis_lines',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('document_id', sa.Integer(), nullable=False),
    sa.Column('order_index', sa.Integer(), nullable=False),
    sa.Column('part', sa.String(length=10), nullable=False),
    sa.Column('kind', sa.String(length=10), nullable=False),
    sa.Column('lang', sa.String(length=7), nullable=False),
    sa.Column('text', sa.Text(), nullable=False),
    sa.Column('number', sa.String(length=40), nullable=True),
    sa.Column('number_hidden_len', sa.Integer(), nullable=False),
    sa.Column('number_source', sa.String(length=5), nullable=True),
    sa.Column('group_id', sa.Integer(), nullable=True),
    sa.Column('is_noise', sa.Boolean(), server_default=sa.false(), nullable=False),
    sa.Column('noise_kind', sa.String(length=10), nullable=True),
    sa.Column('is_ref', sa.Boolean(), server_default=sa.false(), nullable=False),
    sa.Column('block_seq', sa.Integer(), nullable=False),
    sa.Column('xml_path', sa.String(length=500), nullable=False),
    sa.Column('table_index', sa.Integer(), nullable=True),
    sa.Column('row_index', sa.Integer(), nullable=True),
    sa.Column('col_index', sa.Integer(), nullable=True),
    sa.Column('icon_tokens', sa.JSON(), nullable=False),
    sa.Column('spans', sa.JSON(), nullable=False),
    sa.Column('opener', sa.String(length=100), nullable=True),
    sa.CheckConstraint("kind IN ('heading', 'sentence', 'cell', 'figure', 'caption', 'table')", name=op.f('ck_asis_lines_kind')),
    sa.CheckConstraint("lang IN ('ko', 'en', 'neutral')", name=op.f('ck_asis_lines_lang')),
    sa.CheckConstraint("noise_kind IN ('toc', 'front', 'history')", name=op.f('ck_asis_lines_noise_kind')),
    sa.CheckConstraint("number_source IN ('auto', 'typed', 'cell', 'pair')", name=op.f('ck_asis_lines_number_source')),
    sa.CheckConstraint("part IN ('body', 'header', 'footer', 'footnote', 'endnote', 'textbox')", name=op.f('ck_asis_lines_part')),
    sa.ForeignKeyConstraint(['document_id'], ['documents.id'], name=op.f('fk_asis_lines_document_id_documents'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['group_id'], ['asis_groups.id'], name=op.f('fk_asis_lines_group_id_asis_groups'), ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_asis_lines'))
    )
    with op.batch_alter_table('asis_lines', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_asis_lines_document_id'), ['document_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_asis_lines_group_id'), ['group_id'], unique=False)



def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('asis_lines', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_asis_lines_group_id'))
        batch_op.drop_index(batch_op.f('ix_asis_lines_document_id'))

    op.drop_table('asis_lines')
    with op.batch_alter_table('asis_tables', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_asis_tables_document_id'))

    op.drop_table('asis_tables')
    with op.batch_alter_table('asis_groups', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_asis_groups_document_id'))

    op.drop_table('asis_groups')
