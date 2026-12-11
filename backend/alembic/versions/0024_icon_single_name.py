"""icon names become one name — bundle_icon_names and icon_kinds get one `name` instead of name_ko and name_en (사용자 결정 2026-12-11).

A name is not written per language any more: the board, the dictionary and the result Excel use the one name whatever the bundle's
output language. Existing rows are merged, then the two language columns are dropped — this changes stored rows:
- bundle_icon_names: the name in the bundle's output language (bundles.output_lang) if it is not blank, else the other one.
- icon_kinds (the dictionary has no language): name_en if it is not blank, else name_ko.
Spaces around the kept name are trimmed; a row whose two names are blank keeps an empty name (it reads as no name).

On sqlite batch_alter_table rebuilds both tables to drop the columns (CHECK, FK and indexes are reflected and recreated); postgres
alters in place. Downgrade re-adds both language columns and copies the one name into each (the dropped other-language name is gone).

Revision ID: 0024
Revises: 0023
Create Date: 2026-12-11 18:00:00.000000

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0024'
down_revision: str | Sequence[str] | None = '0023'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_NAME_MAX = 100  # constants.ICON_NAME_MAX
_TABLES = ('bundle_icon_names', 'icon_kinds')

# TRIM · NULLIF · COALESCE read the same on sqlite and postgres
_MERGE_BUNDLE_NAMES = sa.text(
    "UPDATE bundle_icon_names SET name = CASE"
    " WHEN (SELECT output_lang FROM bundles WHERE bundles.id = bundle_icon_names.bundle_id) = 'en'"
    " THEN COALESCE(NULLIF(TRIM(name_en), ''), TRIM(name_ko))"
    " ELSE COALESCE(NULLIF(TRIM(name_ko), ''), TRIM(name_en)) END"
)
_MERGE_DICTIONARY_NAMES = sa.text("UPDATE icon_kinds SET name = COALESCE(NULLIF(TRIM(name_en), ''), TRIM(name_ko))")


def upgrade() -> None:
    """Upgrade schema."""
    for table in _TABLES:
        with op.batch_alter_table(table, schema=None) as batch_op:
            batch_op.add_column(sa.Column('name', sa.String(length=_NAME_MAX), server_default='', nullable=False))
    op.execute(_MERGE_BUNDLE_NAMES)
    op.execute(_MERGE_DICTIONARY_NAMES)
    for table in _TABLES:
        with op.batch_alter_table(table, schema=None) as batch_op:
            batch_op.drop_column('name_en')
            batch_op.drop_column('name_ko')


def downgrade() -> None:
    """Downgrade schema."""
    for table in _TABLES:
        with op.batch_alter_table(table, schema=None) as batch_op:
            batch_op.add_column(sa.Column('name_ko', sa.String(length=_NAME_MAX), server_default='', nullable=False))
            batch_op.add_column(sa.Column('name_en', sa.String(length=_NAME_MAX), server_default='', nullable=False))
        op.execute(sa.text(f"UPDATE {table} SET name_ko = name, name_en = name"))  # noqa: S608 -- 이 파일이 적은 표 이름
    for table in _TABLES:
        with op.batch_alter_table(table, schema=None) as batch_op:
            batch_op.drop_column('name')
