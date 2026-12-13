import uuid

from pydantic import BaseModel

from app.evaluation.blinding import DisplayPreference, Side
from app.models.enums import AssignmentStatus, ConfidenceLevel
from app.schemas.project import CriterionRead


class WorkspaceResponse(BaseModel):
    """One side of the comparison. `model_name` is None while identities are hidden."""

    side: Side
    label: str
    content: str
    model_name: str | None


class WorkspaceTask(BaseModel):
    prompt: str
    category: str
    language: str
    instructions: str
    reference_answer: str | None
    reference_sources: list[str]


class SubmittedScore(BaseModel):
    criterion_key: str
    side: Side
    score: int | None
    not_applicable: bool
    justification: str | None


class SubmittedEvaluation(BaseModel):
    evaluation_id: uuid.UUID
    preference: DisplayPreference
    explanation: str
    confidence: ConfidenceLevel
    overall_score_left: float | None
    overall_score_right: float | None
    scores: list[SubmittedScore]


class ScoringSettings(BaseModel):
    """Lets the client preview the same aggregation the server applies on submit."""

    safety_gate_threshold: int
    safety_gate_cap: float


class WorkspaceView(BaseModel):
    assignment_id: uuid.UUID
    project_id: uuid.UUID
    project_name: str
    blind_mode: bool
    status: AssignmentStatus
    task: WorkspaceTask
    left: WorkspaceResponse
    right: WorkspaceResponse
    criteria: list[CriterionRead]
    scoring: ScoringSettings
    submitted: SubmittedEvaluation | None = None
