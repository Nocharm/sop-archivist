"""ai model display names — ai_model_settings.display_name, a short name the admin gives a chat model (NULL = no name, the
screen shows "server / model" as before). Display only: it never enters a selector, an AI call, a hash or a usage row.

Only adds one nullable column; no existing row is changed or deleted, so no user approval is needed (root CLAUDE.md).
Downgrade drops the column.

Revision ID: 0028
Revises: 0027
Create Date: 2026-12-14 10:13:29.096467

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0028'
down_revision: str | Sequence[str] | None = '0027'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    with op.batch_alter_table('ai_model_settings', schema=None) as batch_op:
        batch_op.add_column(sa.Column('display_name', sa.String(length=40), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('ai_model_settings', schema=None) as batch_op:
        batch_op.drop_column('display_name')
