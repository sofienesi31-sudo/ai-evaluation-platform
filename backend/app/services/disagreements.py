"""Find tasks whose evaluators disagree, and record a reviewer's adjudication."""

import uuid
from collections import Counter, defaultdict
from dataclasses import dataclass

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.core.errors import DomainValidationError, NotFoundError, PermissionDeniedError
from app.models import (
    Adjudication,
    CriterionScore,
    Evaluation,
    EvaluationTask,
    Preference,
    TaskStatus,
    User,
)
from app.services import evaluations as evaluation_service

# Two evaluators scoring the same response 3+ points apart on one criterion (e.g. 2 vs 5)
# is treated as a disagreement worth a look, even when their overall preferences match.
SPREAD_THRESHOLD = 3
SEVERITY = {"conflict": 3, "split": 2, "score_spread": 1}


@dataclass
class Spread:
    criterion_key: str
    criterion_name: str
    position: int
    slot: str
    low: int
    high: int

    @property
    def size(self) -> int:
        return self.high - self.low


def classify(preferences: list[str]) -> str | None:
    """`conflict`: some evaluators preferred A and others B. `split`: any other mix."""
    distinct = set(preferences)
    if {Preference.A_BETTER.value, Preference.B_BETTER.value} <= distinct:
        return "conflict"
    return "split" if len(distinct) > 1 else None


def score_spreads(evaluations: list[Evaluation]) -> list[Spread]:
    """Largest-first spreads per (criterion, response) across evaluators, ignoring N/A."""
    cells: dict[tuple[str, str], list[int]] = defaultdict(list)
    meta: dict[str, tuple[str, int]] = {}
    for e in evaluations:
        for s in e.scores:
            meta[s.criterion.key] = (s.criterion.name, s.criterion.position)
            if s.score is not None:
                cells[(s.criterion.key, s.response.slot.value)].append(s.score)
    spreads = [
        Spread(key, meta[key][0], meta[key][1], slot, min(values), max(values))
        for (key, slot), values in cells.items()
        if len(values) >= 2
    ]
    return sorted(spreads, key=lambda s: (-s.size, s.position, s.slot))


def _evaluations_by_task(db: Session, project_id: uuid.UUID | None) -> dict:
    multi = select(Evaluation.task_id).group_by(Evaluation.task_id).having(func.count() >= 2)
    if project_id:
        multi = multi.join(EvaluationTask, Evaluation.task_id == EvaluationTask.id).where(
            EvaluationTask.project_id == project_id
        )
    evaluations = db.scalars(
        select(Evaluation)
        .where(Evaluation.task_id.in_(multi))
        .options(
            joinedload(Evaluation.task),
            selectinload(Evaluation.scores).joinedload(CriterionScore.criterion),
            selectinload(Evaluation.scores).joinedload(CriterionScore.response),
        )
        .order_by(Evaluation.submitted_at)
    ).unique()
    grouped: dict[uuid.UUID, list[Evaluation]] = defaultdict(list)
    for e in evaluations:
        grouped[e.task_id].append(e)
    return grouped


def _adjudications(db: Session, task_ids) -> dict[uuid.UUID, tuple[Adjudication, str]]:
    if not task_ids:
        return {}
    rows = db.execute(
        select(Adjudication, User.full_name)
        .join(User, User.id == Adjudication.adjudicator_id)
        .where(Adjudication.task_id.in_(task_ids))
    ).all()
    return {a.task_id: (a, name) for a, name in rows}


def _adjudication_dict(entry: tuple[Adjudication, str] | None) -> dict | None:
    if entry is None:
        return None
    a, name = entry
    return {
        "final_preference": a.final_preference,
        "rationale": a.rationale,
        "adjudicator_name": name,
        "created_at": a.created_at,
        "updated_at": a.updated_at,
    }


def summarise(task: EvaluationTask, evaluations: list[Evaluation], adjudication) -> dict | None:
    preferences = [e.preference.value for e in evaluations]
    kind = classify(preferences)
    spreads = score_spreads(evaluations)
    widest = spreads[0] if spreads else None
    reasons = [kind] if kind else []
    if widest and widest.size >= SPREAD_THRESHOLD:
        reasons.append("score_spread")
    if not reasons:
        return None
    return {
        "task_id": task.id,
        "task_external_id": task.external_id,
        "project_id": task.project_id,
        "category": task.category,
        "language": task.language,
        "prompt_preview": task.prompt[:160],
        "evaluations": len(evaluations),
        "preferences": dict(Counter(preferences)),
        "reasons": reasons,
        "severity": max(SEVERITY[r] for r in reasons),
        "widest_spread": (
            {
                "criterion_key": widest.criterion_key,
                "criterion_name": widest.criterion_name,
                "slot": widest.slot,
                "low": widest.low,
                "high": widest.high,
            }
            if widest
            else None
        ),
        "adjudication": _adjudication_dict(adjudication),
    }


