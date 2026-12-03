"""mappings and justification phrases — a confirmed "As-is target → To-be target" row per target (document · group · line →
node · deleted · na, several rows per source for 1:n) and the shared list of justification phrases people have added.

Adds tables only (no existing row changes). A row with target_kind 'node' must carry target_node_id and the others must not;
a source holds at most one row without a node (Deleted or N/A).

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-04 02:19:28.670982

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = '0005'
down_revision: str | Sequence[str] | None = '0004'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('justification_phrases',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('text', sa.String(length=1000), nullable=False),
    sa.Column('lang', sa.String(length=2), nullable=False),
    sa.Column('use_count', sa.Integer(), nullable=False),
    sa.Column('last_used_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('created_by', sa.String(length=100), nullable=False),
    sa.Column('active', sa.Boolean(), server_default=sa.true(), nullable=False),
    sa.CheckConstraint("lang IN ('ko', 'en')", name=op.f('ck_justification_phrases_lang')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_justification_phrases')),
    sa.UniqueConstraint('text', name=op.f('uq_justification_phrases_text'))
    )
    with op.batch_alter_table('justification_phrases', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_justification_phrases_last_used_at'), ['last_used_at'], unique=False)

    op.create_table('mappings',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('bundle_id', sa.Integer(), nullable=False),
    sa.Column('source_kind', sa.String(length=10), nullable=False),
    sa.Column('source_id', sa.Integer(), nullable=False),
    sa.Column('target_kind', sa.String(length=10), nullable=False),
    sa.Column('target_node_id', sa.Integer(), nullable=True),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.Column('justification_extra', sa.Text(), nullable=False),
    sa.Column('change_summary', sa.Text(), nullable=False),
    sa.Column('unchanged_override', sa.String(length=10), nullable=True),
    sa.Column('origin', sa.String(length=12), nullable=False),
    sa.Column('created_by', sa.String(length=100), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updated_by', sa.String(length=100), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint("(target_kind = 'node') = (target_node_id IS NOT NULL)", name=op.f('ck_mappings_target_node')),
    sa.CheckConstraint("origin IN ('human', 'recommended', 'ai', 'seed')", name=op.f('ck_mappings_origin')),
    sa.CheckConstraint("source_kind IN ('document', 'group', 'line')", name=op.f('ck_mappings_source_kind')),
    sa.CheckConstraint("target_kind IN ('node', 'deleted', 'na')", name=op.f('ck_mappings_target_kind')),
    sa.CheckConstraint("unchanged_override IN ('changed', 'unchanged')", name=op.f('ck_mappings_unchanged_override')),
    sa.ForeignKeyConstraint(['bundle_id'], ['bundles.id'], name=op.f('fk_mappings_bundle_id_bundles'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['target_node_id'], ['tobe_nodes.id'], name=op.f('fk_mappings_target_node_id_tobe_nodes'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_mappings')),
    sa.UniqueConstraint('bundle_id', 'source_kind', 'source_id', 'target_kind', 'target_node_id', name=op.f('uq_mappings_bundle_id')),
    # undo restores a deleted row under its own id, so sqlite must not hand that id to a newer row (postgres never does)
    sqlite_autoincrement=True,
    )
    with op.batch_alter_table('mappings', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_mappings_bundle_id'), ['bundle_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_mappings_target_node_id'), ['target_node_id'], unique=False)
        batch_op.create_index('uq_mappings_source_without_node', ['bundle_id', 'source_kind', 'source_id'], unique=True, sqlite_where=sa.text('target_node_id IS NULL'), postgresql_where=sa.text('target_node_id IS NULL'))



def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('mappings', schema=None) as batch_op:
        batch_op.drop_index('uq_mappings_source_without_node', sqlite_where=sa.text('target_node_id IS NULL'), postgresql_where=sa.text('target_node_id IS NULL'))
        batch_op.drop_index(batch_op.f('ix_mappings_target_node_id'))
        batch_op.drop_index(batch_op.f('ix_mappings_bundle_id'))

    op.drop_table('mappings')
    with op.batch_alter_table('justification_phrases', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_justification_phrases_last_used_at'))

    op.drop_table('justification_phrases')
