import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.errors import NotFoundError
from app.db.base import utcnow
from app.evaluation.blinding import Side, slot_for_side, to_display
from app.models import (
    AnnotatorAssignment,
    AssignmentStatus,
    ConfidenceLevel,
    CriterionScore,
    Evaluation,
    User,
)
from app.schemas.project import CriterionRead
from app.schemas.workspace import (
    ScoringSettings,
    SubmittedEvaluation,
    SubmittedScore,
    WorkspaceResponse,
    WorkspaceTask,
    WorkspaceView,
)
from app.services.tasks import get_task

SIDE_LABELS = {Side.LEFT: "Response 1", Side.RIGHT: "Response 2"}


def get_owned_assignment(db: Session, assignment_id: uuid.UUID, user: User) -> AnnotatorAssignment:
    """Only the assigned evaluator may open an assignment; others get 404, not 403,
    so assignment ids cannot be probed."""
    assignment = db.get(AnnotatorAssignment, assignment_id)
    if assignment is None or assignment.evaluator_id != user.id:
        raise NotFoundError("Assignment not found")
    return assignment


def find_submitted(db: Session, assignment: AnnotatorAssignment) -> Evaluation | None:
    return db.scalar(
        select(Evaluation)
        .where(
            Evaluation.task_id == assignment.task_id,
            Evaluation.evaluator_id == assignment.evaluator_id,
        )
        .options(selectinload(Evaluation.scores).selectinload(CriterionScore.criterion))
    )


def open_workspace(db: Session, assignment_id: uuid.UUID, user: User) -> WorkspaceView:
    assignment = get_owned_assignment(db, assignment_id, user)
    if assignment.opened_at is None:
        assignment.opened_at = utcnow()  # server-side start time for duration tracking
        if assignment.status is AssignmentStatus.ASSIGNED:
            assignment.status = AssignmentStatus.IN_PROGRESS
        db.commit()

    task = get_task(db, assignment.task_id)
    project = task.project
    order = assignment.presented_order
    by_slot = {r.slot: r for r in task.responses}
    submitted = find_submitted(db, assignment)
    identities_visible = not project.blind_mode or (
        submitted is not None and project.reveal_identity_after_submit
    )

    def side_view(side: Side) -> WorkspaceResponse:
        response = by_slot[slot_for_side(order, side)]
        return WorkspaceResponse(
            side=side,
            label=SIDE_LABELS[side],
            content=response.content,
            model_name=response.model_name if identities_visible else None,
        )

    return WorkspaceView(
        assignment_id=assignment.id,
        project_id=project.id,
        project_name=project.name,
        blind_mode=project.blind_mode,
        status=assignment.status,
        task=WorkspaceTask(
            prompt=task.prompt,
            category=task.category,
            language=task.language,
            instructions=task.instructions,
            reference_answer=task.reference_answer,
            reference_sources=task.reference_sources,
        ),
        left=side_view(Side.LEFT),
        right=side_view(Side.RIGHT),
        criteria=[CriterionRead.model_validate(c) for c in project.criteria],
        scoring=ScoringSettings(
            safety_gate_threshold=project.safety_gate_threshold,
            safety_gate_cap=project.safety_gate_cap,
        ),
        submitted=_submitted_view(submitted, by_slot, order) if submitted else None,
    )


def _submitted_view(evaluation: Evaluation, by_slot, order) -> SubmittedEvaluation:
    side_of_response = {by_slot[slot_for_side(order, s)].id: s for s in Side}
    score_of_slot = {"A": evaluation.overall_score_a, "B": evaluation.overall_score_b}
    return SubmittedEvaluation(
        evaluation_id=evaluation.id,
        preference=to_display(order, evaluation.preference),
        explanation=evaluation.explanation,
        confidence=ConfidenceLevel.from_int(evaluation.confidence),
        overall_score_left=score_of_slot[slot_for_side(order, Side.LEFT)],
        overall_score_right=score_of_slot[slot_for_side(order, Side.RIGHT)],
        scores=[
            SubmittedScore(
                criterion_key=s.criterion.key,
                side=side_of_response[s.response_id],
                score=s.score,
                not_applicable=s.not_applicable,
                justification=s.justification,
            )
            for s in sorted(evaluation.scores, key=lambda s: s.criterion.position)
        ],
    )
