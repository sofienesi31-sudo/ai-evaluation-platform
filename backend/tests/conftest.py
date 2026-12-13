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


@pytest.fixture
def settings() -> Settings:
    return Settings(
        environment="test",
        database_url="sqlite:///:memory:",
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

    def _make(role: UserRole = UserRole.EVALUATOR, email: str | None = None) -> User:
        counter["n"] += 1
        return create_user(
            db,
            email=email or f"{role.value}{counter['n']}@example.com",
            full_name=f"{role.value.title()} {counter['n']}",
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
