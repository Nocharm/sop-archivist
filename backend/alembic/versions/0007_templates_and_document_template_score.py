"""templates and document template score — the official templates an admin uploads (bytes stay in the DB) and, per
document, the template facts read at upload, the template score, where the kind came from and whether the
"is this To-be?" question was asked.

Adds a table and columns only (no existing row changes): existing documents get no facts or score (they are not
re-read), kind_source 'guess' and side_asked false. kind_source is 'guess' or 'human'.

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-04 04:32:44.117807

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0007'
down_revision: str | Sequence[str] | None = '0006'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('templates',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('kind', sa.String(length=10), nullable=False),
    sa.Column('file_name', sa.String(length=255), nullable=False),
    sa.Column('size_bytes', sa.Integer(), nullable=False),
    sa.Column('content', sa.LargeBinary(), nullable=False),
    sa.Column('profile_styles', sa.JSON(), nullable=False),
    sa.Column('small_images', sa.JSON(), nullable=False),
    sa.Column('self_check', sa.JSON(), nullable=False),
    sa.Column('uploaded_by', sa.String(length=100), nullable=False),
    sa.Column('uploaded_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint("kind IN ('SOP', 'WI', 'general')", name=op.f('ck_templates_kind')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_templates'))
    )
    with op.batch_alter_table('templates', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_templates_kind'), ['kind'], unique=False)

    with op.batch_alter_table('documents', schema=None) as batch_op:
        batch_op.add_column(sa.Column('kind_source', sa.String(length=10), server_default='guess', nullable=False))
        batch_op.add_column(sa.Column('template_facts', sa.JSON(), nullable=True))
        batch_op.add_column(sa.Column('template_score', sa.JSON(), nullable=True))
        batch_op.add_column(sa.Column('side_asked', sa.Boolean(), server_default=sa.false(), nullable=False))
        batch_op.create_check_constraint(op.f('ck_documents_kind_source'), "kind_source IN ('guess', 'human')")



def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('documents', schema=None) as batch_op:
        batch_op.drop_constraint(op.f('ck_documents_kind_source'), type_='check')
        batch_op.drop_column('side_asked')
        batch_op.drop_column('template_score')
        batch_op.drop_column('template_facts')
        batch_op.drop_column('kind_source')

    with op.batch_alter_table('templates', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_templates_kind'))

    op.drop_table('templates')
