from fastapi import APIRouter, status

from app.api.deps import CurrentUser, DbSession, SettingsDep
from app.core.errors import PermissionDeniedError
from app.core.security import create_access_token
from app.schemas.auth import LoginRequest, RegisterRequest, TokenResponse
from app.schemas.user import UserRead
from app.services import users as user_service

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", response_model=UserRead, status_code=status.HTTP_201_CREATED)
def register(data: RegisterRequest, db: DbSession, settings: SettingsDep):
    """Self-service sign-up. New accounts always get the `evaluator` role."""
    if not settings.allow_registration:
        raise PermissionDeniedError("Self-registration is disabled")
    return user_service.create_user(
        db, email=data.email, full_name=data.full_name, password=data.password
    )


@router.post("/login", response_model=TokenResponse)
def login(data: LoginRequest, db: DbSession, settings: SettingsDep):
    user = user_service.authenticate(db, data.email, data.password)
    token = create_access_token(user.id, user.role.value, settings)
    return TokenResponse(
        access_token=token,
        expires_in=settings.access_token_expire_minutes * 60,
        user=UserRead.model_validate(user),
    )


@router.get("/me", response_model=UserRead)
def me(user: CurrentUser):
    return user
