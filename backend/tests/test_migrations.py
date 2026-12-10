"""Alembic migrations — upgrade works from any cwd, and models never drift from revisions."""

import asyncio
import logging
import pathlib
from typing import Any

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory
from alembic.util import CommandError
from sqlalchemy import Column, Engine, Integer, MetaData, Table, create_engine, event, inspect, text
from sqlalchemy.exc import IntegrityError

from app import main
from app.db import Base, OldSchemaError, run_migrations


def _async_url(db_path: pathlib.Path) -> str:
    return f"sqlite+aiosqlite:///{db_path}"


def _sync_url(db_path: pathlib.Path) -> str:
    return f"sqlite:///{db_path}"


def _get_script_head() -> str | None:
    ini = pathlib.Path(__file__).resolve().parent.parent / "alembic.ini"
    return ScriptDirectory.from_config(Config(str(ini))).get_current_head()


def test_upgrade_head_on_empty_sqlite(tmp_path: pathlib.Path) -> None:
    db_path = tmp_path / "m.db"

    run_migrations(_async_url(db_path))

    engine = create_engine(_sync_url(db_path))
    try:
        assert "alembic_version" in inspect(engine).get_table_names()
        with engine.connect() as conn:
            stamped = conn.execute(text("SELECT version_num FROM alembic_version")).scalar()
        assert stamped == _get_script_head()
    finally:
        engine.dispose()


