"""paragraph objects — a paragraph can be a table or figure object with a name (설계 2026-12-10 표 · 그림 오브젝트 §5.1).

Adds doc_paragraphs.name (String 80, '' by default — "Table 1" on an object, empty on every other paragraph), widens
doc_paragraphs.label_kind to the object kinds 'table' · 'figure' (constants.PARAGRAPH_LABEL_KINDS) and structure_edits.op to
'make_object' · 'release_object' · 'rename' (constants.STRUCTURE_EDIT_OPS). Additive only: no row is deleted or changed.

autogenerate does not compare CHECK constraints, so the CHECKs are written by hand like 0015 · 0017. On sqlite batch_alter_table
rebuilds both tables: sqlite_autoincrement is passed again and the old sqlite_sequence value is put back (undo and Target removed keep
old ids). The migration connection runs without PRAGMA foreign_keys, so the rebuild of doc_paragraphs does not cascade into mappings ·
doc_lines. Postgres alters in place.

Revision ID: 0018
Revises: 0017
Create Date: 2026-12-10 18:00:00.000000

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0018'
down_revision: str | Sequence[str] | None = '0017'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_OLD_LABEL_KINDS = ("clause", "chapter", "step", "letter", "front_number", "appendix", "title", "none")
_NEW_LABEL_KINDS = (*_OLD_LABEL_KINDS, "table", "figure")
_OLD_OPS = ("new_paragraph", "attach_up", "send_down", "hide", "show", "split_line", "join_next", "read_table")
_NEW_OPS = (*_OLD_OPS, "make_object", "release_object", "rename")


def _build_in(column: str, values: Sequence[str]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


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


def _replace_paragraphs(label_kinds: Sequence[str], *, with_name: bool) -> None:
    seq = _read_sequence("doc_paragraphs")
    with op.batch_alter_table('doc_paragraphs', schema=None, table_kwargs={"sqlite_autoincrement": True}) as batch_op:
        if with_name:
            batch_op.add_column(sa.Column('name', sa.String(length=80), server_default='', nullable=False))
        else:
            batch_op.drop_column('name')
        batch_op.drop_constraint(op.f('ck_doc_paragraphs_label_kind'), type_='check')
        batch_op.create_check_constraint(op.f('ck_doc_paragraphs_label_kind'), _build_in("label_kind", label_kinds))
    _put_back_sequence("doc_paragraphs", seq)


def _replace_ops(ops: Sequence[str]) -> None:
    seq = _read_sequence("structure_edits")
    with op.batch_alter_table('structure_edits', schema=None, table_kwargs={"sqlite_autoincrement": True}) as batch_op:
        batch_op.drop_constraint(op.f('ck_structure_edits_op'), type_='check')
        batch_op.create_check_constraint(op.f('ck_structure_edits_op'), _build_in("op", ops))
    _put_back_sequence("structure_edits", seq)


def upgrade() -> None:
    """Upgrade schema."""
    _replace_paragraphs(_NEW_LABEL_KINDS, with_name=True)
    _replace_ops(_NEW_OPS)


def downgrade() -> None:
    """Downgrade schema."""
    # Objects go back to plain paragraphs (their lines stay where they are) and the object edits leave the undo history
    paragraphs = sa.table("doc_paragraphs", sa.column("label_kind", sa.String()))
    op.execute(sa.update(paragraphs).where(paragraphs.c.label_kind.in_(("table", "figure"))).values(label_kind="none"))
    edits = sa.table("structure_edits", sa.column("op", sa.String()))
    op.execute(sa.delete(edits).where(edits.c.op.in_(("make_object", "release_object", "rename"))))
    _replace_ops(_OLD_OPS)
    _replace_paragraphs(_OLD_LABEL_KINDS, with_name=False)
