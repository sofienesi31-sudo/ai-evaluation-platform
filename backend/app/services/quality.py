"""Run quality-control rules on a new evaluation and let reviewers clear flags."""

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.core.errors import NotFoundError
from app.db.base import utcnow
from app.evaluation.blinding import Side, side_for_slot
from app.models import CriterionScore, Evaluation, EvaluationStatus, PresentedOrder, User
from app.quality.rules import History, QCConfig, SideScores, Submission, run_rules
from app.schemas.evaluation import EvaluationSubmit

DURATION_HISTORY = 200


def _vector(e: Evaluation) -> SideScores:
    return tuple(
        sorted(
            (s.criterion.key, side_for_slot(e.presented_order, s.response.slot).value, s.score)
            for s in e.scores
        )
    )


def load_history(db: Session, evaluator_id: uuid.UUID, cfg: QCConfig) -> History:
    recent = list(
        db.execute(
            select(Evaluation.duration_seconds, Evaluation.explanation)
            .where(Evaluation.evaluator_id == evaluator_id)
            .order_by(Evaluation.submitted_at.desc(), Evaluation.id)
            .limit(DURATION_HISTORY)
        )
    )
    vectors = []
    if cfg.repetitive:
        latest = db.scalars(
            select(Evaluation)
            .where(Evaluation.evaluator_id == evaluator_id)
            .order_by(Evaluation.submitted_at.desc(), Evaluation.id)
            .limit(cfg.straightline_run - 1)
            .options(
                selectinload(Evaluation.scores).joinedload(CriterionScore.criterion),
                selectinload(Evaluation.scores).joinedload(CriterionScore.response),
            )
        ).all()
        vectors = [_vector(e) for e in latest]
    return History(
        durations=[d for d, _ in recent if d is not None],
        explanations=[text for _, text in recent],
        vectors=vectors,
    )


def quality_flags(
    db: Session,
    *,
    evaluator: User,
    config: dict,
    data: EvaluationSubmit,
    order: PresentedOrder,
    preference: str,
    duration_seconds: float | None,
    overall_a: float | None,
    overall_b: float | None,
) -> list[dict]:
    cfg = QCConfig.model_validate(config or {})
    submission = Submission(
        duration_seconds=duration_seconds,
        explanation=data.explanation,
        preference=preference,
        left_is_a=order is PresentedOrder.AB,
        overall_a=overall_a,
        overall_b=overall_b,
        scores=tuple(
            (item.criterion_key, Side(item.side).value, item.score, item.justification)
            for item in data.scores
        ),
    )
    return run_rules(submission, load_history(db, evaluator.id, cfg), cfg)


def review_evaluation(
    db: Session, evaluation_id: uuid.UUID, reviewer: User, note: str | None
) -> Evaluation:
    evaluation = db.scalar(
        select(Evaluation)
        .where(Evaluation.id == evaluation_id)
        .options(joinedload(Evaluation.task))
    )
    if evaluation is None:
        raise NotFoundError("Evaluation not found")
    evaluation.status = EvaluationStatus.REVIEWED
    evaluation.reviewed_by_id = reviewer.id
    evaluation.reviewed_at = utcnow()
    evaluation.review_note = (note or "").strip() or None
    db.commit()
    return evaluation
