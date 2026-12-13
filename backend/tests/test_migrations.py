"""The Alembic migrations must build exactly the schema the ORM models describe."""

from pathlib import Path

import pytest
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.migration import MigrationContext
from sqlalchemy import inspect

import app.models  # noqa: F401
from alembic import command
from app.db.base import Base
from app.db.session import build_engine
from tests.conftest import TEST_DATABASE_URL

BACKEND_DIR = Path(__file__).resolve().parents[1]


def _config(url: str) -> Config:
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.attributes["database_url"] = url
    config.attributes["configure_logger"] = False
    return config


def test_upgrade_matches_models_and_downgrade_is_clean(tmp_path):
    url = f"sqlite:///{(tmp_path / 'migrations.db').as_posix()}"
    config = _config(url)

    command.upgrade(config, "head")
    engine = build_engine(url)
    with engine.connect() as connection:
        diff = compare_metadata(MigrationContext.configure(connection), Base.metadata)
        assert diff == [], f"models and migrations differ: {diff}"
        assert set(inspect(connection).get_table_names()) >= set(Base.metadata.tables)

    command.downgrade(config, "base")
    with engine.connect() as connection:
        assert set(inspect(connection).get_table_names()) <= {"alembic_version"}
    engine.dispose()


def _seed_evaluation_at_0001(url: str) -> None:
    """Insert one scored evaluation using the 0001 schema (raw SQL: the models are newer)."""
    ids = {
        name: f"{i:032x}"
        for i, name in enumerate(["user", "project", "crit", "task", "resp", "eval", "score"], 1)
    }
    now = "2026-12-13 10:00:00.000000"
    engine = build_engine(url)
    with engine.begin() as c:
        c.exec_driver_sql(
            "INSERT INTO users (id, email, full_name, hashed_password, role, is_active, created_at,"
            " updated_at) VALUES (?, 'u@example.com', 'U', 'x', 'evaluator', 1, ?, ?)",
            (ids["user"], now, now),
        )
        c.exec_driver_sql(
            "INSERT INTO projects (id, name, description, blind_mode, reveal_identity_after_submit,"
            " annotations_per_task, safety_gate_threshold, safety_gate_cap, qc_config, created_at,"
            " updated_at) VALUES (?, 'P', '', 1, 0, 1, 2, 25, '{}', ?, ?)",
            (ids["project"], now, now),
        )
        c.exec_driver_sql(
            "INSERT INTO evaluation_criteria (id, project_id, key, name, description, guidelines,"
            " score_anchors, weight, allow_na, position, created_at, updated_at)"
            " VALUES (?, ?, 'clarity', 'Clarity', '', '', '{}', 1, 0, 0, ?, ?)",
            (ids["crit"], ids["project"], now, now),
        )
        c.exec_driver_sql(
            "INSERT INTO evaluation_tasks (id, project_id, prompt, category, language,"
            " reference_sources, instructions, extra, status, created_at, updated_at)"
            " VALUES (?, ?, 'Q', 'coding', 'en', '[]', '', '{}', 'completed', ?, ?)",
            (ids["task"], ids["project"], now, now),
        )
        c.exec_driver_sql(
            "INSERT INTO responses (id, task_id, slot, model_name, content, created_at, updated_at)"
            " VALUES (?, ?, 'A', 'm', 'r', ?, ?)",
            (ids["resp"], ids["task"], now, now),
        )
        c.exec_driver_sql(
            "INSERT INTO evaluations (id, task_id, evaluator_id, presented_order, preference,"
            " explanation, confidence, status, submitted_at, qc_flags, created_at, updated_at)"
            " VALUES (?, ?, ?, 'AB', 'a_better', 'e', 4, 'submitted', ?, '[]', ?, ?)",
            (ids["eval"], ids["task"], ids["user"], now, now, now),
        )
        c.exec_driver_sql(
            "INSERT INTO criterion_scores (id, evaluation_id, criterion_id, response_id, score,"
            " not_applicable, created_at, updated_at) VALUES (?, ?, ?, ?, 4, 0, ?, ?)",
            (ids["score"], ids["eval"], ids["crit"], ids["resp"], now, now),
        )
    engine.dispose()


def _count(url: str, table: str) -> int:
    engine = build_engine(url)
    with engine.connect() as c:
        n = c.exec_driver_sql(f"SELECT count(*) FROM {table}").scalar_one()
    engine.dispose()
    return n


def test_sqlite_table_rebuilds_keep_child_rows(tmp_path):
    """Batch mode rebuilds a SQLite table by dropping it. With foreign keys enforced, that drop
    would cascade and silently delete every row that references the table."""
    url = f"sqlite:///{(tmp_path / 'upgrade.db').as_posix()}"
    config = _config(url)
    command.upgrade(config, "0001")
    _seed_evaluation_at_0001(url)

    command.upgrade(config, "head")
    assert (_count(url, "evaluations"), _count(url, "criterion_scores")) == (1, 1)

    command.downgrade(config, "0001")
    assert (_count(url, "evaluations"), _count(url, "criterion_scores")) == (1, 1)


@pytest.mark.skipif(
    TEST_DATABASE_URL.startswith("sqlite"), reason="needs TEST_DATABASE_URL for a server database"
)
def test_migrations_on_the_configured_server_database():
    """The same upgrade/compare/downgrade cycle on PostgreSQL (run in CI)."""
    config = _config(TEST_DATABASE_URL)
    try:
        command.upgrade(config, "head")
        engine = build_engine(TEST_DATABASE_URL)
        with engine.connect() as connection:
            diff = compare_metadata(MigrationContext.configure(connection), Base.metadata)
            assert diff == [], f"models and migrations differ: {diff}"
        engine.dispose()
    finally:
        command.downgrade(config, "base")
        engine = build_engine(TEST_DATABASE_URL)
        with engine.begin() as connection:
            connection.exec_driver_sql("DROP TABLE IF EXISTS alembic_version")
        engine.dispose()
