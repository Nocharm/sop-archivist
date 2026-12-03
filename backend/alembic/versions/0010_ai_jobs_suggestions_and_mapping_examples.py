"""ai jobs, ai suggestions and mapping examples — the AI section rank (N12): a job queue (one row per job of up to ten
As-is groups), the last AI ranking per As-is group (node ids only, with the hash of the input it was made from), and
confirmed mappings turned into few-shot example text.

Adds three tables only (no existing row changes). ai_jobs.kind is 'section_rank', status is 'queued', 'running',
'done', 'failed', 'stale' or 'cancelled'. mapping_examples.source is 'bundle' or 'seed'.

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-04 06:15:17.729462

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0010'
down_revision: str | Sequence[str] | None = '0009'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('ai_jobs',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('bundle_id', sa.Integer(), nullable=False),
    sa.Column('kind', sa.String(length=20), nullable=False),
    sa.Column('status', sa.String(length=10), nullable=False),
    sa.Column('group_ids', sa.JSON(), nullable=False),
    sa.Column('payload', sa.JSON(), nullable=False),
    sa.Column('attempts', sa.Integer(), nullable=False),
    sa.Column('error', sa.String(length=40), nullable=False),
    sa.Column('requested_by', sa.String(length=100), nullable=False),
    sa.Column('request_id', sa.String(length=32), nullable=False),
    sa.Column('priority', sa.SmallInteger(), nullable=False),
    sa.Column('background', sa.Boolean(), server_default=sa.false(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('started_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('finished_at', sa.DateTime(timezone=True), nullable=True),
    sa.CheckConstraint("kind IN ('section_rank')", name=op.f('ck_ai_jobs_kind')),
    sa.CheckConstraint("status IN ('queued', 'running', 'done', 'failed', 'stale', 'cancelled')", name=op.f('ck_ai_jobs_status')),
    sa.ForeignKeyConstraint(['bundle_id'], ['bundles.id'], name=op.f('fk_ai_jobs_bundle_id_bundles'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_ai_jobs'))
    )
    with op.batch_alter_table('ai_jobs', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_ai_jobs_bundle_id'), ['bundle_id'], unique=False)
        batch_op.create_index('ix_ai_jobs_bundle_id_finished_at', ['bundle_id', 'finished_at'], unique=False)
        batch_op.create_index(batch_op.f('ix_ai_jobs_request_id'), ['request_id'], unique=False)
        batch_op.create_index('ix_ai_jobs_status_priority_id', ['status', 'priority', 'id'], unique=False)

    op.create_table('mapping_examples',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('source', sa.String(length=10), nullable=False),
    sa.Column('bundle_id', sa.Integer(), nullable=False),
    sa.Column('group_id', sa.Integer(), nullable=False),
    sa.Column('lang', sa.String(length=2), nullable=False),
    sa.Column('asis_text', sa.Text(), nullable=False),
    sa.Column('target_kind', sa.String(length=10), nullable=False),
    sa.Column('tobe_kind', sa.String(length=5), nullable=True),
    sa.Column('tobe_label', sa.String(length=100), nullable=False),
    sa.Column('tobe_title', sa.String(length=500), nullable=False),
    sa.Column('tobe_head', sa.Text(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint("lang IN ('ko', 'en')", name=op.f('ck_mapping_examples_lang')),
    sa.CheckConstraint("source IN ('bundle', 'seed')", name=op.f('ck_mapping_examples_source')),
    sa.CheckConstraint("target_kind IN ('node', 'deleted', 'na')", name=op.f('ck_mapping_examples_target_kind')),
    sa.CheckConstraint("tobe_kind IS NULL OR tobe_kind IN ('SOP', 'WI', 'other')", name=op.f('ck_mapping_examples_tobe_kind')),
    sa.ForeignKeyConstraint(['bundle_id'], ['bundles.id'], name=op.f('fk_mapping_examples_bundle_id_bundles'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_mapping_examples'))
    )
    with op.batch_alter_table('mapping_examples', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_mapping_examples_bundle_id'), ['bundle_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_mapping_examples_group_id'), ['group_id'], unique=False)

    op.create_table('ai_suggestions',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('bundle_id', sa.Integer(), nullable=False),
    sa.Column('group_id', sa.Integer(), nullable=False),
    sa.Column('job_id', sa.Integer(), nullable=True),
    sa.Column('ranking', sa.JSON(), nullable=False),
    sa.Column('deleted_likely', sa.Boolean(), server_default=sa.false(), nullable=False),
    sa.Column('input_hash', sa.String(length=64), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['bundle_id'], ['bundles.id'], name=op.f('fk_ai_suggestions_bundle_id_bundles'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['group_id'], ['asis_groups.id'], name=op.f('fk_ai_suggestions_group_id_asis_groups'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['job_id'], ['ai_jobs.id'], name=op.f('fk_ai_suggestions_job_id_ai_jobs'), ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_ai_suggestions')),
    sa.UniqueConstraint('group_id', name=op.f('uq_ai_suggestions_group_id'))
    )
    with op.batch_alter_table('ai_suggestions', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_ai_suggestions_bundle_id'), ['bundle_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_ai_suggestions_job_id'), ['job_id'], unique=False)



def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('ai_suggestions', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_ai_suggestions_job_id'))
        batch_op.drop_index(batch_op.f('ix_ai_suggestions_bundle_id'))

    op.drop_table('ai_suggestions')
    with op.batch_alter_table('mapping_examples', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_mapping_examples_group_id'))
        batch_op.drop_index(batch_op.f('ix_mapping_examples_bundle_id'))

    op.drop_table('mapping_examples')
    with op.batch_alter_table('ai_jobs', schema=None) as batch_op:
        batch_op.drop_index('ix_ai_jobs_status_priority_id')
        batch_op.drop_index(batch_op.f('ix_ai_jobs_request_id'))
        batch_op.drop_index('ix_ai_jobs_bundle_id_finished_at')
        batch_op.drop_index(batch_op.f('ix_ai_jobs_bundle_id'))

    op.drop_table('ai_jobs')
