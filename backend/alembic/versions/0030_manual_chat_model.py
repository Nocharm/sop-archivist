"""manual chat model — ai_feature_models.feature may also be 'manual_chat' (the manual chat's chat model, picked like the other features).

Only widens the CHECK on ai_feature_models.feature; no row is changed or deleted, so no user approval is needed (root CLAUDE.md).
Downgrade deletes a 'manual_chat' row (an admin's pick for a feature the older code does not have) before narrowing it back.

Revision ID: 0030
Revises: 0029
Create Date: 2026-12-14 18:00:00.000000

"""
from collections.abc import Sequence

from alembic import op


# revision identifiers, used by Alembic.
revision: str = '0030'
down_revision: str | Sequence[str] | None = '0029'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_OLD = "feature IN ('section_rank', 'change_summary', 'grant_ai')"
_NEW = "feature IN ('section_rank', 'change_summary', 'grant_ai', 'manual_chat')"


def upgrade() -> None:
    with op.batch_alter_table('ai_feature_models', schema=None) as batch_op:
        batch_op.drop_constraint(op.f('ck_ai_feature_models_feature'), type_='check')
        batch_op.create_check_constraint(op.f('ck_ai_feature_models_feature'), _NEW)


def downgrade() -> None:
    op.execute("DELETE FROM ai_feature_models WHERE feature = 'manual_chat'")
    with op.batch_alter_table('ai_feature_models', schema=None) as batch_op:
        batch_op.drop_constraint(op.f('ck_ai_feature_models_feature'), type_='check')
        batch_op.create_check_constraint(op.f('ck_ai_feature_models_feature'), _OLD)
