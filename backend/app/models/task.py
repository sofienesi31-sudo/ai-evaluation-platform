import uuid

from sqlalchemy import JSON, ForeignKey, Index, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin, str_enum
from app.models.enums import ResponseSlot, TaskStatus


class EvaluationTask(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "evaluation_tasks"
    __table_args__ = (
        UniqueConstraint("dataset_id", "external_id"),
        Index("ix_evaluation_tasks_project_status", "project_id", "status"),
    )

    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    dataset_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("datasets.id", ondelete="CASCADE"), index=True
    )
    external_id: Mapped[str | None] = mapped_column(String(128))
    prompt: Mapped[str] = mapped_column(Text)
    category: Mapped[str] = mapped_column(String(64), index=True)
    language: Mapped[str] = mapped_column(String(16), index=True)
    reference_answer: Mapped[str | None] = mapped_column(Text)
    reference_sources: Mapped[list] = mapped_column(JSON, default=list)
    instructions: Mapped[str] = mapped_column(Text, default="")
    # Free-form metadata, e.g. documented flaws in synthetic responses.
    extra: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[TaskStatus] = mapped_column(
        str_enum(TaskStatus, "task_status"), default=TaskStatus.PENDING, index=True
    )

    project: Mapped["Project"] = relationship()  # noqa: F821
    responses: Mapped[list["Response"]] = relationship(
        back_populates="task", cascade="all, delete-orphan", order_by="Response.slot"
    )


class Response(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "responses"
    __table_args__ = (UniqueConstraint("task_id", "slot"),)

    task_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("evaluation_tasks.id", ondelete="CASCADE"), index=True
    )
    slot: Mapped[ResponseSlot] = mapped_column(str_enum(ResponseSlot, "response_slot"))
    model_name: Mapped[str] = mapped_column(String(120))
    content: Mapped[str] = mapped_column(Text)

    task: Mapped[EvaluationTask] = relationship(back_populates="responses")
