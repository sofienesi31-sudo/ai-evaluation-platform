import pytest

from tests.conftest import PASSWORD

REGISTER = "/api/v1/auth/register"
LOGIN = "/api/v1/auth/login"
ME = "/api/v1/auth/me"


def _register(client, **overrides):
    body = {"email": "Ada@Example.com", "full_name": "Ada Lovelace", "password": "Analytical1"}
    body.update(overrides)
    return client.post(REGISTER, json=body)


def test_register_creates_evaluator_and_hides_password(client):
    response = _register(client)
    assert response.status_code == 201
    body = response.json()
    assert body["email"] == "ada@example.com"
    assert body["role"] == "evaluator"
    assert "password" not in str(body).lower()


def test_register_ignores_role_escalation_attempt(client):
    response = _register(client, role="admin")
    assert response.status_code == 201
    assert response.json()["role"] == "evaluator"


def test_register_duplicate_email_is_conflict_case_insensitive(client):
    assert _register(client).status_code == 201
    response = _register(client, email="ADA@example.COM")
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "conflict"


@pytest.mark.parametrize(
    "overrides",
    [
        {"password": "short1"},
        {"password": "onlyletterspassword"},
        {"password": "1234567890123"},
        {"email": "not-an-email"},
        {"full_name": "   "},
    ],
)
def test_register_validation_errors(client, overrides):
    response = _register(client, **overrides)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"


def test_register_can_be_disabled(client, settings):
    settings.allow_registration = False
    assert _register(client).status_code == 403


def test_login_returns_token_usable_on_me(client, evaluator):
    response = client.post(LOGIN, json={"email": evaluator.email, "password": PASSWORD})
    assert response.status_code == 200
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["user"]["id"] == str(evaluator.id)

    me = client.get(ME, headers={"Authorization": f"Bearer {body['access_token']}"})
    assert me.status_code == 200
    assert me.json()["email"] == evaluator.email


@pytest.mark.parametrize(
    ("email", "password"),
    [("evaluator1@example.com", "WrongPassword9"), ("nobody@example.com", PASSWORD)],
)
def test_login_failures_share_one_message(client, evaluator, email, password):
    response = client.post(LOGIN, json={"email": email, "password": password})
    assert response.status_code == 401
    assert response.json()["error"]["message"] == "Incorrect email or password"


def test_deactivated_user_cannot_log_in_or_use_old_token(client, db, evaluator, auth_headers):
    headers = auth_headers(evaluator)
    evaluator.is_active = False
    db.commit()
    assert (
        client.post(LOGIN, json={"email": evaluator.email, "password": PASSWORD}).status_code == 401
    )
    assert client.get(ME, headers=headers).status_code == 401


@pytest.mark.parametrize(
    "headers",
    [{}, {"Authorization": "Bearer garbage"}, {"Authorization": "Basic dXNlcjpwYXNz"}],
)
def test_me_requires_valid_bearer_token(client, headers):
    response = client.get(ME, headers=headers)
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
