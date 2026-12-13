import uuid
from typing import Annotated

from fastapi import APIRouter, Query, status

from app.api.deps import DbSession, Pagination, ReviewerUser
from app.models import TaskStatus
from app.schemas.common import Page
from app.schemas.task import TaskCreate, TaskRead, TaskSummary, TaskUpdate
from app.services import tasks as task_service

router = APIRouter(prefix="/tasks", tags=["tasks"])


@router.get("", response_model=Page[TaskSummary])
def list_tasks(
    db: DbSession,
    _: ReviewerUser,
    pagination: Pagination,
    project_id: uuid.UUID | None = None,
    dataset_id: uuid.UUID | None = None,
    status_: Annotated[TaskStatus | None, Query(alias="status")] = None,
    category: str | None = None,
    language: str | None = None,
    q: Annotated[str | None, Query(max_length=200, description="Search prompt/ID")] = None,
    sort: Annotated[str, Query(description="Field, prefix '-' for descending")] = "-created_at",
):
    filters = task_service.TaskFilters(
        project_id=project_id,
        dataset_id=dataset_id,
        status=status_,
        category=category,
        language=language,
        search=q,
    )
    items, total = task_service.list_tasks(
        db, filters, sort=sort, offset=pagination.offset, limit=pagination.page_size
    )
    return Page.build(
        [TaskSummary.model_validate(t) for t in items],
        total,
        pagination.page,
        pagination.page_size,
    )


@router.post("", response_model=TaskRead, status_code=status.HTTP_201_CREATED)
def create_task(data: TaskCreate, db: DbSession, _: ReviewerUser):
    return task_service.create_task(db, data)


@router.get("/{task_id}", response_model=TaskRead)
def get_task(task_id: uuid.UUID, db: DbSession, _: ReviewerUser):
    """Full task including model identities: reviewers and admins only."""
    return task_service.get_task(db, task_id)


@router.patch("/{task_id}", response_model=TaskRead)
def update_task(task_id: uuid.UUID, data: TaskUpdate, db: DbSession, _: ReviewerUser):
    return task_service.update_task(db, task_id, data)


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(task_id: uuid.UUID, db: DbSession, _: ReviewerUser):
    task_service.delete_task(db, task_id)
