"""tobe edit lang op — widen tobe_edits.op with lang (C2: Hide line · Show line on a To-be line, the same tool as the As-is one,
constants.TOBE_EDIT_OPS).

Widens the CHECK only: existing rows are untouched (every stored op is still allowed). autogenerate does not compare CHECK
constraints, so this is written by hand like 0014. On sqlite batch_alter_table rebuilds tobe_edits — sqlite_autoincrement is
passed again and the old sqlite_sequence value is put back, so a deleted edit id is never handed out twice (base_edit_id ·
`edit:<id>` paths). No table points at tobe_edits, so the rebuild cascades nowhere. Postgres drops and creates the constraint
in place (its sequence is untouched).

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-10 12:00:00.000000

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0015'
down_revision: str | Sequence[str] | None = '0014'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_OLD_OPS = "op IN ('move_lines', 'promote', 'demote', 'relabel', 'start_group', 'drop_group')"
_NEW_OPS = "op IN ('move_lines', 'promote', 'demote', 'relabel', 'start_group', 'drop_group', 'lang')"


def _replace_op_check(check: str) -> None:
    bind = op.get_bind()
    is_sqlite = bind.dialect.name == "sqlite"
    seq = bind.execute(sa.text("SELECT seq FROM sqlite_sequence WHERE name = 'tobe_edits'")).scalar() if is_sqlite else None
    with op.batch_alter_table('tobe_edits', schema=None, table_kwargs={"sqlite_autoincrement": True}) as batch_op:
        batch_op.drop_constraint(op.f('ck_tobe_edits_op'), type_='check')
        batch_op.create_check_constraint(op.f('ck_tobe_edits_op'), check)
    if seq is not None:
        now = bind.execute(sa.text("SELECT seq FROM sqlite_sequence WHERE name = 'tobe_edits'")).scalar() or 0
        bind.execute(sa.text("DELETE FROM sqlite_sequence WHERE name = 'tobe_edits'"))
        bind.execute(sa.text("INSERT INTO sqlite_sequence (name, seq) VALUES ('tobe_edits', :seq)"), {"seq": max(seq, now)})


def upgrade() -> None:
    """Upgrade schema."""
    _replace_op_check(_NEW_OPS)


def downgrade() -> None:
    """Downgrade schema."""
    # A stored lang row fails the narrower CHECK — undo those edits (or re-read the document) first
    _replace_op_check(_OLD_OPS)
