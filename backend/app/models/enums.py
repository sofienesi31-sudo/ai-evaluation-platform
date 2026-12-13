"""Enumerations shared by models, schemas and services."""

from enum import StrEnum


class UserRole(StrEnum):
    ADMIN = "admin"
    REVIEWER = "reviewer"
    EVALUATOR = "evaluator"

    @property
    def rank(self) -> int:
        return {"evaluator": 1, "reviewer": 2, "admin": 3}[self.value]


class TaskStatus(StrEnum):
    PENDING = "pending"
    ASSIGNED = "assigned"
    COMPLETED = "completed"
    REVIEWED = "reviewed"


class ResponseSlot(StrEnum):
    A = "A"
    B = "B"


class DatasetFormat(StrEnum):
    JSON = "json"
    JSONL = "jsonl"
    MANUAL = "manual"


class PresentedOrder(StrEnum):
    """Which canonical response was shown on the left (first letter) and right."""

    AB = "AB"
    BA = "BA"


class Preference(StrEnum):
    """Canonical pairwise preference, always relative to the dataset's A/B slots."""

    A_BETTER = "a_better"
    B_BETTER = "b_better"
    BOTH_GOOD = "both_good"
    BOTH_POOR = "both_poor"
    CANNOT_DETERMINE = "cannot_determine"


class EvaluationStatus(StrEnum):
    SUBMITTED = "submitted"
    FLAGGED = "flagged"
    REVIEWED = "reviewed"


class AssignmentStatus(StrEnum):
    ASSIGNED = "assigned"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
