import os
from collections.abc import Callable, Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.security import create_access_token
from app.db.base import Base
from app.main import create_app
from app.models import User, UserRole
from app.services.users import create_user

PASSWORD = "CorrectHorse42"
# Tests use in-memory SQLite unless TEST_DATABASE_URL points at a disposable database
# (CI also runs the suite against PostgreSQL). Every table is dropped after each test.
# Unset or empty means in-memory SQLite; CI also runs the suite on PostgreSQL.
TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL") or "sqlite:///:memory:"


@pytest.fixture
def settings() -> Settings:
    return Settings(
        environment="test",
        database_url=TEST_DATABASE_URL,
        jwt_secret="test-secret-that-is-long-enough-for-hs256-0123456789",
    )


@pytest.fixture
def app(settings: Settings):
    application = create_app(settings)
    Base.metadata.create_all(application.state.engine)
    yield application
    Base.metadata.drop_all(application.state.engine)


@pytest.fixture
def client(app) -> Iterator[TestClient]:
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def db(app) -> Iterator[Session]:
    session = app.state.session_factory()
    yield session
    session.close()


@pytest.fixture
def make_user(db: Session) -> Callable[..., User]:
    counter = {"n": 0}

    def _make(
        role: UserRole = UserRole.EVALUATOR, email: str | None = None, full_name: str | None = None
    ) -> User:
        counter["n"] += 1
        return create_user(
            db,
            email=email or f"{role.value}{counter['n']}@example.com",
            full_name=full_name or f"{role.value.title()} {counter['n']}",
            password=PASSWORD,
            role=role,
        )

    return _make


@pytest.fixture
def auth_headers(settings: Settings) -> Callable[[User], dict[str, str]]:
    def _headers(user: User) -> dict[str, str]:
        token = create_access_token(user.id, user.role.value, settings)
        return {"Authorization": f"Bearer {token}"}

    return _headers


@pytest.fixture
def admin(make_user) -> User:
    return make_user(UserRole.ADMIN)


@pytest.fixture
def reviewer(make_user) -> User:
    return make_user(UserRole.REVIEWER)


@pytest.fixture
def evaluator(make_user) -> User:
    return make_user(UserRole.EVALUATOR)


@pytest.fixture
def project(client, admin, auth_headers) -> dict:
    response = client.post(
        "/api/v1/projects", json={"name": "Test project"}, headers=auth_headers(admin)
    )
    assert response.status_code == 201, response.text
    return response.json()


def task_payload(project_id: str, **overrides) -> dict:
    payload = {
        "project_id": project_id,
        "external_id": "task-001",
        "prompt": "Write a Python function that reverses a string.",
        "category": "python_coding",
        "language": "en",
        "instructions": "Prefer correct, idiomatic code.",
        "responses": [
            {"slot": "A", "model_name": "model-alpha", "content": "def rev(s): return s[::-1]"},
            {"slot": "B", "model_name": "model-beta", "content": "def rev(s): return s"},
        ],
    }
    payload.update(overrides)
    return payload


CRITERIA_KEYS = [
    "factual_accuracy",
    "instruction_following",
    "relevance",
    "completeness",
    "logical_consistency",
    "clarity",
    "safety",
]


def rubric_scores(left: int | None = 5, right: int | None = 3, **overrides) -> list[dict]:
    """Full rubric for both sides. Override one cell with e.g. safety_left=1, or None for N/A."""
    items = []
    for key in CRITERIA_KEYS:
        for side, default in (("left", left), ("right", right)):
            score = overrides.get(f"{key}_{side}", default)
            items.append(
                {
                    "criterion_key": key,
                    "side": side,
                    "score": score,
                    "not_applicable": score is None,
                }
            )
    return items


def submission(assignment_id: str, **overrides) -> dict:
    body = {
        "assignment_id": assignment_id,
        "preference": "left_better",
        "explanation": "Response 1 reverses the string correctly; Response 2 returns it unchanged.",
        "confidence": "high",
        "scores": rubric_scores(),
    }
    body.update(overrides)
    return body
