import uuid
from datetime import datetime

from sqlalchemy import ForeignKey, Index, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UTCDateTime, UUIDPrimaryKeyMixin, str_enum
from app.models.enums import AssignmentStatus, PresentedOrder


class AnnotatorAssignment(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """A task assigned to one evaluator. `created_at` is the assignment time."""

    __tablename__ = "annotator_assignments"
    __table_args__ = (
        UniqueConstraint("task_id", "evaluator_id"),
        Index("ix_annotator_assignments_evaluator_status", "evaluator_id", "status"),
    )

    task_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("evaluation_tasks.id", ondelete="CASCADE"), index=True
    )
    evaluator_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    assigned_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    status: Mapped[AssignmentStatus] = mapped_column(
        str_enum(AssignmentStatus, "assignment_status"), default=AssignmentStatus.ASSIGNED
    )
    # Fixed when the assignment is created so reloads show the same left/right order.
    presented_order: Mapped[PresentedOrder] = mapped_column(
        str_enum(PresentedOrder, "presented_order")
    )
    opened_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    completed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)

    task: Mapped["EvaluationTask"] = relationship()  # noqa: F821
    evaluator: Mapped["User"] = relationship(foreign_keys=[evaluator_id])  # noqa: F821
