import uuid
from datetime import datetime

from sqlalchemy import (
    JSON,
    CheckConstraint,
    Float,
    ForeignKey,
    Index,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UTCDateTime, UUIDPrimaryKeyMixin, str_enum
from app.models.enums import EvaluationStatus, Preference, PresentedOrder


class Evaluation(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "evaluations"
    __table_args__ = (
        UniqueConstraint("task_id", "evaluator_id"),
        CheckConstraint("confidence >= 1 AND confidence <= 5", name="confidence_range"),
        Index("ix_evaluations_evaluator_submitted", "evaluator_id", "submitted_at"),
    )

    task_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("evaluation_tasks.id", ondelete="CASCADE"), index=True
    )
    evaluator_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    assignment_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("annotator_assignments.id", ondelete="SET NULL")
    )
    presented_order: Mapped[PresentedOrder] = mapped_column(
        str_enum(PresentedOrder, "presented_order")
    )
    preference: Mapped[Preference] = mapped_column(str_enum(Preference, "preference"), index=True)
    explanation: Mapped[str] = mapped_column(Text)
    confidence: Mapped[int] = mapped_column()
    status: Mapped[EvaluationStatus] = mapped_column(
        str_enum(EvaluationStatus, "evaluation_status"),
        default=EvaluationStatus.SUBMITTED,
        index=True,
    )
    started_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    submitted_at: Mapped[datetime] = mapped_column(UTCDateTime)
    duration_seconds: Mapped[float | None] = mapped_column(Float)
    overall_score_a: Mapped[float | None] = mapped_column(Float)
    overall_score_b: Mapped[float | None] = mapped_column(Float)
    qc_flags: Mapped[list] = mapped_column(JSON, default=list)
    # Set when a reviewer has looked at a flagged evaluation.
    reviewed_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    review_note: Mapped[str | None] = mapped_column(Text)

    task: Mapped["EvaluationTask"] = relationship()  # noqa: F821
    evaluator: Mapped["User"] = relationship(foreign_keys=[evaluator_id])  # noqa: F821
    reviewed_by: Mapped["User | None"] = relationship(foreign_keys=[reviewed_by_id])  # noqa: F821
    scores: Mapped[list["CriterionScore"]] = relationship(
        back_populates="evaluation", cascade="all, delete-orphan"
    )


class CriterionScore(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "criterion_scores"
    __table_args__ = (
        UniqueConstraint("evaluation_id", "criterion_id", "response_id"),
        CheckConstraint("score IS NULL OR (score >= 1 AND score <= 5)", name="score_range"),
        CheckConstraint(
            "(not_applicable AND score IS NULL) OR (NOT not_applicable AND score IS NOT NULL)",
            name="score_xor_na",
        ),
    )

    evaluation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("evaluations.id", ondelete="CASCADE"), index=True
    )
    criterion_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("evaluation_criteria.id"), index=True
    )
    response_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("responses.id", ondelete="CASCADE"), index=True
    )
    score: Mapped[int | None] = mapped_column()
    not_applicable: Mapped[bool] = mapped_column(default=False)
    justification: Mapped[str | None] = mapped_column(Text)

    evaluation: Mapped[Evaluation] = relationship(back_populates="scores")
    criterion: Mapped["EvaluationCriterion"] = relationship()  # noqa: F821
    response: Mapped["Response"] = relationship()  # noqa: F821
