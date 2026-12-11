"""marks on To-be paragraphs — mappings.source_kind accepts 'added' and 'no_row' (새로 더함 설계 2026-12-11 §4).

Widens only the CHECK of mappings.source_kind (constants.MAPPING_SOURCE_KINDS). 'added' is a To-be paragraph (or new lines of one)
a person put in the result Excel as a "-" row, 'no_row' is one they set aside. source_id is the To-be paragraph id at the time of
marking, the target is the paragraph or a line. Additive only: no row is deleted or changed.

autogenerate does not compare CHECK constraints, so this is written by hand like 0019. On sqlite batch_alter_table rebuilds the
table: sqlite_autoincrement is passed again and the old sqlite_sequence value is put back (undo restores a mapping under its own
id), and the two partial unique indexes are dropped before and created after the rebuild so their WHERE survives. Postgres alters in
place. Downgrade refuses while mark rows exist rather than delete them.

Revision ID: 0023
Revises: 0022
Create Date: 2026-12-11 09:00:00.000000

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0023'
down_revision: str | Sequence[str] | None = '0022'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_OLD_KINDS = "source_kind IN ('document', 'paragraph', 'line')"
_NEW_KINDS = "source_kind IN ('document', 'paragraph', 'line', 'added', 'no_row')"
_WITHOUT_PARAGRAPH_INDEX = "uq_mappings_source_without_paragraph"
_LINE_INDEX = "uq_mappings_source_line"


def _read_sequence(table: str) -> int | None:
    bind = op.get_bind()
    if bind.dialect.name != "sqlite":
        return None
    return bind.execute(sa.text("SELECT seq FROM sqlite_sequence WHERE name = :name"), {"name": table}).scalar()


def _put_back_sequence(table: str, seq: int | None) -> None:
    if seq is None:
        return
    bind = op.get_bind()
    now = bind.execute(sa.text("SELECT seq FROM sqlite_sequence WHERE name = :name"), {"name": table}).scalar() or 0
    bind.execute(sa.text("DELETE FROM sqlite_sequence WHERE name = :name"), {"name": table})
    bind.execute(sa.text("INSERT INTO sqlite_sequence (name, seq) VALUES (:name, :seq)"), {"name": table, "seq": max(seq, now)})


def _replace_source_kinds(kinds: str) -> None:
    seq = _read_sequence("mappings")
    with op.batch_alter_table('mappings', schema=None) as batch_op:
        batch_op.drop_index(_LINE_INDEX)
        batch_op.drop_index(_WITHOUT_PARAGRAPH_INDEX)
    with op.batch_alter_table('mappings', schema=None, table_kwargs={"sqlite_autoincrement": True}) as batch_op:
        batch_op.drop_constraint(op.f('ck_mappings_source_kind'), type_='check')
        batch_op.create_check_constraint(op.f('ck_mappings_source_kind'), kinds)
    deleted, line = sa.text("target_kind = 'deleted'"), sa.text('target_line_id IS NOT NULL')
    with op.batch_alter_table('mappings', schema=None) as batch_op:
        batch_op.create_index(
            _WITHOUT_PARAGRAPH_INDEX, ['bundle_id', 'source_kind', 'source_id'], unique=True, sqlite_where=deleted,
            postgresql_where=deleted,
        )
        batch_op.create_index(
            _LINE_INDEX, ['bundle_id', 'source_kind', 'source_id', 'target_line_id'], unique=True, sqlite_where=line,
            postgresql_where=line,
        )
    _put_back_sequence("mappings", seq)


def upgrade() -> None:
    """Upgrade schema."""
    _replace_source_kinds(_NEW_KINDS)


def downgrade() -> None:
    """Downgrade schema."""
    count = op.get_bind().execute(sa.text("SELECT count(*) FROM mappings WHERE source_kind IN ('added', 'no_row')")).scalar()
    if count:
        raise RuntimeError(f"0023 downgrade refused: {count} mapping rows mark To-be paragraphs — remove them first")
    _replace_source_kinds(_OLD_KINDS)
