import uuid
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.api.deps import DbSession, ReviewerUser
from app.core.errors import DomainValidationError
from app.schemas.analytics import AnalyticsReport
from app.schemas.review import AgreementReport
from app.services import analytics as analytics_service
from app.services.analytics import AnalyticsFilters

router = APIRouter(prefix="/analytics", tags=["analytics"])


def analytics_filters(
    project_id: uuid.UUID | None = None,
    dataset_id: uuid.UUID | None = None,
    category: Annotated[str | None, Query(max_length=64)] = None,
    language: Annotated[str | None, Query(max_length=35)] = None,
    evaluator_id: uuid.UUID | None = None,
    date_from: Annotated[date | None, Query(description="Inclusive, UTC")] = None,
    date_to: Annotated[date | None, Query(description="Inclusive, UTC")] = None,
) -> AnalyticsFilters:
    if date_from and date_to and date_from > date_to:
        raise DomainValidationError("date_from must not be after date_to")
    return AnalyticsFilters(
        project_id=project_id,
        dataset_id=dataset_id,
        category=category,
        language=language,
        evaluator_id=evaluator_id,
        date_from=date_from,
        date_to=date_to,
    )


Filters = Annotated[AnalyticsFilters, Depends(analytics_filters)]


@router.get("", response_model=AnalyticsReport)
def get_report(db: DbSession, _: ReviewerUser, filters: Filters):
    """Aggregate metrics over submitted evaluations, computed on request from stored data."""
    return analytics_service.report(db, filters)


@router.get("/agreement", response_model=AgreementReport)
def get_agreement(db: DbSession, _: ReviewerUser, filters: Filters):
    """Inter-annotator agreement on overall preferences and per-criterion scores."""
    return analytics_service.agreement(db, filters)
