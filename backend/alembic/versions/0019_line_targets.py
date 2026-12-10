"""line targets — a mapping can point at a To-be line (줄 단위 매핑 설계 2026-12-10 §5.1).

Adds mappings.target_line_id (FK doc_lines.id ON DELETE CASCADE, indexed) and widens mappings.target_kind to 'line'
(constants.MAPPING_TARGET_KINDS) with the CHECK "(target_kind = 'line') = (target_line_id IS NOT NULL)". The partial unique index
of rows without a To-be paragraph now looks at Deleted rows only (a source keeps one Deleted row, but may point at several lines),
and a new partial unique index keeps one row per source and line. mapping_examples keeps ('paragraph', 'deleted') — an example
writes a line target as its paragraph. Additive only: no row is deleted or changed.

autogenerate does not compare CHECK constraints, so this is written by hand like 0017. On sqlite batch_alter_table rebuilds the
table: sqlite_autoincrement is passed again and the old sqlite_sequence value is put back (undo restores a mapping under its own
id), and the partial unique indexes are dropped before and created after the rebuild so their WHERE survives. Postgres alters in
place. Downgrade refuses while line rows exist rather than delete them.

Revision ID: 0019
Revises: 0018
Create Date: 2026-12-10 21:00:00.000000

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0019'
down_revision: str | Sequence[str] | None = '0018'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_OLD_KINDS = "target_kind IN ('paragraph', 'deleted')"
_NEW_KINDS = "target_kind IN ('paragraph', 'deleted', 'line')"
_WITHOUT_PARAGRAPH_INDEX = "uq_mappings_source_without_paragraph"
_LINE_INDEX = "uq_mappings_source_line"
_LINE_FK = "fk_mappings_target_line_id_doc_lines"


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


def _create_without_paragraph_index(where: str) -> None:
    clause = sa.text(where)
    with op.batch_alter_table('mappings', schema=None) as batch_op:
        batch_op.create_index(
            _WITHOUT_PARAGRAPH_INDEX, ['bundle_id', 'source_kind', 'source_id'], unique=True, sqlite_where=clause, postgresql_where=clause,
        )


def upgrade() -> None:
    """Upgrade schema."""
    seq = _read_sequence("mappings")
    with op.batch_alter_table('mappings', schema=None) as batch_op:
        batch_op.drop_index(_WITHOUT_PARAGRAPH_INDEX)
    with op.batch_alter_table('mappings', schema=None, table_kwargs={"sqlite_autoincrement": True}) as batch_op:
        batch_op.add_column(sa.Column('target_line_id', sa.Integer(), nullable=True))
        batch_op.create_foreign_key(op.f(_LINE_FK), 'doc_lines', ['target_line_id'], ['id'], ondelete='CASCADE')
        batch_op.create_index(batch_op.f('ix_mappings_target_line_id'), ['target_line_id'], unique=False)
        batch_op.drop_constraint(op.f('ck_mappings_target_kind'), type_='check')
        batch_op.create_check_constraint(op.f('ck_mappings_target_kind'), _NEW_KINDS)
        batch_op.create_check_constraint(op.f('ck_mappings_target_line'), "(target_kind = 'line') = (target_line_id IS NOT NULL)")
    _create_without_paragraph_index("target_kind = 'deleted'")
    where = sa.text('target_line_id IS NOT NULL')
    with op.batch_alter_table('mappings', schema=None) as batch_op:
        batch_op.create_index(
            _LINE_INDEX, ['bundle_id', 'source_kind', 'source_id', 'target_line_id'], unique=True, sqlite_where=where,
            postgresql_where=where,
        )
    _put_back_sequence("mappings", seq)


def downgrade() -> None:
    """Downgrade schema."""
    count = op.get_bind().execute(sa.text("SELECT count(*) FROM mappings WHERE target_line_id IS NOT NULL")).scalar()
    if count:
        raise RuntimeError(f"0019 downgrade refused: {count} mapping rows point at To-be lines — remove them first")
    seq = _read_sequence("mappings")
    with op.batch_alter_table('mappings', schema=None) as batch_op:
        batch_op.drop_index(_LINE_INDEX)
        batch_op.drop_index(_WITHOUT_PARAGRAPH_INDEX)
    with op.batch_alter_table('mappings', schema=None, table_kwargs={"sqlite_autoincrement": True}) as batch_op:
        batch_op.drop_constraint(op.f('ck_mappings_target_line'), type_='check')
        batch_op.drop_constraint(op.f('ck_mappings_target_kind'), type_='check')
        batch_op.create_check_constraint(op.f('ck_mappings_target_kind'), _OLD_KINDS)
        batch_op.drop_index(batch_op.f('ix_mappings_target_line_id'))
        batch_op.drop_constraint(op.f(_LINE_FK), type_='foreignkey')
        batch_op.drop_column('target_line_id')
    _create_without_paragraph_index("target_paragraph_id IS NULL")
    _put_back_sequence("mappings", seq)
