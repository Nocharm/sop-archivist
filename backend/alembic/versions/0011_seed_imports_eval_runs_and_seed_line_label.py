"""seed imports, eval runs and seed line label — the answer-sheet seed import (N13): one row per import (file name, sha256,
the chosen columns and row counts only — the file itself is not kept), recommendation check numbers (one row per bundle
and kind, counts only) and, per mapping, the line letters the seed import lifted to a section (read by stage 2).

Adds two tables and a column, and widens a CHECK (no existing row changes): existing mappings get seed_line_label ''.
eval_runs.kind is 'text' or 'ai'. ai_jobs.kind gains 'rank_eval' (the AI column of the recommendation check).

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-04 07:04:23.748476

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0011'
down_revision: str | Sequence[str] | None = '0010'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('eval_runs',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('bundle_id', sa.Integer(), nullable=False),
    sa.Column('kind', sa.String(length=4), nullable=False),
    sa.Column('n', sa.Integer(), nullable=False),
    sa.Column('top1', sa.Integer(), nullable=False),
    sa.Column('top3', sa.Integer(), nullable=False),
    sa.Column('doc1', sa.Integer(), nullable=False),
    sa.Column('started_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('finished_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('run_by', sa.String(length=100), nullable=False),
    sa.CheckConstraint("kind IN ('text', 'ai')", name=op.f('ck_eval_runs_kind')),
    sa.ForeignKeyConstraint(['bundle_id'], ['bundles.id'], name=op.f('fk_eval_runs_bundle_id_bundles'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_eval_runs'))
    )
    with op.batch_alter_table('eval_runs', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_eval_runs_bundle_id'), ['bundle_id'], unique=False)

    op.create_table('seed_imports',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('bundle_id', sa.Integer(), nullable=False),
    sa.Column('file_name', sa.String(length=255), nullable=False),
    sa.Column('sha256', sa.String(length=64), nullable=False),
    sa.Column('layout', sa.JSON(), nullable=False),
    sa.Column('rows', sa.Integer(), nullable=False),
    sa.Column('matched', sa.Integer(), nullable=False),
    sa.Column('deleted', sa.Integer(), nullable=False),
    sa.Column('na', sa.Integer(), nullable=False),
    sa.Column('unmatched_doc', sa.Integer(), nullable=False),
    sa.Column('unmatched_asis', sa.Integer(), nullable=False),
    sa.Column('unmatched_tobe', sa.Integer(), nullable=False),
    sa.Column('relaxed', sa.Integer(), nullable=False),
    sa.Column('imported_by', sa.String(length=100), nullable=False),
    sa.Column('imported_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['bundle_id'], ['bundles.id'], name=op.f('fk_seed_imports_bundle_id_bundles'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_seed_imports'))
    )
    with op.batch_alter_table('seed_imports', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_seed_imports_bundle_id'), ['bundle_id'], unique=False)

    with op.batch_alter_table('mappings', schema=None) as batch_op:
        batch_op.add_column(sa.Column('seed_line_label', sa.String(length=40), server_default='', nullable=False))

    # autogenerate does not compare CHECK constraints — widened by hand (constants.AI_JOB_KINDS)
    with op.batch_alter_table('ai_jobs', schema=None) as batch_op:
        batch_op.drop_constraint(op.f('ck_ai_jobs_kind'), type_='check')
        batch_op.create_check_constraint(op.f('ck_ai_jobs_kind'), "kind IN ('section_rank', 'rank_eval')")



def downgrade() -> None:
    """Downgrade schema."""
    op.execute("DELETE FROM ai_jobs WHERE kind = 'rank_eval'")
    with op.batch_alter_table('ai_jobs', schema=None) as batch_op:
        batch_op.drop_constraint(op.f('ck_ai_jobs_kind'), type_='check')
        batch_op.create_check_constraint(op.f('ck_ai_jobs_kind'), "kind IN ('section_rank')")

    with op.batch_alter_table('mappings', schema=None) as batch_op:
        batch_op.drop_column('seed_line_label')

    with op.batch_alter_table('seed_imports', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_seed_imports_bundle_id'))

    op.drop_table('seed_imports')
    with op.batch_alter_table('eval_runs', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_eval_runs_bundle_id'))

    op.drop_table('eval_runs')
