import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query, status

from app.api.deps import CurrentUser, DbSession, Pagination, ReviewerUser
from app.core.errors import PermissionDeniedError
from app.evaluation.blinding import DisplayPreference
from app.models import ConfidenceLevel, EvaluationStatus, Preference
from app.schemas.common import Page
from app.schemas.evaluation import (
    EvaluationDetail,
    EvaluationRead,
    EvaluationSubmit,
    ReviewRequest,
)
from app.services import evaluations as evaluation_service
from app.services.quality import review_evaluation

router = APIRouter(prefix="/evaluations", tags=["evaluations"])


@router.post("", response_model=EvaluationDetail, status_code=status.HTTP_201_CREATED)
def submit_evaluation(data: EvaluationSubmit, db: DbSession, user: CurrentUser):
    """Submit an evaluation for one of your assignments.

    Scores and the preference are given relative to what you saw (left/right). Model
    identities are included in the response only if the project reveals them.
    """
    evaluation = evaluation_service.submit_evaluation(db, user, data)
    return evaluation_service.serialize(evaluation, user, detail=True)


@router.get("", response_model=Page[EvaluationRead])
def list_evaluations(
    db: DbSession,
    user: CurrentUser,
    pagination: Pagination,
    project_id: uuid.UUID | None = None,
    task_id: uuid.UUID | None = None,
    evaluator_id: Annotated[uuid.UUID | None, Query(description="Reviewers only")] = None,
    category: str | None = None,
    language: str | None = None,
    status_: Annotated[EvaluationStatus | None, Query(alias="status")] = None,
    preference: Annotated[Preference | None, Query(description="Canonical; reviewers")] = None,
    display_preference: DisplayPreference | None = None,
    confidence: ConfidenceLevel | None = None,
    submitted_from: datetime | None = None,
    submitted_to: datetime | None = None,
    q: Annotated[str | None, Query(max_length=200)] = None,
    sort: str = "-submitted_at",
):
    """Evaluation history. Evaluators see only their own evaluations."""
    filters = evaluation_service.EvaluationFilters(
        project_id=project_id,
        task_id=task_id,
        evaluator_id=evaluator_id,
        category=category,
        language=language,
        status=status_,
        preference=preference,
        display_preference=display_preference,
        confidence=confidence,
        submitted_from=submitted_from,
        submitted_to=submitted_to,
        search=q,
    )
    items, total = evaluation_service.list_evaluations(
        db, user, filters, sort=sort, offset=pagination.offset, limit=pagination.page_size
    )
    return Page.build(
        [evaluation_service.serialize(e, user) for e in items],
        total,
        pagination.page,
        pagination.page_size,
    )


@router.get("/{evaluation_id}", response_model=EvaluationDetail)
def get_evaluation(evaluation_id: uuid.UUID, db: DbSession, user: CurrentUser):
    evaluation = evaluation_service.get_evaluation(db, evaluation_id, user)
    return evaluation_service.serialize(evaluation, user, detail=True)


@router.post("/{evaluation_id}/review", response_model=EvaluationDetail)
def review(evaluation_id: uuid.UUID, body: ReviewRequest, db: DbSession, user: ReviewerUser):
    """Mark an evaluation as reviewed (typically after looking into its QC flags).

    The flags stay on the record for the audit trail; only the status changes. Reviewers
    cannot review their own evaluations.
    """
    evaluation = evaluation_service.get_evaluation(db, evaluation_id, user)
    if evaluation.evaluator_id == user.id:
        raise PermissionDeniedError("You cannot review your own evaluation")
    review_evaluation(db, evaluation_id, user, body.note)
    db.expire_all()
    return evaluation_service.serialize(
        evaluation_service.get_evaluation(db, evaluation_id, user), user, detail=True
    )
