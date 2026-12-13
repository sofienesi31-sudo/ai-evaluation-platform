import uuid
from functools import lru_cache

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import AuthenticationError, ConflictError, NotFoundError
from app.core.errors import PermissionDeniedError as Forbidden
from app.core.security import hash_password, verify_password
from app.models import User, UserRole
from app.schemas.user import UserUpdate


def normalise_email(email: str) -> str:
    return email.strip().lower()


@lru_cache
def _dummy_hash() -> str:
    return hash_password("timing-equaliser-not-a-real-password")


def create_user(
    db: Session, *, email: str, full_name: str, password: str, role: UserRole = UserRole.EVALUATOR
) -> User:
    email = normalise_email(email)
    if db.scalar(select(User.id).where(User.email == email)) is not None:
        raise ConflictError("An account with this email already exists")
    user = User(
        email=email, full_name=full_name, hashed_password=hash_password(password), role=role
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def authenticate(db: Session, email: str, password: str) -> User:
    user = db.scalar(select(User).where(User.email == normalise_email(email)))
    if user is None:
        verify_password(password, _dummy_hash())  # keep response time uniform
        raise AuthenticationError("Incorrect email or password")
    if not verify_password(password, user.hashed_password):
        raise AuthenticationError("Incorrect email or password")
    if not user.is_active:
        raise AuthenticationError("This account is deactivated")
    return user


def list_users(db: Session, *, offset: int, limit: int) -> tuple[list[User], int]:
    total = db.scalar(select(func.count()).select_from(User)) or 0
    users = db.scalars(select(User).order_by(User.created_at).offset(offset).limit(limit)).all()
    return list(users), total


def active_directory(db: Session) -> list[User]:
    return list(
        db.scalars(select(User).where(User.is_active.is_(True)).order_by(User.full_name)).all()
    )


def update_user(db: Session, actor: User, user_id: uuid.UUID, data: UserUpdate) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise NotFoundError("User not found")
    changes = data.model_dump(exclude_unset=True)
    if user.id == actor.id and (
        ("role" in changes and changes["role"] != actor.role) or changes.get("is_active") is False
    ):
        raise Forbidden("Admins cannot change their own role or deactivate themselves")
    for field, value in changes.items():
        if value is not None:
            setattr(user, field, value)
    db.commit()
    db.refresh(user)
    return user
