"""icon kinds and bundle icon names — the icon dictionary (one row per picture MD5: template seed candidate, active
dictionary entry or dismissed) and the names a bundle gave to icon kinds (bundle name beats the dictionary name).

Adds two tables only (no existing row changes). icon_kinds.origin is 'template' or 'admin', status is 'candidate',
'active' or 'dismissed'.

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-04 05:23:28.296883

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0008'
down_revision: str | Sequence[str] | None = '0007'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('icon_kinds',
    sa.Column('md5', sa.String(length=32), nullable=False),
    sa.Column('name_ko', sa.String(length=100), nullable=False),
    sa.Column('name_en', sa.String(length=100), nullable=False),
    sa.Column('origin', sa.String(length=10), nullable=False),
    sa.Column('status', sa.String(length=10), nullable=False),
    sa.Column('sample', sa.LargeBinary(), nullable=True),
    sa.Column('content_type', sa.String(length=100), nullable=False),
    sa.Column('created_by', sa.String(length=100), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint("origin IN ('template', 'admin')", name=op.f('ck_icon_kinds_origin')),
    sa.CheckConstraint("status IN ('candidate', 'active', 'dismissed')", name=op.f('ck_icon_kinds_status')),
    sa.PrimaryKeyConstraint('md5', name=op.f('pk_icon_kinds'))
    )
    with op.batch_alter_table('icon_kinds', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_icon_kinds_status'), ['status'], unique=False)

    op.create_table('bundle_icon_names',
    sa.Column('bundle_id', sa.Integer(), nullable=False),
    sa.Column('md5', sa.String(length=32), nullable=False),
    sa.Column('name_ko', sa.String(length=100), nullable=False),
    sa.Column('name_en', sa.String(length=100), nullable=False),
    sa.Column('named_by', sa.String(length=100), nullable=False),
    sa.Column('named_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['bundle_id'], ['bundles.id'], name=op.f('fk_bundle_icon_names_bundle_id_bundles'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('bundle_id', 'md5', name=op.f('pk_bundle_icon_names'))
    )
    with op.batch_alter_table('bundle_icon_names', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_bundle_icon_names_md5'), ['md5'], unique=False)



def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('bundle_icon_names', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_bundle_icon_names_md5'))

    op.drop_table('bundle_icon_names')
    with op.batch_alter_table('icon_kinds', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_icon_kinds_status'))

    op.drop_table('icon_kinds')
