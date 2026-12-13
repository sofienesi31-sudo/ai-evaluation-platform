"""Build export records for evaluations and datasets."""

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.core.errors import NotFoundError
from app.exports.writers import ExportFormat, to_csv, to_json, to_jsonl
from app.models import CriterionScore, Dataset, Evaluation, EvaluationTask
from app.services.analytics import AnalyticsFilters, scoped_evaluation_ids

EVALUATION_COLUMNS = [
    "evaluation_id",
    "project",
    "dataset",
    "task_id",
    "task_external_id",
    "category",
    "language",
    "evaluator_id",
    "evaluator_name",
    "submitted_at",
    "duration_seconds",
    "status",
    "presented_order",
    "preference",
    "confidence",
    "model_a",
    "model_b",
    "overall_score_a",
    "overall_score_b",
    "qc_flags",
    "reviewed_by",
    "review_note",
    "explanation",
]


def _evaluations(db: Session, f: AnalyticsFilters) -> list[Evaluation]:
    query = (
        select(Evaluation)
        .where(Evaluation.id.in_(scoped_evaluation_ids(f)))
        .options(
            joinedload(Evaluation.task).joinedload(EvaluationTask.project),
            joinedload(Evaluation.task).selectinload(EvaluationTask.responses),
            joinedload(Evaluation.evaluator),
            joinedload(Evaluation.reviewed_by),
            selectinload(Evaluation.scores).joinedload(CriterionScore.criterion),
            selectinload(Evaluation.scores).joinedload(CriterionScore.response),
        )
        .order_by(Evaluation.submitted_at, Evaluation.id)
    )
    return list(db.scalars(query).unique())


def evaluation_record(e: Evaluation, dataset_names: dict) -> dict:
    models = {r.slot.value: r.model_name for r in e.task.responses}
    scores = sorted(e.scores, key=lambda s: (s.criterion.position, s.response.slot))
    return {
        "evaluation_id": str(e.id),
        "project": e.task.project.name,
        "dataset": dataset_names.get(e.task.dataset_id),
        "task_id": str(e.task_id),
        "task_external_id": e.task.external_id,
        "category": e.task.category,
        "language": e.task.language,
        "evaluator_id": str(e.evaluator_id),
        "evaluator_name": e.evaluator.full_name,
        "submitted_at": e.submitted_at,
        "duration_seconds": e.duration_seconds,
        "status": e.status.value,
        "presented_order": e.presented_order.value,
        "preference": e.preference.value,
        "confidence": e.confidence,
        "model_a": models.get("A"),
        "model_b": models.get("B"),
        "overall_score_a": e.overall_score_a,
        "overall_score_b": e.overall_score_b,
        "qc_flags": list(e.qc_flags or []),
        "reviewed_by": e.reviewed_by.full_name if e.reviewed_by else None,
        "review_note": e.review_note,
        "explanation": e.explanation,
        "scores": [
            {
                "criterion": s.criterion.key,
                "response": s.response.slot.value,
                "score": s.score,
                "not_applicable": s.not_applicable,
                "justification": s.justification,
            }
            for s in scores
        ],
    }


def _flatten(record: dict, criterion_keys: list[str]) -> dict:
    row = {k: v for k, v in record.items() if k != "scores"}
    # CSV lists the rule names; JSON/JSONL keep each flag's full message.
    row["qc_flags"] = ";".join(sorted({f["rule"] for f in record["qc_flags"]}))
    for s in record["scores"]:
        row[f"{s['response'].lower()}_{s['criterion']}"] = (
            "NA" if s["not_applicable"] else s["score"]
        )
    for key in criterion_keys:
        row.setdefault(f"a_{key}", "")
        row.setdefault(f"b_{key}", "")
    return row


def export_evaluations(db: Session, f: AnalyticsFilters, fmt: ExportFormat) -> str:
    evaluations = _evaluations(db, f)
    dataset_ids = {e.task.dataset_id for e in evaluations if e.task.dataset_id}
    dataset_names = (
        dict(db.execute(select(Dataset.id, Dataset.name).where(Dataset.id.in_(dataset_ids))).all())
        if dataset_ids
        else {}
    )
    records = [evaluation_record(e, dataset_names) for e in evaluations]
    if fmt is ExportFormat.JSON:
        return to_json(records)
    if fmt is ExportFormat.JSONL:
        return to_jsonl(records)

    # CSV: one column per criterion and response; justifications are only in JSON/JSONL.
    order: dict[str, int] = {}
    for e in evaluations:
        for s in e.scores:
            order.setdefault(s.criterion.key, s.criterion.position)
    keys = sorted(order, key=lambda k: (order[k], k))
    columns = EVALUATION_COLUMNS + [f"{side}_{k}" for k in keys for side in ("a", "b")]
    return to_csv((_flatten(r, keys) for r in records), columns)


def export_dataset(db: Session, dataset_id: uuid.UUID, fmt: ExportFormat) -> tuple[Dataset, str]:
    """Export a dataset in the same format the importer accepts (round-trippable)."""
    dataset = db.get(Dataset, dataset_id)
    if dataset is None:
        raise NotFoundError("Dataset not found")
    tasks = db.scalars(
        select(EvaluationTask)
        .where(EvaluationTask.dataset_id == dataset_id)
        .options(selectinload(EvaluationTask.responses))
        .order_by(EvaluationTask.created_at, EvaluationTask.external_id)
    ).all()
    records = []
    for t in tasks:
        responses = {r.slot.value: r for r in t.responses}
        record = {
            "task_id": t.external_id or str(t.id),
            "prompt": t.prompt,
            "response_a": responses["A"].content,
            "response_b": responses["B"].content,
            "model_a": responses["A"].model_name,
            "model_b": responses["B"].model_name,
            "category": t.category,
            "language": t.language,
            "instructions": t.instructions,
            "metadata": t.extra or {},
        }
        if t.reference_answer:
            record["reference_answer"] = t.reference_answer
        if t.reference_sources:
            record["reference_sources"] = t.reference_sources
        records.append(record)
    return dataset, (to_json(records) if fmt is ExportFormat.JSON else to_jsonl(records))
