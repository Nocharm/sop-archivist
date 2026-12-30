"""ai suggestion basis — ai_suggestions.basis_hash, the hash of what a stored AI rank stands on (the As-is score text, the To-be documents
it could pick from, and the text of the To-be paragraphs it ranked). When the input hash has moved on (a save on the paragraph above
changes the candidate order and the examples) but this value still holds, the stored rank is shown until the new one arrives instead of
making the person wait again (user decision 2026-12-19, project review R4).

Only adds a column with an empty default (every existing row gets "" = no basis recorded, so it is never shown as an old answer - the
behaviour those rows had), so no existing row is changed or deleted and no user approval is needed (root CLAUDE.md). Downgrade drops
the column.

Revision ID: 0033
Revises: 0032
Create Date: 2026-12-19 21:00:00.000000

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0033'
down_revision: str | Sequence[str] | None = '0032'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    with op.batch_alter_table('ai_suggestions', schema=None) as batch_op:
        batch_op.add_column(sa.Column('basis_hash', sa.String(length=64), server_default='', nullable=False))


def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('ai_suggestions', schema=None) as batch_op:
        batch_op.drop_column('basis_hash')
