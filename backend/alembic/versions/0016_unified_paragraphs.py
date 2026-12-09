"""unified paragraphs — one store for both sides (2026-12-10 unified paragraph model spec §4): doc_lines (one line, same columns as
the parser's ParsedLine incl. the head-reading side columns), doc_paragraphs (a contiguous, non-empty run of lines with level · label ·
label_kind), line_tables (how each table is read, WI frame tables marked) and structure_edits (one row per paragraph edit, the undo
material — sqlite_autoincrement so a deleted id is never handed out twice).

**Deletes existing rows** (user decision 2026-12-10 "DB 초기화 가능" — production deploy asks again and checks the backup first,
docs/deploy/backup.md): every document and everything under it (file · extraction · blocks · tables · pictures · As-is lines · groups ·
To-be nodes · lines · edit logs · mappings · AI jobs · suggestions · examples), the reference-sheet seed bundles (is_seed) with their
members · events · icon names, and the unused seed import · seed clear · eval run rows. Kept: employees · departments · permissions ·
ordinary bundles · members · bundle_events · bundle_icon_names · templates · icon dictionary · axis values · justification phrases · AI
usage · login records. Documents are not rebuilt from stored files — users upload them again.

Deletes run child-first because alembic/env.py runs on its own engine without the app's PRAGMA foreign_keys=ON (sqlite cascades nothing
here). downgrade drops the new tables only: the deleted rows cannot come back (restore the backup instead), but the schema does, so
scripts.reset_db's base ↔ head round trip still works.

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-10 08:28:22.254052

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa


# Child-first: every table under documents, then the documents (FKs are off on sqlite here, so nothing cascades)
_DOCUMENT_TABLES = (
    "mapping_examples", "ai_suggestions", "ai_jobs", "mappings", "asis_edits", "tobe_edits", "tobe_lines", "tobe_nodes",
    "asis_lines", "asis_groups", "asis_tables", "doc_images", "blocks", "doc_tables", "extractions", "document_files", "documents",
    "seed_imports", "seed_clears", "eval_runs",
)
_SEED_BUNDLE_CHILDREN = ("bundle_icon_names", "bundle_events", "bundle_members")


def _clear_documents_and_seed_bundles() -> None:
    for name in _DOCUMENT_TABLES:
        op.execute(sa.delete(sa.table(name)))
    bundles = sa.table("bundles", sa.column("id", sa.Integer()), sa.column("is_seed", sa.Boolean()))
    seed_ids = sa.select(bundles.c.id).where(bundles.c.is_seed == sa.true())
    for name in _SEED_BUNDLE_CHILDREN:
        child = sa.table(name, sa.column("bundle_id", sa.Integer()))
        op.execute(sa.delete(child).where(child.c.bundle_id.in_(seed_ids)))
    op.execute(sa.delete(bundles).where(bundles.c.is_seed == sa.true()))


# revision identifiers, used by Alembic.
revision: str = '0016'
down_revision: str | Sequence[str] | None = '0015'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    _clear_documents_and_seed_bundles()
    op.create_table('doc_paragraphs',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('document_id', sa.Integer(), nullable=False),
    sa.Column('order_index', sa.Integer(), nullable=False),
    sa.Column('level', sa.Integer(), nullable=False),
    sa.Column('label', sa.String(length=100), nullable=False),
    sa.Column('label_kind', sa.String(length=14), nullable=False),
    sa.CheckConstraint("label_kind IN ('clause', 'chapter', 'step', 'letter', 'front_number', 'appendix', 'title', 'none')", name=op.f('ck_doc_paragraphs_label_kind')),
    sa.ForeignKeyConstraint(['document_id'], ['documents.id'], name=op.f('fk_doc_paragraphs_document_id_documents'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_doc_paragraphs'))
    )
    with op.batch_alter_table('doc_paragraphs', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_doc_paragraphs_document_id'), ['document_id'], unique=False)

    op.create_table('line_tables',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('document_id', sa.Integer(), nullable=False),
    sa.Column('table_index', sa.Integer(), nullable=False),
    sa.Column('parent_index', sa.Integer(), nullable=True),
    sa.Column('depth', sa.Integer(), nullable=False),
    sa.Column('n_rows', sa.Integer(), nullable=False),
    sa.Column('n_cols', sa.Integer(), nullable=False),
    sa.Column('read_as', sa.String(length=10), nullable=False),
    sa.Column('read_as_auto', sa.String(length=10), nullable=False),
    sa.Column('is_frame', sa.Boolean(), server_default=sa.false(), nullable=False),
    sa.CheckConstraint("read_as IN ('paragraphs', 'rows', 'heading')", name=op.f('ck_line_tables_read_as')),
    sa.CheckConstraint("read_as_auto IN ('paragraphs', 'rows', 'heading')", name=op.f('ck_line_tables_read_as_auto')),
    sa.ForeignKeyConstraint(['document_id'], ['documents.id'], name=op.f('fk_line_tables_document_id_documents'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_line_tables')),
    sa.UniqueConstraint('document_id', 'table_index', name=op.f('uq_line_tables_document_id'))
    )
    with op.batch_alter_table('line_tables', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_line_tables_document_id'), ['document_id'], unique=False)

    op.create_table('structure_edits',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('document_id', sa.Integer(), nullable=False),
    sa.Column('actor', sa.String(length=100), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('op', sa.String(length=20), nullable=False),
    sa.Column('payload', sa.JSON(), nullable=False),
    sa.CheckConstraint("op IN ('new_paragraph', 'attach_up', 'send_down', 'hide', 'show', 'split_line', 'join_next', 'read_table')", name=op.f('ck_structure_edits_op')),
    sa.ForeignKeyConstraint(['document_id'], ['documents.id'], name=op.f('fk_structure_edits_document_id_documents'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_structure_edits')),
    sqlite_autoincrement=True
    )
    with op.batch_alter_table('structure_edits', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_structure_edits_document_id'), ['document_id'], unique=False)

    op.create_table('doc_lines',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('document_id', sa.Integer(), nullable=False),
    sa.Column('paragraph_id', sa.Integer(), nullable=False),
    sa.Column('order_index', sa.Integer(), nullable=False),
    sa.Column('part', sa.String(length=10), nullable=False),
    sa.Column('kind', sa.String(length=10), nullable=False),
    sa.Column('lang', sa.String(length=7), nullable=False),
    sa.Column('text', sa.Text(), nullable=False),
    sa.Column('number', sa.String(length=40), nullable=True),
    sa.Column('number_hidden_len', sa.Integer(), nullable=False),
    sa.Column('number_source', sa.String(length=5), nullable=True),
    sa.Column('hidden', sa.Boolean(), server_default=sa.false(), nullable=False),
    sa.Column('is_ref', sa.Boolean(), server_default=sa.false(), nullable=False),
    sa.Column('block_seq', sa.Integer(), nullable=False),
    sa.Column('xml_path', sa.String(length=500), nullable=False),
    sa.Column('table_index', sa.Integer(), nullable=True),
    sa.Column('row_index', sa.Integer(), nullable=True),
    sa.Column('col_index', sa.Integer(), nullable=True),
    sa.Column('icon_tokens', sa.JSON(), nullable=False),
    sa.Column('spans', sa.JSON(), nullable=False),
    sa.Column('edited_from', sa.JSON(), nullable=True),
    sa.Column('style', sa.String(length=255), server_default='', nullable=False),
    sa.Column('heading_level', sa.Integer(), nullable=True),
    sa.Column('frame_row', sa.Text(), nullable=True),
    sa.Column('wi_part', sa.String(length=40), nullable=True),
    sa.Column('noise_kind', sa.String(length=10), nullable=True),
    sa.Column('before_body', sa.Boolean(), server_default=sa.false(), nullable=False),
    sa.Column('in_restarted_list', sa.Boolean(), server_default=sa.false(), nullable=False),
    sa.CheckConstraint("kind IN ('heading', 'sentence', 'cell', 'figure', 'caption', 'table')", name=op.f('ck_doc_lines_kind')),
    sa.CheckConstraint("lang IN ('ko', 'en', 'neutral')", name=op.f('ck_doc_lines_lang')),
    sa.CheckConstraint("noise_kind IN ('toc', 'front', 'history')", name=op.f('ck_doc_lines_noise_kind')),
    sa.CheckConstraint("number_source IN ('auto', 'typed', 'cell', 'pair')", name=op.f('ck_doc_lines_number_source')),
    sa.CheckConstraint("part IN ('body', 'header', 'footer', 'footnote', 'endnote', 'textbox')", name=op.f('ck_doc_lines_part')),
    sa.ForeignKeyConstraint(['document_id'], ['documents.id'], name=op.f('fk_doc_lines_document_id_documents'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['paragraph_id'], ['doc_paragraphs.id'], name=op.f('fk_doc_lines_paragraph_id_doc_paragraphs')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_doc_lines'))
    )
    with op.batch_alter_table('doc_lines', schema=None) as batch_op:
        batch_op.create_index('ix_doc_lines_document_id_order_index', ['document_id', 'order_index'], unique=False)
        batch_op.create_index(batch_op.f('ix_doc_lines_paragraph_id'), ['paragraph_id'], unique=False)



def downgrade() -> None:
    """Downgrade schema."""
    # Schema only — the rows the upgrade deleted are gone (restore docs/deploy/backup.md's dump to get them back)
    with op.batch_alter_table('doc_lines', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_doc_lines_paragraph_id'))
        batch_op.drop_index('ix_doc_lines_document_id_order_index')

    op.drop_table('doc_lines')
    with op.batch_alter_table('structure_edits', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_structure_edits_document_id'))

    op.drop_table('structure_edits')
    with op.batch_alter_table('line_tables', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_line_tables_document_id'))

    op.drop_table('line_tables')
    with op.batch_alter_table('doc_paragraphs', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_doc_paragraphs_document_id'))

    op.drop_table('doc_paragraphs')
