"""Load evaluation data for analytics and exports, scoped by the same filters."""

import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta

from sqlalchemy import Select, and_, distinct, select
from sqlalchemy.orm import Session, aliased

from app.analytics.agreement import CriterionRating, Rating, agreement_report
from app.analytics.metrics import EvalRow, ScoreRow, build_report
from app.models import (
    Adjudication,
    CriterionScore,
    Evaluation,
    EvaluationCriterion,
    EvaluationTask,
    Response,
    ResponseSlot,
    User,
)


@dataclass
class AnalyticsFilters:
    project_id: uuid.UUID | None = None
    dataset_id: uuid.UUID | None = None
    category: str | None = None
    language: str | None = None
    evaluator_id: uuid.UUID | None = None
    date_from: date | None = None  # inclusive, UTC
    date_to: date | None = None  # inclusive, UTC


def apply_filters(query: Select, f: AnalyticsFilters) -> Select:
    """Restrict a query that already joins Evaluation and EvaluationTask."""
    conditions = [
        (f.project_id, lambda: EvaluationTask.project_id == f.project_id),
        (f.dataset_id, lambda: EvaluationTask.dataset_id == f.dataset_id),
        (f.category, lambda: EvaluationTask.category == f.category.strip().lower()),
        (f.language, lambda: EvaluationTask.language == f.language),
        (f.evaluator_id, lambda: Evaluation.evaluator_id == f.evaluator_id),
        (
            f.date_from,
            lambda: Evaluation.submitted_at >= datetime.combine(f.date_from, time.min, UTC),
        ),
        (
            f.date_to,
            lambda: (
                Evaluation.submitted_at
                < datetime.combine(f.date_to + timedelta(days=1), time.min, UTC)
            ),
        ),
    ]
    for value, clause in conditions:
        if value is not None:
            query = query.where(clause())
    return query


def scoped_evaluation_ids(f: AnalyticsFilters) -> Select:
    base = select(Evaluation.id).join(EvaluationTask, Evaluation.task_id == EvaluationTask.id)
    return apply_filters(base, f)


def load_rows(db: Session, f: AnalyticsFilters) -> list[EvalRow]:
    resp_a, resp_b = aliased(Response), aliased(Response)
    query = (
        select(
            Evaluation.id,
            Evaluation.task_id,
            Evaluation.evaluator_id,
            User.full_name,
            Evaluation.preference,
            Evaluation.confidence,
            Evaluation.duration_seconds,
            Evaluation.overall_score_a,
            Evaluation.overall_score_b,
            resp_a.model_name,
            resp_b.model_name,
            EvaluationTask.category,
            EvaluationTask.language,
            Evaluation.submitted_at,
            Evaluation.status,
            Evaluation.qc_flags,
        )
        .join(EvaluationTask, Evaluation.task_id == EvaluationTask.id)
        .join(User, User.id == Evaluation.evaluator_id)
        .join(resp_a, and_(resp_a.task_id == EvaluationTask.id, resp_a.slot == ResponseSlot.A))
        .join(resp_b, and_(resp_b.task_id == EvaluationTask.id, resp_b.slot == ResponseSlot.B))
    )
    return [
        EvalRow(
            evaluation_id=str(row[0]),
            task_id=str(row[1]),
            evaluator_id=str(row[2]),
            evaluator_name=row[3],
            preference=str(row[4]),
            confidence=row[5],
            duration_seconds=row[6],
            overall_a=row[7],
            overall_b=row[8],
            model_a=row[9],
            model_b=row[10],
            category=row[11],
            language=row[12],
            submitted_on=row[13].astimezone(UTC).date(),
            status=str(row[14]),
            qc_rules=tuple(f.get("rule", "") for f in row[15] or []),
        )
        for row in db.execute(apply_filters(query, f))
    ]


def load_scores(db: Session, f: AnalyticsFilters) -> list[ScoreRow]:
    query = (
        select(
            EvaluationCriterion.key,
            EvaluationCriterion.name,
            EvaluationCriterion.position,
            Response.model_name,
            CriterionScore.score,
        )
        .join(EvaluationCriterion, CriterionScore.criterion_id == EvaluationCriterion.id)
        .join(Response, CriterionScore.response_id == Response.id)
        .where(CriterionScore.evaluation_id.in_(scoped_evaluation_ids(f)))
    )
    return [ScoreRow(*row) for row in db.execute(query)]


def available_filters(db: Session, project_id: uuid.UUID | None) -> dict:
    """Categories and languages that exist among the tasks in scope (for filter menus)."""

    def distinct_values(column) -> list[str]:
        query = select(distinct(column))
        if project_id:
            query = query.where(EvaluationTask.project_id == project_id)
        return sorted(v for v in db.scalars(query) if v)

    return {
        "categories": distinct_values(EvaluationTask.category),
        "languages": distinct_values(EvaluationTask.language),
    }


def report(db: Session, f: AnalyticsFilters) -> dict:
    return {
        **build_report(load_rows(db, f), load_scores(db, f)),
        "available": available_filters(db, f.project_id),
        "generated_at": datetime.now(UTC),
    }


def agreement(db: Session, f: AnalyticsFilters) -> dict:
    rows = load_rows(db, f)
    ratings = [Rating(r.task_id, r.evaluator_id, r.evaluator_name, r.preference) for r in rows]
    scope = scoped_evaluation_ids(f)
    criterion_rows = db.execute(
        select(
            Evaluation.task_id,
            Evaluation.evaluator_id,
            EvaluationCriterion.key,
            EvaluationCriterion.name,
            EvaluationCriterion.position,
            Response.slot,
            CriterionScore.score,
        )
        .join(Evaluation, CriterionScore.evaluation_id == Evaluation.id)
        .join(EvaluationCriterion, CriterionScore.criterion_id == EvaluationCriterion.id)
        .join(Response, CriterionScore.response_id == Response.id)
        .where(CriterionScore.evaluation_id.in_(scope))
    )
    scores = [
        CriterionRating(str(t), str(e), key, name, pos, slot.value, score)
        for t, e, key, name, pos, slot, score in criterion_rows
    ]
    task_ids = {r.task_id for r in rows}
    final = {
        str(task_id): pref.value
        for task_id, pref in db.execute(
            select(Adjudication.task_id, Adjudication.final_preference).where(
                Adjudication.task_id.in_([uuid.UUID(t) for t in task_ids])
            )
        )
    }
    return {**agreement_report(ratings, scores, final), "generated_at": datetime.now(UTC)}
