import uuid

from fastapi import APIRouter

from app.api.deps import AdminUser, DbSession, Pagination, ReviewerUser
from app.schemas.common import Page
from app.schemas.user import UserDirectoryEntry, UserRead, UserUpdate
from app.services import users as user_service

router = APIRouter(prefix="/users", tags=["users"])


@router.get("", response_model=Page[UserRead])
def list_users(db: DbSession, _: AdminUser, pagination: Pagination):
    users, total = user_service.list_users(db, offset=pagination.offset, limit=pagination.page_size)
    return Page.build(
        [UserRead.model_validate(u) for u in users], total, pagination.page, pagination.page_size
    )


@router.get("/directory", response_model=list[UserDirectoryEntry])
def directory(db: DbSession, _: ReviewerUser):
    """Active users, for choosing whom to assign tasks to (reviewers and admins)."""
    return user_service.active_directory(db)


@router.patch("/{user_id}", response_model=UserRead)
def update_user(user_id: uuid.UUID, data: UserUpdate, db: DbSession, admin: AdminUser):
    return user_service.update_user(db, admin, user_id, data)
