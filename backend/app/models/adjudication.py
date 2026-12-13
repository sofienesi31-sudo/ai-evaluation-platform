import uuid

from sqlalchemy import ForeignKey, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin, str_enum
from app.models.enums import Preference


class Adjudication(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """A reviewer's final decision for a task whose evaluators disagreed."""

    __tablename__ = "adjudications"

    task_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("evaluation_tasks.id", ondelete="CASCADE"), unique=True
    )
    adjudicator_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    final_preference: Mapped[Preference] = mapped_column(str_enum(Preference, "final_preference"))
    rationale: Mapped[str] = mapped_column(Text)
