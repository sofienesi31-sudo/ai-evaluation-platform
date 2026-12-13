"""The record format accepted by dataset import (one object per task)."""

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.task import MAX_TEXT, normalise_category, validate_language


class DatasetRecord(BaseModel):
    """One evaluation task. Unknown fields are rejected so typos are not silently lost."""

    model_config = ConfigDict(extra="forbid")

    task_id: str = Field(min_length=1, max_length=128)
    prompt: str = Field(min_length=1, max_length=MAX_TEXT)
    response_a: str = Field(min_length=1, max_length=MAX_TEXT)
    response_b: str = Field(min_length=1, max_length=MAX_TEXT)
    model_a: str = Field(default="unspecified", min_length=1, max_length=120)
    model_b: str = Field(default="unspecified", min_length=1, max_length=120)
    category: str
    language: str
    reference_answer: str | None = Field(default=None, max_length=MAX_TEXT)
    reference_sources: list[str] = Field(default_factory=list, max_length=20)
    instructions: str = Field(default="", max_length=10_000)
    metadata: dict = Field(default_factory=dict)

    @field_validator("task_id")
    @classmethod
    def _task_id(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("must not be blank")
        return value

    @field_validator("category")
    @classmethod
    def _category(cls, value: str) -> str:
        return normalise_category(value)

    @field_validator("language")
    @classmethod
    def _language(cls, value: str) -> str:
        return validate_language(value)
