import uuid

from sqlalchemy import distinct, func, select
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, NotFoundError
from app.importers.parser import ImportFormat
from app.importers.schema import DatasetRecord
from app.models import (
    Dataset,
    DatasetFormat,
    Evaluation,
    EvaluationTask,
    Response,
    ResponseSlot,
    User,
)
from app.schemas.dataset import DatasetRead
from app.services.projects import get_project


def import_dataset(
    db: Session,
    *,
    project_id: uuid.UUID,
    name: str,
    description: str,
    is_synthetic: bool,
    source_filename: str | None,
    fmt: ImportFormat,
    records: list[DatasetRecord],
    imported_by: User | None,
) -> Dataset:
    """Create the dataset and all its tasks in one transaction (all or nothing)."""
    project = get_project(db, project_id)
    name = name.strip()
    exists = db.scalar(
        select(Dataset.id).where(
            Dataset.project_id == project.id, func.lower(Dataset.name) == name.lower()
        )
    )
    if exists:
        raise ConflictError(f"This project already has a dataset named '{name}'")

    dataset = Dataset(
        project_id=project.id,
        name=name,
        description=description.strip(),
        source_filename=source_filename,
        source_format=DatasetFormat(fmt.value),
        is_synthetic=is_synthetic,
        task_count=len(records),
        imported_by_id=imported_by.id if imported_by else None,
    )
    db.add(dataset)
    db.flush()
    for record in records:
        task = EvaluationTask(
            project_id=project.id,
            dataset_id=dataset.id,
            external_id=record.task_id,
            prompt=record.prompt,
            category=record.category,
            language=record.language,
            reference_answer=record.reference_answer,
            reference_sources=record.reference_sources,
            instructions=record.instructions,
            extra=record.metadata,
        )
        task.responses = [
            Response(slot=ResponseSlot.A, model_name=record.model_a, content=record.response_a),
            Response(slot=ResponseSlot.B, model_name=record.model_b, content=record.response_b),
        ]
        db.add(task)
    db.commit()
    db.refresh(dataset)
    return dataset


def _stats(db: Session, dataset_ids: list[uuid.UUID]) -> dict[uuid.UUID, tuple[int, int]]:
    rows = db.execute(
        select(
            EvaluationTask.dataset_id,
            func.count(distinct(Evaluation.task_id)),
            func.count(Evaluation.id),
        )
        .join(Evaluation, Evaluation.task_id == EvaluationTask.id)
        .where(EvaluationTask.dataset_id.in_(dataset_ids))
        .group_by(EvaluationTask.dataset_id)
    ).all()
    return {row[0]: (row[1], row[2]) for row in rows}


def to_read(dataset: Dataset, stats: tuple[int, int], importer: str | None) -> DatasetRead:
    return DatasetRead(
        id=dataset.id,
        project_id=dataset.project_id,
        name=dataset.name,
        description=dataset.description,
        source_filename=dataset.source_filename,
        source_format=dataset.source_format,
        is_synthetic=dataset.is_synthetic,
        task_count=dataset.task_count,
        evaluated_task_count=stats[0],
        evaluation_count=stats[1],
        imported_by_name=importer,
        created_at=dataset.created_at,
    )


def list_datasets(db: Session, project_id: uuid.UUID | None = None) -> list[DatasetRead]:
    query = (
        select(Dataset, User.full_name)
        .outerjoin(User, User.id == Dataset.imported_by_id)
        .order_by(Dataset.created_at.desc(), Dataset.name)
    )
    if project_id:
        query = query.where(Dataset.project_id == project_id)
    rows = db.execute(query).all()
    stats = _stats(db, [d.id for d, _ in rows])
    return [to_read(d, stats.get(d.id, (0, 0)), name) for d, name in rows]


def read_dataset(db: Session, dataset: Dataset) -> DatasetRead:
    importer = db.get(User, dataset.imported_by_id) if dataset.imported_by_id else None
    stats = _stats(db, [dataset.id]).get(dataset.id, (0, 0))
    return to_read(dataset, stats, importer.full_name if importer else None)


def delete_dataset(db: Session, dataset_id: uuid.UUID) -> None:
    dataset = db.get(Dataset, dataset_id)
    if dataset is None:
        raise NotFoundError("Dataset not found")
    evaluated = db.scalar(
        select(Evaluation.id)
        .join(EvaluationTask, Evaluation.task_id == EvaluationTask.id)
        .where(EvaluationTask.dataset_id == dataset_id)
        .limit(1)
    )
    if evaluated:
        raise ConflictError("Datasets with submitted evaluations cannot be deleted")
    # Tasks, responses and assignments are removed by ON DELETE CASCADE.
    db.delete(dataset)
    db.commit()
