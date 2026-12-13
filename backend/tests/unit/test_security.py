import uuid
from datetime import UTC, datetime, timedelta

import jwt
import pytest

from app.core.config import Settings
from app.core.security import (
    InvalidTokenError,
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)

SETTINGS = Settings(environment="test", jwt_secret="unit-test-secret-" + "x" * 32)


def test_password_hash_roundtrip():
    hashed = hash_password("CorrectHorse42")
    assert hashed != "CorrectHorse42"
    assert hashed.startswith("$argon2")
    assert verify_password("CorrectHorse42", hashed)
    assert not verify_password("WrongHorse42", hashed)


def test_hashes_are_salted():
    assert hash_password("same-password-1") != hash_password("same-password-1")


def test_malformed_hash_never_verifies():
    assert verify_password("anything", "not-a-hash") is False


def test_token_roundtrip():
    user_id = uuid.uuid4()
    token = create_access_token(user_id, "evaluator", SETTINGS)
    assert decode_access_token(token, SETTINGS) == user_id


def test_token_signed_with_other_secret_is_rejected():
    other = Settings(environment="test", jwt_secret="another-secret-" + "y" * 32)
    token = create_access_token(uuid.uuid4(), "admin", other)
    with pytest.raises(InvalidTokenError):
        decode_access_token(token, SETTINGS)


def test_expired_token_is_rejected():
    past = datetime.now(UTC) - timedelta(hours=2)
    token = jwt.encode(
        {"sub": str(uuid.uuid4()), "type": "access", "iat": past, "exp": past},
        SETTINGS.jwt_secret,
        algorithm="HS256",
    )
    with pytest.raises(InvalidTokenError):
        decode_access_token(token, SETTINGS)


@pytest.mark.parametrize(
    "claims",
    [
        {"sub": "not-a-uuid", "type": "access"},
        {"sub": str(uuid.uuid4()), "type": "refresh"},
    ],
)
def test_malformed_claims_are_rejected(claims):
    now = datetime.now(UTC)
    token = jwt.encode(
        {**claims, "iat": now, "exp": now + timedelta(minutes=5)},
        SETTINGS.jwt_secret,
        algorithm="HS256",
    )
    with pytest.raises(InvalidTokenError):
        decode_access_token(token, SETTINGS)


def test_unsigned_token_is_rejected():
    token = jwt.encode({"sub": str(uuid.uuid4()), "type": "access"}, key=None, algorithm="none")
    with pytest.raises(InvalidTokenError):
        decode_access_token(token, SETTINGS)
