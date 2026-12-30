"""change summary match - change_summary_suggestions.match, whether the AI thinks the As-is passage and the To-be section belong together
(ok, partial, unrelated) and what each side is about. The Edit texts window warns with it; the AI never changes a mapping. User decision
2026-12-30.

Only adds a nullable column. Existing suggestions keep NULL (not judged); mappings are not changed or deleted. Downgrade drops the column.

Revision ID: 0038
Revises: 0037
Create Date: 2026-12-30 16:00:00.000000

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0038'
down_revision: str | Sequence[str] | None = '0037'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    with op.batch_alter_table('change_summary_suggestions', schema=None) as batch_op:
        batch_op.add_column(sa.Column('match', sa.JSON(none_as_null=True), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('change_summary_suggestions', schema=None) as batch_op:
        batch_op.drop_column('match')
