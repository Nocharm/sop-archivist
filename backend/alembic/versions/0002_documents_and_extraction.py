"""documents and extraction — uploaded documents (side · kind · number · status · warnings), original bytes, extraction
runs with their blocks and tables, and one picture row per figure block (size in EMU, MD5 of the picture bytes).

Adds tables only (no existing row changes). Rejected and failed uploads stay as documents rows with reject_code.

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-04 00:40:11.782207

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = '0002'
down_revision: str | Sequence[str] | None = '0001'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('documents',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('bundle_id', sa.Integer(), nullable=False),
    sa.Column('side', sa.String(length=4), nullable=False),
    sa.Column('kind', sa.String(length=5), nullable=False),
    sa.Column('doc_no', sa.String(length=100), nullable=False),
    sa.Column('version', sa.String(length=50), nullable=False),
    sa.Column('title', sa.String(length=500), nullable=False),
    sa.Column('file_name', sa.String(length=255), nullable=False),
    sa.Column('size_bytes', sa.Integer(), nullable=False),
    sa.Column('sha256', sa.String(length=64), nullable=False),
    sa.Column('status', sa.String(length=10), nullable=False),
    sa.Column('reject_code', sa.String(length=40), nullable=True),
    sa.Column('warnings', sa.JSON(), nullable=False),
    sa.Column('lang_layout', sa.String(length=20), nullable=True),
    sa.Column('uploaded_by', sa.String(length=100), nullable=False),
    sa.Column('uploaded_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint("kind IN ('SOP', 'WI', 'other')", name=op.f('ck_documents_kind')),
    sa.CheckConstraint("lang_layout IN ('ko_en_interleaved', 'ko_en_separate', 'en_only', 'ko_only')", name=op.f('ck_documents_lang_layout')),
    sa.CheckConstraint("side IN ('asis', 'tobe')", name=op.f('ck_documents_side')),
    sa.CheckConstraint("status IN ('ready', 'rejected', 'failed')", name=op.f('ck_documents_status')),
    sa.ForeignKeyConstraint(['bundle_id'], ['bundles.id'], name=op.f('fk_documents_bundle_id_bundles'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_documents')),
    sa.UniqueConstraint('bundle_id', 'side', 'sha256', name=op.f('uq_documents_bundle_id'))
    )
    with op.batch_alter_table('documents', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_documents_bundle_id'), ['bundle_id'], unique=False)

    op.create_table('doc_images',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('document_id', sa.Integer(), nullable=False),
    sa.Column('block_seq', sa.Integer(), nullable=False),
    sa.Column('image_part', sa.String(length=200), nullable=False),
    sa.Column('md5', sa.String(length=32), nullable=False),
    sa.Column('cx', sa.Integer(), nullable=True),
    sa.Column('cy', sa.Integer(), nullable=True),
    sa.Column('content_type', sa.String(length=100), nullable=False),
    sa.ForeignKeyConstraint(['document_id'], ['documents.id'], name=op.f('fk_doc_images_document_id_documents'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_doc_images'))
    )
    with op.batch_alter_table('doc_images', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_doc_images_document_id'), ['document_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_doc_images_md5'), ['md5'], unique=False)

    op.create_table('document_files',
    sa.Column('document_id', sa.Integer(), nullable=False),
    sa.Column('content', sa.LargeBinary(), nullable=False),
    sa.ForeignKeyConstraint(['document_id'], ['documents.id'], name=op.f('fk_document_files_document_id_documents'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('document_id', name=op.f('pk_document_files'))
    )
    op.create_table('extractions',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('document_id', sa.Integer(), nullable=False),
    sa.Column('extractor_version', sa.String(length=20), nullable=False),
    sa.Column('aux_status', sa.String(length=10), nullable=False),
    sa.Column('aux_detail', sa.String(length=100), nullable=False),
    sa.Column('warnings', sa.JSON(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['document_id'], ['documents.id'], name=op.f('fk_extractions_document_id_documents'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_extractions'))
    )
    with op.batch_alter_table('extractions', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_extractions_document_id'), ['document_id'], unique=False)

    op.create_table('doc_tables',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('extraction_id', sa.Integer(), nullable=False),
    sa.Column('table_index', sa.Integer(), nullable=False),
    sa.Column('parent_table_id', sa.Integer(), nullable=True),
    sa.Column('part', sa.String(length=10), nullable=False),
    sa.Column('xml_path', sa.String(length=500), nullable=False),
    sa.Column('n_rows', sa.Integer(), nullable=False),
    sa.Column('n_cols', sa.Integer(), nullable=False),
    sa.Column('signals', sa.JSON(none_as_null=True), nullable=True),
    sa.ForeignKeyConstraint(['extraction_id'], ['extractions.id'], name=op.f('fk_doc_tables_extraction_id_extractions'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['parent_table_id'], ['doc_tables.id'], name=op.f('fk_doc_tables_parent_table_id_doc_tables'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_doc_tables'))
    )
    with op.batch_alter_table('doc_tables', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_doc_tables_extraction_id'), ['extraction_id'], unique=False)

    op.create_table('blocks',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('extraction_id', sa.Integer(), nullable=False),
    sa.Column('seq', sa.Integer(), nullable=False),
    sa.Column('part', sa.String(length=10), nullable=False),
    sa.Column('kind', sa.String(length=12), nullable=False),
    sa.Column('text', sa.Text(), nullable=False),
    sa.Column('xml_path', sa.String(length=500), nullable=False),
    sa.Column('page', sa.Integer(), nullable=True),
    sa.Column('page_basis', sa.String(length=10), nullable=False),
    sa.Column('section_label', sa.String(length=200), nullable=False),
    sa.Column('heading_level', sa.Integer(), nullable=True),
    sa.Column('table_id', sa.Integer(), nullable=True),
    sa.Column('row_index', sa.Integer(), nullable=True),
    sa.Column('col_index', sa.Integer(), nullable=True),
    sa.Column('grid_span', sa.Integer(), nullable=False),
    sa.Column('row_span', sa.Integer(), nullable=False),
    sa.Column('image_part', sa.String(length=200), nullable=True),
    sa.Column('flags', sa.JSON(), nullable=False),
    sa.Column('signals', sa.JSON(none_as_null=True), nullable=True),
    sa.ForeignKeyConstraint(['extraction_id'], ['extractions.id'], name=op.f('fk_blocks_extraction_id_extractions'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['table_id'], ['doc_tables.id'], name=op.f('fk_blocks_table_id_doc_tables'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_blocks')),
    sa.UniqueConstraint('extraction_id', 'seq', name=op.f('uq_blocks_extraction_id'))
    )
    with op.batch_alter_table('blocks', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_blocks_extraction_id'), ['extraction_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_blocks_table_id'), ['table_id'], unique=False)



def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('blocks', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_blocks_table_id'))
        batch_op.drop_index(batch_op.f('ix_blocks_extraction_id'))

    op.drop_table('blocks')
    with op.batch_alter_table('doc_tables', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_doc_tables_extraction_id'))

    op.drop_table('doc_tables')
    with op.batch_alter_table('extractions', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_extractions_document_id'))

    op.drop_table('extractions')
    op.drop_table('document_files')
    with op.batch_alter_table('doc_images', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_doc_images_md5'))
        batch_op.drop_index(batch_op.f('ix_doc_images_document_id'))

    op.drop_table('doc_images')
    with op.batch_alter_table('documents', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_documents_bundle_id'))

    op.drop_table('documents')
