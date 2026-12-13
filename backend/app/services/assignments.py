import uuid

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.core.errors import ConflictError, DomainValidationError, NotFoundError
from app.evaluation.blinding import draw_presented_order
from app.models import (
    AnnotatorAssignment,
    AssignmentStatus,
    EvaluationTask,
    Project,
    TaskStatus,
    User,
)
from app.schemas.assignment import QueueItem
from app.services.projects import get_project
from app.services.tasks import get_task, refresh_task_status

PREVIEW_CHARS = 160


def assign_task(
    db: Session, task_id: uuid.UUID, evaluator_ids: list[uuid.UUID], assigned_by: User
) -> tuple[list[AnnotatorAssignment], list[uuid.UUID]]:
    task = get_task(db, task_id)
    wanted = list(dict.fromkeys(evaluator_ids))  # de-duplicate, keep order
    users = {u.id: u for u in db.scalars(select(User).where(User.id.in_(wanted)))}
    missing = [str(i) for i in wanted if i not in users]
    if missing:
        raise NotFoundError("Some evaluators do not exist", details={"evaluator_ids": missing})
    inactive = [str(u.id) for u in users.values() if not u.is_active]
    if inactive:
        raise DomainValidationError(
            "Cannot assign tasks to deactivated users", details={"evaluator_ids": inactive}
        )

    already = set(
        db.scalars(
            select(AnnotatorAssignment.evaluator_id).where(
                AnnotatorAssignment.task_id == task.id,
                AnnotatorAssignment.evaluator_id.in_(wanted),
            )
        )
    )
    created = [
        AnnotatorAssignment(
            task_id=task.id,
            evaluator_id=evaluator_id,
            assigned_by_id=assigned_by.id,
            presented_order=draw_presented_order(task.project.blind_mode),
        )
        for evaluator_id in wanted
        if evaluator_id not in already
    ]
    db.add_all(created)
    refresh_task_status(db, task)
    db.commit()
    return created, [i for i in wanted if i in already]


def list_task_assignments(db: Session, task_id: uuid.UUID) -> list[AnnotatorAssignment]:
    get_task(db, task_id)
    return list(
        db.scalars(
            select(AnnotatorAssignment)
            .where(AnnotatorAssignment.task_id == task_id)
            .order_by(AnnotatorAssignment.created_at)
        )
    )


def evaluator_queue(
    db: Session, user: User, status: AssignmentStatus | None = None
) -> list[QueueItem]:
    query = (
        select(AnnotatorAssignment)
        .where(AnnotatorAssignment.evaluator_id == user.id)
        .options(joinedload(AnnotatorAssignment.task).joinedload(EvaluationTask.project))
        .order_by(AnnotatorAssignment.created_at, AnnotatorAssignment.id)
    )
    if status:
        query = query.where(AnnotatorAssignment.status == status)
    items = []
    for a in db.scalars(query):
        prompt = a.task.prompt
        items.append(
            QueueItem(
                assignment_id=a.id,
                task_id=a.task_id,
                project_id=a.task.project_id,
                project_name=a.task.project.name,
                category=a.task.category,
                language=a.task.language,
                prompt_preview=prompt[:PREVIEW_CHARS]
                + ("…" if len(prompt) > PREVIEW_CHARS else ""),
                status=a.status,
                assigned_at=a.created_at,
            )
        )
    return items


def claim_next_task(db: Session, user: User, project_id: uuid.UUID) -> AnnotatorAssignment:
    """Self-assign the oldest task in the project that still needs annotators."""
    project: Project = get_project(db, project_id)
    assigned_count = (
        select(func.count())
        .select_from(AnnotatorAssignment)
        .where(AnnotatorAssignment.task_id == EvaluationTask.id)
        .scalar_subquery()
    )
    mine = select(AnnotatorAssignment.task_id).where(AnnotatorAssignment.evaluator_id == user.id)
    task = db.scalar(
        select(EvaluationTask)
        .where(
            EvaluationTask.project_id == project.id,
            EvaluationTask.status.in_([TaskStatus.PENDING, TaskStatus.ASSIGNED]),
            EvaluationTask.id.not_in(mine),
            assigned_count < project.annotations_per_task,
        )
        .order_by(EvaluationTask.created_at, EvaluationTask.id)
        .limit(1)
    )
    if task is None:
        raise NotFoundError("No tasks are waiting for an evaluator in this project")

    assignment = AnnotatorAssignment(
        task_id=task.id,
        evaluator_id=user.id,
        assigned_by_id=user.id,
        presented_order=draw_presented_order(project.blind_mode),
    )
    db.add(assignment)
    try:
        refresh_task_status(db, task)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise ConflictError("This task was just claimed; please try again") from None
    return assignment
