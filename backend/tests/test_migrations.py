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
    mappings = {"mappings", "justification_phrases"}  # 0005
    axis = {"axis_values"}  # 0006
    templates = {"templates"}  # 0007
    icons = {"icon_kinds", "bundle_icon_names"}  # 0008
    ai_rank = {"ai_jobs", "ai_suggestions", "mapping_examples"}  # 0010
    paragraphs = {"doc_lines", "doc_paragraphs", "line_tables", "structure_edits"}  # 0016
    summaries = {"change_summary_suggestions"}  # 0020
    vectors = {"line_vectors"}  # 0022
    activity = {"activity_events", "activity_daily", "app_settings"}  # 0025
    notices = {"notices", "notice_reads"}  # 0026
    ai_models = {"ai_model_settings", "ai_feature_models"}  # 0027
    ai_health = {"ai_model_events"}  # 0032
    replaced = {"document_previous", "mapping_rechecks"}  # 0034
    resets = {"bundle_reset_states"}  # 0035
    assert tables == (
        baseline | documents | mappings | axis | templates | icons | ai_rank | paragraphs | summaries | vectors | activity | notices
        | ai_models | ai_health | replaced | resets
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


_INSERT_MAPPING = text(
    "INSERT INTO mappings (bundle_id, source_kind, source_id, target_kind, target_paragraph_id, position, justification_extra,"
    " unchanged_override, origin, created_by, created_at, updated_by, updated_at)"
    " VALUES (1, :source_kind, :source_id, :target_kind, :paragraph, 0, '', :override, :origin, 'test',"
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
            conn.execute(_INSERT_MAPPING, {**_GOOD_MAPPING, "source_kind": "document", "target_kind": "deleted", "paragraph": None})
            conn.execute(_INSERT_PHRASE, {"text": "Moved to the WI.", "lang": "en"})
            assert conn.execute(text("SELECT active FROM justification_phrases")).scalar() == 1

        bad_mappings = (
            {"paragraph": None},  # paragraph인데 문단이 없다
            {"source_id": 2, "target_kind": "deleted"},  # deleted인데 문단이 있다
            {"source_id": 2, "target_kind": "na", "paragraph": None},  # N/A 대상은 0017이 없앴다
            {"source_id": 2, "target_kind": "node"},  # 옛 마디 대상
            {"source_id": 2, "source_kind": "group"},  # 옛 묶음 출처
            {"source_id": 2, "origin": "robot"},
            {"source_id": 2, "origin": "seed"},  # 정답표 씨앗은 걷었다(3.5)
            {"source_id": 2, "override": "same"},
            {"source_id": 2, "paragraph": 99},  # 없는 문단
            {},  # 같은 대상 → 같은 문단이 두 번
            {"source_kind": "line", "target_kind": "deleted", "paragraph": None},  # 그 줄에는 문단 없는 행(deleted)이 이미 있다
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
            "ck_mappings_source_kind", "ck_mappings_target_kind", "ck_mappings_target_paragraph", "ck_mappings_target_line",
            "ck_mappings_origin", "ck_mappings_unchanged_override", "ck_mappings_change_summary_source",
            "ck_mappings_change_summary_style", "ck_mappings_change_summary_lang",
        }
        assert {ck["name"] for ck in inspector.get_check_constraints("justification_phrases")} == {
            "ck_justification_phrases_lang", "ck_justification_phrases_field",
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
    "INSERT INTO icon_kinds (md5, name, origin, status, content_type, created_by, created_at)"
    " VALUES (:md5, 'Safety', :origin, :status, 'image/png', 'test', '2026-12-04 09:00:00')"
)
_INSERT_BUNDLE_ICON_NAME = text(
    "INSERT INTO bundle_icon_names (bundle_id, md5, name, named_by, named_at)"
    " VALUES (:bundle_id, :md5, '안전', 'test', '2026-12-04 09:00:00')"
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


_INSERT_AI_JOB = text(
    "INSERT INTO ai_jobs (bundle_id, kind, status, paragraph_ids, payload, attempts, error, requested_by, request_id, priority,"
    " created_at) VALUES (1, :kind, :status, '[1]', '{}', 0, '', 'test', 'r1', 1, '2026-12-04 09:00:00')"
)
_INSERT_AI_SUGGESTION = text(
    "INSERT INTO ai_suggestions (bundle_id, paragraph_id, job_id, ranking, input_hash, created_at)"
    " VALUES (1, :paragraph_id, :job_id, '[]', 'h', '2026-12-04 09:00:00')"
)
_INSERT_LINE_SUGGESTION = text(  # 고른 줄 묶음의 제안(0029) — 같은 문단에 줄 열쇠마다 한 행
    "INSERT INTO ai_suggestions (bundle_id, paragraph_id, line_key, job_id, ranking, input_hash, created_at)"
    " VALUES (1, :paragraph_id, :line_key, NULL, '[]', 'h', '2026-12-14 09:00:00')"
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
            conn.execute(_INSERT_LINE_SUGGESTION, {"paragraph_id": 1, "line_key": "k1"})
            assert conn.execute(text("SELECT line_key FROM ai_suggestions WHERE job_id = 1")).scalar() == ""  # 빈 값 = 문단 전체
            conn.execute(_INSERT_EXAMPLE, {"source": "bundle", "lang": "en", "target": "paragraph", "tobe_kind": "WI"})
            conn.execute(_INSERT_EXAMPLE, {"source": "bundle", "lang": "ko", "target": "deleted", "tobe_kind": None})
            assert conn.execute(text("SELECT background FROM ai_jobs")).scalar() in (0, False)
            assert conn.execute(text("SELECT deleted_likely FROM ai_suggestions")).scalar() in (0, False)

        for statement, bad in (
            (_INSERT_AI_JOB, {"kind": "classify", "status": "queued"}),
            (_INSERT_AI_JOB, {"kind": "rank_eval", "status": "queued"}),  # 추천 점검 작업은 걷었다(3.5)
            (_INSERT_AI_JOB, {"kind": "section_rank", "status": "paused"}),
            (_INSERT_AI_SUGGESTION, {"paragraph_id": 1, "job_id": None}),  # 문단 전체는 문단 하나에 한 행
            (_INSERT_LINE_SUGGESTION, {"paragraph_id": 1, "line_key": "k1"}),  # 줄 묶음도 열쇠마다 한 행
            (_INSERT_AI_SUGGESTION, {"paragraph_id": 99, "job_id": None}),  # 없는 문단
            (_INSERT_EXAMPLE, {"source": "robot", "lang": "en", "target": "paragraph", "tobe_kind": "WI"}),
            (_INSERT_EXAMPLE, {"source": "seed", "lang": "en", "target": "paragraph", "tobe_kind": "WI"}),  # 씨앗 예시는 걷었다(3.5)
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


# 0015 꼴 — 0016이 버리는 옛 표에 행을 넣어 두고 업그레이드가 지우는지 본다
_INSERT_ASIS_LINE_0015 = text(
    "INSERT INTO asis_lines (document_id, order_index, part, kind, lang, text, number_hidden_len, group_id, block_seq, xml_path,"
    " icon_tokens, spans) VALUES (1, 0, 'body', 'cell', 'neutral', 'x', 0, 1, 0, '', '[]', '[]')"
)
_INSERT_NODE_0015 = text(
    "INSERT INTO tobe_nodes (document_id, parent_id, path, level, label, number_parts, title_ko, title_en, order_index,"
    " is_section) VALUES (2, NULL, 'ch1/1.1', 'step', 'x', '[]', '', '', 0, 1)"
)
_INSERT_LINE_0015 = text(
    "INSERT INTO tobe_lines (node_id, lang, kind, text, order_index, block_seq, icon_tokens)"
    " VALUES (1, 'ko', 'sentence', 'x', 0, 0, '[]')"
)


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
            conn.execute(_INSERT_ASIS_LINE_0015)
            conn.execute(_INSERT_NODE_0015)
            conn.execute(_INSERT_LINE_0015)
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
                "documents", "document_files", "extractions", "blocks", "mappings", "ai_jobs", "ai_suggestions", "mapping_examples",
            ):
                assert count(table) == 0, table
            # 옛 문서 아래 표는 비우는 데서 그치지 않고 버린다(3.5)
            assert not {"asis_groups", "asis_lines", "asis_tables", "asis_edits", "tobe_nodes", "tobe_lines", "tobe_edits",
                        "seed_imports", "seed_clears", "eval_runs"} & set(inspect(engine).get_table_names())
            assert "is_seed" not in {column["name"] for column in inspect(engine).get_columns("bundles")}
            assert [row[0] for row in conn.execute(text("SELECT code FROM bundles"))] == ["BND-0001"]
            for table in ("bundle_members", "bundle_events", "bundle_icon_names"):
                assert (count(table, "WHERE bundle_id = 1"), count(table, "WHERE bundle_id = 2")) == (1, 0), table
            assert count("justification_phrases") == 1
    finally:
        engine.dispose()


def test_migration_0017_drops_na_rows_and_keeps_the_rest(tmp_path: pathlib.Path) -> None:
    # 0017은 기존 행을 지운다(사용자 승인 2026-12-10): N/A 매핑 · 그 예시만 지우고 문단 · Deleted 행은 남긴다. 표를 다시 지어도
    # 문단 없는 행의 부분 유일 색인과 지운 id를 다시 쓰지 않는 sqlite_sequence가 남는다(되돌리기가 행을 제 id로 되살린다)
    db_path = tmp_path / "drop_na.db"
    config = Config(str(pathlib.Path(__file__).resolve().parent.parent / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", _async_url(db_path))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "0016")
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            conn.execute(_INSERT_DOCUMENT, {**_GOOD_DOCUMENT, "side": "tobe", "kind": "WI"})
            conn.execute(_INSERT_PARAGRAPH, {"order": 0, "label": "Chapter 1", "kind": "chapter"})
            conn.execute(_INSERT_MAPPING, _GOOD_MAPPING)
            conn.execute(_INSERT_MAPPING, {**_GOOD_MAPPING, "source_id": 2, "target_kind": "deleted", "paragraph": None})
            conn.execute(_INSERT_MAPPING, {**_GOOD_MAPPING, "source_id": 3, "target_kind": "na", "paragraph": None})
            conn.execute(_INSERT_EXAMPLE, {"source": "bundle", "lang": "ko", "target": "deleted", "tobe_kind": None})
            conn.execute(_INSERT_EXAMPLE, {"source": "bundle", "lang": "ko", "target": "na", "tobe_kind": None})
    finally:
        engine.dispose()

    command.upgrade(config, "0017")

    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            assert [tuple(row) for row in conn.execute(text("SELECT source_id, target_kind FROM mappings ORDER BY id"))] == [
                (1, "paragraph"), (2, "deleted"),
            ]
            assert [row[0] for row in conn.execute(text("SELECT target_kind FROM mapping_examples"))] == ["deleted"]
            assert conn.execute(text("SELECT seq FROM sqlite_sequence WHERE name = 'mappings'")).scalar() == 3
        for statement, bad in (
            (_INSERT_MAPPING, {**_GOOD_MAPPING, "source_id": 4, "target_kind": "na", "paragraph": None}),
            (_INSERT_MAPPING, {**_GOOD_MAPPING, "source_id": 2, "target_kind": "deleted", "paragraph": None}),  # 부분 유일 색인
            (_INSERT_EXAMPLE, {"source": "bundle", "lang": "ko", "target": "na", "tobe_kind": None}),
        ):
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(statement, bad)
    finally:
        engine.dispose()

    command.downgrade(config, "0016")  # 넓히기만 — 지운 행은 돌아오지 않는다


def test_migration_0018_adds_paragraph_names_and_object_kinds(tmp_path: pathlib.Path) -> None:
    # 0018은 더하기만(표 · 그림 오브젝트 설계 §5.1): 문단 이름 칸(빈 글 기본), label 꼴 table · figure, 조작 make_object · release_object ·
    # rename. 표를 다시 지어도 기존 문단 · 그 문단을 가리키는 매핑(CASCADE)이 그대로이고 지운 id를 다시 쓰지 않는다
    db_path = tmp_path / "objects.db"
    config = Config(str(pathlib.Path(__file__).resolve().parent.parent / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", _async_url(db_path))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "0017")
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            conn.execute(_INSERT_DOCUMENT, {**_GOOD_DOCUMENT, "side": "tobe", "kind": "WI"})
            conn.execute(_INSERT_PARAGRAPH, {"order": 0, "label": "Chapter 1", "kind": "chapter"})
            conn.execute(_INSERT_PARAGRAPH, {"order": 1, "label": "1.1", "kind": "step"})
            conn.execute(text("DELETE FROM doc_paragraphs WHERE id = 2"))
            conn.execute(_INSERT_MAPPING, _GOOD_MAPPING)
            conn.execute(_INSERT_STRUCTURE_EDIT, {"op": "hide"})
    finally:
        engine.dispose()

    command.upgrade(config, "0018")

    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            assert [tuple(row) for row in conn.execute(text("SELECT id, label, name FROM doc_paragraphs"))] == [(1, "Chapter 1", "")]
            assert conn.execute(text("SELECT count(*) FROM mappings")).scalar() == 1
            assert conn.execute(text("SELECT seq FROM sqlite_sequence WHERE name = 'doc_paragraphs'")).scalar() == 2
            conn.execute(
                text("INSERT INTO doc_paragraphs (document_id, order_index, level, label, label_kind, name) VALUES (1, 1, 2, '', 'table', 'Table 1')")
            )
            conn.execute(_INSERT_PARAGRAPH, {"order": 2, "label": "", "kind": "figure"})
            for op in ("make_object", "release_object", "rename"):
                conn.execute(_INSERT_STRUCTURE_EDIT, {"op": op})
            assert [row[0] for row in conn.execute(text("SELECT id FROM doc_paragraphs ORDER BY id"))] == [1, 3, 4]
        for statement, bad in (
            (_INSERT_PARAGRAPH, {"order": 3, "label": "", "kind": "bogus"}),
            (_INSERT_STRUCTURE_EDIT, {"op": "bogus"}),
        ):
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(statement, bad)
    finally:
        engine.dispose()

    command.downgrade(config, "0017")  # 오브젝트 문단은 none으로, 새 조작 기록은 지운다
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            assert [row[0] for row in conn.execute(text("SELECT label_kind FROM doc_paragraphs ORDER BY id"))] == ["chapter", "none", "none"]
            assert [row[0] for row in conn.execute(text("SELECT op FROM structure_edits ORDER BY id"))] == ["hide"]
    finally:
        engine.dispose()


_INSERT_LINE_MAPPING = text(
    "INSERT INTO mappings (bundle_id, source_kind, source_id, target_kind, target_paragraph_id, target_line_id, position,"
    " justification_extra, unchanged_override, origin, created_by, created_at, updated_by, updated_at)"
    " VALUES (1, :source_kind, :source_id, :target_kind, :paragraph, :line, 0, '', NULL, 'human', 'test',"
    " '2026-12-04 09:00:00', 'test', '2026-12-04 09:00:00')"
)


def test_migration_0019_adds_line_targets_and_keeps_rows(tmp_path: pathlib.Path) -> None:
    # 0019는 더하기만(줄 단위 매핑 설계 §5.1): mappings.target_line_id(줄 FK, CASCADE), target_kind line. 문단 없는 행의 부분 유일 색인은
    # Deleted 행만 보고(줄 행 여럿을 막지 않게), 줄 행은 같은 줄을 두 번 갖지 못한다. 표를 다시 지어도 행 · 지운 id가 그대로다
    db_path = tmp_path / "line_targets.db"
    config = Config(str(pathlib.Path(__file__).resolve().parent.parent / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", _async_url(db_path))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "0018")
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            conn.execute(_INSERT_DOCUMENT, {**_GOOD_DOCUMENT, "side": "tobe", "kind": "WI"})
            conn.execute(_INSERT_PARAGRAPH, {"order": 0, "label": "Chapter 1", "kind": "chapter"})
            conn.execute(_INSERT_PARAGRAPH, {"order": 1, "label": "1.1", "kind": "step"})
            for order in range(3):
                conn.execute(_INSERT_DOC_LINE, {**_GOOD_DOC_LINE, "paragraph": 2, "order": order})
            conn.execute(_INSERT_MAPPING, _GOOD_MAPPING)
            conn.execute(_INSERT_MAPPING, {**_GOOD_MAPPING, "paragraph": 2})
            conn.execute(_INSERT_MAPPING, {**_GOOD_MAPPING, "source_id": 2, "target_kind": "deleted", "paragraph": None})
            conn.execute(_INSERT_MAPPING, {**_GOOD_MAPPING, "source_id": 9, "target_kind": "deleted", "paragraph": None})
            conn.execute(text("DELETE FROM mappings WHERE source_id = 9"))
            before = [tuple(row) for row in conn.execute(text("SELECT * FROM mappings ORDER BY id"))]
    finally:
        engine.dispose()

    command.upgrade(config, "0019")

    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            after = [tuple(row) for row in conn.execute(text(
                "SELECT id, bundle_id, source_kind, source_id, target_kind, target_paragraph_id, position, justification_extra,"
                " unchanged_override, origin, created_by, created_at, updated_by, updated_at FROM mappings ORDER BY id"
            ))]
            assert len(after) == 3
            assert [row[0] for row in after] == [row[0] for row in before]
            assert conn.execute(text("SELECT count(*) FROM mappings WHERE target_line_id IS NOT NULL")).scalar() == 0
            assert conn.execute(text("SELECT seq FROM sqlite_sequence WHERE name = 'mappings'")).scalar() == 4
            line = {"source_kind": "paragraph", "source_id": 1, "target_kind": "line", "paragraph": None}
            conn.execute(_INSERT_LINE_MAPPING, {**line, "line": 1})
            conn.execute(_INSERT_LINE_MAPPING, {**line, "line": 2})  # 같은 출처의 줄 대상 여럿
            conn.execute(_INSERT_LINE_MAPPING, {**line, "source_id": 3, "line": 1})
        for bad in (
            {**line, "line": 1},  # 같은 출처 · 같은 줄 두 번
            {**line, "source_id": 4, "line": None},  # line인데 줄이 없다
            {**line, "source_id": 4, "paragraph": 2, "line": 3},  # line인데 문단도 있다
            {**line, "source_id": 4, "target_kind": "paragraph", "paragraph": 2, "line": 3},  # paragraph인데 줄이 있다
            {**line, "source_id": 4, "target_kind": "deleted", "line": 3},  # deleted인데 줄이 있다
            {**line, "source_id": 2, "target_kind": "deleted", "line": None},  # Deleted는 여전히 대상마다 하나
            {**line, "source_id": 4, "line": 99},  # 없는 줄
        ):
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(_INSERT_LINE_MAPPING, bad)
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM doc_lines WHERE id = 1"))  # 줄을 지우면 그 줄로 간 행만
            assert conn.execute(text("SELECT count(*) FROM mappings WHERE target_kind = 'line'")).scalar() == 1
        with pytest.raises(IntegrityError), engine.begin() as conn:  # AI 예시는 줄 대상을 그 줄의 문단으로 적는다
            conn.execute(_INSERT_EXAMPLE, {"source": "bundle", "lang": "ko", "target": "line", "tobe_kind": None})
    finally:
        engine.dispose()

    with pytest.raises(RuntimeError):  # 줄 행이 있으면 내리지 않는다(지우지 않는다)
        command.downgrade(config, "0018")
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM mappings WHERE target_kind = 'line'"))
    finally:
        engine.dispose()
    command.downgrade(config, "0018")


_INSERT_PICK = text(
    "INSERT INTO justification_phrases (field, text, lang, use_count, last_used_at, created_by)"
    " VALUES (:field, 'Moved to the WI.', 'en', 1, '2026-12-04 09:00:00', 'test')"
)
_INSERT_SUMMARY_SUGGESTION = text(
    "INSERT INTO change_summary_suggestions (bundle_id, input_hash, job_id, texts, kinds, justification_pick, number_flags, examples,"
    " created_at) VALUES (:bundle, 'h', 1, '{}', '[]', '{}', '{}', '[]', '2026-12-11 10:00:00')"
)


def test_migration_0020_adds_change_summaries_and_keeps_phrases_listed(tmp_path: pathlib.Path) -> None:
    # 0020은 더하기만(두 칸 설계 §4): 매핑 행의 Change summary 칸은 빈 값, 있던 사유 문구는 Pick list에 그대로 남는다(listed 기본 참), 같은
    # 글도 칸이 다르면 받는다, ai_jobs.kind CHECK가 change_summary를 받는다. 표를 다시 지어도 부분 유일 색인 · 지운 id가 그대로다
    db_path = tmp_path / "summaries.db"
    config = Config(str(pathlib.Path(__file__).resolve().parent.parent / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", _async_url(db_path))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "0019")
    deleted = {**_GOOD_MAPPING, "target_kind": "deleted", "paragraph": None}
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            conn.execute(_INSERT_MAPPING, deleted)
            conn.execute(_INSERT_MAPPING, {**deleted, "source_id": 9})
            conn.execute(text("DELETE FROM mappings WHERE source_id = 9"))
            conn.execute(_INSERT_PHRASE, {"text": "Moved to the WI.", "lang": "en"})
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(_INSERT_AI_JOB, {"kind": "change_summary", "status": "queued"})
    finally:
        engine.dispose()

    command.upgrade(config, "0020")

    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            assert conn.execute(text("SELECT change_summary, change_summary_source, change_summary_segments FROM mappings")).all() == [("", "", None)]
            assert conn.execute(text("SELECT seq FROM sqlite_sequence WHERE name = 'mappings'")).scalar() == 2
            assert conn.execute(text("SELECT field, listed, active FROM justification_phrases")).all() == [("justification", 1, 1)]
            conn.execute(_INSERT_PICK, {"field": "change_summary"})
            conn.execute(_INSERT_AI_JOB, {"kind": "change_summary", "status": "queued"})
            conn.execute(_INSERT_SUMMARY_SUGGESTION, {"bundle": 1})
            conn.execute(text("UPDATE mappings SET change_summary = 'x', change_summary_source = 'compare'"))
        for statement, bad in (
            (_INSERT_PICK, {"field": "justification"}),  # 같은 칸의 같은 글
            (_INSERT_PICK, {"field": "note"}),
            (_INSERT_SUMMARY_SUGGESTION, {"bundle": 1}),  # 같은 물음은 한 행
            (_INSERT_MAPPING, deleted),  # Deleted는 여전히 대상마다 하나
            (text("UPDATE mappings SET change_summary_source = 'seed'"), {}),
            (text("UPDATE mappings SET change_summary_style = 'long'"), {}),
            (text("UPDATE mappings SET change_summary_lang = 'fr'"), {}),
        ):
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(statement, bad)
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM ai_jobs"))
            assert conn.execute(text("SELECT job_id FROM change_summary_suggestions")).all() == [(None,)]  # 작업을 지워도 제안은 남는다
    finally:
        engine.dispose()

    with pytest.raises(RuntimeError):  # 넣은 글이 있으면 내리지 않는다(지우지 않는다)
        command.downgrade(config, "0019")


def test_migration_0021_adds_the_justification_source_without_touching_rows(tmp_path: pathlib.Path) -> None:
    # 0021은 열 하나 더하기(서버 기본값 거짓) — 있던 행의 사유도, 부분 유일 색인도 그대로다
    db_path = tmp_path / "derived.db"
    config = Config(str(pathlib.Path(__file__).resolve().parent.parent / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", _async_url(db_path))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "0020")
    deleted = {**_GOOD_MAPPING, "target_kind": "deleted", "paragraph": None}
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            conn.execute(_INSERT_MAPPING, deleted)
            conn.execute(text("UPDATE mappings SET justification_extra = 'Kept.'"))
    finally:
        engine.dispose()

    command.upgrade(config, "0021")

    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            assert conn.execute(text("SELECT justification_extra, justification_derived FROM mappings")).all() == [("Kept.", 0)]
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(_INSERT_MAPPING, deleted)
    finally:
        engine.dispose()
    command.downgrade(config, "0020")


def test_0023_keeps_rows_and_allows_marks(tmp_path: pathlib.Path) -> None:
    # 0023은 CHECK만 넓힌다(새로 더함 설계 §4) — 문단 · 줄 · Deleted 행이 그대로이고, 표시 행이 있으면 내리지 않는다(지우지 않는다)
    db_path = tmp_path / "marks.db"
    config = Config(str(pathlib.Path(__file__).resolve().parent.parent / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", _async_url(db_path))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "0022")
    line = {"source_kind": "paragraph", "source_id": 1, "target_kind": "line", "paragraph": None, "line": 1}
    deleted = {**_GOOD_MAPPING, "source_id": 2, "target_kind": "deleted", "paragraph": None}
    read_rows = text("SELECT * FROM mappings ORDER BY id")
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            conn.execute(_INSERT_DOCUMENT, {**_GOOD_DOCUMENT, "side": "tobe", "kind": "WI"})
            conn.execute(_INSERT_PARAGRAPH, {"order": 0, "label": "1.1", "kind": "step"})
            conn.execute(_INSERT_DOC_LINE, _GOOD_DOC_LINE)
            conn.execute(_INSERT_MAPPING, _GOOD_MAPPING)
            conn.execute(_INSERT_LINE_MAPPING, line)
            conn.execute(_INSERT_MAPPING, deleted)
            conn.execute(_INSERT_MAPPING, {**deleted, "source_id": 9})
            conn.execute(text("DELETE FROM mappings WHERE source_id = 9"))
            conn.execute(text("UPDATE mappings SET justification_extra = 'Kept.', change_summary = 'x', change_summary_source = 'compare'"))
            before = [tuple(row) for row in conn.execute(read_rows)]
    finally:
        engine.dispose()

    command.upgrade(config, "0023")

    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            assert len(before) == 3
            assert [tuple(row) for row in conn.execute(read_rows)] == before
            assert conn.execute(text("SELECT seq FROM sqlite_sequence WHERE name = 'mappings'")).scalar() == 4
            conn.execute(_INSERT_MAPPING, {**_GOOD_MAPPING, "source_kind": "added"})
            conn.execute(_INSERT_LINE_MAPPING, {**line, "source_kind": "no_row"})
        for statement, bad in (
            (_INSERT_MAPPING, {**_GOOD_MAPPING, "source_kind": "x"}),
            (_INSERT_MAPPING, {**_GOOD_MAPPING, "source_kind": "added"}),  # 같은 문단의 같은 표시 두 번
            (_INSERT_LINE_MAPPING, {**line, "source_kind": "no_row"}),
            (_INSERT_MAPPING, deleted),  # Deleted는 여전히 대상마다 하나
        ):
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(statement, bad)
    finally:
        engine.dispose()

    with pytest.raises(RuntimeError):
        command.downgrade(config, "0022")
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM mappings WHERE source_kind IN ('added', 'no_row')"))
    finally:
        engine.dispose()
    command.downgrade(config, "0022")
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            assert [tuple(row) for row in conn.execute(read_rows)] == before
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(_INSERT_MAPPING, {**_GOOD_MAPPING, "source_kind": "added"})
    finally:
        engine.dispose()


def test_0024_merges_icon_names_into_one(tmp_path: pathlib.Path) -> None:
    # 0024는 기존 행을 바꾼다(아이콘 이름 하나, 사용자 결정 2026-12-11): 묶음 이름은 출력 언어 이름, 비면 다른 언어 이름 · 사전은 영어 이름,
    # 비면 한글 이름 — 앞뒤 빈칸을 떼고, 둘 다 비면 빈 이름. 내리면 두 언어 칸에 같은 이름이 들어간다
    db_path = tmp_path / "icon_names.db"
    config = Config(str(pathlib.Path(__file__).resolve().parent.parent / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", _async_url(db_path))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "0023")
    insert_bundle_name = text(
        "INSERT INTO bundle_icon_names (bundle_id, md5, name_ko, name_en, named_by, named_at)"
        " VALUES (:bundle_id, :md5, :ko, :en, 'test', '2026-12-04 09:00:00')"
    )
    insert_kind = text(
        "INSERT INTO icon_kinds (md5, name_ko, name_en, origin, status, content_type, created_by, created_at)"
        " VALUES (:md5, :ko, :en, 'admin', 'active', 'image/png', 'test', '2026-12-04 09:00:00')"
    )
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0002", "lang": "en"})
            for bundle_id, md5, ko, en in (
                (1, "a" * 32, " 안전 ", "Safety"),  # ko 묶음 — 한글 이름
                (1, "b" * 32, "", " Caution "),  # ko 묶음, 한글 이름이 비면 영어 이름
                (1, "c" * 32, "", ""),  # 둘 다 비면 빈 이름
                (2, "a" * 32, "안전", " Safety "),  # en 묶음 — 영어 이름
                (2, "b" * 32, "주의", "  "),  # en 묶음, 영어 이름이 빈칸뿐이면 한글 이름
            ):
                conn.execute(insert_bundle_name, {"bundle_id": bundle_id, "md5": md5, "ko": ko, "en": en})
            for md5, ko, en in (("a" * 32, "안전", " Safety "), ("b" * 32, " 주의 ", ""), ("c" * 32, "", "")):
                conn.execute(insert_kind, {"md5": md5, "ko": ko, "en": en})
    finally:
        engine.dispose()

    command.upgrade(config, "0024")

    read_bundle_names = text("SELECT bundle_id, md5, name FROM bundle_icon_names ORDER BY bundle_id, md5")
    read_kinds = text("SELECT md5, name, origin, status FROM icon_kinds ORDER BY md5")
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            assert [tuple(row) for row in conn.execute(read_bundle_names)] == [
                (1, "a" * 32, "안전"), (1, "b" * 32, "Caution"), (1, "c" * 32, ""), (2, "a" * 32, "Safety"), (2, "b" * 32, "주의"),
            ]
            assert [tuple(row) for row in conn.execute(read_kinds)] == [
                ("a" * 32, "Safety", "admin", "active"), ("b" * 32, "주의", "admin", "active"), ("c" * 32, "", "admin", "active"),
            ]
        columns = {table: {column["name"] for column in inspect(engine).get_columns(table)} for table in ("bundle_icon_names", "icon_kinds")}
        assert all({"name_ko", "name_en"}.isdisjoint(names) and "name" in names for names in columns.values())
        # 다시 지은 표도 CHECK · 묶음 삭제의 CASCADE를 그대로 지킨다
        assert {ck["name"] for ck in inspect(engine).get_check_constraints("icon_kinds")} == {"ck_icon_kinds_origin", "ck_icon_kinds_status"}
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(_INSERT_ICON_KIND, {"md5": "d" * 32, "origin": "robot", "status": "active"})
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM bundles WHERE id = 2"))
            assert conn.execute(text("SELECT count(*) FROM bundle_icon_names")).scalar() == 3
    finally:
        engine.dispose()

    command.downgrade(config, "0023")

    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            assert [tuple(row) for row in conn.execute(text("SELECT md5, name_ko, name_en FROM bundle_icon_names ORDER BY md5"))] == [
                ("a" * 32, "안전", "안전"), ("b" * 32, "Caution", "Caution"), ("c" * 32, "", ""),
            ]
            assert [tuple(row) for row in conn.execute(text("SELECT md5, name_ko, name_en FROM icon_kinds ORDER BY md5"))] == [
                ("a" * 32, "Safety", "Safety"), ("b" * 32, "주의", "주의"), ("c" * 32, "", ""),
            ]
    finally:
        engine.dispose()


def test_0027_adds_ai_model_tables_without_touching_rows(tmp_path: pathlib.Path) -> None:
    # 0027은 더하기만(표 둘 + 칸 셋) — 있던 사용량 · 제안 행은 그대로, 새 칸은 비어 있다
    db_path = tmp_path / "ai_models.db"
    config = Config(str(pathlib.Path(__file__).resolve().parent.parent / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", _async_url(db_path))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "0026")
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "ko"})
            conn.execute(text(
                "INSERT INTO ai_usage_events (occurred_at, login_id, feature, model, ok) VALUES ('2026-12-14 09:00:00', 'a', 'ping', '', 1)"
            ))
            conn.execute(text(
                "INSERT INTO change_summary_suggestions (bundle_id, input_hash, texts, kinds, justification_pick, number_flags, examples, created_at)"
                " VALUES (1, 'h', '{}', '[]', '{}', '{}', '[]', '2026-12-14 09:00:00')"
            ))
    finally:
        engine.dispose()

    command.upgrade(config, "0027")

    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            assert conn.execute(text("SELECT feature, latency_ms FROM ai_usage_events")).all() == [("ping", None)]
            assert conn.execute(text("SELECT input_hash, model FROM change_summary_suggestions")).all() == [("h", "")]
            conn.execute(text(
                "INSERT INTO ai_model_settings (model, is_enabled, updated_by, updated_at) VALUES ('m', 0, 'a', '2026-12-14 09:00:00')"
            ))
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(text(
                "INSERT INTO ai_feature_models (feature, model, updated_by, updated_at) VALUES ('other', 'm', 'a', '2026-12-14 09:00:00')"
            ))
    finally:
        engine.dispose()
    command.downgrade(config, "0026")
    engine = create_engine(_sync_url(db_path))
    try:
        tables = set(inspect(engine).get_table_names())
    finally:
        engine.dispose()
    assert not tables & {"ai_model_settings", "ai_feature_models"}


def test_0028_adds_ai_model_display_names_without_touching_rows(tmp_path: pathlib.Path) -> None:
    # 0028은 더하기만(빈 칸 하나) — 있던 켜짐 행은 그대로, 새 칸은 NULL(화면은 "서버 / 모델")
    db_path = tmp_path / "ai_model_names.db"
    config = Config(str(pathlib.Path(__file__).resolve().parent.parent / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", _async_url(db_path))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "0027")
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(text(
                "INSERT INTO ai_model_settings (model, is_enabled, updated_by, updated_at) VALUES ('m', 0, 'a', '2026-12-14 09:00:00')"
            ))
    finally:
        engine.dispose()

    command.upgrade(config, "0028")

    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            assert conn.execute(text("SELECT model, is_enabled, display_name FROM ai_model_settings")).all() == [("m", 0, None)]
            conn.execute(text("UPDATE ai_model_settings SET display_name = 'Short' WHERE model = 'm'"))
    finally:
        engine.dispose()
    command.downgrade(config, "0027")
    engine = create_engine(_sync_url(db_path))
    try:
        columns = {column["name"] for column in inspect(engine).get_columns("ai_model_settings")}
        with engine.connect() as conn:
            rows = conn.execute(text("SELECT model, is_enabled FROM ai_model_settings")).all()
    finally:
        engine.dispose()
    assert "display_name" not in columns
    assert rows == [("m", 0)]


def test_0032_adds_ai_model_health_without_touching_rows(tmp_path: pathlib.Path) -> None:
    # 0032는 더하기만 — 꺼 둔 모델은 그대로 꺼져 있고 "관리자가 끔"(is_auto_off 거짓)으로 읽힌다. 받아 둔 제안의 switched_from은 빈 값
    db_path = tmp_path / "ai_model_health.db"
    config = Config(str(pathlib.Path(__file__).resolve().parent.parent / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", _async_url(db_path))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "0031")
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "en"})
            conn.execute(_INSERT_DOCUMENT, _GOOD_DOCUMENT)
            conn.execute(text(
                "INSERT INTO doc_paragraphs (document_id, order_index, level, label, label_kind) VALUES (1, 0, 2, '7.1', 'clause')"
            ))
            conn.execute(_INSERT_AI_SUGGESTION, {"paragraph_id": 1, "job_id": None})
            conn.execute(text(
                "INSERT INTO ai_model_settings (model, is_enabled, display_name, updated_by, updated_at)"
                " VALUES ('off', 0, 'Short', 'a', '2026-12-14 09:00:00'), ('on', 1, NULL, 'a', '2026-12-14 09:00:00')"
            ))
    finally:
        engine.dispose()

    command.upgrade(config, "0032")

    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            rows = conn.execute(text(
                "SELECT model, is_enabled, display_name, is_auto_off, state_cause, state_at, state_by FROM ai_model_settings ORDER BY model"
            )).all()
            assert rows == [("off", 0, "Short", 0, None, None, None), ("on", 1, None, 0, None, None, None)]
            assert conn.execute(text("SELECT switched_from FROM ai_suggestions")).scalars().all() == [""]
            assert conn.execute(text("SELECT count(*) FROM ai_model_events")).scalar() == 0
            conn.execute(text(
                "INSERT INTO ai_model_events (at, model, is_enabled, is_auto, login_id, cause)"
                " VALUES ('2026-12-16 09:00:00', 'on', 0, 1, NULL, 'timeout')"
            ))
            conn.execute(text("UPDATE ai_model_settings SET is_enabled = 0, is_auto_off = 1, state_cause = 'timeout' WHERE model = 'on'"))
    finally:
        engine.dispose()

    command.downgrade(config, "0031")

    engine = create_engine(_sync_url(db_path))
    try:
        inspector = inspect(engine)
        tables = set(inspector.get_table_names())
        columns = {column["name"] for column in inspector.get_columns("ai_model_settings")}
        suggestion_columns = {column["name"] for column in inspector.get_columns("ai_suggestions")}
        with engine.connect() as conn:
            kept = conn.execute(text("SELECT model, is_enabled, display_name FROM ai_model_settings ORDER BY model")).all()
    finally:
        engine.dispose()
    assert "ai_model_events" not in tables
    assert not columns & {"is_auto_off", "state_cause", "state_at", "state_by"} and "switched_from" not in suggestion_columns
    assert kept == [("off", 0, "Short"), ("on", 0, None)]  # 자동으로 꺼졌던 모델은 꺼진 채로 남는다(옛 코드에서는 관리자가 끈 것)


def test_0029_and_0030_downgrade_drops_only_what_the_older_code_cannot_hold(tmp_path: pathlib.Path) -> None:
    # 0029 내리기는 줄 묶음 제안만 지우고 문단 하나에 한 행으로, 0030 내리기는 manual_chat 지정만 지우고 CHECK를 좁힌다(v2.5.x 검토 T7)
    db_path = tmp_path / "down_0029.db"
    config = Config(str(pathlib.Path(__file__).resolve().parent.parent / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", _async_url(db_path))
    config.attributes["configure_logger"] = False
    command.upgrade(config, "0030")
    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "en"})
            conn.execute(_INSERT_DOCUMENT, _GOOD_DOCUMENT)
            conn.execute(text(
                "INSERT INTO doc_paragraphs (document_id, order_index, level, label, label_kind) VALUES (1, 0, 2, '7.1', 'clause')"
            ))
            conn.execute(_INSERT_AI_SUGGESTION, {"paragraph_id": 1, "job_id": None})
            conn.execute(_INSERT_LINE_SUGGESTION, {"paragraph_id": 1, "line_key": "k1"})
            conn.execute(text(
                "INSERT INTO ai_model_settings (model, is_enabled, updated_by, updated_at) VALUES ('m', 1, 'a', '2026-12-14 09:00:00')"
            ))
            for feature in ("section_rank", "manual_chat"):
                conn.execute(text(
                    "INSERT INTO ai_feature_models (feature, model, updated_by, updated_at) VALUES (:feature, 'm', 'a', '2026-12-14 09:00:00')"
                ), {"feature": feature})
    finally:
        engine.dispose()

    command.downgrade(config, "0028")

    engine = _create_fk_engine(db_path)
    try:
        with engine.begin() as conn:
            assert conn.execute(text("SELECT paragraph_id FROM ai_suggestions")).scalars().all() == [1]  # 문단 전체 제안은 남는다
            assert conn.execute(text("SELECT feature FROM ai_feature_models")).scalars().all() == ["section_rank"]
        with pytest.raises(IntegrityError), engine.begin() as conn:  # 옛 유일 키 — 문단 하나에 한 행
            conn.execute(_INSERT_AI_SUGGESTION, {"paragraph_id": 1, "job_id": None})
        with pytest.raises(IntegrityError), engine.begin() as conn:  # 옛 CHECK — manual_chat을 받지 않는다
            conn.execute(text(
                "INSERT INTO ai_feature_models (feature, model, updated_by, updated_at) VALUES ('manual_chat', 'm', 'a', '2026-12-14 09:00:00')"
            ))
    finally:
        engine.dispose()


@pytest.mark.parametrize(("before", "after", "tables"), [
    ("0033", "0034", {"document_previous", "mapping_rechecks"}),  # 고친 파일로 바꾸기
    ("0034", "0035", {"bundle_reset_states"}),  # Bundle 초기화의 되돌리기
])
def test_a_revision_that_only_adds_tables(tmp_path: pathlib.Path, before: str, after: str, tables: set[str]) -> None:
    # 표를 더하기만 한다 — 다른 표의 정의와 행은 그대로이고, 내려가면 그 표만 사라진다
    db_path = tmp_path / "added_tables.db"
    config = Config(str(pathlib.Path(__file__).resolve().parent.parent / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", _async_url(db_path))
    config.attributes["configure_logger"] = False
    read_tables = text("SELECT name, tbl_name, sql FROM sqlite_master ORDER BY name")
    seen = []
    for revision in (before, after, before):
        (command.downgrade if len(seen) == 2 else command.upgrade)(config, revision)
        engine = _create_fk_engine(db_path)
        try:
            with engine.begin() as conn:
                if not seen:
                    conn.execute(_INSERT_BUNDLE, {"code": "BND-0001", "lang": "en"})
                    conn.execute(_INSERT_DOCUMENT, _GOOD_DOCUMENT)
                added = tables & set(inspect(conn).get_table_names())
                others = [row for row in conn.execute(read_tables).all() if row.tbl_name not in tables]
                seen.append((others, conn.execute(text("SELECT * FROM documents")).all(), added))
        finally:
            engine.dispose()
    assert [added for *_, added in seen] == [set(), tables, set()]
    assert seen[0][:2] == seen[1][:2] == seen[2][:2]
