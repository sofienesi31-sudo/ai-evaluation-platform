import uuid
from datetime import datetime

from pydantic import BaseModel

from app.models.enums import DatasetFormat


class DatasetRead(BaseModel):
    id: uuid.UUID
    project_id: uuid.UUID
    name: str
    description: str
    source_filename: str | None
    source_format: DatasetFormat
    is_synthetic: bool
    task_count: int
    evaluated_task_count: int
    evaluation_count: int
    imported_by_name: str | None
    created_at: datetime


class ImportErrorItem(BaseModel):
    location: str
    message: str


class ImportSummary(BaseModel):
    dry_run: bool
    record_count: int
    categories: dict[str, int]
    languages: dict[str, int]
    dataset: DatasetRead | None = None
