"""v2 baseline — the ten app-wide tables (directory, access, usage, batch runs) plus bundles, members and write events.

The v1 revisions 0001–0043 are gone (tag v1-final); a v1 database is wiped before this runs — docs/deploy/v2-reset.md.
batch_job_runs keeps its v1 columns: the backup sidecar (scripts/db-backup.sh) inserts into it.

Revision ID: 0001
Revises:
Create Date: 2026-12-03 23:36:15.850272

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0001"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('access_audit_events',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('occurred_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('actor', sa.String(length=100), nullable=False),
    sa.Column('action', sa.String(length=30), nullable=False),
    sa.Column('detail', sa.JSON(), nullable=False),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_access_audit_events'))
    )
    with op.batch_alter_table('access_audit_events', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_access_audit_events_occurred_at'), ['occurred_at'], unique=False)

    op.create_table('ai_usage_events',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('occurred_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('login_id', sa.String(length=100), nullable=False),
    sa.Column('feature', sa.String(length=50), nullable=False),
    sa.Column('model', sa.String(length=200), nullable=False),
    sa.Column('prompt_tokens', sa.Integer(), nullable=True),
    sa.Column('completion_tokens', sa.Integer(), nullable=True),
    sa.Column('ok', sa.Boolean(), nullable=False),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_ai_usage_events'))
    )
    with op.batch_alter_table('ai_usage_events', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_ai_usage_events_login_id'), ['login_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_ai_usage_events_occurred_at'), ['occurred_at'], unique=False)

    op.create_table('batch_job_runs',
    sa.Column('job', sa.String(length=40), nullable=False),
    sa.Column('outcome', sa.String(length=10), nullable=False),
    sa.Column('ran_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('detail', sa.Text(), nullable=True),
    sa.PrimaryKeyConstraint('job', 'outcome', name=op.f('pk_batch_job_runs'))
    )
    op.create_table('bundles',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('code', sa.String(length=20), nullable=False),
    sa.Column('title', sa.String(length=200), nullable=False),
    sa.Column('output_lang', sa.String(length=2), nullable=False),
    sa.Column('default_justification', sa.Text(), nullable=False),
    sa.Column('is_seed', sa.Boolean(), server_default=sa.false(), nullable=False),
    sa.Column('revision', sa.Integer(), nullable=False),
    sa.Column('created_by', sa.String(length=100), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint("output_lang IN ('ko', 'en')", name=op.f('ck_bundles_output_lang')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_bundles')),
    sa.UniqueConstraint('code', name=op.f('uq_bundles_code'))
    )
    op.create_table('departments',
    sa.Column('dept_code', sa.String(length=100), nullable=False),
    sa.Column('parent_dept_code', sa.String(length=100), nullable=True),
    sa.Column('level', sa.Integer(), nullable=False),
    sa.Column('name', sa.String(length=300), nullable=False),
    sa.Column('name_ko', sa.String(length=300), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.PrimaryKeyConstraint('dept_code', name=op.f('pk_departments'))
    )
    op.create_table('employees',
    sa.Column('login_id', sa.String(length=100), nullable=False),
    sa.Column('name', sa.String(length=200), nullable=False),
    sa.Column('source', sa.String(length=10), nullable=False),
    sa.Column('org_l1', sa.String(length=200), nullable=True),
    sa.Column('org_l2', sa.String(length=200), nullable=True),
    sa.Column('org_l3', sa.String(length=200), nullable=True),
    sa.Column('org_l4', sa.String(length=200), nullable=True),
    sa.Column('org_l5', sa.String(length=200), nullable=True),
    sa.Column('department', sa.String(length=200), nullable=False),
    sa.Column('active', sa.Boolean(), nullable=False),
    sa.Column('dept_code', sa.String(length=100), nullable=True),
    sa.Column('korean_name', sa.String(length=200), nullable=False),
    sa.Column('korean_dept', sa.String(length=200), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.PrimaryKeyConstraint('login_id', name=op.f('pk_employees'))
    )
    op.create_table('hr_sync_runs',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('ran_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('outcome', sa.String(length=10), nullable=False),
    sa.Column('detail', sa.Text(), nullable=True),
    sa.Column('scanned', sa.Integer(), nullable=False),
    sa.Column('created', sa.Integer(), nullable=False),
    sa.Column('deactivated', sa.Integer(), nullable=False),
    sa.Column('reactivated', sa.Integer(), nullable=False),
    sa.Column('deleted', sa.Integer(), nullable=False),
    sa.Column('skipped', sa.Integer(), nullable=False),
    sa.Column('duplicates', sa.Integer(), nullable=False),
    sa.Column('managed', sa.Integer(), nullable=False),
    sa.Column('mass_departure', sa.Boolean(), nullable=False),
    sa.Column('changes', sa.JSON(), nullable=True),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_hr_sync_runs'))
    )
    with op.batch_alter_table('hr_sync_runs', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_hr_sync_runs_ran_at'), ['ran_at'], unique=False)

    op.create_table('login_records',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('login_id', sa.String(length=100), nullable=False),
    sa.Column('name', sa.String(length=200), nullable=True),
    sa.Column('occurred_at', sa.DateTime(timezone=True), nullable=False),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_login_records'))
    )
    with op.batch_alter_table('login_records', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_login_records_login_id'), ['login_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_login_records_occurred_at'), ['occurred_at'], unique=False)

    op.create_table('roles',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('name', sa.String(length=100), nullable=False),
    sa.Column('description', sa.String(length=500), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_roles')),
    sa.UniqueConstraint('name', name=op.f('uq_roles_name'))
    )
    op.create_table('access_grants',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('subject_type', sa.String(length=10), nullable=False),
    sa.Column('subject_id', sa.String(length=100), nullable=False),
    sa.Column('role_id', sa.Integer(), nullable=True),
    sa.Column('permission', sa.String(length=100), nullable=True),
    sa.Column('created_by', sa.String(length=100), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint('(role_id IS NOT NULL AND permission IS NULL) OR (role_id IS NULL AND permission IS NOT NULL)', name=op.f('ck_access_grants_role_xor_permission')),
    sa.ForeignKeyConstraint(['role_id'], ['roles.id'], name=op.f('fk_access_grants_role_id_roles'), ondelete='RESTRICT'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_access_grants'))
    )
    op.create_table('bundle_events',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('bundle_id', sa.Integer(), nullable=False),
    sa.Column('kind', sa.String(length=40), nullable=False),
    sa.Column('actor', sa.String(length=100), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('payload', sa.JSON(), nullable=False),
    sa.ForeignKeyConstraint(['bundle_id'], ['bundles.id'], name=op.f('fk_bundle_events_bundle_id_bundles'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_bundle_events'))
    )
    with op.batch_alter_table('bundle_events', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_bundle_events_at'), ['at'], unique=False)
        batch_op.create_index(batch_op.f('ix_bundle_events_bundle_id'), ['bundle_id'], unique=False)

    op.create_table('bundle_members',
    sa.Column('bundle_id', sa.Integer(), nullable=False),
    sa.Column('login_id', sa.String(length=100), nullable=False),
    sa.Column('role', sa.String(length=10), nullable=False),
    sa.Column('added_by', sa.String(length=100), nullable=False),
    sa.Column('added_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint("role IN ('owner', 'editor')", name=op.f('ck_bundle_members_role')),
    sa.ForeignKeyConstraint(['bundle_id'], ['bundles.id'], name=op.f('fk_bundle_members_bundle_id_bundles'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('bundle_id', 'login_id', name=op.f('pk_bundle_members'))
    )
    with op.batch_alter_table('bundle_members', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_bundle_members_login_id'), ['login_id'], unique=False)

    op.create_table('role_permissions',
    sa.Column('role_id', sa.Integer(), nullable=False),
    sa.Column('permission', sa.String(length=100), nullable=False),
    sa.ForeignKeyConstraint(['role_id'], ['roles.id'], name=op.f('fk_role_permissions_role_id_roles'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('role_id', 'permission', name=op.f('pk_role_permissions'))
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table('role_permissions')
    with op.batch_alter_table('bundle_members', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_bundle_members_login_id'))

    op.drop_table('bundle_members')
    with op.batch_alter_table('bundle_events', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_bundle_events_bundle_id'))
        batch_op.drop_index(batch_op.f('ix_bundle_events_at'))

    op.drop_table('bundle_events')
    op.drop_table('access_grants')
    op.drop_table('roles')
    with op.batch_alter_table('login_records', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_login_records_occurred_at'))
        batch_op.drop_index(batch_op.f('ix_login_records_login_id'))

    op.drop_table('login_records')
    with op.batch_alter_table('hr_sync_runs', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_hr_sync_runs_ran_at'))

    op.drop_table('hr_sync_runs')
    op.drop_table('employees')
    op.drop_table('departments')
    op.drop_table('bundles')
    op.drop_table('batch_job_runs')
    with op.batch_alter_table('ai_usage_events', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_ai_usage_events_occurred_at'))
        batch_op.drop_index(batch_op.f('ix_ai_usage_events_login_id'))

    op.drop_table('ai_usage_events')
    with op.batch_alter_table('access_audit_events', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_access_audit_events_occurred_at'))

    op.drop_table('access_audit_events')