def test_upgrade_ignores_working_directory(
    tmp_path: pathlib.Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # 컨테이너·서비스 매니저의 cwd는 backend/ 가 아닐 수 있다 — ini 위치는 패키지 기준이어야 한다.
    monkeypatch.chdir(tmp_path)
    db_path = tmp_path / "cwd.db"

    run_migrations(_async_url(db_path))

    engine = create_engine(_sync_url(db_path))
    try:
        assert "alembic_version" in inspect(engine).get_table_names()
    finally:
        engine.dispose()


def _compare_to_head(db_path: pathlib.Path, metadata: MetaData) -> list[Any]:
    engine = create_engine(_sync_url(db_path))
    try:
        with engine.connect() as conn:
            context = MigrationContext.configure(conn, opts={"compare_type": True})
            return compare_metadata(context, metadata)
    finally:
        engine.dispose()


def test_models_match_migrations(tmp_path: pathlib.Path) -> None:
    # 모델을 고치고 리비전을 빠뜨리면 여기서 실패한다 — 운영 DB에 컬럼이 없어 500이 나는 사고를 막는 가드.
    db_path = tmp_path / "match.db"
    run_migrations(_async_url(db_path))

    assert _compare_to_head(db_path, Base.metadata) == []


def test_drift_guard_detects_model_without_revision(tmp_path: pathlib.Path) -> None:
    # 위 가드가 빈 모델이라서 공허하게 통과하는 게 아님을 증명한다: 리비전 없는 테이블은 diff로 잡혀야 한다.
    db_path = tmp_path / "drift.db"
    run_migrations(_async_url(db_path))
    drifted = MetaData()
    # 실제 모델은 그대로 두고 리비전 없는 테이블 하나만 더한다 — 그래야 diff가 그 한 건만 남는다.
    for table in Base.metadata.tables.values():
        table.to_metadata(drifted)
    Table("probe_without_revision", drifted, Column("id", Integer, primary_key=True))

    diff = _compare_to_head(db_path, drifted)

    assert [op for op, *_ in diff] == ["add_table"]


def _create_fk_engine(db_path: pathlib.Path) -> Engine:
    """앱 엔진처럼 연결마다 FK를 켠 동기 엔진 — RESTRICT·CASCADE를 운영 PG와 같게 본다."""
    engine = create_engine(_sync_url(db_path))

    @event.listens_for(engine, "connect")
    def _enable_foreign_keys(dbapi_connection: Any, _record: Any) -> None:
        dbapi_connection.execute("PRAGMA foreign_keys=ON")

    return engine


_INSERT_GRANT = text(
    "INSERT INTO access_grants (subject_type, subject_id, role_id, permission, created_by, created_at)"
    " VALUES ('user', 'someone', :role_id, :permission, 'test', '2026-11-04 09:00:00')"
)


def test_access_grant_constraints_hold_in_migrated_db(tmp_path: pathlib.Path) -> None:
    # compare_metadata는 CheckConstraint 차이를 못 잡는다 — 리비전이 실제로 만든 제약을 DB에 직접 부딪쳐 본다.
    db_path = tmp_path / "access.db"
    run_migrations(_async_url(db_path))
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(text(
                "INSERT INTO roles (id, name, description, created_at, updated_at)"
                " VALUES (1, 'R', '', '2026-11-04 09:00:00', '2026-11-04 09:00:00')"
            ))
            conn.execute(text("INSERT INTO role_permissions (role_id, permission) VALUES (1, 'system.view')"))
            conn.execute(_INSERT_GRANT, {"role_id": 1, "permission": None})
            conn.execute(_INSERT_GRANT, {"role_id": None, "permission": "system.view"})

        # 역할·권한 중 정확히 하나 — 둘 다 비거나 둘 다 찬 부여는 DB가 거부한다
        for role_id, permission in ((None, None), (1, "system.view")):
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(_INSERT_GRANT, {"role_id": role_id, "permission": permission})
        # 부여가 남은 역할은 지울 수 없다(RESTRICT)
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(text("DELETE FROM roles WHERE id = 1"))

        with engine.begin() as conn:
            conn.execute(text("DELETE FROM access_grants WHERE role_id = 1"))
            conn.execute(text("DELETE FROM roles WHERE id = 1"))
            remaining = conn.execute(text("SELECT count(*) FROM role_permissions")).scalar()
        assert remaining == 0  # 역할을 지우면 묶인 권한 행은 CASCADE로 따라 지워진다
        check_names = {ck["name"] for ck in inspect(engine).get_check_constraints("access_grants")}
        assert check_names == {"ck_access_grants_role_xor_permission"}
    finally:
        engine.dispose()


_INSERT_BUNDLE = text(
    "INSERT INTO bundles (code, title, output_lang, default_justification, revision, created_by, created_at, updated_at)"
    " VALUES (:code, 'SYNTHETIC', :lang, '', 1, 'test', '2026-12-03 09:00:00', '2026-12-03 09:00:00')"
)
_INSERT_MEMBER = text(
    "INSERT INTO bundle_members (bundle_id, login_id, role, added_by, added_at)"
    " VALUES (:bundle_id, :login_id, :role, 'test', '2026-12-03 09:00:00')"
)


def test_bundle_constraints_hold_in_migrated_db(tmp_path: pathlib.Path) -> None:
    # 출력 언어 · 구성원 역할의 CHECK, 코드 유일, 묶음 삭제의 CASCADE를 마이그레이션된 DB에 직접 부딪쳐 본다
    db_path = tmp_path / "bundles.db"
    run_migrations(_async_url(db_path))
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0002", "lang": "en"})
            assert conn.execute(text("SELECT is_seed FROM bundles WHERE code = 'BND-0001'")).scalar() == 0
            conn.execute(_INSERT_MEMBER, {"bundle_id": 1, "login_id": "qa.member", "role": "owner"})
            conn.execute(_INSERT_MEMBER, {"bundle_id": 1, "login_id": "qa.lead", "role": "editor"})
            conn.execute(text(
                "INSERT INTO bundle_events (bundle_id, kind, actor, at, payload)"
                " VALUES (1, 'bundle.create', 'qa.member', '2026-12-03 09:00:00', '{}')"
            ))

        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0003", "lang": "fr"})
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(_INSERT_MEMBER, {"bundle_id": 1, "login_id": "prod.member", "role": "reviewer"})

        with engine.begin() as conn:
            conn.execute(text("DELETE FROM bundles WHERE id = 1"))
            members = conn.execute(text("SELECT count(*) FROM bundle_members")).scalar()
            events = conn.execute(text("SELECT count(*) FROM bundle_events")).scalar()
        assert (members, events) == (0, 0)
        inspector = inspect(engine)
        assert {ck["name"] for ck in inspector.get_check_constraints("bundles")} == {"ck_bundles_output_lang"}
        assert {ck["name"] for ck in inspector.get_check_constraints("bundle_members")} == {"ck_bundle_members_role"}
    finally:
        engine.dispose()


def test_head_has_the_v2_tables_only(tmp_path: pathlib.Path) -> None:
    db_path = tmp_path / "tables.db"
    run_migrations(_async_url(db_path))
    engine = create_engine(_sync_url(db_path))
    try:
        tables = set(inspect(engine).get_table_names()) - {"alembic_version"}
    finally:
        engine.dispose()

    baseline = {
        "employees", "departments", "batch_job_runs", "hr_sync_runs", "roles", "role_permissions", "access_grants",
        "access_audit_events", "login_records", "ai_usage_events", "bundles", "bundle_members", "bundle_events",
    }
    documents = {"documents", "document_files", "extractions", "blocks", "doc_tables", "doc_images"}  # 0002
    asis = {"asis_lines", "asis_groups", "asis_tables"}  # 0003
    tobe = {"tobe_nodes", "tobe_lines"}  # 0004
    mappings = {"mappings", "justification_phrases"}  # 0005
    axis = {"axis_values"}  # 0006
    templates = {"templates"}  # 0007
    icons = {"icon_kinds", "bundle_icon_names"}  # 0008
    asis_edits = {"asis_edits"}  # 0009
    ai_rank = {"ai_jobs", "ai_suggestions", "mapping_examples"}  # 0010
    seeds = {"seed_imports", "eval_runs"}  # 0011
    seed_clears = {"seed_clears"}  # 0012
    tobe_edits = {"tobe_edits"}  # 0013
    paragraphs = {"doc_lines", "doc_paragraphs", "line_tables", "structure_edits"}  # 0016
    assert tables == (
        baseline | documents | asis | tobe | mappings | axis | templates | icons | asis_edits | ai_rank | seeds | seed_clears
        | tobe_edits | paragraphs
    )


_INSERT_DOCUMENT = text(
    "INSERT INTO documents (bundle_id, side, kind, doc_no, version, title, file_name, size_bytes, sha256, status,"
    " warnings, lang_layout, uploaded_by, uploaded_at)"
    " VALUES (1, :side, :kind, '', '', '', 'SYNTHETIC_a.docx', 1, :sha, :status, '[]', :layout, 'test',"
    " '2026-12-04 09:00:00')"
)
_GOOD_DOCUMENT = {"side": "asis", "kind": "SOP", "sha": "a", "status": "ready", "layout": "ko_only"}


def test_document_constraints_hold_in_migrated_db(tmp_path: pathlib.Path) -> None:
    # 쪽 · 종류 · 상태 · 언어 배치의 CHECK, 같은 쪽 같은 파일의 유일, 묶음 · 문서 삭제의 CASCADE를 마이그레이션된 DB에 부딪쳐 본다
    db_path = tmp_path / "documents.db"
    run_migrations(_async_url(db_path))
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            conn.execute(_INSERT_DOCUMENT, _GOOD_DOCUMENT)
            conn.execute(_INSERT_DOCUMENT, {**_GOOD_DOCUMENT, "side": "tobe", "kind": "WI"})  # 다른 쪽의 같은 파일
            conn.execute(_INSERT_DOCUMENT, {**_GOOD_DOCUMENT, "sha": "b", "status": "rejected", "layout": None})
            conn.execute(text("INSERT INTO document_files (document_id, content) VALUES (1, x'00')"))
            conn.execute(text(
                "INSERT INTO extractions (document_id, extractor_version, aux_status, aux_detail, warnings, created_at)"
                " VALUES (1, '10', 'ok', '', '[]', '2026-12-04 09:00:00')"
            ))
            conn.execute(text(
                "INSERT INTO doc_tables (extraction_id, table_index, part, xml_path, n_rows, n_cols)"
                " VALUES (1, 0, 'body', 'document/body/tbl[1]', 1, 1)"
            ))
            conn.execute(text(
                "INSERT INTO blocks (extraction_id, seq, part, kind, text, xml_path, page_basis, section_label, table_id,"
                " grid_span, row_span, flags) VALUES (1, 0, 'body', 'table_cell', 'x', 'p', 'estimated', '', 1, 1, 1, '[]')"
            ))
            conn.execute(text(
                "INSERT INTO doc_images (document_id, block_seq, image_part, md5, cx, cy, content_type)"
                " VALUES (1, 1, 'word/media/a.png', 'd41d8cd98f00b204e9800998ecf8427e', 288000, 288000, 'image/png')"
            ))

        for bad in ({"side": "old"}, {"kind": "wi"}, {"status": "done"}, {"layout": "mixed"}, {}):
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(_INSERT_DOCUMENT, {**_GOOD_DOCUMENT, **bad})

        with engine.begin() as conn:
            conn.execute(text("DELETE FROM documents WHERE id = 1"))
            left = [
                conn.execute(text(f"SELECT count(*) FROM {table}")).scalar()
                for table in ("document_files", "extractions", "doc_tables", "blocks", "doc_images")
            ]
            assert left == [0, 0, 0, 0, 0]
            conn.execute(text("DELETE FROM bundles WHERE id = 1"))
            assert conn.execute(text("SELECT count(*) FROM documents")).scalar() == 0
        assert {ck["name"] for ck in inspect(engine).get_check_constraints("documents")} == {
            "ck_documents_side", "ck_documents_kind", "ck_documents_status", "ck_documents_lang_layout",
            "ck_documents_axis_source", "ck_documents_kind_source",
        }
    finally:
        engine.dispose()


_INSERT_ASIS_LINE = text(
    "INSERT INTO asis_lines (document_id, order_index, part, kind, lang, text, number, number_hidden_len, number_source,"
    " group_id, is_noise, noise_kind, block_seq, xml_path, icon_tokens, spans)"
    " VALUES (1, 0, :part, :kind, :lang, 'x', NULL, 0, :source, :group_id, :noisy, :noise, 0, '', '[]', '[]')"
)
_GOOD_ASIS_LINE = {
    "part": "body", "kind": "cell", "lang": "neutral", "source": None, "group_id": 1, "noisy": False, "noise": None,
}
_INSERT_ASIS_TABLE = text(
    "INSERT INTO asis_tables (document_id, table_index, depth, n_rows, n_cols, read_as, read_as_auto)"
    " VALUES (1, :index, 1, 1, 1, :read_as, :auto)"
)


def test_asis_constraints_hold_in_migrated_db(tmp_path: pathlib.Path) -> None:
    # 줄 종류 · 언어 · 번호 출처 · 잡음 종류 · 표 읽기의 CHECK, (문서, 열쇠) 유일, 묶음을 지우면 줄의 묶음이 비고(SET NULL)
    # 문서를 지우면 줄 · 묶음 · 표가 함께 지워지는지(CASCADE) 마이그레이션된 DB에 부딪쳐 본다(G7)
    db_path = tmp_path / "asis.db"
    run_migrations(_async_url(db_path))
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            conn.execute(_INSERT_DOCUMENT, _GOOD_DOCUMENT)
            conn.execute(text(
                "INSERT INTO asis_groups (document_id, key, order_index, n_content_lines) VALUES (1, '7.4.1', 0, 1)"
            ))
            conn.execute(_INSERT_ASIS_LINE, _GOOD_ASIS_LINE)
            conn.execute(_INSERT_ASIS_LINE, {**_GOOD_ASIS_LINE, "kind": "heading", "lang": "ko", "source": "pair"})
            conn.execute(_INSERT_ASIS_LINE, {**_GOOD_ASIS_LINE, "group_id": None, "noisy": True, "noise": "toc"})
            conn.execute(_INSERT_ASIS_TABLE, {"index": 0, "read_as": "rows", "auto": "paragraphs"})

        for bad in ({"kind": "cell_sentence"}, {"lang": "ref"}, {"source": "manual"}, {"noise": "cover"}, {"part": "page"}):
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(_INSERT_ASIS_LINE, {**_GOOD_ASIS_LINE, **bad})
        for bad_table in ({"index": 1, "read_as": "cells", "auto": "rows"}, {"index": 0, "read_as": "rows", "auto": "rows"}):
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(_INSERT_ASIS_TABLE, bad_table)
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(text(
                "INSERT INTO asis_groups (document_id, key, order_index, n_content_lines) VALUES (1, '7.4.1', 1, 0)"
            ))

        with engine.begin() as conn:
            conn.execute(text("DELETE FROM asis_groups WHERE id = 1"))
            assert conn.execute(text("SELECT count(*) FROM asis_lines WHERE group_id IS NULL")).scalar() == 3
            conn.execute(text("DELETE FROM documents WHERE id = 1"))
            left = [
                conn.execute(text(f"SELECT count(*) FROM {table}")).scalar()
                for table in ("asis_lines", "asis_groups", "asis_tables")
            ]
            assert left == [0, 0, 0]
        assert {ck["name"] for ck in inspect(engine).get_check_constraints("asis_lines")} == {
            "ck_asis_lines_kind", "ck_asis_lines_lang", "ck_asis_lines_number_source", "ck_asis_lines_noise_kind",
            "ck_asis_lines_part",
        }
    finally:
        engine.dispose()


_INSERT_NODE = text(
    "INSERT INTO tobe_nodes (document_id, parent_id, path, level, label, number_parts, title_ko, title_en, order_index,"
    " is_section) VALUES (:doc, :parent, :path, :level, 'x', '[]', '', '', 0, 1)"
)
_INSERT_LINE = text(
    "INSERT INTO tobe_lines (node_id, lang, kind, text, order_index, block_seq, icon_tokens)"
    " VALUES (:node, :lang, :kind, 'x', 0, 0, '[]')"
)


def test_tobe_tree_constraints_hold_in_migrated_db(tmp_path: pathlib.Path) -> None:
    # 마디 수준 · 줄 종류 · 줄 언어의 CHECK, 문서 안 경로의 유일, 문서 · 윗마디 · 마디 삭제의 CASCADE를 마이그레이션된 DB에 부딪쳐 본다
    db_path = tmp_path / "tobe.db"
    run_migrations(_async_url(db_path))
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            conn.execute(_INSERT_DOCUMENT, {**_GOOD_DOCUMENT, "side": "tobe", "kind": "WI"})
            conn.execute(_INSERT_DOCUMENT, {**_GOOD_DOCUMENT, "side": "tobe", "kind": "SOP", "sha": "b"})
            for path, level, parent in (
                ("ch1", "chapter", None), ("ch1/1.1", "step", 1), ("ch1/1.1/A", "line", 2), ("part:app1", "part", None),
            ):
                conn.execute(_INSERT_NODE, {"doc": 1, "parent": parent, "path": path, "level": level})
            conn.execute(_INSERT_NODE, {"doc": 2, "parent": None, "path": "ch1", "level": "clause"})  # 다른 문서의 같은 경로
            for kind in ("sentence", "cell", "heading", "figure", "caption", "key_point"):
                conn.execute(_INSERT_LINE, {"node": 3, "lang": "ko", "kind": kind})
            conn.execute(_INSERT_LINE, {"node": 3, "lang": "en", "kind": "cell"})

        bad_nodes = (
            {"doc": 1, "parent": None, "path": "ch1", "level": "chapter"},  # 같은 문서의 같은 경로
            {"doc": 1, "parent": None, "path": "ch9", "level": "section"},
            {"doc": 1, "parent": 99, "path": "ch9", "level": "chapter"},
            {"doc": 99, "parent": None, "path": "ch9", "level": "chapter"},
        )
        for bad in bad_nodes:
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(_INSERT_NODE, bad)
        for bad in ({"lang": "neutral", "kind": "cell"}, {"lang": "ko", "kind": "table"}, {"node": 99, "lang": "ko", "kind": "cell"}):
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(_INSERT_LINE, {"node": 3, **bad})

        with engine.begin() as conn:
            conn.execute(text("DELETE FROM tobe_nodes WHERE id = 1"))  # 윗마디를 지우면 아랫마디와 그 줄도
            assert conn.execute(text("SELECT path FROM tobe_nodes WHERE document_id = 1")).scalars().all() == ["part:app1"]
            assert conn.execute(text("SELECT count(*) FROM tobe_lines")).scalar() == 0
            conn.execute(_INSERT_LINE, {"node": 4, "lang": "ko", "kind": "sentence"})
            conn.execute(text("DELETE FROM documents WHERE id = 1"))
            assert conn.execute(text("SELECT count(*) FROM tobe_nodes")).scalar() == 1
            assert conn.execute(text("SELECT count(*) FROM tobe_lines")).scalar() == 0
        inspector = inspect(engine)
        assert {ck["name"] for ck in inspector.get_check_constraints("tobe_nodes")} == {"ck_tobe_nodes_level"}
        assert {ck["name"] for ck in inspector.get_check_constraints("tobe_lines")} == {
            "ck_tobe_lines_lang", "ck_tobe_lines_kind",
        }
    finally:
        engine.dispose()


_INSERT_MAPPING = text(
    "INSERT INTO mappings (bundle_id, source_kind, source_id, target_kind, target_paragraph_id, position, justification_extra,"
    " change_summary, unchanged_override, origin, created_by, created_at, updated_by, updated_at)"
    " VALUES (1, :source_kind, :source_id, :target_kind, :paragraph, 0, '', '', :override, :origin, 'test',"
    " '2026-12-04 09:00:00', 'test', '2026-12-04 09:00:00')"
)
_GOOD_MAPPING = {
    "source_kind": "paragraph", "source_id": 1, "target_kind": "paragraph", "paragraph": 1, "override": None, "origin": "human",
}
# 0015까지의 꼴(To-be 대상이 마디) — 0013 downgrade 시험이 그때의 DB에 넣는다
_INSERT_NODE_MAPPING = text(
    "INSERT INTO mappings (bundle_id, source_kind, source_id, target_kind, target_node_id, position, justification_extra,"
    " change_summary, unchanged_override, origin, created_by, created_at, updated_by, updated_at)"
    " VALUES (1, 'group', 1, 'node', 1, 0, '', '', NULL, 'human', 'test', '2026-12-04 09:00:00', 'test', '2026-12-04 09:00:00')"
)
_INSERT_PHRASE = text(
    "INSERT INTO justification_phrases (text, lang, use_count, last_used_at, created_by)"
    " VALUES (:text, :lang, 1, '2026-12-04 09:00:00', 'test')"
)


def test_mapping_constraints_hold_in_migrated_db(tmp_path: pathlib.Path) -> None:
    # N9-T5 · 0016: paragraph인데 문단이 없거나 paragraph가 아닌데 문단이 있는 행은 DB가 거절한다. 대상 종류 · 출처 · 뒤집은 값의 CHECK,
    # 같은 대상의 유일(문단 있는 행 · 문단 없는 행 하나), 문단 · 묶음 삭제의 CASCADE, 사유 글의 유일을 마이그레이션된 DB에 부딪쳐 본다(G7)
    db_path = tmp_path / "mappings.db"
    run_migrations(_async_url(db_path))
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            conn.execute(_INSERT_DOCUMENT, {**_GOOD_DOCUMENT, "side": "tobe", "kind": "WI"})
            for order, label in enumerate(("Chapter 1", "Chapter 2")):
                conn.execute(_INSERT_PARAGRAPH, {"order": order, "label": label, "kind": "chapter"})
            conn.execute(_INSERT_MAPPING, _GOOD_MAPPING)
            conn.execute(_INSERT_MAPPING, {**_GOOD_MAPPING, "paragraph": 2, "override": "unchanged"})  # 1:다
            conn.execute(_INSERT_MAPPING, {**_GOOD_MAPPING, "source_kind": "line", "target_kind": "deleted", "paragraph": None})
            conn.execute(_INSERT_MAPPING, {**_GOOD_MAPPING, "source_kind": "document", "target_kind": "na", "paragraph": None})
            conn.execute(_INSERT_PHRASE, {"text": "Moved to the WI.", "lang": "en"})
            assert conn.execute(text("SELECT active FROM justification_phrases")).scalar() == 1

        bad_mappings = (
            {"paragraph": None},  # paragraph인데 문단이 없다
            {"source_id": 2, "target_kind": "deleted"},  # deleted인데 문단이 있다
            {"source_id": 2, "target_kind": "na"},
            {"source_id": 2, "target_kind": "node"},  # 옛 마디 대상
            {"source_id": 2, "source_kind": "group"},  # 옛 묶음 출처
            {"source_id": 2, "origin": "robot"},
            {"source_id": 2, "override": "same"},
            {"source_id": 2, "paragraph": 99},  # 없는 문단
            {},  # 같은 대상 → 같은 문단이 두 번
            {"source_kind": "line", "target_kind": "na", "paragraph": None},  # 그 줄에는 문단 없는 행(deleted)이 이미 있다
        )
        for bad in bad_mappings:
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(_INSERT_MAPPING, {**_GOOD_MAPPING, **bad})
        for bad_phrase in ({"text": "Moved to the WI.", "lang": "en"}, {"text": "x", "lang": "fr"}):
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(_INSERT_PHRASE, bad_phrase)

        with engine.begin() as conn:
            conn.execute(text("DELETE FROM doc_paragraphs WHERE id = 2"))  # 문단을 지우면 그 문단으로 간 행만
            assert conn.execute(text("SELECT count(*) FROM mappings")).scalar() == 3
            conn.execute(text("DELETE FROM bundles WHERE id = 1"))
            assert conn.execute(text("SELECT count(*) FROM mappings")).scalar() == 0
            assert conn.execute(text("SELECT count(*) FROM justification_phrases")).scalar() == 1  # 목록은 묶음과 무관하다
        inspector = inspect(engine)
        assert {ck["name"] for ck in inspector.get_check_constraints("mappings")} == {
            "ck_mappings_source_kind", "ck_mappings_target_kind", "ck_mappings_target_paragraph", "ck_mappings_origin",
            "ck_mappings_unchanged_override",
        }
        assert {ck["name"] for ck in inspector.get_check_constraints("justification_phrases")} == {
            "ck_justification_phrases_lang",
        }
    finally:
        engine.dispose()


def _make_old_db(db_path: pathlib.Path, revision: str, tables: tuple[str, ...] = ()) -> None:
    """옛 v1 DB의 꼴 — alembic_version에 리비전 하나와 표 몇 개."""
    engine = create_engine(_sync_url(db_path))
    try:
        with engine.begin() as conn:
            conn.execute(text("CREATE TABLE alembic_version (version_num VARCHAR(32) NOT NULL)"))
            conn.execute(text("INSERT INTO alembic_version (version_num) VALUES (:revision)"), {"revision": revision})
            for table in tables:
                conn.execute(text(f"CREATE TABLE {table} (id INTEGER PRIMARY KEY)"))
    finally:
        engine.dispose()


def _list_tables(db_path: pathlib.Path) -> set[str]:
    engine = create_engine(_sync_url(db_path))
    try:
        return set(inspect(engine).get_table_names())
    finally:
        engine.dispose()


def test_startup_refuses_an_old_v1_database(tmp_path: pathlib.Path) -> None:
    # v2는 옛 자료를 옮기지 않는다 — v1 리비전이 찍힌 DB에는 손대지 않고 멈춘다(사람이 비운 뒤 다시 올린다)
    db_path = tmp_path / "v1.db"
    _make_old_db(db_path, "0043", ("unit_decisions",))

    with pytest.raises(OldSchemaError) as raised:
        run_migrations(_async_url(db_path))

    assert str(raised.value) == "old v1 schema found (revision 0043); wipe the database first — docs/deploy/v2-reset.md"
    assert _list_tables(db_path) == {"alembic_version", "unit_decisions"}


def test_startup_refuses_a_v1_database_whose_revision_number_v2_reuses(tmp_path: pathlib.Path) -> None:
    # v2 리비전 번호가 옛 번호와 겹쳐도(0001) v1에만 있던 표가 남아 있으면 옛 DB다
    db_path = tmp_path / "v1_same_number.db"
    _make_old_db(db_path, "0001", ("unit_decisions",))

    with pytest.raises(OldSchemaError):
        run_migrations(_async_url(db_path))

    assert "bundles" not in _list_tables(db_path)


def test_startup_refuses_a_v1_database_from_before_its_sop_tables(tmp_path: pathlib.Path) -> None:
    # v1의 첫 리비전들(SOP 표가 생기기 전)에는 unit_decisions도 bundles도 없다 — 리비전이 찍혔는데 v2 기준선의 표가 없으면 옛 DB다
    db_path = tmp_path / "v1_early.db"
    _make_old_db(db_path, "0003", ("employees",))

    with pytest.raises(OldSchemaError):
        run_migrations(_async_url(db_path))


def test_a_v2_database_newer_than_this_code_is_not_called_v1(tmp_path: pathlib.Path) -> None:
    # 이미지를 되돌리면 DB의 리비전이 코드보다 앞선다 — "DB를 비우라"는 안내가 나가면 안 되고 Alembic의 오류로 멈춘다
    db_path = tmp_path / "v2_newer.db"
    run_migrations(_async_url(db_path))
    engine = create_engine(_sync_url(db_path))
    try:
        with engine.begin() as conn:
            # 이 코드에 없는 리비전 — 다음 모듈이 번호를 더해도 이 시험을 고치지 않게 먼 번호를 쓴다
            conn.execute(text("UPDATE alembic_version SET version_num = '9999'"))
    finally:
        engine.dispose()

    with pytest.raises(CommandError) as raised:
        run_migrations(_async_url(db_path))

    assert "9999" in str(raised.value) and "wipe" not in str(raised.value)
    assert "bundles" in _list_tables(db_path)


def test_lifespan_logs_one_line_and_stops_on_an_old_database(
    tmp_path: pathlib.Path, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    db_path = tmp_path / "v1_lifespan.db"
    _make_old_db(db_path, "0043")
    monkeypatch.setattr(main, "run_migrations", lambda: run_migrations(_async_url(db_path)))

    async def _start() -> None:
        async with main.lifespan(main.app):
            raise AssertionError("the app must not start on a v1 database")

    with caplog.at_level(logging.ERROR, logger="app.main"), pytest.raises(OldSchemaError):
        asyncio.run(_start())

    assert [record.getMessage() for record in caplog.records if record.name == "app.main"] == [
        "old v1 schema found (revision 0043); wipe the database first — docs/deploy/v2-reset.md"
    ]


def test_downgrade_to_base_and_back(tmp_path: pathlib.Path) -> None:
    # scripts.reset_db가 base로 내렸다 head로 올린다 — 모든 리비전의 downgrade가 실제로 돌아야 한다.
    db_path = tmp_path / "roundtrip.db"
    run_migrations(_async_url(db_path))
    config = Config(str(pathlib.Path(__file__).resolve().parent.parent / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", _async_url(db_path))
    config.attributes["configure_logger"] = False

    command.downgrade(config, "base")
    engine = create_engine(_sync_url(db_path))
    try:
        assert set(inspect(engine).get_table_names()) == {"alembic_version"}
    finally:
        engine.dispose()

    run_migrations(_async_url(db_path))
    assert _compare_to_head(db_path, Base.metadata) == []


_INSERT_AXIS_VALUE = text(
    "INSERT INTO axis_values (kind, name, aliases, created_by, created_at)"
    " VALUES (:kind, :name, '[]', 'test', '2026-12-04 09:00:00')"
)


def test_axis_constraints_hold_in_migrated_db(tmp_path: pathlib.Path) -> None:
    # N7-R1: 값 종류의 CHECK, (종류, 이름) 유일, 켜짐 기본값, 문서의 축 출처 CHECK · 빈 목록 기본값을 마이그레이션된 DB에 부딪쳐 본다(G7)
    db_path = tmp_path / "axis.db"
    run_migrations(_async_url(db_path))
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            conn.execute(_INSERT_AXIS_VALUE, {"kind": "plant", "name": "Plant A"})
            conn.execute(_INSERT_AXIS_VALUE, {"kind": "instrument", "name": "Plant A"})  # 같은 이름도 종류가 다르면 받는다
            assert conn.execute(text("SELECT active FROM axis_values WHERE id = 1")).scalar() == 1
            conn.execute(_INSERT_DOCUMENT, _GOOD_DOCUMENT)
            row = conn.execute(text("SELECT axis_plants, axis_instruments, axis_source, axis_raw FROM documents")).one()
            assert tuple(row) == ("[]", "[]", None, None)  # 이미 있던 문서처럼 비어 있다

        for bad in ({"kind": "plant", "name": "Plant A"}, {"kind": "site", "name": "Plant B"}):
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(_INSERT_AXIS_VALUE, bad)
        with engine.begin() as conn:
            for source in ("template", "title", "both", "human"):
                conn.execute(text("UPDATE documents SET axis_source = :source"), {"source": source})
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(text("UPDATE documents SET axis_source = 'robot'"))
    finally:
        engine.dispose()


_INSERT_TEMPLATE = text(
    "INSERT INTO templates (kind, file_name, size_bytes, content, profile_styles, small_images, self_check, uploaded_by,"
    " uploaded_at) VALUES (:kind, 'SYNTHETIC_template.docx', 1, x'00', '[]', '[]', '{}', 'test', '2026-12-04 09:00:00')"
)


def test_template_constraints_hold_in_migrated_db(tmp_path: pathlib.Path) -> None:
    # N05: 템플릿 종류의 CHECK, 문서의 종류 출처 CHECK · 기본값(guess), 물음 표시 기본값(false)을 마이그레이션된 DB에 부딪쳐 본다(G7)
    db_path = tmp_path / "templates.db"
    run_migrations(_async_url(db_path))
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            for kind in ("SOP", "WI", "general"):
                conn.execute(_INSERT_TEMPLATE, {"kind": kind})
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            conn.execute(_INSERT_DOCUMENT, _GOOD_DOCUMENT)
            row = conn.execute(text("SELECT kind_source, side_asked, template_facts, template_score FROM documents")).one()
            assert tuple(row) == ("guess", 0, None, None)  # 이미 있던 문서처럼 — 점수 없음, 묻지 않음
            conn.execute(text("UPDATE documents SET kind_source = 'human'"))

        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(_INSERT_TEMPLATE, {"kind": "Other"})
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(text("UPDATE documents SET kind_source = 'robot'"))
    finally:
        engine.dispose()


_INSERT_ICON_KIND = text(
    "INSERT INTO icon_kinds (md5, name_ko, name_en, origin, status, content_type, created_by, created_at)"
    " VALUES (:md5, '', 'Safety', :origin, :status, 'image/png', 'test', '2026-12-04 09:00:00')"
)
_INSERT_BUNDLE_ICON_NAME = text(
    "INSERT INTO bundle_icon_names (bundle_id, md5, name_ko, name_en, named_by, named_at)"
    " VALUES (:bundle_id, :md5, '안전', '', 'test', '2026-12-04 09:00:00')"
)


def test_icon_constraints_hold_in_migrated_db(tmp_path: pathlib.Path) -> None:
    # N06: 사전 출처 · 상태의 CHECK, MD5 유일, 묶음 이름의 (묶음, MD5) 유일과 묶음 삭제의 CASCADE를 마이그레이션된 DB에 부딪쳐 본다(G7)
    db_path = tmp_path / "icons.db"
    run_migrations(_async_url(db_path))
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            for index, (origin, status) in enumerate((("template", "candidate"), ("admin", "active"), ("admin", "dismissed"))):
                conn.execute(_INSERT_ICON_KIND, {"md5": f"{index:032d}", "origin": origin, "status": status})
            conn.execute(_INSERT_BUNDLE_ICON_NAME, {"bundle_id": 1, "md5": "0" * 32})
            assert conn.execute(text("SELECT sample FROM icon_kinds LIMIT 1")).scalar() is None

        for bad in (
            {"md5": "a" * 32, "origin": "robot", "status": "active"},
            {"md5": "b" * 32, "origin": "admin", "status": "named"},
            {"md5": "0" * 32, "origin": "admin", "status": "active"},
        ):
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(_INSERT_ICON_KIND, bad)
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE_ICON_NAME, {"bundle_id": 1, "md5": "0" * 32})
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM bundles WHERE id = 1"))
            assert conn.execute(text("SELECT count(*) FROM bundle_icon_names")).scalar() == 0
        assert {ck["name"] for ck in inspect(engine).get_check_constraints("icon_kinds")} == {
            "ck_icon_kinds_origin", "ck_icon_kinds_status",
        }
    finally:
        engine.dispose()


_INSERT_ASIS_EDIT = text(
    "INSERT INTO asis_edits (document_id, actor, created_at, op, payload)"
    " VALUES (1, 'test', '2026-12-04 09:00:00', :op, '{}')"
)


def test_asis_edit_constraints_hold_in_migrated_db(tmp_path: pathlib.Path) -> None:
    # N16: 손질 종류의 CHECK, 이미 있던 줄의 기본값(사람 열쇠 없음 · 끈 ⚠ 없음), 지운 손질 id를 다시 쓰지 않음(문단 Excel의 대조 값),
    # 문서를 지우면 손질 기록이 함께 지워지는지(CASCADE)를 마이그레이션된 DB에 부딪쳐 본다(G7)
    db_path = tmp_path / "asis_edits.db"
    run_migrations(_async_url(db_path))
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            conn.execute(_INSERT_DOCUMENT, _GOOD_DOCUMENT)
            conn.execute(_INSERT_ASIS_LINE, {**_GOOD_ASIS_LINE, "group_id": None})
            row = conn.execute(text("SELECT key_start, key_pin, break_dismissed, edited_from FROM asis_lines")).one()
            assert tuple(row) == (None, None, 0, None)
            conn.execute(text("UPDATE asis_lines SET key_start = '', key_pin = 'Appendix 1', break_dismissed = 1"))
            for op in ("key_start", "key_pin", "reset", "split", "join", "lang", "noise", "read_as", "excel_import", "dismiss"):
                conn.execute(_INSERT_ASIS_EDIT, {"op": op})
            last = conn.execute(text("SELECT max(id) FROM asis_edits")).scalar()
            conn.execute(text("DELETE FROM asis_edits WHERE id = :id"), {"id": last})
            conn.execute(_INSERT_ASIS_EDIT, {"op": "split"})
            assert conn.execute(text("SELECT max(id) FROM asis_edits")).scalar() == last + 1

        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(_INSERT_ASIS_EDIT, {"op": "merge"})

        with engine.begin() as conn:
            conn.execute(text("DELETE FROM documents WHERE id = 1"))
            assert conn.execute(text("SELECT count(*) FROM asis_edits")).scalar() == 0
    finally:
        engine.dispose()


_INSERT_TOBE_EDIT = text(
    "INSERT INTO tobe_edits (document_id, actor, created_at, op, payload)"
    " VALUES (1, 'test', '2026-12-06 09:00:00', :op, '{}')"
)


def test_tobe_edit_constraints_hold_in_migrated_db(tmp_path: pathlib.Path) -> None:
    # To-be 구조 고침(2026-12-06): 고침 종류의 CHECK, 이미 있던 마디는 숨기지 않음(retired_edit_id NULL), 지운 고침 id를 다시 쓰지 않음
    # (base_edit_id 대조 · 새 섹션 경로 edit:<id>), 문서를 지우면 고침 기록이 함께 지워지는지(CASCADE)를 마이그레이션된 DB에 부딪쳐 본다
    db_path = tmp_path / "tobe_edits.db"
    run_migrations(_async_url(db_path))
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            conn.execute(_INSERT_DOCUMENT, {**_GOOD_DOCUMENT, "side": "tobe", "kind": "SOP"})
            conn.execute(_INSERT_NODE, {"doc": 1, "parent": None, "path": "1", "level": "clause"})
            assert conn.execute(text("SELECT retired_edit_id FROM tobe_nodes")).scalar() is None
            for op in ("move_lines", "promote", "demote", "relabel", "start_group", "drop_group", "lang"):
                conn.execute(_INSERT_TOBE_EDIT, {"op": op})
            last = conn.execute(text("SELECT max(id) FROM tobe_edits")).scalar()
            conn.execute(text("UPDATE tobe_nodes SET retired_edit_id = :id"), {"id": last})
            conn.execute(text("DELETE FROM tobe_edits WHERE id = :id"), {"id": last})
            conn.execute(_INSERT_TOBE_EDIT, {"op": "relabel"})
            assert conn.execute(text("SELECT max(id) FROM tobe_edits")).scalar() == last + 1

        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(_INSERT_TOBE_EDIT, {"op": "split"})

        with engine.begin() as conn:
            conn.execute(text("DELETE FROM documents WHERE id = 1"))
            assert conn.execute(text("SELECT count(*) FROM tobe_edits")).scalar() == 0
        assert {ck["name"] for ck in inspect(engine).get_check_constraints("tobe_edits")} == {"ck_tobe_edits_op"}
    finally:
        engine.dispose()


def test_tobe_edit_group_ops_insert_on_a_migrated_db(tmp_path: pathlib.Path) -> None:
    # G2(0014): CHECK를 넓힌 리비전 뒤 start_group · drop_group 행이 들고, 0013 때 쓴 행은 그대로이며, sqlite가 표를 다시 지어도
    # 지운 고침 id를 다시 쓰지 않는다(AUTOINCREMENT — base_edit_id 대조 · 경로 edit:<id>)
    db_path = tmp_path / "tobe_group_ops.db"
    config = Config(str(pathlib.Path(__file__).resolve().parent.parent / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", _async_url(db_path))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "0013")
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            conn.execute(_INSERT_DOCUMENT, {**_GOOD_DOCUMENT, "side": "tobe", "kind": "SOP"})
            conn.execute(_INSERT_TOBE_EDIT, {"op": "promote"})
            conn.execute(_INSERT_TOBE_EDIT, {"op": "demote"})
            conn.execute(text("DELETE FROM tobe_edits WHERE op = 'demote'"))
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(_INSERT_TOBE_EDIT, {"op": "start_group"})
    finally:
        engine.dispose()

    command.upgrade(config, "0014")

    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_TOBE_EDIT, {"op": "start_group"})
            conn.execute(_INSERT_TOBE_EDIT, {"op": "drop_group"})
            rows = conn.execute(text("SELECT id, op FROM tobe_edits ORDER BY id")).all()
        assert [tuple(row) for row in rows] == [(1, "promote"), (3, "start_group"), (4, "drop_group")]
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(_INSERT_TOBE_EDIT, {"op": "split"})
        assert {ck["name"] for ck in inspect(engine).get_check_constraints("tobe_edits")} == {"ck_tobe_edits_op"}
    finally:
        engine.dispose()


def test_tobe_edit_lang_op_inserts_on_a_migrated_db(tmp_path: pathlib.Path) -> None:
    # C2(0015): CHECK를 넓힌 리비전 뒤 lang 행이 들고, 0014 때 쓴 행은 그대로이며, sqlite가 표를 다시 지어도 지운 고침 id를
    # 다시 쓰지 않는다(AUTOINCREMENT — base_edit_id 대조 · 경로 edit:<id>)
    db_path = tmp_path / "tobe_lang_op.db"
    config = Config(str(pathlib.Path(__file__).resolve().parent.parent / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", _async_url(db_path))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "0014")
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            conn.execute(_INSERT_DOCUMENT, {**_GOOD_DOCUMENT, "side": "tobe", "kind": "SOP"})
            conn.execute(_INSERT_TOBE_EDIT, {"op": "start_group"})
            conn.execute(_INSERT_TOBE_EDIT, {"op": "drop_group"})
            conn.execute(text("DELETE FROM tobe_edits WHERE op = 'drop_group'"))
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(_INSERT_TOBE_EDIT, {"op": "lang"})
    finally:
        engine.dispose()

    command.upgrade(config, "0015")

    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_TOBE_EDIT, {"op": "lang"})
            rows = conn.execute(text("SELECT id, op FROM tobe_edits ORDER BY id")).all()
        assert [tuple(row) for row in rows] == [(1, "start_group"), (3, "lang")]
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(_INSERT_TOBE_EDIT, {"op": "split"})
        assert {ck["name"] for ck in inspect(engine).get_check_constraints("tobe_edits")} == {"ck_tobe_edits_op"}
    finally:
        engine.dispose()


def test_tobe_edit_downgrade_keeps_nodes_lines_and_mappings(tmp_path: pathlib.Path) -> None:
    # 0013 downgrade는 sqlite에서 tobe_nodes를 다시 짓는다(batch drop_column) — 마이그레이션 연결에 FK가 켜져 있으면 옛 표를 지울 때
    # 줄 · 매핑이 CASCADE로 함께 지워진다. 내려도 자료가 그대로인지 본다
    db_path = tmp_path / "tobe_down.db"
    config = Config(str(pathlib.Path(__file__).resolve().parent.parent / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", _async_url(db_path))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "0015")  # 0016은 문서 이하를 비우고 매핑을 문단 꼴로 바꾼다 — 마디 · 줄 · 매핑이 있던 마지막 리비전
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            conn.execute(_INSERT_DOCUMENT, {**_GOOD_DOCUMENT, "side": "tobe", "kind": "SOP"})
            conn.execute(_INSERT_NODE, {"doc": 1, "parent": None, "path": "1", "level": "clause"})
            conn.execute(_INSERT_LINE, {"node": 1, "lang": "ko", "kind": "sentence"})
            conn.execute(_INSERT_NODE_MAPPING)
    finally:
        engine.dispose()

    command.downgrade(config, "0012")

    engine = _create_fk_engine(db_path)
    try:
        with engine.connect() as conn:
            counts = [conn.execute(text(f"SELECT count(*) FROM {table}")).scalar() for table in ("tobe_nodes", "tobe_lines", "mappings")]
        assert counts == [1, 1, 1]
        assert "retired_edit_id" not in {column["name"] for column in inspect(engine).get_columns("tobe_nodes")}
    finally:
        engine.dispose()


_INSERT_AI_JOB = text(
    "INSERT INTO ai_jobs (bundle_id, kind, status, paragraph_ids, payload, attempts, error, requested_by, request_id, priority,"
    " created_at) VALUES (1, :kind, :status, '[1]', '{}', 0, '', 'test', 'r1', 1, '2026-12-04 09:00:00')"
)
_INSERT_AI_SUGGESTION = text(
    "INSERT INTO ai_suggestions (bundle_id, paragraph_id, job_id, ranking, input_hash, created_at)"
    " VALUES (1, :paragraph_id, :job_id, '[]', 'h', '2026-12-04 09:00:00')"
)
_INSERT_EXAMPLE = text(
    "INSERT INTO mapping_examples (source, bundle_id, paragraph_id, lang, asis_text, target_kind, tobe_kind, tobe_label,"
    " tobe_title, tobe_head, created_at) VALUES (:source, 1, 1, :lang, 'x', :target, :tobe_kind, '', '', '',"
    " '2026-12-04 09:00:00')"
)
# 0015의 꼴(묶음 열쇠) — 0016이 비우기 전 DB에 행을 넣는 시험이 쓴다
_INSERT_AI_JOB_0015 = text(str(_INSERT_AI_JOB).replace("paragraph_ids", "group_ids"))
_INSERT_AI_SUGGESTION_0015 = text(str(_INSERT_AI_SUGGESTION).replace("paragraph_id", "group_id"))
_INSERT_EXAMPLE_0015 = text(str(_INSERT_EXAMPLE).replace("paragraph_id", "group_id"))


def test_ai_rank_constraints_hold_in_migrated_db(tmp_path: pathlib.Path) -> None:
    # N12: 작업 종류 · 상태, 예시 출처 · 언어 · 대상 · To-be 종류의 CHECK, 묶음 하나에 제안 한 행, 묶음 · 번호 묶음 삭제의 CASCADE,
    # 작업을 지워도 제안이 남는 SET NULL과 불리언 기본값을 마이그레이션된 DB에 부딪쳐 본다(G7)
    db_path = tmp_path / "ai_rank.db"
    run_migrations(_async_url(db_path))
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "en"})
            conn.execute(_INSERT_DOCUMENT, _GOOD_DOCUMENT)
            for order, label in enumerate(("7.1", "7.2")):
                conn.execute(text(
                    "INSERT INTO doc_paragraphs (document_id, order_index, level, label, label_kind) VALUES (1, :order, 2, :label, 'clause')"
                ), {"order": order, "label": label})
            conn.execute(_INSERT_AI_JOB, {"kind": "section_rank", "status": "queued"})
            conn.execute(_INSERT_AI_SUGGESTION, {"paragraph_id": 1, "job_id": 1})
            conn.execute(_INSERT_EXAMPLE, {"source": "bundle", "lang": "en", "target": "paragraph", "tobe_kind": "WI"})
            conn.execute(_INSERT_EXAMPLE, {"source": "seed", "lang": "ko", "target": "deleted", "tobe_kind": None})
            assert conn.execute(text("SELECT background FROM ai_jobs")).scalar() in (0, False)
            assert conn.execute(text("SELECT deleted_likely FROM ai_suggestions")).scalar() in (0, False)

        for statement, bad in (
            (_INSERT_AI_JOB, {"kind": "classify", "status": "queued"}),
            (_INSERT_AI_JOB, {"kind": "section_rank", "status": "paused"}),
            (_INSERT_AI_SUGGESTION, {"paragraph_id": 1, "job_id": None}),  # 문단 하나에 한 행
            (_INSERT_AI_SUGGESTION, {"paragraph_id": 99, "job_id": None}),  # 없는 문단
            (_INSERT_EXAMPLE, {"source": "robot", "lang": "en", "target": "paragraph", "tobe_kind": "WI"}),
            (_INSERT_EXAMPLE, {"source": "bundle", "lang": "jp", "target": "paragraph", "tobe_kind": "WI"}),
            (_INSERT_EXAMPLE, {"source": "bundle", "lang": "en", "target": "line", "tobe_kind": "WI"}),
            (_INSERT_EXAMPLE, {"source": "bundle", "lang": "en", "target": "paragraph", "tobe_kind": "SOP2"}),
        ):
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(statement, bad)
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM ai_jobs"))
            assert conn.execute(text("SELECT job_id FROM ai_suggestions")).scalar() is None
            conn.execute(text("DELETE FROM doc_paragraphs WHERE id = 1"))
            assert conn.execute(text("SELECT count(*) FROM ai_suggestions")).scalar() == 0
            conn.execute(_INSERT_AI_JOB, {"kind": "section_rank", "status": "done"})
            conn.execute(text("DELETE FROM bundles WHERE id = 1"))
            for table in ("ai_jobs", "ai_suggestions", "mapping_examples"):
                assert conn.execute(text(f"SELECT count(*) FROM {table}")).scalar() == 0, table  # noqa: S608 -- 표 이름은 위 튜플의 상수
        assert {ck["name"] for ck in inspect(engine).get_check_constraints("mapping_examples")} == {
            "ck_mapping_examples_source", "ck_mapping_examples_lang", "ck_mapping_examples_target_kind", "ck_mapping_examples_tobe_kind",
        }
    finally:
        engine.dispose()


_INSERT_EVAL_RUN = text(
    "INSERT INTO eval_runs (bundle_id, kind, n, top1, top3, doc1, started_at, run_by)"
    " VALUES (1, :kind, 4, 3, 4, 4, '2026-12-04 09:00:00', 'test')"
)
_INSERT_SEED_IMPORT = text(
    "INSERT INTO seed_imports (bundle_id, file_name, sha256, layout, rows, matched, deleted, na, unmatched_doc, unmatched_asis,"
    " unmatched_tobe, relaxed, imported_by, imported_at)"
    " VALUES (1, 'SYNTHETIC_answer_layoutA.xlsx', 'a', '{}', 1, 1, 0, 0, 0, 0, 0, 0, 'test', '2026-12-04 09:00:00')"
)


def test_seed_constraints_hold_in_migrated_db(tmp_path: pathlib.Path) -> None:
    # N13: 점검 종류 CHECK, 넓힌 AI 작업 종류(rank_eval), 매핑 seed_line_label 기본값(빈 글), 묶음 삭제의 CASCADE를 마이그레이션된 DB에
    # 부딪쳐 본다 — test_models_match_migrations는 CHECK 차이를 못 잡는다
    db_path = tmp_path / "seeds.db"
    run_migrations(_async_url(db_path))
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "en"})
            conn.execute(_INSERT_DOCUMENT, {**_GOOD_DOCUMENT, "side": "tobe"})
            conn.execute(_INSERT_PARAGRAPH, {"order": 0, "label": "1.1", "kind": "step"})
            conn.execute(_INSERT_MAPPING, {**_GOOD_MAPPING, "origin": "seed"})
            conn.execute(_INSERT_AI_JOB, {"kind": "rank_eval", "status": "queued"})
            conn.execute(_INSERT_EVAL_RUN, {"kind": "text"})
            conn.execute(_INSERT_EVAL_RUN, {"kind": "ai"})
            conn.execute(_INSERT_SEED_IMPORT)
            assert conn.execute(text("SELECT seed_line_label FROM mappings")).scalar() == ""
            assert conn.execute(text("SELECT finished_at FROM eval_runs WHERE kind = 'ai'")).scalar() is None

        for statement, bad in (
            (_INSERT_EVAL_RUN, {"kind": "both"}),
            (_INSERT_AI_JOB, {"kind": "classify", "status": "queued"}),
        ):
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(statement, bad)
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM bundles WHERE id = 1"))
            for table in ("eval_runs", "seed_imports", "mappings", "ai_jobs"):
                assert conn.execute(text(f"SELECT count(*) FROM {table}")).scalar() == 0, table  # noqa: S608 -- 표 이름은 위 튜플의 상수
    finally:
        engine.dispose()


_INSERT_SEED_CLEAR = text(
    "INSERT INTO seed_clears (bundle_id, source_kind, source_id, cleared_by, cleared_at)"
    " VALUES (1, :kind, :source_id, 'test', '2026-12-04 09:00:00')"
)


def test_seed_clear_constraints_hold_in_migrated_db(tmp_path: pathlib.Path) -> None:
    # B2: 사람이 지운 대상 표시 — 대상 종류 CHECK, (묶음, 종류, id) 하나뿐, 묶음 삭제의 CASCADE를 마이그레이션된 DB에 부딪쳐 본다
    db_path = tmp_path / "seed_clears.db"
    run_migrations(_async_url(db_path))
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "en"})
            for kind in ("document", "group", "line"):
                conn.execute(_INSERT_SEED_CLEAR, {"kind": kind, "source_id": 7})

        for bad in ({"kind": "node", "source_id": 8}, {"kind": "group", "source_id": 7}):
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(_INSERT_SEED_CLEAR, bad)
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM bundles WHERE id = 1"))
            assert conn.execute(text("SELECT count(*) FROM seed_clears")).scalar() == 0
    finally:
        engine.dispose()


_INSERT_PARAGRAPH = text(
    "INSERT INTO doc_paragraphs (document_id, order_index, level, label, label_kind) VALUES (1, :order, 1, :label, :kind)"
)
_INSERT_DOC_LINE = text(
    "INSERT INTO doc_lines (document_id, paragraph_id, order_index, part, kind, lang, text, number_hidden_len, number_source,"
    " block_seq, xml_path, icon_tokens, spans, noise_kind) VALUES (1, :paragraph, :order, :part, :kind, :lang, 'x', 0, :source, 0,"
    " '', '[]', '[]', :noise)"
)
_GOOD_DOC_LINE = {"paragraph": 1, "order": 0, "part": "body", "kind": "cell", "lang": "neutral", "source": None, "noise": None}
_INSERT_LINE_TABLE = text(
    "INSERT INTO line_tables (document_id, table_index, depth, n_rows, n_cols, read_as, read_as_auto)"
    " VALUES (1, :index, 1, 1, 1, :read_as, 'rows')"
)
_INSERT_STRUCTURE_EDIT = text(
    "INSERT INTO structure_edits (document_id, actor, created_at, op, payload) VALUES (1, 'test', '2026-12-10 09:00:00', :op, '{}')"
)


def test_paragraph_store_constraints_hold_in_migrated_db(tmp_path: pathlib.Path) -> None:
    # 0016: 줄 종류 · 언어 · 번호 출처 · 숨김 까닭 · 부분, label 꼴, 표 읽기, 조작 종류의 CHECK, 불리언 기본값, 줄이 남은 문단은 지우지
    # 못하고(NO ACTION), 문서를 지우면 줄 · 문단 · 표 · 조작이 함께 지워지며, 지운 조작 id를 다시 쓰지 않는지(AUTOINCREMENT) 부딪쳐 본다
    db_path = tmp_path / "paragraphs.db"
    run_migrations(_async_url(db_path))
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            conn.execute(_INSERT_DOCUMENT, _GOOD_DOCUMENT)
            conn.execute(_INSERT_PARAGRAPH, {"order": 0, "label": "", "kind": "none"})
            conn.execute(_INSERT_PARAGRAPH, {"order": 1, "label": "6.1.2", "kind": "clause"})
            conn.execute(_INSERT_DOC_LINE, _GOOD_DOC_LINE)
            conn.execute(_INSERT_DOC_LINE, {**_GOOD_DOC_LINE, "paragraph": 2, "order": 1, "kind": "heading", "lang": "ko", "source": "auto"})
            conn.execute(_INSERT_LINE_TABLE, {"index": 0, "read_as": "paragraphs"})
            conn.execute(_INSERT_STRUCTURE_EDIT, {"op": "attach_up"})
            conn.execute(_INSERT_STRUCTURE_EDIT, {"op": "hide"})
            conn.execute(text("DELETE FROM structure_edits WHERE op = 'hide'"))
            conn.execute(_INSERT_STRUCTURE_EDIT, {"op": "show"})
            assert [row[0] for row in conn.execute(text("SELECT id FROM structure_edits ORDER BY id"))] == [1, 3]
            flags = conn.execute(text("SELECT hidden, is_ref, before_body, in_restarted_list, style FROM doc_lines WHERE id = 1")).one()
            assert tuple(flags) == (0, 0, 0, 0, "")

        bad = (
            (_INSERT_DOC_LINE, {**_GOOD_DOC_LINE, "kind": "cell_sentence"}),
            (_INSERT_DOC_LINE, {**_GOOD_DOC_LINE, "lang": "ref"}),
            (_INSERT_DOC_LINE, {**_GOOD_DOC_LINE, "source": "manual"}),
            (_INSERT_DOC_LINE, {**_GOOD_DOC_LINE, "noise": "cover"}),
            (_INSERT_DOC_LINE, {**_GOOD_DOC_LINE, "part": "page"}),
            (_INSERT_DOC_LINE, {**_GOOD_DOC_LINE, "paragraph": 99}),
            (_INSERT_PARAGRAPH, {"order": 2, "label": "A", "kind": "row"}),
            (_INSERT_LINE_TABLE, {"index": 1, "read_as": "cells"}),
            (_INSERT_LINE_TABLE, {"index": 0, "read_as": "rows"}),  # 문서 안 표 순번은 하나뿐
            (_INSERT_STRUCTURE_EDIT, {"op": "key_start"}),
        )
        for statement, values in bad:
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(statement, values)
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(text("DELETE FROM doc_paragraphs WHERE id = 2"))  # 줄이 남은 문단

        with engine.begin() as conn:
            conn.execute(text("DELETE FROM documents WHERE id = 1"))
            left = [
                conn.execute(text(f"SELECT count(*) FROM {table}")).scalar()  # noqa: S608 -- 표 이름은 이 튜플의 상수
                for table in ("doc_lines", "doc_paragraphs", "line_tables", "structure_edits")
            ]
        assert left == [0, 0, 0, 0]
        assert {ck["name"] for ck in inspect(engine).get_check_constraints("doc_lines")} == {
            "ck_doc_lines_kind", "ck_doc_lines_lang", "ck_doc_lines_number_source", "ck_doc_lines_noise_kind", "ck_doc_lines_part",
        }
    finally:
        engine.dispose()


def test_migration_0016_clears_documents_keeps_bundles(tmp_path: pathlib.Path) -> None:
    # 0016은 기존 행을 지운다(사용자 승인 2026-12-10): 문서와 그 아래 전부 · 씨앗 묶음(구성원 · 기록 · 아이콘 이름까지)을 지우고,
    # 보통 묶음 · 구성원 · 묶음 기록 · 아이콘 묶음 이름 · 사유 목록은 남긴다(설계 §4.3)
    db_path = tmp_path / "clear.db"
    config = Config(str(pathlib.Path(__file__).resolve().parent.parent / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", _async_url(db_path))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "0015")
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0002", "lang": "en"})
            conn.execute(text("UPDATE bundles SET is_seed = 1 WHERE id = 2"))
            for bundle_id in (1, 2):
                conn.execute(_INSERT_MEMBER, {"bundle_id": bundle_id, "login_id": "qa.member", "role": "owner"})
                conn.execute(text(
                    "INSERT INTO bundle_events (bundle_id, kind, actor, at, payload)"
                    " VALUES (:id, 'bundle.create', 'qa.member', '2026-12-03 09:00:00', '{}')"
                ), {"id": bundle_id})
                conn.execute(text(
                    "INSERT INTO bundle_icon_names (bundle_id, md5, name_ko, name_en, named_by, named_at)"
                    " VALUES (:id, 'd41d8cd98f00b204e9800998ecf8427e', '경고', '', 'qa.member', '2026-12-03 09:00:00')"
                ), {"id": bundle_id})
            conn.execute(_INSERT_DOCUMENT, _GOOD_DOCUMENT)
            conn.execute(_INSERT_DOCUMENT, {**_GOOD_DOCUMENT, "side": "tobe", "kind": "WI"})
            conn.execute(text("INSERT INTO document_files (document_id, content) VALUES (1, x'00')"))
            conn.execute(text(
                "INSERT INTO extractions (document_id, extractor_version, aux_status, aux_detail, warnings, created_at)"
                " VALUES (1, '11', 'ok', '', '[]', '2026-12-04 09:00:00')"
            ))
            conn.execute(text(
                "INSERT INTO blocks (extraction_id, seq, part, kind, text, xml_path, page_basis, section_label, grid_span,"
                " row_span, flags) VALUES (1, 0, 'body', 'paragraph', 'x', 'p', 'estimated', '', 1, 1, '[]')"
            ))
            conn.execute(text("INSERT INTO asis_groups (document_id, key, order_index, n_content_lines) VALUES (1, '7.1', 0, 1)"))
            conn.execute(_INSERT_ASIS_LINE, _GOOD_ASIS_LINE)
            conn.execute(_INSERT_NODE, {"doc": 2, "parent": None, "path": "ch1/1.1", "level": "step"})
            conn.execute(_INSERT_LINE, {"node": 1, "lang": "ko", "kind": "sentence"})
            conn.execute(_INSERT_NODE_MAPPING)
            conn.execute(_INSERT_AI_JOB_0015, {"kind": "section_rank", "status": "done"})
            conn.execute(_INSERT_AI_SUGGESTION_0015, {"group_id": 1, "job_id": 1})
            conn.execute(_INSERT_EXAMPLE_0015, {"source": "bundle", "lang": "ko", "target": "node", "tobe_kind": "WI"})  # 0015의 꼴
            conn.execute(text(
                "INSERT INTO justification_phrases (text, lang, use_count, last_used_at, created_by, active)"
                " VALUES ('SYNTHETIC reason', 'ko', 1, '2026-12-04 09:00:00', 'test', 1)"
            ))
    finally:
        engine.dispose()

    command.upgrade(config, "0016")

    engine = _create_fk_engine(db_path)
    try:
        with engine.connect() as conn:
            def count(table: str, where: str = "") -> int:
                return conn.execute(text(f"SELECT count(*) FROM {table} {where}")).scalar()  # noqa: S608 -- 시험이 적은 표 이름 · 조건

            for table in (
                "documents", "document_files", "extractions", "blocks", "asis_groups", "asis_lines", "tobe_nodes", "tobe_lines",
                "mappings", "ai_jobs", "ai_suggestions", "mapping_examples",
            ):
                assert count(table) == 0, table
            assert [row[0] for row in conn.execute(text("SELECT code FROM bundles"))] == ["BND-0001"]
            for table in ("bundle_members", "bundle_events", "bundle_icon_names"):
                assert (count(table, "WHERE bundle_id = 1"), count(table, "WHERE bundle_id = 2")) == (1, 0), table
            assert count("justification_phrases") == 1
    finally:
        engine.dispose()
