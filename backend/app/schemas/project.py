import re
import uuid
from datetime import datetime

from pydantic import BaseModel, Field, field_validator, model_validator

from app.quality.rules import QCConfig
from app.schemas.common import ORMModel

_KEY_RE = re.compile(r"^[a-z][a-z0-9_]{1,63}$")


class ProjectBase(BaseModel):
    description: str = Field(default="", max_length=5000)
    blind_mode: bool = True
    reveal_identity_after_submit: bool = False
    annotations_per_task: int = Field(default=1, ge=1, le=10)
    safety_gate_threshold: int = Field(default=2, ge=0, le=5)
    safety_gate_cap: float = Field(default=25.0, ge=0, le=100)
    qc_config: QCConfig = Field(default_factory=QCConfig)


class ProjectCreate(ProjectBase):
    name: str = Field(min_length=1, max_length=200)


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=5000)
    blind_mode: bool | None = None
    reveal_identity_after_submit: bool | None = None
    annotations_per_task: int | None = Field(default=None, ge=1, le=10)
    safety_gate_threshold: int | None = Field(default=None, ge=0, le=5)
    safety_gate_cap: float | None = Field(default=None, ge=0, le=100)
    qc_config: QCConfig | None = Field(
        default=None, description="Replaces the whole QC config; omitted keys take defaults"
    )


class ProjectRead(ProjectBase, ORMModel):
    id: uuid.UUID
    name: str
    created_at: datetime
    updated_at: datetime


class CriterionIn(BaseModel):
    key: str = Field(description="Stable identifier, lower_snake_case")
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=2000)
    guidelines: str = Field(default="", max_length=10000)
    score_anchors: dict[str, str] = Field(default_factory=dict)
    weight: float = Field(gt=0, le=100)
    allow_na: bool = False

    @field_validator("key")
    @classmethod
    def _key_format(cls, value: str) -> str:
        if not _KEY_RE.match(value):
            raise ValueError("must be lower_snake_case, 2-64 chars, starting with a letter")
        return value

    @field_validator("score_anchors")
    @classmethod
    def _anchor_keys(cls, value: dict[str, str]) -> dict[str, str]:
        invalid = set(value) - {"1", "2", "3", "4", "5"}
        if invalid:
            raise ValueError(f"anchor keys must be '1'..'5', got {sorted(invalid)}")
        return value


class CriteriaReplace(BaseModel):
    criteria: list[CriterionIn] = Field(min_length=1, max_length=20)

    @model_validator(mode="after")
    def _unique_keys(self) -> "CriteriaReplace":
        keys = [c.key for c in self.criteria]
        duplicates = sorted({k for k in keys if keys.count(k) > 1})
        if duplicates:
            raise ValueError(f"duplicate criterion keys: {duplicates}")
        return self


class CriterionRead(ORMModel):
    id: uuid.UUID
    key: str
    name: str
    description: str
    guidelines: str
    score_anchors: dict[str, str]
    weight: float
    allow_na: bool
    position: int
