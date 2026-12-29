"""bundle row layout — bundles.row_layout, how the result table and the Excel put To-be places into rows: 'one' (one row per As-is part,
every To-be document and Step No. in it) or 'each' (one row per To-be paragraph, the only shape before this revision). User decision
2026-12-30.

Only adds a column with a default. Every existing bundle gets 'one', so its table and Excel show one row per As-is part until someone
picks 'each' again; mappings, Change summary and Justification are not changed or deleted. There is no CHECK constraint: adding one makes
sqlite rebuild bundles, and dropping the old table would cascade to every child row. The API accepts only the two values.
Downgrade drops the column.

Revision ID: 0036
Revises: 0035
Create Date: 2026-12-30 07:40:00.000000

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0036'
down_revision: str | Sequence[str] | None = '0035'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    with op.batch_alter_table('bundles', schema=None) as batch_op:
        batch_op.add_column(sa.Column('row_layout', sa.String(length=4), server_default='one', nullable=False))


def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('bundles', schema=None) as batch_op:
        batch_op.drop_column('row_layout')
