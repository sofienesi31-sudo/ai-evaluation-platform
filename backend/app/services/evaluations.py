import uuid
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import Select, and_, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from app.core.errors import (
    ConflictError,
    DomainValidationError,
    NotFoundError,
    PermissionDeniedError,
)
from app.db.base import utcnow
from app.evaluation.blinding import DisplayPreference, Side, slot_for_side, to_canonical, to_display
from app.evaluation.scoring import aggregate_scores
from app.models import (
    AssignmentStatus,
    ConfidenceLevel,
    CriterionScore,
    Evaluation,
    EvaluationStatus,
    EvaluationTask,
    Preference,
    PresentedOrder,
    ResponseSlot,
    User,
    UserRole,
)
from app.schemas.evaluation import EvaluationDetail, EvaluationRead, EvaluationSubmit, ScoreRead
from app.services.quality import quality_flags
from app.services.tasks import get_task, refresh_task_status
from app.services.workspace import find_submitted, get_owned_assignment

# ---------------------------------------------------------------------------- submit


def _validate_scores(data: EvaluationSubmit, criteria) -> dict[Side, dict[str, int | None]]:
    """Every criterion must be scored (or marked N/A where allowed) once per side."""
    by_key = {c.key: c for c in criteria}
    errors: list[dict] = []
    seen: dict[Side, dict[str, int | None]] = {Side.LEFT: {}, Side.RIGHT: {}}

    for i, item in enumerate(data.scores):
        loc = ["body", "scores", i]
        criterion = by_key.get(item.criterion_key)
        if criterion is None:
            errors.append({"loc": loc, "msg": f"unknown criterion '{item.criterion_key}'"})
            continue
        if item.criterion_key in seen[item.side]:
            errors.append({"loc": loc, "msg": f"'{item.criterion_key}' scored twice"})
            continue
        if item.not_applicable and not criterion.allow_na:
            errors.append({"loc": loc, "msg": f"'{criterion.name}' cannot be marked N/A"})
            continue
        seen[item.side][item.criterion_key] = item.score

    for side in Side:
        for key in by_key.keys() - seen[side].keys():
            errors.append(
                {"loc": ["body", "scores"], "msg": f"missing score for '{key}' ({side.value})"}
            )
    if errors:
        raise DomainValidationError("The rubric is incomplete or invalid", details=errors)
    return seen


def submit_evaluation(db: Session, user: User, data: EvaluationSubmit) -> Evaluation:
    assignment = get_owned_assignment(db, data.assignment_id, user)
    if assignment.status is AssignmentStatus.COMPLETED or find_submitted(db, assignment):
        raise ConflictError("This task has already been evaluated")

    task = get_task(db, assignment.task_id)
    project = task.project
    side_scores = _validate_scores(data, project.criteria)
    order = assignment.presented_order
    response_for_slot = {r.slot: r for r in task.responses}
    weights = {c.key: c.weight for c in project.criteria}
    criterion_id = {c.key: c.id for c in project.criteria}

    overall: dict[ResponseSlot, float | None] = {}
    for side, scores in side_scores.items():
        result = aggregate_scores(
            scores,
            weights,
            safety_gate_threshold=project.safety_gate_threshold,
            safety_gate_cap=project.safety_gate_cap,
        )
        overall[slot_for_side(order, side)] = result.overall

    now = utcnow()
    preference = to_canonical(order, data.preference)
    duration = (
        round((now - assignment.opened_at).total_seconds(), 3) if assignment.opened_at else None
    )
    flags = quality_flags(
        db,
        evaluator=user,
        config=project.qc_config,
        data=data,
        order=order,
        preference=preference,
        duration_seconds=duration,
        overall_a=overall[ResponseSlot.A],
        overall_b=overall[ResponseSlot.B],
    )
    evaluation = Evaluation(
        task_id=task.id,
        evaluator_id=user.id,
        assignment_id=assignment.id,
        presented_order=order,
        preference=preference,
        explanation=data.explanation,
        confidence=data.confidence.as_int,
        # Flags route the evaluation to human review; they do not reject it.
        status=EvaluationStatus.FLAGGED if flags else EvaluationStatus.SUBMITTED,
        started_at=assignment.opened_at,
        submitted_at=now,
        duration_seconds=duration,
        overall_score_a=overall[ResponseSlot.A],
        overall_score_b=overall[ResponseSlot.B],
        qc_flags=flags,
    )
    evaluation.scores = [
        CriterionScore(
            criterion_id=criterion_id[item.criterion_key],
            response_id=response_for_slot[slot_for_side(order, item.side)].id,
            score=item.score,
            not_applicable=item.not_applicable,
            justification=item.justification,
        )
        for item in data.scores
    ]
    db.add(evaluation)
    assignment.status = AssignmentStatus.COMPLETED
    assignment.completed_at = now
    try:
        refresh_task_status(db, task)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise ConflictError("This task has already been evaluated") from None
    return get_evaluation(db, evaluation.id, user)


