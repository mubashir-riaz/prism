"""EvalResult database model — stores the outcome of evaluating one dataset row."""

from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING, Any, Optional
import uuid

from sqlalchemy import DateTime, Float, ForeignKey, Integer, Numeric, Text, UniqueConstraint, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.types import JSON, Uuid

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.eval_run import EvalRun

# JSONB with SQLite fallback for tests
JSONB_TYPE = JSONB().with_variant(JSON, "sqlite")


class EvalResult(Base):
    """Per-row output, evaluator scores, and error state for an :class:`EvalRun`.

    Each row in the evaluated dataset slice produces one ``EvalResult`` keyed by
    ``(run_id, row_index)``.  If the LLM call fails or times out, ``actual`` and
    ``row_score`` remain ``None`` and ``error`` records the failure reason.
    """

    __tablename__ = "eval_results"
    __table_args__ = (
        UniqueConstraint(
            "run_id",
            "row_index",
            name="uq_eval_results_run_row_index",
        ),
    )

    # -------------------------------------------------------------------------
    # Primary key
    # -------------------------------------------------------------------------

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )

    # -------------------------------------------------------------------------
    # Foreign key
    # -------------------------------------------------------------------------

    run_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("eval_runs.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )

    # -------------------------------------------------------------------------
    # Row data & evaluation output
    # -------------------------------------------------------------------------

    row_index: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )
    input: Mapped[str] = mapped_column(
        Text,
        nullable=False,
    )
    expected: Mapped[str] = mapped_column(
        Text,
        nullable=False,
    )
    actual: Mapped[Optional[str]] = mapped_column(
        Text,
        nullable=True,
    )
    scores: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB_TYPE,
        default=list,
        server_default=text("'[]'"),
        nullable=False,
    )
    row_score: Mapped[Optional[float]] = mapped_column(
        Float,
        nullable=True,
    )
    cost_usd: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(12, 6),
        nullable=True,
    )
    latency_ms: Mapped[Optional[int]] = mapped_column(
        Integer,
        nullable=True,
    )
    error: Mapped[Optional[str]] = mapped_column(
        Text,
        nullable=True,
    )

    # -------------------------------------------------------------------------
    # Timestamp
    # -------------------------------------------------------------------------

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    # -------------------------------------------------------------------------
    # Relationships
    # -------------------------------------------------------------------------

    run: Mapped["EvalRun"] = relationship(
        "EvalRun",
        back_populates="results",
        lazy="raise",
    )

    def __repr__(self) -> str:
        return (
            f"<EvalResult(id={self.id}, run_id={self.run_id}, "
            f"row_index={self.row_index}, row_score={self.row_score})>"
        )
