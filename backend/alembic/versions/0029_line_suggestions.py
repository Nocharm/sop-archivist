"""line suggestions — ai_suggestions.line_key, so the AI rank can keep one row per As-is paragraph and one per set of lines picked
inside it (user decision 2026-12-14: a line pick gets suggestions and an AI rank for those lines only). The unique key on
paragraph_id becomes (paragraph_id, line_key); its name stays uq_ai_suggestions_paragraph_id (the naming convention takes the first
column).

Only adds a column (empty string = the whole paragraph, so every existing row keeps its meaning) and widens the unique key; no existing
row is changed or deleted, so no user approval is needed (root CLAUDE.md). Downgrade deletes the line rows first (they would break the
old unique key) and drops the column.

Revision ID: 0029
Revises: 0028
Create Date: 2026-12-14 16:30:00.000000

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0029'
down_revision: str | Sequence[str] | None = '0028'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    with op.batch_alter_table('ai_suggestions', schema=None) as batch_op:
        batch_op.add_column(sa.Column('line_key', sa.String(length=64), server_default='', nullable=False))
        batch_op.drop_constraint(batch_op.f('uq_ai_suggestions_paragraph_id'), type_='unique')
        batch_op.create_unique_constraint(batch_op.f('uq_ai_suggestions_paragraph_id'), ['paragraph_id', 'line_key'])


def downgrade() -> None:
    """Downgrade schema."""
    suggestions = sa.table('ai_suggestions', sa.column('line_key', sa.String()))
    op.execute(sa.delete(suggestions).where(suggestions.c.line_key != ''))
    with op.batch_alter_table('ai_suggestions', schema=None) as batch_op:
        batch_op.drop_constraint(batch_op.f('uq_ai_suggestions_paragraph_id'), type_='unique')
        batch_op.create_unique_constraint(batch_op.f('uq_ai_suggestions_paragraph_id'), ['paragraph_id'])
        batch_op.drop_column('line_key')
