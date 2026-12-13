import pytest

from app.core.config import Settings


def test_health_returns_ok(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_openapi_schema_is_served(client):
    schema = client.get("/api/v1/openapi.json").json()
    assert "/api/v1/auth/login" in schema["paths"]


def test_unknown_route_uses_error_envelope(client):
    body = client.get("/api/v1/does-not-exist").json()
    assert body["error"]["code"] == "not_found"


@pytest.mark.parametrize("secret", ["change-me", "short"])
def test_production_rejects_weak_secret(secret):
    with pytest.raises(RuntimeError):
        Settings(environment="production", jwt_secret=secret).validate_for_runtime()


def test_production_accepts_strong_secret():
    Settings(environment="production", jwt_secret="x" * 40).validate_for_runtime()
