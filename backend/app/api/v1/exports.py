import re
import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Query, Response

from app.api.deps import DbSession, ReviewerUser
from app.api.v1.analytics import Filters
from app.core.errors import DomainValidationError
from app.exports.writers import ExportFormat
from app.services import exports as export_service

router = APIRouter(prefix="/exports", tags=["exports"])


def _download(content: str, fmt: ExportFormat, stem: str) -> Response:
    safe = re.sub(r"[^A-Za-z0-9._-]+", "-", stem).strip("-") or "export"
    filename = f"{safe}-{datetime.now(UTC):%Y%m%d-%H%M%S}.{fmt.value}"
    return Response(
        content=content.encode("utf-8"),
        media_type=fmt.media_type,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


@router.get("/evaluations", response_class=Response)
def export_evaluations(
    db: DbSession,
    _: ReviewerUser,
    filters: Filters,
    format: Annotated[ExportFormat, Query()] = ExportFormat.CSV,  # noqa: A002
):
    """Download evaluations with their rubric scores, using the analytics filters.

    CSV has one column per criterion and response (`a_<key>`, `b_<key>`, `NA` for not
    applicable). JSON and JSONL nest the scores and include per-score justifications.
    """
    content = export_service.export_evaluations(db, filters, format)
    return _download(content, format, "evaluations")


@router.get("/datasets/{dataset_id}", response_class=Response)
def export_dataset(
    dataset_id: uuid.UUID,
    db: DbSession,
    _: ReviewerUser,
    format: Annotated[ExportFormat, Query()] = ExportFormat.JSONL,  # noqa: A002
):
    """Download a dataset's tasks in the import format, so it can be re-imported."""
    if format is ExportFormat.CSV:
        raise DomainValidationError("Datasets export as json or jsonl")
    dataset, content = export_service.export_dataset(db, dataset_id, format)
    return _download(content, format, dataset.name)
