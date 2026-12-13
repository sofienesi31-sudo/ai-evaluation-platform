import math
import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Query

from app.api.deps import DbSession, Pagination, ReviewerUser
from app.schemas.review import (
    AdjudicationIn,
    AdjudicationRead,
    DisagreementDetail,
    DisagreementPage,
)
from app.services import disagreements as service

router = APIRouter(tags=["disagreements"])


@router.get("/disagreements", response_model=DisagreementPage)
def list_disagreements(
    db: DbSession,
    _: ReviewerUser,
    pagination: Pagination,
    project_id: uuid.UUID | None = None,
    status: Annotated[Literal["open", "resolved", "all"], Query()] = "open",
):
    """Tasks with two or more evaluations whose evaluators disagree.

    A task is listed when the overall preferences differ (`conflict` if some evaluators
    preferred A and others B, otherwise `split`) or when scores for the same response on one
    criterion are 3+ points apart (`score_spread`). Most severe first.
    """
    items, total, counts = service.list_disagreements(
        db,
        project_id=project_id,
        status=status,
        offset=pagination.offset,
        limit=pagination.page_size,
    )
    return {
        "items": items,
        "total": total,
        "page": pagination.page,
        "page_size": pagination.page_size,
        "pages": math.ceil(total / pagination.page_size) if total else 0,
        "counts": counts,
    }


@router.get("/disagreements/{task_id}", response_model=DisagreementDetail)
def get_disagreement(task_id: uuid.UUID, db: DbSession, user: ReviewerUser):
    """Every evaluation of a task side by side, with score spreads and any adjudication."""
    return service.disagreement_detail(db, task_id, user)


@router.put("/tasks/{task_id}/adjudication", response_model=AdjudicationRead)
def adjudicate(task_id: uuid.UUID, body: AdjudicationIn, db: DbSession, user: ReviewerUser):
    """Record (or revise) the final decision for a task and mark it reviewed.

    Reviewers cannot adjudicate tasks they evaluated themselves.
    """
    service.adjudicate(db, task_id, user, body.final_preference, body.rationale)
    return service.disagreement_detail(db, task_id, user)["adjudication"]
