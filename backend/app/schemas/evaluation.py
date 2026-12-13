import uuid
from datetime import datetime

from pydantic import BaseModel, Field, field_validator, model_validator

from app.evaluation.blinding import DisplayPreference, Side
from app.models.enums import ConfidenceLevel, EvaluationStatus, Preference, ResponseSlot

MIN_EXPLANATION_CHARS = 40


class ScoreIn(BaseModel):
    criterion_key: str = Field(max_length=64)
    side: Side
    score: int | None = Field(default=None, ge=1, le=5)
    not_applicable: bool = False
    justification: str | None = Field(default=None, max_length=5000)

    @field_validator("justification")
    @classmethod
    def _blank_to_none(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None

    @model_validator(mode="after")
    def _score_xor_na(self) -> "ScoreIn":
        if self.not_applicable == (self.score is not None):
            raise ValueError("give either a score (1-5) or not_applicable=true, not both")
        return self


class EvaluationSubmit(BaseModel):
    assignment_id: uuid.UUID
    preference: DisplayPreference
    explanation: str = Field(max_length=10_000)
    confidence: ConfidenceLevel
    scores: list[ScoreIn] = Field(min_length=1, max_length=80)

    @field_validator("explanation")
    @classmethod
    def _explanation_is_substantive(cls, value: str) -> str:
        value = value.strip()
        if len(value) < MIN_EXPLANATION_CHARS:
            raise ValueError(
                f"explain your decision in at least {MIN_EXPLANATION_CHARS} characters, "
                "naming specific strengths, errors or missing information"
            )
        return value


class ScoreRead(BaseModel):
    criterion_key: str
    criterion_name: str
    side: Side
    slot: ResponseSlot | None = Field(description="Canonical slot; hidden from blinded viewers")
    score: int | None
    not_applicable: bool
    justification: str | None


class QCFlag(BaseModel):
    rule: str
    message: str


class ReviewRequest(BaseModel):
    note: str | None = Field(default=None, max_length=2000)


class EvaluationRead(BaseModel):
    """An evaluation, rendered for a specific viewer.

    `display_*` fields are relative to what the evaluator saw (left/right) and are always
    present. Canonical fields (`preference`, `overall_score_a/b`, `model_*`) are null for
    an evaluator while the project keeps identities hidden.
    """

    id: uuid.UUID
    task_id: uuid.UUID
    task_external_id: str | None
    project_id: uuid.UUID
    category: str
    language: str
    evaluator_id: uuid.UUID
    evaluator_name: str
    status: EvaluationStatus
    confidence: ConfidenceLevel
    display_preference: DisplayPreference
    overall_score_left: float | None
    overall_score_right: float | None
    preference: Preference | None
    overall_score_a: float | None
    overall_score_b: float | None
    model_left: str | None
    model_right: str | None
    explanation: str
    submitted_at: datetime
    duration_seconds: float | None
    qc_flags: list[QCFlag]
    reviewed_by_name: str | None = None
    reviewed_at: datetime | None = None
    review_note: str | None = None


class EvaluationDetail(EvaluationRead):
    scores: list[ScoreRead]