# ---------------------------------------------------------------------------- read


def _can_see_identities(viewer: User, evaluation: Evaluation) -> bool:
    project = evaluation.task.project
    return (
        viewer.has_role_at_least(UserRole.REVIEWER)
        or not project.blind_mode
        or project.reveal_identity_after_submit
    )


def _base_query() -> Select:
    return (
        select(Evaluation)
        .join(EvaluationTask, Evaluation.task_id == EvaluationTask.id)
        .options(
            joinedload(Evaluation.task).joinedload(EvaluationTask.project),
            joinedload(Evaluation.task).selectinload(EvaluationTask.responses),
            joinedload(Evaluation.evaluator),
            joinedload(Evaluation.reviewed_by),
        )
    )


def get_evaluation(db: Session, evaluation_id: uuid.UUID, viewer: User) -> Evaluation:
    evaluation = db.scalar(
        _base_query()
        .where(Evaluation.id == evaluation_id)
        .options(
            selectinload(Evaluation.scores).selectinload(CriterionScore.criterion),
            selectinload(Evaluation.scores).selectinload(CriterionScore.response),
        )
    )
    # Evaluators may only see their own work; 404 avoids confirming other ids exist.
    if evaluation is None or (
        not viewer.has_role_at_least(UserRole.REVIEWER) and evaluation.evaluator_id != viewer.id
    ):
        raise NotFoundError("Evaluation not found")
    return evaluation


def serialize(evaluation: Evaluation, viewer: User, *, detail: bool = False):
    task = evaluation.task
    order = evaluation.presented_order
    reveal = _can_see_identities(viewer, evaluation)
    models = {r.slot: r.model_name for r in task.responses}
    overall = {
        ResponseSlot.A: evaluation.overall_score_a,
        ResponseSlot.B: evaluation.overall_score_b,
    }
    left, right = slot_for_side(order, Side.LEFT), slot_for_side(order, Side.RIGHT)

    fields = {
        "id": evaluation.id,
        "task_id": task.id,
        "task_external_id": task.external_id,
        "project_id": task.project_id,
        "category": task.category,
        "language": task.language,
        "evaluator_id": evaluation.evaluator_id,
        "evaluator_name": evaluation.evaluator.full_name,
        "status": evaluation.status,
        "confidence": ConfidenceLevel.from_int(evaluation.confidence),
        "display_preference": to_display(order, evaluation.preference),
        "overall_score_left": overall[left],
        "overall_score_right": overall[right],
        "preference": evaluation.preference if reveal else None,
        "overall_score_a": evaluation.overall_score_a if reveal else None,
        "overall_score_b": evaluation.overall_score_b if reveal else None,
        "model_left": models.get(left) if reveal else None,
        "model_right": models.get(right) if reveal else None,
        "explanation": evaluation.explanation,
        "submitted_at": evaluation.submitted_at,
        "duration_seconds": evaluation.duration_seconds,
        "qc_flags": evaluation.qc_flags,
        "reviewed_by_name": evaluation.reviewed_by.full_name if evaluation.reviewed_by else None,
        "reviewed_at": evaluation.reviewed_at,
        "review_note": evaluation.review_note,
    }
    if not detail:
        return EvaluationRead(**fields)

    side_of_slot = {left: Side.LEFT, right: Side.RIGHT}
    scores = sorted(
        evaluation.scores,
        key=lambda s: (s.criterion.position, side_of_slot[s.response.slot] is Side.RIGHT),
    )
    fields["scores"] = [
        ScoreRead(
            criterion_key=s.criterion.key,
            criterion_name=s.criterion.name,
            side=side_of_slot[s.response.slot],
            slot=s.response.slot if reveal else None,
            score=s.score,
            not_applicable=s.not_applicable,
            justification=s.justification,
        )
        for s in scores
    ]
    return EvaluationDetail(**fields)


