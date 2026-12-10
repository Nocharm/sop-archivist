"""change summary and pick lists — people enter the change summary per Excel row (설계 2026-12-10 두 칸 §4).

Adds mappings.change_summary and its source/style/lang/hash/by/at/segments, turns justification_phrases into the pick list of both
fields (field, listed; unique per field and text), adds change_summary_suggestions and widens ai_jobs.kind to 'change_summary'.
Additive only: no row is deleted or changed. Phrases that exist today stay in the pick list because the server default of listed is
true; the app writes false for texts it gathers by itself.

autogenerate does not compare CHECK constraints, so this is written by hand like 0019. On sqlite batch_alter_table rebuilds
mappings: sqlite_autoincrement is passed again and the old sqlite_sequence value is put back (undo restores a mapping under its own
id), and the partial unique indexes are dropped before and created after the rebuild so their WHERE survives. Downgrade refuses
while change summaries or change summary texts exist rather than delete them.

Revision ID: 0020
Revises: 0019
Create Date: 2026-12-11 10:00:00.000000

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0020'
down_revision: str | Sequence[str] | None = '0019'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SOURCES = "change_summary_source IN ('', 'compare', 'ai', 'picklist', 'edited', 'manual')"
_STYLES = "change_summary_style IN ('', 'brief', 'itemized', 'standard')"
_LANGS = "change_summary_lang IN ('', 'ko', 'en')"
_OLD_JOB_KINDS = "kind IN ('section_rank')"
_NEW_JOB_KINDS = "kind IN ('section_rank', 'change_summary')"
_SUMMARY_COLUMNS = (
    'change_summary', 'change_summary_source', 'change_summary_style', 'change_summary_lang', 'change_summary_hash', 'change_summary_by',
    'change_summary_at', 'change_summary_segments',
)
# mappings의 부분 유일 색인 — (이름, 열, 조건)
_PARTIAL_INDEXES = (
    ("uq_mappings_source_without_paragraph", ['bundle_id', 'source_kind', 'source_id'], "target_kind = 'deleted'"),
    ("uq_mappings_source_line", ['bundle_id', 'source_kind', 'source_id', 'target_line_id'], "target_line_id IS NOT NULL"),
)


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


def _drop_partial_indexes() -> None:
    with op.batch_alter_table('mappings', schema=None) as batch_op:
        for name, _, _ in _PARTIAL_INDEXES:
            batch_op.drop_index(name)


def _create_partial_indexes() -> None:
    with op.batch_alter_table('mappings', schema=None) as batch_op:
        for name, columns, where in _PARTIAL_INDEXES:
            clause = sa.text(where)
            batch_op.create_index(name, columns, unique=True, sqlite_where=clause, postgresql_where=clause)


def upgrade() -> None:
    """Upgrade schema."""
    seq = _read_sequence("mappings")
    _drop_partial_indexes()
    with op.batch_alter_table('mappings', schema=None, table_kwargs={"sqlite_autoincrement": True}) as batch_op:
        batch_op.add_column(sa.Column('change_summary', sa.Text(), server_default='', nullable=False))
        batch_op.add_column(sa.Column('change_summary_source', sa.String(length=10), server_default='', nullable=False))
        batch_op.add_column(sa.Column('change_summary_style', sa.String(length=10), server_default='', nullable=False))
        batch_op.add_column(sa.Column('change_summary_lang', sa.String(length=2), server_default='', nullable=False))
        batch_op.add_column(sa.Column('change_summary_hash', sa.String(length=64), server_default='', nullable=False))
        batch_op.add_column(sa.Column('change_summary_by', sa.String(length=100), server_default='', nullable=False))
        batch_op.add_column(sa.Column('change_summary_at', sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column('change_summary_segments', sa.JSON(), nullable=True))
        batch_op.create_check_constraint(op.f('ck_mappings_change_summary_source'), _SOURCES)
        batch_op.create_check_constraint(op.f('ck_mappings_change_summary_style'), _STYLES)
        batch_op.create_check_constraint(op.f('ck_mappings_change_summary_lang'), _LANGS)
    _create_partial_indexes()
    _put_back_sequence("mappings", seq)

    with op.batch_alter_table('justification_phrases', schema=None) as batch_op:
        batch_op.add_column(sa.Column('field', sa.String(length=16), server_default='justification', nullable=False))
        batch_op.add_column(sa.Column('listed', sa.Boolean(), server_default=sa.true(), nullable=False))
        batch_op.drop_constraint(op.f('uq_justification_phrases_text'), type_='unique')
        batch_op.create_unique_constraint(op.f('uq_justification_phrases_field'), ['field', 'text'])
        batch_op.create_check_constraint(op.f('ck_justification_phrases_field'), "field IN ('justification', 'change_summary')")

    with op.batch_alter_table('ai_jobs', schema=None) as batch_op:
        batch_op.drop_constraint(op.f('ck_ai_jobs_kind'), type_='check')
        batch_op.create_check_constraint(op.f('ck_ai_jobs_kind'), _NEW_JOB_KINDS)

    op.create_table('change_summary_suggestions',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('bundle_id', sa.Integer(), nullable=False),
    sa.Column('input_hash', sa.String(length=64), nullable=False),
    sa.Column('job_id', sa.Integer(), nullable=True),
    sa.Column('texts', sa.JSON(), nullable=False),
    sa.Column('kinds', sa.JSON(), nullable=False),
    sa.Column('justification_pick', sa.JSON(), nullable=False),
    sa.Column('number_flags', sa.JSON(), nullable=False),
    sa.Column('examples', sa.JSON(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['bundle_id'], ['bundles.id'], name=op.f('fk_change_summary_suggestions_bundle_id_bundles'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['job_id'], ['ai_jobs.id'], name=op.f('fk_change_summary_suggestions_job_id_ai_jobs'), ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_change_summary_suggestions')),
    sa.UniqueConstraint('bundle_id', 'input_hash', name=op.f('uq_change_summary_suggestions_bundle_id'))
    )
    with op.batch_alter_table('change_summary_suggestions', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_change_summary_suggestions_bundle_id'), ['bundle_id'], unique=False)


def downgrade() -> None:
    """Downgrade schema."""
    bind = op.get_bind()
    entered = bind.execute(sa.text("SELECT count(*) FROM mappings WHERE change_summary <> ''")).scalar()
    texts = bind.execute(sa.text("SELECT count(*) FROM justification_phrases WHERE field = 'change_summary'")).scalar()
    jobs = bind.execute(sa.text("SELECT count(*) FROM ai_jobs WHERE kind = 'change_summary'")).scalar()
    if entered or texts or jobs:
        raise RuntimeError(
            f"0020 downgrade refused: {entered} change summaries, {texts} pick list texts and {jobs} AI jobs would be lost — remove them first"
        )
    op.drop_table('change_summary_suggestions')
    with op.batch_alter_table('ai_jobs', schema=None) as batch_op:
        batch_op.drop_constraint(op.f('ck_ai_jobs_kind'), type_='check')
        batch_op.create_check_constraint(op.f('ck_ai_jobs_kind'), _OLD_JOB_KINDS)
    with op.batch_alter_table('justification_phrases', schema=None) as batch_op:
        batch_op.drop_constraint(op.f('ck_justification_phrases_field'), type_='check')
        batch_op.drop_constraint(op.f('uq_justification_phrases_field'), type_='unique')
        batch_op.create_unique_constraint(op.f('uq_justification_phrases_text'), ['text'])
        batch_op.drop_column('listed')
        batch_op.drop_column('field')
    seq = _read_sequence("mappings")
    _drop_partial_indexes()
    with op.batch_alter_table('mappings', schema=None, table_kwargs={"sqlite_autoincrement": True}) as batch_op:
        for name in ('source', 'style', 'lang'):
            batch_op.drop_constraint(op.f(f'ck_mappings_change_summary_{name}'), type_='check')
        for column in reversed(_SUMMARY_COLUMNS):
            batch_op.drop_column(column)
    _create_partial_indexes()
    _put_back_sequence("mappings", seq)
