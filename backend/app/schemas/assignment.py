import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.models.enums import AssignmentStatus
from app.schemas.common import ORMModel


class AssignRequest(BaseModel):
    evaluator_ids: list[uuid.UUID] = Field(min_length=1, max_length=50)


class AssignmentRead(ORMModel):
    """Assignment as reviewers see it. Never includes the presented order."""

    id: uuid.UUID
    task_id: uuid.UUID
    evaluator_id: uuid.UUID
    status: AssignmentStatus
    created_at: datetime
    opened_at: datetime | None
    completed_at: datetime | None


class AssignResult(BaseModel):
    created: list[AssignmentRead]
    skipped_evaluator_ids: list[uuid.UUID] = Field(
        description="Evaluators who already had this task"
    )


class QueueItem(BaseModel):
    """An entry in an evaluator's own queue: enough to choose, nothing that unblinds."""

    assignment_id: uuid.UUID
    task_id: uuid.UUID
    project_id: uuid.UUID
    project_name: str
    category: str
    language: str
    prompt_preview: str
    status: AssignmentStatus
    assigned_at: datetime
