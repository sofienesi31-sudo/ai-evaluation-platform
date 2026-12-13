import uuid
from typing import Annotated

from fastapi import APIRouter, File, Form, Response, UploadFile, status

from app.api.deps import DbSession, ReviewerUser, SettingsDep
from app.core.errors import DomainValidationError, PayloadTooLargeError
from app.importers.parser import DatasetFileError, detect_format, parse_dataset, summarise
from app.schemas.dataset import DatasetRead, ImportSummary
from app.services import datasets as dataset_service
from app.services.projects import get_project

router = APIRouter(prefix="/datasets", tags=["datasets"])


@router.post(
    "/import",
    response_model=ImportSummary,
    status_code=status.HTTP_201_CREATED,
    responses={200: {"description": "Dry run: the file is valid, nothing was saved"}},
)
def import_dataset(
    response: Response,
    db: DbSession,
    settings: SettingsDep,
    user: ReviewerUser,
    file: Annotated[UploadFile, File(description=".json (array) or .jsonl (one task per line)")],
    project_id: Annotated[uuid.UUID, Form()],
    name: Annotated[str, Form(min_length=1, max_length=200)],
    description: Annotated[str, Form(max_length=5000)] = "",
    is_synthetic: Annotated[bool, Form()] = False,
    dry_run: Annotated[bool, Form(description="Validate only; save nothing")] = False,
):
    """Import evaluation tasks from a JSON or JSONL file.

    The whole file is validated first. If any record is invalid, nothing is saved and the
    response lists each problem with its line (JSONL) or record number (JSON).
    """
    get_project(db, project_id)
    raw = file.file.read(settings.max_upload_bytes + 1)
    if len(raw) > settings.max_upload_bytes:
        raise PayloadTooLargeError(
            f"File is larger than the {settings.max_upload_bytes // (1024 * 1024)} MB limit"
        )
    try:
        fmt = detect_format(file.filename)
        result = parse_dataset(raw, fmt)
    except DatasetFileError as exc:
        raise DomainValidationError(str(exc)) from None
    if not result.ok:
        raise DomainValidationError(
            f"{len(result.errors)}{'+' if result.errors_truncated else ''} invalid record(s); "
            "nothing was imported",
            details=[{"location": e.location, "message": e.message} for e in result.errors],
        )

    summary = summarise(result.records)
    if dry_run:
        response.status_code = status.HTTP_200_OK
        return ImportSummary(dry_run=True, **summary)

    dataset = dataset_service.import_dataset(
        db,
        project_id=project_id,
        name=name,
        description=description,
        is_synthetic=is_synthetic,
        source_filename=(file.filename or "")[:255] or None,
        fmt=fmt,
        records=result.records,
        imported_by=user,
    )
    return ImportSummary(
        dry_run=False, **summary, dataset=dataset_service.read_dataset(db, dataset)
    )


@router.get("", response_model=list[DatasetRead])
def list_datasets(db: DbSession, _: ReviewerUser, project_id: uuid.UUID | None = None):
    return dataset_service.list_datasets(db, project_id)


@router.delete("/{dataset_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_dataset(dataset_id: uuid.UUID, db: DbSession, _: ReviewerUser):
    """Delete a dataset and its tasks. Refused once any task has an evaluation."""
    dataset_service.delete_dataset(db, dataset_id)
