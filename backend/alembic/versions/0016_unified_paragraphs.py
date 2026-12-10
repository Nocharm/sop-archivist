"""unified paragraphs — one store for both sides (2026-12-10 unified paragraph model spec §4): doc_lines (one line, same columns as
the parser's ParsedLine incl. the head-reading side columns), doc_paragraphs (a contiguous, non-empty run of lines with level · label ·
label_kind), line_tables (how each table is read, WI frame tables marked) and structure_edits (one row per paragraph edit, the undo
material — sqlite_autoincrement so a deleted id is never handed out twice). mappings now point at paragraphs: source kinds document ·
paragraph · line, target kinds paragraph · deleted · na with target_paragraph_id (FK doc_paragraphs, CASCADE) instead of
target_node_id; mapping_examples.target_kind follows. The AI rank (ai_suggestions.paragraph_id, ai_jobs.paragraph_ids) and the examples
(mapping_examples.paragraph_id) key As-is paragraphs instead of groups.

**Deletes existing rows** (user decision 2026-12-10 "DB 초기화 가능" — production deploy asks again and checks the backup first,
docs/deploy/backup.md): every document and everything under it (file · extraction · blocks · tables · pictures · As-is lines · groups ·
To-be nodes · lines · edit logs · mappings · AI jobs · suggestions · examples), the reference-sheet seed bundles (is_seed) with their
members · events · icon names, and the unused seed import · seed clear · eval run rows. Kept: employees · departments · permissions ·
ordinary bundles · members · bundle_events · bundle_icon_names · templates · icon dictionary · axis values · justification phrases · AI
usage · login records. Documents are not rebuilt from stored files — users upload them again.

Also dropped (step 3.5 — the old per-side models are gone): the tables asis_lines · asis_groups · asis_tables · asis_edits · tobe_nodes ·
tobe_lines · tobe_edits · seed_imports · seed_clears · eval_runs, the columns bundles.is_seed · mappings.seed_line_label ·
mappings.change_summary, "seed" from the mappings origin CHECK and the mapping_examples source CHECK, "rank_eval" from the ai_jobs kind CHECK.
Deletes run child-first because alembic/env.py runs on its own engine without the app's PRAGMA foreign_keys=ON (sqlite cascades nothing
here). downgrade drops the new tables and recreates the old ones empty: the deleted rows cannot come back (restore the backup instead), but
the schema does, so scripts.reset_db's base ↔ head round trip still works.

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


def _create_mappings(target_column: str, target_table: str, target_kind: str, without_index: str, *, legacy: bool = False) -> None:
    """mappings with the To-be target column of one model — paragraph (0016) or node (0005 · 0011 · legacy, for downgrade).

    The table is empty at this point (the upgrade cleared it, the downgrade follows a schema-only round trip), so it is dropped and
    recreated instead of rebuilt column by column — the FK, unique key and partial index all change with the target column."""
    op.create_table('mappings',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('bundle_id', sa.Integer(), nullable=False),
    sa.Column('source_kind', sa.String(length=10), nullable=False),
    sa.Column('source_id', sa.Integer(), nullable=False),
    sa.Column('target_kind', sa.String(length=10), nullable=False),
    sa.Column(target_column, sa.Integer(), nullable=True),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.Column('justification_extra', sa.Text(), nullable=False),
    *([sa.Column('change_summary', sa.Text(), nullable=False)] if legacy else []),
    sa.Column('unchanged_override', sa.String(length=10), nullable=True),
    sa.Column('origin', sa.String(length=12), nullable=False),
    *([sa.Column('seed_line_label', sa.String(length=40), server_default='', nullable=False)] if legacy else []),
    sa.Column('created_by', sa.String(length=100), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updated_by', sa.String(length=100), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint(
        f"(target_kind = '{target_kind}') = ({target_column} IS NOT NULL)",
        name=op.f(f"ck_mappings_target_{target_kind}"),
    ),
    sa.CheckConstraint(
        "origin IN ('human', 'recommended', 'ai', 'seed')" if legacy else "origin IN ('human', 'recommended', 'ai')",
        name=op.f('ck_mappings_origin'),
    ),
    sa.CheckConstraint(
        "source_kind IN ('document', 'paragraph', 'line')" if target_kind == 'paragraph'
        else "source_kind IN ('document', 'group', 'line')",
        name=op.f('ck_mappings_source_kind'),
    ),
    sa.CheckConstraint(f"target_kind IN ('{target_kind}', 'deleted', 'na')", name=op.f('ck_mappings_target_kind')),
    sa.CheckConstraint("unchanged_override IN ('changed', 'unchanged')", name=op.f('ck_mappings_unchanged_override')),
    sa.ForeignKeyConstraint(['bundle_id'], ['bundles.id'], name=op.f('fk_mappings_bundle_id_bundles'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(
        [target_column], [f'{target_table}.id'], name=op.f(f'fk_mappings_{target_column}_{target_table}'), ondelete='CASCADE'
    ),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_mappings')),
    sa.UniqueConstraint('bundle_id', 'source_kind', 'source_id', 'target_kind', target_column, name=op.f('uq_mappings_bundle_id')),
    # undo restores a deleted row under its own id, so sqlite must not hand that id to a newer row (postgres never does)
    sqlite_autoincrement=True,
    )
    where = sa.text(f'{target_column} IS NULL')
    with op.batch_alter_table('mappings', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_mappings_bundle_id'), ['bundle_id'], unique=False)
        batch_op.create_index(batch_op.f(f'ix_mappings_{target_column}'), [target_column], unique=False)
        batch_op.create_index(
            without_index, ['bundle_id', 'source_kind', 'source_id'], unique=True, sqlite_where=where, postgresql_where=where
        )


def _create_ai_suggestions(column: str, table: str) -> None:
    """ai_suggestions keyed by an As-is paragraph (0016) or group (0010, for downgrade). Empty at this point (the upgrade cleared it), so it is
    dropped and recreated instead of rebuilt — the FK, its name and the unique key all follow the key column."""
    op.create_table('ai_suggestions',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('bundle_id', sa.Integer(), nullable=False),
    sa.Column(column, sa.Integer(), nullable=False),
    sa.Column('job_id', sa.Integer(), nullable=True),
    sa.Column('ranking', sa.JSON(), nullable=False),
    sa.Column('deleted_likely', sa.Boolean(), server_default=sa.false(), nullable=False),
    sa.Column('input_hash', sa.String(length=64), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['bundle_id'], ['bundles.id'], name=op.f('fk_ai_suggestions_bundle_id_bundles'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint([column], [f'{table}.id'], name=op.f(f'fk_ai_suggestions_{column}_{table}'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['job_id'], ['ai_jobs.id'], name=op.f('fk_ai_suggestions_job_id_ai_jobs'), ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_ai_suggestions')),
    sa.UniqueConstraint(column, name=op.f(f'uq_ai_suggestions_{column}'))
    )
    with op.batch_alter_table('ai_suggestions', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_ai_suggestions_bundle_id'), ['bundle_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_ai_suggestions_job_id'), ['job_id'], unique=False)


def _rename_group_columns(old: str, new: str) -> None:
    """ai_jobs.<old>_ids -> <new>_ids and mapping_examples.<old>_id -> <new>_id (group <-> paragraph: the AI rank and the examples key As-is
    paragraphs now). Both tables are empty at this point, so a rename is enough — the index follows the column name by hand."""
    with op.batch_alter_table('ai_jobs', schema=None) as batch_op:
        batch_op.alter_column(f'{old}_ids', new_column_name=f'{new}_ids', existing_type=sa.JSON(), existing_nullable=False)
    with op.batch_alter_table('mapping_examples', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f(f'ix_mapping_examples_{old}_id'))
    with op.batch_alter_table('mapping_examples', schema=None) as batch_op:
        batch_op.alter_column(f'{old}_id', new_column_name=f'{new}_id', existing_type=sa.Integer(), existing_nullable=False)
    with op.batch_alter_table('mapping_examples', schema=None) as batch_op:
        batch_op.create_index(batch_op.f(f'ix_mapping_examples_{new}_id'), [f'{new}_id'], unique=False)


def _set_example_target_kinds(kinds: str) -> None:
    # autogenerate does not compare CHECK constraints — mapping_examples.target_kind follows constants.MAPPING_TARGET_KINDS by hand
    with op.batch_alter_table('mapping_examples', schema=None) as batch_op:
        batch_op.drop_constraint(op.f('ck_mapping_examples_target_kind'), type_='check')
        batch_op.create_check_constraint(op.f('ck_mapping_examples_target_kind'), f"target_kind IN ({kinds})")


def _set_check(table: str, name: str, condition: str) -> None:
    # autogenerate does not compare CHECK constraints — the code-value tuples (constants.py) are followed by hand
    with op.batch_alter_table(table, schema=None) as batch_op:
        batch_op.drop_constraint(op.f(f'ck_{table}_{name}'), type_='check')
        batch_op.create_check_constraint(op.f(f'ck_{table}_{name}'), condition)


def _drop_old_tables() -> None:
    """The per-side tables of the old model. Children first (asis_lines → asis_groups, tobe_lines → tobe_nodes); nothing else points at
    them any more (mappings and ai_suggestions were recreated before this)."""
    for name in ['asis_edits', 'tobe_edits', 'tobe_lines', 'tobe_nodes', 'asis_lines', 'asis_groups', 'asis_tables', 'seed_imports', 'seed_clears', 'eval_runs']:
        op.drop_table(name)


def _create_old_tables() -> None:
    """Recreate the old tables empty (rendered from the 0015 models) so the older revisions' downgrades still find them."""
    op.create_table('eval_runs',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('bundle_id', sa.Integer(), nullable=False),
    sa.Column('kind', sa.String(length=4), nullable=False),
    sa.Column('n', sa.Integer(), nullable=False),
    sa.Column('top1', sa.Integer(), nullable=False),
    sa.Column('top3', sa.Integer(), nullable=False),
    sa.Column('doc1', sa.Integer(), nullable=False),
    sa.Column('started_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('finished_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('run_by', sa.String(length=100), nullable=False),
    sa.CheckConstraint("kind IN ('text', 'ai')", name=op.f('ck_eval_runs_kind')),
    sa.ForeignKeyConstraint(['bundle_id'], ['bundles.id'], name=op.f('fk_eval_runs_bundle_id_bundles'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_eval_runs'))
    )
    with op.batch_alter_table('eval_runs', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_eval_runs_bundle_id'), ['bundle_id'], unique=False)

    op.create_table('seed_clears',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('bundle_id', sa.Integer(), nullable=False),
    sa.Column('source_kind', sa.String(length=10), nullable=False),
    sa.Column('source_id', sa.Integer(), nullable=False),
    sa.Column('cleared_by', sa.String(length=100), nullable=False),
    sa.Column('cleared_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint("source_kind IN ('document', 'group', 'line')", name=op.f('ck_seed_clears_source_kind')),
    sa.ForeignKeyConstraint(['bundle_id'], ['bundles.id'], name=op.f('fk_seed_clears_bundle_id_bundles'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_seed_clears')),
    sa.UniqueConstraint('bundle_id', 'source_kind', 'source_id', name=op.f('uq_seed_clears_bundle_id'))
    )
    with op.batch_alter_table('seed_clears', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_seed_clears_bundle_id'), ['bundle_id'], unique=False)

    op.create_table('seed_imports',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('bundle_id', sa.Integer(), nullable=False),
    sa.Column('file_name', sa.String(length=255), nullable=False),
    sa.Column('sha256', sa.String(length=64), nullable=False),
    sa.Column('layout', sa.JSON(), nullable=False),
    sa.Column('rows', sa.Integer(), nullable=False),
    sa.Column('matched', sa.Integer(), nullable=False),
    sa.Column('deleted', sa.Integer(), nullable=False),
    sa.Column('na', sa.Integer(), nullable=False),
    sa.Column('unmatched_doc', sa.Integer(), nullable=False),
    sa.Column('unmatched_asis', sa.Integer(), nullable=False),
    sa.Column('unmatched_tobe', sa.Integer(), nullable=False),
    sa.Column('relaxed', sa.Integer(), nullable=False),
    sa.Column('imported_by', sa.String(length=100), nullable=False),
    sa.Column('imported_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['bundle_id'], ['bundles.id'], name=op.f('fk_seed_imports_bundle_id_bundles'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_seed_imports'))
    )
    with op.batch_alter_table('seed_imports', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_seed_imports_bundle_id'), ['bundle_id'], unique=False)

    op.create_table('asis_edits',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('document_id', sa.Integer(), nullable=False),
    sa.Column('actor', sa.String(length=100), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('op', sa.String(length=20), nullable=False),
    sa.Column('payload', sa.JSON(), nullable=False),
    sa.CheckConstraint("op IN ('key_start', 'key_pin', 'reset', 'split', 'join', 'lang', 'noise', 'read_as', 'excel_import', 'dismiss')", name=op.f('ck_asis_edits_op')),
    sa.ForeignKeyConstraint(['document_id'], ['documents.id'], name=op.f('fk_asis_edits_document_id_documents'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_asis_edits')),
    sqlite_autoincrement=True
    )
    with op.batch_alter_table('asis_edits', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_asis_edits_document_id'), ['document_id'], unique=False)

    op.create_table('asis_groups',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('document_id', sa.Integer(), nullable=False),
    sa.Column('key', sa.String(length=100), nullable=False),
    sa.Column('order_index', sa.Integer(), nullable=False),
    sa.Column('heading_line_id', sa.Integer(), nullable=True),
    sa.Column('n_content_lines', sa.Integer(), nullable=False),
    sa.ForeignKeyConstraint(['document_id'], ['documents.id'], name=op.f('fk_asis_groups_document_id_documents'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_asis_groups')),
    sa.UniqueConstraint('document_id', 'key', name=op.f('uq_asis_groups_document_id'))
    )
    with op.batch_alter_table('asis_groups', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_asis_groups_document_id'), ['document_id'], unique=False)

    op.create_table('asis_tables',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('document_id', sa.Integer(), nullable=False),
    sa.Column('table_index', sa.Integer(), nullable=False),
    sa.Column('parent_index', sa.Integer(), nullable=True),
    sa.Column('depth', sa.Integer(), nullable=False),
    sa.Column('n_rows', sa.Integer(), nullable=False),
    sa.Column('n_cols', sa.Integer(), nullable=False),
    sa.Column('read_as', sa.String(length=10), nullable=False),
    sa.Column('read_as_auto', sa.String(length=10), nullable=False),
    sa.CheckConstraint("read_as IN ('paragraphs', 'rows', 'heading')", name=op.f('ck_asis_tables_read_as')),
    sa.CheckConstraint("read_as_auto IN ('paragraphs', 'rows', 'heading')", name=op.f('ck_asis_tables_read_as_auto')),
    sa.ForeignKeyConstraint(['document_id'], ['documents.id'], name=op.f('fk_asis_tables_document_id_documents'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_asis_tables')),
    sa.UniqueConstraint('document_id', 'table_index', name=op.f('uq_asis_tables_document_id'))
    )
    with op.batch_alter_table('asis_tables', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_asis_tables_document_id'), ['document_id'], unique=False)

    op.create_table('tobe_edits',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('document_id', sa.Integer(), nullable=False),
    sa.Column('actor', sa.String(length=100), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('op', sa.String(length=20), nullable=False),
    sa.Column('payload', sa.JSON(), nullable=False),
    sa.CheckConstraint("op IN ('move_lines', 'promote', 'demote', 'relabel', 'start_group', 'drop_group', 'lang')", name=op.f('ck_tobe_edits_op')),
    sa.ForeignKeyConstraint(['document_id'], ['documents.id'], name=op.f('fk_tobe_edits_document_id_documents'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_tobe_edits')),
    sqlite_autoincrement=True
    )
    with op.batch_alter_table('tobe_edits', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_tobe_edits_document_id'), ['document_id'], unique=False)

    op.create_table('tobe_nodes',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('document_id', sa.Integer(), nullable=False),
    sa.Column('parent_id', sa.Integer(), nullable=True),
    sa.Column('path', sa.String(length=200), nullable=False),
    sa.Column('level', sa.String(length=10), nullable=False),
    sa.Column('label', sa.String(length=60), nullable=False),
    sa.Column('number_parts', sa.JSON(), nullable=False),
    sa.Column('title_ko', sa.String(length=500), nullable=False),
    sa.Column('title_en', sa.String(length=500), nullable=False),
    sa.Column('order_index', sa.Integer(), nullable=False),
    sa.Column('is_section', sa.Boolean(), nullable=False),
    sa.Column('retired_edit_id', sa.Integer(), nullable=True),
    sa.CheckConstraint("level IN ('chapter', 'step', 'line', 'clause', 'part')", name=op.f('ck_tobe_nodes_level')),
    sa.ForeignKeyConstraint(['document_id'], ['documents.id'], name=op.f('fk_tobe_nodes_document_id_documents'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['parent_id'], ['tobe_nodes.id'], name=op.f('fk_tobe_nodes_parent_id_tobe_nodes'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_tobe_nodes')),
    sa.UniqueConstraint('document_id', 'path', name=op.f('uq_tobe_nodes_document_id'))
    )
    with op.batch_alter_table('tobe_nodes', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_tobe_nodes_document_id'), ['document_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_tobe_nodes_parent_id'), ['parent_id'], unique=False)

    op.create_table('asis_lines',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('document_id', sa.Integer(), nullable=False),
    sa.Column('order_index', sa.Integer(), nullable=False),
    sa.Column('part', sa.String(length=10), nullable=False),
    sa.Column('kind', sa.String(length=10), nullable=False),
    sa.Column('lang', sa.String(length=7), nullable=False),
    sa.Column('text', sa.Text(), nullable=False),
    sa.Column('number', sa.String(length=40), nullable=True),
    sa.Column('number_hidden_len', sa.Integer(), nullable=False),
    sa.Column('number_source', sa.String(length=5), nullable=True),
    sa.Column('group_id', sa.Integer(), nullable=True),
    sa.Column('is_noise', sa.Boolean(), server_default=sa.text('0'), nullable=False),
    sa.Column('noise_kind', sa.String(length=10), nullable=True),
    sa.Column('is_ref', sa.Boolean(), server_default=sa.text('0'), nullable=False),
    sa.Column('block_seq', sa.Integer(), nullable=False),
    sa.Column('xml_path', sa.String(length=500), nullable=False),
    sa.Column('table_index', sa.Integer(), nullable=True),
    sa.Column('row_index', sa.Integer(), nullable=True),
    sa.Column('col_index', sa.Integer(), nullable=True),
    sa.Column('icon_tokens', sa.JSON(), nullable=False),
    sa.Column('spans', sa.JSON(), nullable=False),
    sa.Column('opener', sa.String(length=100), nullable=True),
    sa.Column('key_start', sa.String(length=100), nullable=True),
    sa.Column('key_pin', sa.String(length=100), nullable=True),
    sa.Column('break_dismissed', sa.Boolean(), server_default=sa.text('0'), nullable=False),
    sa.Column('edited_from', sa.JSON(), nullable=True),
    sa.CheckConstraint("kind IN ('heading', 'sentence', 'cell', 'figure', 'caption', 'table')", name=op.f('ck_asis_lines_kind')),
    sa.CheckConstraint("lang IN ('ko', 'en', 'neutral')", name=op.f('ck_asis_lines_lang')),
    sa.CheckConstraint("noise_kind IN ('toc', 'front', 'history')", name=op.f('ck_asis_lines_noise_kind')),
    sa.CheckConstraint("number_source IN ('auto', 'typed', 'cell', 'pair')", name=op.f('ck_asis_lines_number_source')),
    sa.CheckConstraint("part IN ('body', 'header', 'footer', 'footnote', 'endnote', 'textbox')", name=op.f('ck_asis_lines_part')),
    sa.ForeignKeyConstraint(['document_id'], ['documents.id'], name=op.f('fk_asis_lines_document_id_documents'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['group_id'], ['asis_groups.id'], name=op.f('fk_asis_lines_group_id_asis_groups'), ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_asis_lines'))
    )
    with op.batch_alter_table('asis_lines', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_asis_lines_document_id'), ['document_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_asis_lines_group_id'), ['group_id'], unique=False)

    op.create_table('tobe_lines',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('node_id', sa.Integer(), nullable=False),
    sa.Column('lang', sa.String(length=2), nullable=False),
    sa.Column('kind', sa.String(length=10), nullable=False),
    sa.Column('text', sa.Text(), nullable=False),
    sa.Column('order_index', sa.Integer(), nullable=False),
    sa.Column('block_seq', sa.Integer(), nullable=False),
    sa.Column('icon_tokens', sa.JSON(), nullable=False),
    sa.CheckConstraint("kind IN ('sentence', 'cell', 'heading', 'figure', 'caption', 'key_point')", name=op.f('ck_tobe_lines_kind')),
    sa.CheckConstraint("lang IN ('ko', 'en')", name=op.f('ck_tobe_lines_lang')),
    sa.ForeignKeyConstraint(['node_id'], ['tobe_nodes.id'], name=op.f('fk_tobe_lines_node_id_tobe_nodes'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_tobe_lines'))
    )
    with op.batch_alter_table('tobe_lines', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_tobe_lines_node_id'), ['node_id'], unique=False)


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
    sa.PrimaryKeyConstraint('id', name=op.f('pk_doc_paragraphs')),
    sqlite_autoincrement=True  # sqlite가 지운 id를 다시 쓰지 않게 — 되돌리기 기록 · Target removed의 옛 id가 새 문단 · 줄을 가리키지 않는다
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
    sa.PrimaryKeyConstraint('id', name=op.f('pk_doc_lines')),
    sqlite_autoincrement=True
    )
    with op.batch_alter_table('doc_lines', schema=None) as batch_op:
        batch_op.create_index('ix_doc_lines_document_id_order_index', ['document_id', 'order_index'], unique=False)
        batch_op.create_index(batch_op.f('ix_doc_lines_paragraph_id'), ['paragraph_id'], unique=False)

    # mappings: the To-be target becomes a paragraph (FK doc_paragraphs, CASCADE) and the As-is source kind group → paragraph
    op.drop_table('mappings')
    _create_mappings('target_paragraph_id', 'doc_paragraphs', 'paragraph', 'uq_mappings_source_without_paragraph')
    _set_example_target_kinds("'paragraph', 'deleted', 'na'")
    # the AI rank and the examples key As-is paragraphs instead of groups
    op.drop_table('ai_suggestions')
    _create_ai_suggestions('paragraph_id', 'doc_paragraphs')
    _rename_group_columns('group', 'paragraph')
    # the old per-side model goes away; the seed and rank_eval leftovers with it
    _drop_old_tables()
    with op.batch_alter_table('bundles', schema=None) as batch_op:
        batch_op.drop_column('is_seed')
    _set_check('mapping_examples', 'source', "source IN ('bundle')")
    _set_check('ai_jobs', 'kind', "kind IN ('section_rank')")


def downgrade() -> None:
    """Downgrade schema."""
    # Schema only — the rows the upgrade deleted are gone (restore docs/deploy/backup.md's dump to get them back)
    _set_check('ai_jobs', 'kind', "kind IN ('section_rank', 'rank_eval')")
    _set_check('mapping_examples', 'source', "source IN ('bundle', 'seed')")
    with op.batch_alter_table('bundles', schema=None) as batch_op:
        batch_op.add_column(sa.Column('is_seed', sa.Boolean(), server_default=sa.false(), nullable=False))
    _create_old_tables()
    _rename_group_columns('paragraph', 'group')
    op.drop_table('ai_suggestions')
    _create_ai_suggestions('group_id', 'asis_groups')
    _set_example_target_kinds("'node', 'deleted', 'na'")
    op.drop_table('mappings')
    _create_mappings('target_node_id', 'tobe_nodes', 'node', 'uq_mappings_source_without_node', legacy=True)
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
