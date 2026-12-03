"""tobe nodes and lines — the section tree of a To-be document (chapter · step · line · clause · part nodes with a path
unique in the document and a title per language) and the lines right under each node (one language set per line).

Adds tables only (no existing row changes). The tree is built in the transaction that makes a To-be document ready.
down_revision is 0002 while 0003 (As-is lines, N03) is not on this branch — whoever merges second re-points it.

Revision ID: 0004
Revises: 0002
Create Date: 2026-12-04 01:18:33.241104

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = '0004'
down_revision: str | Sequence[str] | None = '0002'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('tobe_nodes',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('document_id', sa.Integer(), nullable=False),
    sa.Column('parent_id', sa.Integer(), nullable=True),
    sa.Column('path', sa.String(length=200), nullable=False),
    sa.Column('level', sa.String(length=10), nullable=False),
    sa.Column('label', sa.String(length=60), nullable=False),
    sa.Column('number_parts', sa.JSON(), nullable=False),
    sa.Column('title_ko', sa.String(length=500), nullable=False),
    sa.Column('title_en', sa.String(length=500), nullable=False),
    sa.Column('order_index', sa.Integer(), nullable=False),
    sa.Column('is_section', sa.Boolean(), nullable=False),
    sa.CheckConstraint("level IN ('chapter', 'step', 'line', 'clause', 'part')", name=op.f('ck_tobe_nodes_level')),
    sa.ForeignKeyConstraint(['document_id'], ['documents.id'], name=op.f('fk_tobe_nodes_document_id_documents'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['parent_id'], ['tobe_nodes.id'], name=op.f('fk_tobe_nodes_parent_id_tobe_nodes'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_tobe_nodes')),
    sa.UniqueConstraint('document_id', 'path', name=op.f('uq_tobe_nodes_document_id'))
    )
    with op.batch_alter_table('tobe_nodes', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_tobe_nodes_document_id'), ['document_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_tobe_nodes_parent_id'), ['parent_id'], unique=False)

    op.create_table('tobe_lines',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('node_id', sa.Integer(), nullable=False),
    sa.Column('lang', sa.String(length=2), nullable=False),
    sa.Column('kind', sa.String(length=10), nullable=False),
    sa.Column('text', sa.Text(), nullable=False),
    sa.Column('order_index', sa.Integer(), nullable=False),
    sa.Column('block_seq', sa.Integer(), nullable=False),
    sa.Column('icon_tokens', sa.JSON(), nullable=False),
    sa.CheckConstraint("kind IN ('sentence', 'cell', 'heading', 'figure', 'caption', 'key_point')", name=op.f('ck_tobe_lines_kind')),
    sa.CheckConstraint("lang IN ('ko', 'en')", name=op.f('ck_tobe_lines_lang')),
    sa.ForeignKeyConstraint(['node_id'], ['tobe_nodes.id'], name=op.f('fk_tobe_lines_node_id_tobe_nodes'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_tobe_lines'))
    )
    with op.batch_alter_table('tobe_lines', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_tobe_lines_node_id'), ['node_id'], unique=False)


def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('tobe_lines', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_tobe_lines_node_id'))

    op.drop_table('tobe_lines')
    with op.batch_alter_table('tobe_nodes', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_tobe_nodes_parent_id'))
        batch_op.drop_index(batch_op.f('ix_tobe_nodes_document_id'))

    op.drop_table('tobe_nodes')
