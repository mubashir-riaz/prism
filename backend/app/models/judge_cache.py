"""JudgeCache database model — persistent content-addressed cache for LLM judge scores."""

from datetime import datetime
from decimal import Decimal
from typing import Optional
import uuid

from sqlalchemy import DateTime, Numeric, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import Uuid

from app.db.base import Base


class JudgeCache(Base):
    """Persistent cache entry mapping a deterministic input/rubric/model hash
    to a normalised LLM-as-judge score and rationale.

    ``cache_key`` is a 64-char SHA-256 hex digest covering
    ``(model, rubric_hash, input, output, expected)`` so re-running the same
    evaluation produces zero redundant judge LLM calls.
    """

    __tablename__ = "judge_cache"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    cache_key: Mapped[str] = mapped_column(
        String(64),
        unique=True,
        index=True,
        nullable=False,
    )
    model: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
    )
    rubric_hash: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
    )
    score: Mapped[Decimal] = mapped_column(
        Numeric(4, 3),
        nullable=False,
    )
    rationale: Mapped[str] = mapped_column(
        Text,
        nullable=False,
    )
    raw_response: Mapped[Optional[str]] = mapped_column(
        Text,
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        index=True,
        nullable=False,
    )

    def __repr__(self) -> str:
        return (
            f"<JudgeCache(id={self.id}, cache_key={self.cache_key[:12]!r}, "
            f"model={self.model!r}, score={self.score})>"
        )
