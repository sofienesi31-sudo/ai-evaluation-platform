import uuid
from dataclasses import dataclass

from sqlalchemy import Select, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.errors import ConflictError, DomainValidationError, NotFoundError
from app.models import AnnotatorAssignment, Evaluation, EvaluationTask, Response, TaskStatus
from app.schemas.task import TaskCreate, TaskUpdate
from app.services.projects import get_project

SORTABLE_FIELDS = {
    "created_at": EvaluationTask.created_at,
    "category": EvaluationTask.category,
    "language": EvaluationTask.language,
    "status": EvaluationTask.status,
    "external_id": EvaluationTask.external_id,
}


@dataclass
class TaskFilters:
    project_id: uuid.UUID | None = None
    dataset_id: uuid.UUID | None = None
    status: TaskStatus | None = None
    category: str | None = None
    language: str | None = None
    search: str | None = None


def create_task(db: Session, data: TaskCreate) -> EvaluationTask:
    get_project(db, data.project_id)
    task = EvaluationTask(**data.model_dump(exclude={"responses"}))
    task.responses = [Response(**r.model_dump()) for r in data.responses]
    db.add(task)
    db.commit()
    return get_task(db, task.id)


def get_task(db: Session, task_id: uuid.UUID) -> EvaluationTask:
    task = db.scalar(
        select(EvaluationTask)
        .where(EvaluationTask.id == task_id)
        .options(selectinload(EvaluationTask.responses))
    )
    if task is None:
        raise NotFoundError("Task not found")
    return task


def _apply_filters(query: Select, filters: TaskFilters) -> Select:
    if filters.project_id:
        query = query.where(EvaluationTask.project_id == filters.project_id)
    if filters.dataset_id:
        query = query.where(EvaluationTask.dataset_id == filters.dataset_id)
    if filters.status:
        query = query.where(EvaluationTask.status == filters.status)
    if filters.category:
        query = query.where(EvaluationTask.category == filters.category.lower())
    if filters.language:
        query = query.where(EvaluationTask.language == filters.language)
    if filters.search:
        term = filters.search.strip()
        query = query.where(
            or_(
                EvaluationTask.prompt.icontains(term, autoescape=True),
                EvaluationTask.external_id.icontains(term, autoescape=True),
            )
        )
    return query


def parse_sort(sort: str) -> tuple:
    descending = sort.startswith("-")
    column = SORTABLE_FIELDS.get(sort.lstrip("-"))
    if column is None:
        raise DomainValidationError(
            f"Cannot sort by '{sort}'", details={"allowed": sorted(SORTABLE_FIELDS)}
        )
    primary = column.desc() if descending else column.asc()
    return primary, EvaluationTask.id.asc()  # stable tie-break for pagination


def list_tasks(
    db: Session, filters: TaskFilters, *, sort: str, offset: int, limit: int
) -> tuple[list[EvaluationTask], int]:
    order_by = parse_sort(sort)
    base = _apply_filters(select(EvaluationTask), filters)
    total = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    items = db.scalars(base.order_by(*order_by).offset(offset).limit(limit)).all()
    return list(items), total


def _has_evaluations(db: Session, task_id: uuid.UUID) -> bool:
    return (
        db.scalar(select(Evaluation.id).where(Evaluation.task_id == task_id).limit(1)) is not None
    )


def update_task(db: Session, task_id: uuid.UUID, data: TaskUpdate) -> EvaluationTask:
    task = get_task(db, task_id)
    if _has_evaluations(db, task_id):
        raise ConflictError("Tasks with submitted evaluations cannot be edited")
    for field, value in data.model_dump(exclude_unset=True).items():
        if value is None and field not in {"reference_answer"}:
            continue
        setattr(task, field, value)
    db.commit()
    return get_task(db, task_id)


def delete_task(db: Session, task_id: uuid.UUID) -> None:
    task = get_task(db, task_id)
    if _has_evaluations(db, task_id):
        raise ConflictError("Tasks with submitted evaluations cannot be deleted")
    db.delete(task)
    db.commit()


def refresh_task_status(db: Session, task: EvaluationTask) -> None:
    """Derive task status from its assignments and evaluations (adjudication: Phase 6)."""
    if task.status is TaskStatus.REVIEWED:
        return
    db.flush()
    evaluations = db.scalar(
        select(func.count()).select_from(Evaluation).where(Evaluation.task_id == task.id)
    )
    if evaluations >= task.project.annotations_per_task:
        task.status = TaskStatus.COMPLETED
    elif db.scalar(
        select(AnnotatorAssignment.id).where(AnnotatorAssignment.task_id == task.id).limit(1)
    ):
        task.status = TaskStatus.ASSIGNED
    else:
        task.status = TaskStatus.PENDING
