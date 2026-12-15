"""ai line picks — ai_suggestions.line_picks, the lines the AI rank picked inside a long candidate section (user decision 2026-12-15,
line-level suggestions Q6 B: the AI looks at lines too; off until AI_SECTION_RANK_LINES_ENABLED is turned on). JSON object of
candidate To-be paragraph id (as text) -> line ids; NULL when the rank did not ask for lines.

Only adds a nullable column (every existing row stays NULL = no line picks, which is what they were), so no existing row is changed
or deleted and no user approval is needed (root CLAUDE.md). Downgrade drops the column.

Revision ID: 0031
Revises: 0030
Create Date: 2026-12-15 17:30:00.000000

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0031'
down_revision: str | Sequence[str] | None = '0030'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    with op.batch_alter_table('ai_suggestions', schema=None) as batch_op:
        batch_op.add_column(sa.Column('line_picks', sa.JSON(), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('ai_suggestions', schema=None) as batch_op:
        batch_op.drop_column('line_picks')