def list_disagreements(
    db: Session, *, project_id: uuid.UUID | None, status: str, offset: int, limit: int
) -> tuple[list[dict], int, dict]:
    grouped = _evaluations_by_task(db, project_id)
    adjudications = _adjudications(db, list(grouped))
    items = []
    for task_id, evaluations in grouped.items():
        summary = summarise(evaluations[0].task, evaluations, adjudications.get(task_id))
        if summary:
            items.append(summary)
    counts = {
        "open": sum(i["adjudication"] is None for i in items),
        "resolved": sum(i["adjudication"] is not None for i in items),
        "tasks_with_multiple_evaluations": len(grouped),
    }
    if status == "open":
        items = [i for i in items if i["adjudication"] is None]
    elif status == "resolved":
        items = [i for i in items if i["adjudication"] is not None]
    items.sort(
        key=lambda i: (
            -i["severity"],
            -(i["widest_spread"]["high"] - i["widest_spread"]["low"] if i["widest_spread"] else 0),
            i["task_external_id"] or "",
        )
    )
    return items[offset : offset + limit], len(items), counts


def disagreement_detail(db: Session, task_id: uuid.UUID, viewer: User) -> dict:
    task = db.scalar(
        select(EvaluationTask)
        .where(EvaluationTask.id == task_id)
        .options(selectinload(EvaluationTask.responses), joinedload(EvaluationTask.project))
    )
    if task is None:
        raise NotFoundError("Task not found")
    evaluations, _ = evaluation_service.list_evaluations(
        db,
        viewer,
        evaluation_service.EvaluationFilters(task_id=task_id),
        sort="submitted_at",
        offset=0,
        limit=100,
    )
    details = [
        evaluation_service.serialize(
            evaluation_service.get_evaluation(db, e.id, viewer), viewer, detail=True
        )
        for e in evaluations
    ]
    full = db.scalars(
        select(Evaluation)
        .where(Evaluation.task_id == task_id)
        .options(
            selectinload(Evaluation.scores).joinedload(CriterionScore.criterion),
            selectinload(Evaluation.scores).joinedload(CriterionScore.response),
        )
    ).all()
    spreads = score_spreads(list(full))
    return {
        "task_id": task.id,
        "task_external_id": task.external_id,
        "project_id": task.project_id,
        "project_name": task.project.name,
        "status": task.status,
        "prompt": task.prompt,
        "instructions": task.instructions,
        "reference_answer": task.reference_answer,
        "category": task.category,
        "language": task.language,
        "responses": sorted(
            (
                {"slot": r.slot, "model_name": r.model_name, "content": r.content}
                for r in task.responses
            ),
            key=lambda r: r["slot"],
        ),
        "reasons": (summarise(task, list(full), None) or {}).get("reasons", []),
        "spreads": [
            {
                "criterion_key": s.criterion_key,
                "criterion_name": s.criterion_name,
                "slot": s.slot,
                "low": s.low,
                "high": s.high,
            }
            for s in spreads
        ],
        "evaluations": details,
        "adjudication": _adjudication_dict(_adjudications(db, [task_id]).get(task_id)),
        "spread_threshold": SPREAD_THRESHOLD,
    }


def adjudicate(
    db: Session, task_id: uuid.UUID, reviewer: User, final: Preference, rationale: str
) -> Adjudication:
    task = db.get(EvaluationTask, task_id)
    if task is None:
        raise NotFoundError("Task not found")
    evaluator_ids = set(
        db.scalars(select(Evaluation.evaluator_id).where(Evaluation.task_id == task_id))
    )
    if not evaluator_ids:
        raise DomainValidationError("Only evaluated tasks can be adjudicated")
    if reviewer.id in evaluator_ids:
        raise PermissionDeniedError(
            "You evaluated this task, so another reviewer must adjudicate it"
        )
    adjudication = db.scalar(select(Adjudication).where(Adjudication.task_id == task_id))
    if adjudication is None:
        adjudication = Adjudication(
            task_id=task_id,
            adjudicator_id=reviewer.id,
            final_preference=final,
            rationale=rationale,
        )
        db.add(adjudication)
    else:  # a later decision replaces the earlier one; the latest adjudicator is recorded
        adjudication.adjudicator_id = reviewer.id
        adjudication.final_preference = final
        adjudication.rationale = rationale
    task.status = TaskStatus.REVIEWED
    db.commit()
    return adjudication
