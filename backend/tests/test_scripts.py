"""The command-line scripts, run against a throwaway SQLite file."""

import sys

import pytest
from sqlalchemy import func, select

from app.core.config import get_settings
from app.db.base import Base
from app.db.session import build_engine, build_session_factory
from app.models import Dataset, EvaluationTask, Project, User, UserRole
from scripts import create_user, seed_samples
from tests.conftest import PASSWORD


@pytest.fixture
def database(tmp_path, monkeypatch):
    url = f"sqlite:///{(tmp_path / 'scripts.db').as_posix()}"
    monkeypatch.setenv("DATABASE_URL", url)
    get_settings.cache_clear()
    engine = build_engine(url)
    Base.metadata.create_all(engine)
    yield build_session_factory(engine)
    engine.dispose()
    get_settings.cache_clear()


def run(monkeypatch, module, *args: str) -> int:
    monkeypatch.setattr(sys, "argv", [module.__name__, *args])
    return module.main()


def test_create_user_reads_the_password_from_the_environment(database, monkeypatch, capsys):
    monkeypatch.setenv("AIEP_PASSWORD", PASSWORD)
    args = ("--email", "Admin@Example.com", "--name", "Ada", "--role", "admin")
    assert run(monkeypatch, create_user, *args) == 0
    assert "Created admin admin@example.com" in capsys.readouterr().out
    with database() as db:
        user = db.scalar(select(User))
        assert (user.email, user.role) == ("admin@example.com", UserRole.ADMIN)
        assert PASSWORD not in user.hashed_password

    assert run(monkeypatch, create_user, *args) == 1  # duplicate email
    assert "already" in capsys.readouterr().err


def test_create_user_rejects_a_weak_password_without_a_traceback(database, monkeypatch, capsys):
    monkeypatch.setenv("AIEP_PASSWORD", "short")
    assert run(monkeypatch, create_user, "--email", "a@example.com", "--name", "A") == 2
    assert capsys.readouterr().err.startswith("error: password:")
    with database() as db:
        assert db.scalar(select(func.count()).select_from(User)) == 0


def test_create_user_has_no_password_argument(database, monkeypatch):
    with pytest.raises(SystemExit):
        run(
            monkeypatch,
            create_user,
            "--email",
            "a@example.com",
            "--name",
            "A",
            "--password",
            PASSWORD,
        )


def test_seed_samples_needs_an_admin(database, monkeypatch, capsys):
    assert run(monkeypatch, seed_samples) == 1
    assert "No matching active admin" in capsys.readouterr().out


def test_seed_samples_imports_fifty_tasks_and_is_idempotent(database, monkeypatch, capsys):
    monkeypatch.setenv("AIEP_PASSWORD", PASSWORD)
    run(monkeypatch, create_user, "--email", "admin@example.com", "--name", "A", "--role", "admin")
    assert run(monkeypatch, seed_samples) == 0
    assert run(monkeypatch, seed_samples) == 0
    assert capsys.readouterr().out.count("(already imported)") == 5

    with database() as db:
        project = db.scalar(select(Project))
        assert (project.name, project.annotations_per_task) == ("Synthetic samples", 2)
        assert db.scalar(select(func.count()).select_from(Dataset)) == 5
        assert db.scalar(select(func.count()).select_from(EvaluationTask)) == 50
        assert all(d.is_synthetic for d in db.scalars(select(Dataset)))
