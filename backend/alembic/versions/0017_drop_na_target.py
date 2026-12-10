"""drop the N/A mapping target — out of scope is now "hide the paragraph" (사용자 결정 2026-12-10, 제품 명세 D3).

Narrows mappings.target_kind and mapping_examples.target_kind to ('paragraph', 'deleted') (constants.MAPPING_TARGET_KINDS).
**Deletes existing rows** (사용자 승인 2026-12-10): every mapping row with target_kind 'na' — its As-is source goes back to
unassigned, and the person hides it if it is out of scope — and the AI examples built from them (mapping_examples, derived data
that examples.refresh_examples rebuilds). Production reaches this right after 0016, which already cleared mappings, so it only
removes rows on a stack that ran 0016 before (the dev stack :4444).

autogenerate does not compare CHECK constraints, so this is written by hand like 0015. On sqlite batch_alter_table rebuilds the
table: sqlite_autoincrement is passed again and the old sqlite_sequence value is put back (undo restores a mapping under its own
id), and the partial unique index is dropped before and created after the rebuild so its WHERE survives. Postgres drops and
creates the constraints in place.

Revision ID: 0017
Revises: 0016
Create Date: 2026-12-10 15:00:00.000000

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0017'
down_revision: str | Sequence[str] | None = '0016'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_OLD_KINDS = "target_kind IN ('paragraph', 'deleted', 'na')"
_NEW_KINDS = "target_kind IN ('paragraph', 'deleted')"
_WITHOUT_PARAGRAPH_INDEX = "uq_mappings_source_without_paragraph"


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


def _replace_mapping_kinds(check: str) -> None:
    seq = _read_sequence("mappings")
    with op.batch_alter_table('mappings', schema=None) as batch_op:
        batch_op.drop_index(_WITHOUT_PARAGRAPH_INDEX)
    with op.batch_alter_table('mappings', schema=None, table_kwargs={"sqlite_autoincrement": True}) as batch_op:
        batch_op.drop_constraint(op.f('ck_mappings_target_kind'), type_='check')
        batch_op.create_check_constraint(op.f('ck_mappings_target_kind'), check)
    where = sa.text('target_paragraph_id IS NULL')
    with op.batch_alter_table('mappings', schema=None) as batch_op:
        batch_op.create_index(
            _WITHOUT_PARAGRAPH_INDEX, ['bundle_id', 'source_kind', 'source_id'], unique=True, sqlite_where=where, postgresql_where=where
        )
    _put_back_sequence("mappings", seq)


def _replace_example_kinds(check: str) -> None:
    with op.batch_alter_table('mapping_examples', schema=None) as batch_op:
        batch_op.drop_constraint(op.f('ck_mapping_examples_target_kind'), type_='check')
        batch_op.create_check_constraint(op.f('ck_mapping_examples_target_kind'), check)


def upgrade() -> None:
    """Upgrade schema."""
    for name in ("mappings", "mapping_examples"):
        table = sa.table(name, sa.column("target_kind", sa.String()))
        op.execute(sa.delete(table).where(table.c.target_kind == "na"))
    _replace_mapping_kinds(_NEW_KINDS)
    _replace_example_kinds(_NEW_KINDS)


def downgrade() -> None:
    """Downgrade schema."""
    # Widening only — the deleted N/A rows do not come back
    _replace_mapping_kinds(_OLD_KINDS)
    _replace_example_kinds(_OLD_KINDS)