# ---------------------------------------------------------------------------- list

SORTABLE = {
    "submitted_at": Evaluation.submitted_at,
    "confidence": Evaluation.confidence,
    "status": Evaluation.status,
    "duration_seconds": Evaluation.duration_seconds,
    "category": EvaluationTask.category,
    "language": EvaluationTask.language,
}


@dataclass
class EvaluationFilters:
    project_id: uuid.UUID | None = None
    task_id: uuid.UUID | None = None
    evaluator_id: uuid.UUID | None = None
    category: str | None = None
    language: str | None = None
    status: EvaluationStatus | None = None
    preference: Preference | None = None
    display_preference: DisplayPreference | None = None
    confidence: ConfidenceLevel | None = None
    submitted_from: datetime | None = None
    submitted_to: datetime | None = None
    search: str | None = None


def _display_preference_clause(choice: DisplayPreference):
    """SQL equivalent of to_display(): left/right depend on the stored presented order."""
    if choice not in (DisplayPreference.LEFT_BETTER, DisplayPreference.RIGHT_BETTER):
        return Evaluation.preference == Preference(choice.value)
    left_wins = choice is DisplayPreference.LEFT_BETTER
    a_on_left = Evaluation.presented_order == PresentedOrder.AB
    a_wins = Evaluation.preference == Preference.A_BETTER
    b_wins = Evaluation.preference == Preference.B_BETTER
    if left_wins:
        return or_(and_(a_on_left, a_wins), and_(~a_on_left, b_wins))
    return or_(and_(a_on_left, b_wins), and_(~a_on_left, a_wins))


def list_evaluations(
    db: Session, viewer: User, f: EvaluationFilters, *, sort: str, offset: int, limit: int
) -> tuple[list[Evaluation], int]:
    is_reviewer = viewer.has_role_at_least(UserRole.REVIEWER)
    if not is_reviewer and f.preference is not None:
        raise PermissionDeniedError(
            "Evaluators filter by display_preference; canonical A/B preference is hidden"
        )

    # Query-string datetimes without an offset are interpreted as UTC.
    for name in ("submitted_from", "submitted_to"):
        value = getattr(f, name)
        if value is not None and value.tzinfo is None:
            setattr(f, name, value.replace(tzinfo=UTC))

    query = _base_query()
    if not is_reviewer:
        query = query.where(Evaluation.evaluator_id == viewer.id)
    elif f.evaluator_id:
        query = query.where(Evaluation.evaluator_id == f.evaluator_id)

    conditions = [
        (f.project_id, lambda: EvaluationTask.project_id == f.project_id),
        (f.task_id, lambda: Evaluation.task_id == f.task_id),
        (f.category, lambda: EvaluationTask.category == f.category.lower()),
        (f.language, lambda: EvaluationTask.language == f.language),
        (f.status, lambda: Evaluation.status == f.status),
        (f.preference, lambda: Evaluation.preference == f.preference),
        (f.display_preference, lambda: _display_preference_clause(f.display_preference)),
        (f.confidence, lambda: Evaluation.confidence == f.confidence.as_int),
        (f.submitted_from, lambda: Evaluation.submitted_at >= f.submitted_from),
        (f.submitted_to, lambda: Evaluation.submitted_at <= f.submitted_to),
    ]
    for value, clause in conditions:
        if value is not None:
            query = query.where(clause())
    if f.search:
        term = f.search.strip()
        query = query.where(
            or_(
                Evaluation.explanation.icontains(term, autoescape=True),
                EvaluationTask.external_id.icontains(term, autoescape=True),
                EvaluationTask.prompt.icontains(term, autoescape=True),
            )
        )

    descending = sort.startswith("-")
    column = SORTABLE.get(sort.lstrip("-"))
    if column is None:
        raise DomainValidationError(
            f"Cannot sort by '{sort}'", details={"allowed": sorted(SORTABLE)}
        )
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    items = db.scalars(
        query.order_by(column.desc() if descending else column.asc(), Evaluation.id)
        .offset(offset)
        .limit(limit)
    ).unique()
    return list(items), total
