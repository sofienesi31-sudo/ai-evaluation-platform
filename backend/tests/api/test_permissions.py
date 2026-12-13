"""Every route, checked against the minimum role it needs.

The table must list every route the app serves, so a new endpoint cannot be added without
deciding who may call it. Requests use random ids and empty bodies: the role check has to
answer before the request is looked at, so the expected status is 401/403 regardless.
"""

import re
import uuid

import pytest

from app.core.security import create_access_token
from app.main import create_app
from app.models import UserRole

API = "/api/v1"
ROLES = ["anonymous", "evaluator", "reviewer", "admin"]

# (method, path) -> minimum role. "public" routes need no token.
REQUIRED = {
    ("POST", "/auth/register"): "public",
    ("POST", "/auth/login"): "public",
    ("GET", "/health"): "public",
    ("GET", "/auth/me"): "evaluator",
    ("GET", "/users"): "admin",
    ("GET", "/users/directory"): "reviewer",
    ("PATCH", "/users/{user_id}"): "admin",
    ("GET", "/projects"): "evaluator",
    ("POST", "/projects"): "admin",
    ("GET", "/projects/{project_id}"): "evaluator",
    ("PATCH", "/projects/{project_id}"): "admin",
    ("GET", "/projects/{project_id}/criteria"): "evaluator",
    ("PUT", "/projects/{project_id}/criteria"): "admin",
    ("GET", "/tasks"): "reviewer",
    ("POST", "/tasks"): "reviewer",
    ("GET", "/tasks/{task_id}"): "reviewer",
    ("PATCH", "/tasks/{task_id}"): "reviewer",
    ("DELETE", "/tasks/{task_id}"): "reviewer",
    ("POST", "/tasks/{task_id}/assignments"): "reviewer",
    ("GET", "/tasks/{task_id}/assignments"): "reviewer",
    ("PUT", "/tasks/{task_id}/adjudication"): "reviewer",
    ("GET", "/assignments/me"): "evaluator",
    ("POST", "/assignments/next"): "evaluator",
    ("GET", "/workspace/{assignment_id}"): "evaluator",
    ("POST", "/evaluations"): "evaluator",
    ("GET", "/evaluations"): "evaluator",
    ("GET", "/evaluations/{evaluation_id}"): "evaluator",
    ("POST", "/evaluations/{evaluation_id}/review"): "reviewer",
    ("POST", "/datasets/import"): "reviewer",
    ("GET", "/datasets"): "reviewer",
    ("DELETE", "/datasets/{dataset_id}"): "reviewer",
    ("GET", "/analytics"): "reviewer",
    ("GET", "/analytics/agreement"): "reviewer",
    ("GET", "/exports/evaluations"): "reviewer",
    ("GET", "/exports/datasets/{dataset_id}"): "reviewer",
    ("GET", "/disagreements"): "reviewer",
    ("GET", "/disagreements/{task_id}"): "reviewer",
}


def _served_routes() -> set[tuple[str, str]]:
    paths = create_app().openapi()["paths"]
    return {
        (method.upper(), path.removeprefix(API))
        for path, operations in paths.items()
        for method in operations
    }


def test_every_route_has_a_declared_role():
    assert _served_routes() == set(REQUIRED)


GUARDED = [(m, p, role) for (m, p), role in REQUIRED.items() if role != "public"]


@pytest.mark.parametrize(("method", "path", "minimum"), GUARDED, ids=lambda v: str(v))
def test_callers_below_the_minimum_role_are_refused(
    client, make_user, auth_headers, method, path, minimum
):
    url = API + re.sub(r"\{[^}]+\}", lambda _: str(uuid.uuid4()), path)
    expected = {"anonymous": 401}
    for role in ROLES[1 : ROLES.index(minimum)]:
        expected[role] = 403
    for role, status in expected.items():
        headers = {} if role == "anonymous" else auth_headers(make_user(role=UserRole(role)))
        response = client.request(method, url, headers=headers)
        assert response.status_code == status, f"{role} {method} {path}: {response.text}"
        assert response.json()["error"]["code"] in {"unauthenticated", "forbidden"}


def test_a_deactivated_account_loses_access_immediately(client, admin, evaluator, auth_headers):
    headers = auth_headers(evaluator)
    assert client.get(f"{API}/auth/me", headers=headers).status_code == 200
    response = client.patch(
        f"{API}/users/{evaluator.id}", json={"is_active": False}, headers=auth_headers(admin)
    )
    assert response.status_code == 200
    assert client.get(f"{API}/auth/me", headers=headers).status_code == 401


@pytest.mark.parametrize(
    "token",
    ["not-a-jwt", "Bearer", "eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIn0."],
    ids=["garbage", "empty", "alg-none"],
)
def test_malformed_tokens_are_rejected(client, token):
    response = client.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 401


def test_tokens_signed_with_another_secret_are_rejected(client, evaluator, settings):
    forged = create_access_token(
        evaluator.id, "admin", settings.model_copy(update={"jwt_secret": "x" * 64})
    )
    response = client.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {forged}"})
    assert response.status_code == 401


def test_role_comes_from_the_database_not_the_token(client, db, admin, reviewer, settings):
    """A demotion applies at once, even to tokens issued while the user had the higher role."""
    headers = {"Authorization": f"Bearer {create_access_token(reviewer.id, 'admin', settings)}"}
    assert client.get(f"{API}/users", headers=headers).status_code == 403  # token claims admin
    assert client.get(f"{API}/tasks", headers=headers).status_code == 200

    reviewer.role = UserRole.EVALUATOR
    db.commit()
    assert client.get(f"{API}/tasks", headers=headers).status_code == 403
