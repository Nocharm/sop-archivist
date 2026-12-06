"""axis values and document axis columns — the managed list of plants and instruments, and the plant / instrument ids a
document carries (an empty list means "common": no filtering).

Adds a table and columns only (no existing row changes): existing documents get empty lists and no source. A document's
axis_source is NULL or one of template, title, both, human.

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-04 04:02:42.159009

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0006'
down_revision: str | Sequence[str] | None = '0005'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('axis_values',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('kind', sa.String(length=10), nullable=False),
    sa.Column('name', sa.String(length=200), nullable=False),
    sa.Column('aliases', sa.JSON(), nullable=False),
    sa.Column('active', sa.Boolean(), server_default=sa.true(), nullable=False),
    sa.Column('created_by', sa.String(length=100), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint("kind IN ('plant', 'instrument')", name=op.f('ck_axis_values_kind')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_axis_values')),
    sa.UniqueConstraint('kind', 'name', name=op.f('uq_axis_values_kind'))
    )
    with op.batch_alter_table('documents', schema=None) as batch_op:
        batch_op.add_column(sa.Column('axis_plants', sa.JSON(), server_default=sa.text("'[]'"), nullable=False))
        batch_op.add_column(sa.Column('axis_instruments', sa.JSON(), server_default=sa.text("'[]'"), nullable=False))
        batch_op.add_column(sa.Column('axis_source', sa.String(length=10), nullable=True))
        batch_op.add_column(sa.Column('axis_raw', sa.String(length=100), nullable=True))
        batch_op.create_check_constraint(
            op.f('ck_documents_axis_source'),
            "axis_source IS NULL OR axis_source IN ('template', 'title', 'both', 'human')",
        )



def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('documents', schema=None) as batch_op:
        batch_op.drop_constraint(op.f('ck_documents_axis_source'), type_='check')
        batch_op.drop_column('axis_raw')
        batch_op.drop_column('axis_source')
        batch_op.drop_column('axis_instruments')
        batch_op.drop_column('axis_plants')

    op.drop_table('axis_values')
