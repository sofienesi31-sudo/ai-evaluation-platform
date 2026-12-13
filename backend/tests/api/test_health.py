import pytest

from app.core.config import Settings


def test_health_returns_ok(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_openapi_schema_is_served(client):
    assert client.get("/api/v1/openapi.json").status_code == 200


@pytest.mark.parametrize("secret", ["change-me", "short"])
def test_production_rejects_weak_secret(secret):
    with pytest.raises(RuntimeError):
        Settings(environment="production", jwt_secret=secret).validate_for_runtime()


def test_production_accepts_strong_secret():
    Settings(environment="production", jwt_secret="x" * 40).validate_for_runtime()
