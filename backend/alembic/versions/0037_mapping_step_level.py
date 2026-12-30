"""mapping step level — mappings.step_level, how far the To-be Step No. of the result table and the Excel is shortened: 0 is the full
text 'A (Chapter 2, 2.1)', 1 and up are the shorter texts in order ('2.1', 'Chapter 2'; app/sop/step_levels.py). User decision
2026-12-30.

Only adds a column with a default. Every existing row gets 0, so the table and the Excel read as before; mappings, Change summary and
Justification are not changed or deleted. Downgrade drops the column.

Revision ID: 0037
Revises: 0036
Create Date: 2026-12-30 09:00:00.000000

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0037'
down_revision: str | Sequence[str] | None = '0036'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    with op.batch_alter_table('mappings', schema=None) as batch_op:
        batch_op.add_column(sa.Column('step_level', sa.SmallInteger(), server_default='0', nullable=False))


def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('mappings', schema=None) as batch_op:
        batch_op.drop_column('step_level')
