import uuid

from fastapi import APIRouter, status

from app.api.deps import CurrentUser, DbSession, ReviewerUser
from app.models import AssignmentStatus
from app.schemas.assignment import AssignmentRead, AssignRequest, AssignResult, QueueItem
from app.services import assignments as assignment_service

router = APIRouter(tags=["assignments"])


@router.post(
    "/tasks/{task_id}/assignments",
    response_model=AssignResult,
    status_code=status.HTTP_201_CREATED,
)
def assign_task(task_id: uuid.UUID, data: AssignRequest, db: DbSession, reviewer: ReviewerUser):
    """Assign a task to evaluators. Evaluators who already have it are skipped."""
    created, skipped = assignment_service.assign_task(db, task_id, data.evaluator_ids, reviewer)
    return AssignResult(
        created=[AssignmentRead.model_validate(a) for a in created],
        skipped_evaluator_ids=skipped,
    )


@router.get("/tasks/{task_id}/assignments", response_model=list[AssignmentRead])
def list_task_assignments(task_id: uuid.UUID, db: DbSession, _: ReviewerUser):
    return assignment_service.list_task_assignments(db, task_id)


@router.get("/assignments/me", response_model=list[QueueItem])
def my_queue(db: DbSession, user: CurrentUser, status: AssignmentStatus | None = None):
    """The current user's own assignments, oldest first."""
    return assignment_service.evaluator_queue(db, user, status)


@router.post(
    "/assignments/next", response_model=AssignmentRead, status_code=status.HTTP_201_CREATED
)
def claim_next(project_id: uuid.UUID, db: DbSession, user: CurrentUser):
    """Self-assign the oldest task in a project that still needs annotators."""
    return assignment_service.claim_next_task(db, user, project_id)
