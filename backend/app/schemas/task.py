import re
import uuid
from datetime import datetime

from pydantic import BaseModel, Field, field_validator, model_validator

from app.models.enums import ResponseSlot, TaskStatus
from app.schemas.common import ORMModel

_CATEGORY_RE = re.compile(r"^[a-z][a-z0-9_]{0,63}$")
# Pragmatic BCP-47 subset: language[-script][-region], e.g. en, ar, fr-CA, zh-Hant.
_LANGUAGE_RE = re.compile(r"^[a-z]{2,3}(-[A-Za-z]{4})?(-([A-Z]{2}|[0-9]{3}))?$")

MAX_TEXT = 100_000


def normalise_category(value: str) -> str:
    value = value.strip().lower().replace(" ", "_").replace("-", "_")
    if not _CATEGORY_RE.match(value):
        raise ValueError("must be a short lower_snake_case label, e.g. 'python_coding'")
    return value


def validate_language(value: str) -> str:
    value = value.strip()
    if not _LANGUAGE_RE.match(value):
        raise ValueError("must be a BCP-47 language tag such as 'en', 'ar' or 'fr-CA'")
    return value


class ResponseIn(BaseModel):
    slot: ResponseSlot
    model_name: str = Field(min_length=1, max_length=120)
    content: str = Field(min_length=1, max_length=MAX_TEXT)


class TaskFields(BaseModel):
    prompt: str = Field(min_length=1, max_length=MAX_TEXT)
    category: str
    language: str
    reference_answer: str | None = Field(default=None, max_length=MAX_TEXT)
    reference_sources: list[str] = Field(default_factory=list, max_length=20)
    instructions: str = Field(default="", max_length=10_000)
    extra: dict = Field(default_factory=dict)

    @field_validator("category")
    @classmethod
    def _category(cls, v: str) -> str:
        return normalise_category(v)

    @field_validator("language")
    @classmethod
    def _language(cls, v: str) -> str:
        return validate_language(v)


class TaskCreate(TaskFields):
    project_id: uuid.UUID
    external_id: str | None = Field(default=None, max_length=128)
    responses: list[ResponseIn] = Field(min_length=2, max_length=2)

    @model_validator(mode="after")
    def _one_response_per_slot(self) -> "TaskCreate":
        if {r.slot for r in self.responses} != {ResponseSlot.A, ResponseSlot.B}:
            raise ValueError("responses must contain exactly one 'A' and one 'B'")
        return self


class TaskUpdate(BaseModel):
    prompt: str | None = Field(default=None, min_length=1, max_length=MAX_TEXT)
    category: str | None = None
    language: str | None = None
    reference_answer: str | None = Field(default=None, max_length=MAX_TEXT)
    reference_sources: list[str] | None = Field(default=None, max_length=20)
    instructions: str | None = Field(default=None, max_length=10_000)
    extra: dict | None = None

    @field_validator("category")
    @classmethod
    def _category(cls, v: str | None) -> str | None:
        return None if v is None else normalise_category(v)

    @field_validator("language")
    @classmethod
    def _language(cls, v: str | None) -> str | None:
        return None if v is None else validate_language(v)


class ResponseRead(ORMModel):
    id: uuid.UUID
    slot: ResponseSlot
    model_name: str
    content: str


class TaskSummary(ORMModel):
    id: uuid.UUID
    project_id: uuid.UUID
    dataset_id: uuid.UUID | None
    external_id: str | None
    prompt: str
    category: str
    language: str
    status: TaskStatus
    created_at: datetime


class TaskRead(TaskSummary):
    reference_answer: str | None
    reference_sources: list[str]
    instructions: str
    extra: dict
    responses: list[ResponseRead]
    updated_at: datetime
