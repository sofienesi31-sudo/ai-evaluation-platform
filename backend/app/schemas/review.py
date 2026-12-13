"""Schemas for agreement, disagreement review and adjudication."""

import uuid
from datetime import datetime

from pydantic import BaseModel, Field, field_validator

from app.models.enums import Preference, TaskStatus
from app.schemas.evaluation import EvaluationDetail

MIN_RATIONALE = 20


class EvaluatorRef(BaseModel):
    id: str
    name: str


class PairAgreement(BaseModel):
    evaluator_a: EvaluatorRef
    evaluator_b: EvaluatorRef
    shared_tasks: int
    raw_agreement: float | None
    kappa: float | None
    interpretation: str | None
    status: str  # ok | insufficient_data | undefined


class FleissResult(BaseModel):
    value: float | None
    interpretation: str | None
    raters_per_task: int | None
    tasks_included: int
    tasks_excluded: int


class RawAgreement(BaseModel):
    value: float | None
    tasks: int


class CriterionAgreement(BaseModel):
    key: str
    name: str
    position: int
    pairs: int
    mean_abs_difference: float | None
    within_one_point: float | None


class AdjudicationMatch(BaseModel):
    evaluator_id: str
    name: str
    tasks: int
    matches: int
    match_rate: float | None


class AgreementReport(BaseModel):
    tasks_with_multiple_ratings: int
    raw_agreement: RawAgreement
    fleiss: FleissResult
    pairs: list[PairAgreement]
    criteria: list[CriterionAgreement]
    adjudication: list[AdjudicationMatch]
    min_shared_tasks: int
    generated_at: datetime


class SpreadRead(BaseModel):
    criterion_key: str
    criterion_name: str
    slot: str
    low: int
    high: int


class AdjudicationRead(BaseModel):
    final_preference: Preference
    rationale: str
    adjudicator_name: str
    created_at: datetime
    updated_at: datetime


class AdjudicationIn(BaseModel):
    final_preference: Preference
    rationale: str = Field(max_length=5000)

    @field_validator("rationale")
    @classmethod
    def _rationale(cls, value: str) -> str:
        value = value.strip()
        if len(value) < MIN_RATIONALE:
            raise ValueError(f"must be at least {MIN_RATIONALE} characters")
        return value


class DisagreementSummary(BaseModel):
    task_id: uuid.UUID
    task_external_id: str | None
    project_id: uuid.UUID
    category: str
    language: str
    prompt_preview: str
    evaluations: int
    preferences: dict[str, int]
    reasons: list[str]
    severity: int
    widest_spread: SpreadRead | None
    adjudication: AdjudicationRead | None


class DisagreementCounts(BaseModel):
    open: int
    resolved: int
    tasks_with_multiple_evaluations: int


class DisagreementPage(BaseModel):
    items: list[DisagreementSummary]
    total: int
    page: int
    page_size: int
    pages: int
    counts: DisagreementCounts


class ResponseFull(BaseModel):
    slot: str
    model_name: str
    content: str


class DisagreementDetail(BaseModel):
    task_id: uuid.UUID
    task_external_id: str | None
    project_id: uuid.UUID
    project_name: str
    status: TaskStatus
    prompt: str
    instructions: str
    reference_answer: str | None
    category: str
    language: str
    responses: list[ResponseFull]
    reasons: list[str]
    spreads: list[SpreadRead]
    evaluations: list[EvaluationDetail]
    adjudication: AdjudicationRead | None
    spread_threshold: int
