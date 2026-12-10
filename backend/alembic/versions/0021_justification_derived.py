"""justification provenance — remember that a justification came from the AI, also after someone edits it.

Adds mappings.justification_derived. The pick list candidates are read by admins across bundles, so a text that came from the AI
(which has read the documents) must not become one. Until now only the save request said so; editing the stored text later lost it.
Additive only: existing rows get false, no row is deleted or changed. Plain ADD COLUMN with a server default, so sqlite does not
rebuild the table.

Revision ID: 0021
Revises: 0020
Create Date: 2026-12-11 14:00:00.000000

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0021'
down_revision: str | Sequence[str] | None = '0020'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('mappings', sa.Column('justification_derived', sa.Boolean(), server_default=sa.false(), nullable=False))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('mappings', 'justification_derived')
