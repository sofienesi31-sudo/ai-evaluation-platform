"""Import every model so Base.metadata is complete (used by Alembic and tests)."""

from app.models.adjudication import Adjudication
from app.models.assignment import AnnotatorAssignment
from app.models.dataset import Dataset
from app.models.enums import (
    AssignmentStatus,
    ConfidenceLevel,
    DatasetFormat,
    EvaluationStatus,
    Preference,
    PresentedOrder,
    ResponseSlot,
    TaskStatus,
    UserRole,
)
from app.models.evaluation import CriterionScore, Evaluation
from app.models.project import EvaluationCriterion, Project
from app.models.task import EvaluationTask, Response
from app.models.user import User

__all__ = [
    "Adjudication",
    "AnnotatorAssignment",
    "AssignmentStatus",
    "ConfidenceLevel",
    "CriterionScore",
    "Dataset",
    "DatasetFormat",
    "Evaluation",
    "EvaluationCriterion",
    "EvaluationStatus",
    "EvaluationTask",
    "Preference",
    "PresentedOrder",
    "Project",
    "Response",
    "ResponseSlot",
    "TaskStatus",
    "User",
    "UserRole",
]
