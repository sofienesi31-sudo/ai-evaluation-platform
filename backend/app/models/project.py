import uuid

from sqlalchemy import JSON, CheckConstraint, Float, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class Project(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "projects"
    __table_args__ = (
        CheckConstraint("annotations_per_task >= 1", name="annotations_per_task_positive"),
        CheckConstraint(
            "safety_gate_threshold >= 0 AND safety_gate_threshold <= 5", name="safety_gate_range"
        ),
        CheckConstraint("safety_gate_cap >= 0 AND safety_gate_cap <= 100", name="safety_cap_range"),
    )

    name: Mapped[str] = mapped_column(String(200), unique=True)
    description: Mapped[str] = mapped_column(Text, default="")
    blind_mode: Mapped[bool] = mapped_column(default=True)
    reveal_identity_after_submit: Mapped[bool] = mapped_column(default=False)
    annotations_per_task: Mapped[int] = mapped_column(default=1)
    safety_gate_threshold: Mapped[int] = mapped_column(default=2)
    safety_gate_cap: Mapped[float] = mapped_column(Float, default=25.0)
    qc_config: Mapped[dict] = mapped_column(JSON, default=dict)
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )

    criteria: Mapped[list["EvaluationCriterion"]] = relationship(
        back_populates="project",
        cascade="all, delete-orphan",
        order_by="EvaluationCriterion.position",
    )


class EvaluationCriterion(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "evaluation_criteria"
    __table_args__ = (
        UniqueConstraint("project_id", "key"),
        CheckConstraint("weight > 0", name="weight_positive"),
    )

    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    key: Mapped[str] = mapped_column(String(64))
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(Text, default="")
    guidelines: Mapped[str] = mapped_column(Text, default="")
    score_anchors: Mapped[dict] = mapped_column(JSON, default=dict)
    weight: Mapped[float] = mapped_column(Float)
    allow_na: Mapped[bool] = mapped_column(default=False)
    position: Mapped[int] = mapped_column(default=0)

    project: Mapped[Project] = relationship(back_populates="criteria")
