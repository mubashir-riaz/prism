"""EvalRun database model — records an end-to-end evaluation execution."""

from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING, Optional
import uuid

from sqlalchemy import DateTime, Float, ForeignKey, Index, Integer, Numeric, String, func, text
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.types import Uuid

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.eval_result import EvalResult


class EvalRun(Base):
    """A single execution of an EvalConfig against a DatasetVersion.

    Tracks execution lifecycle (``running`` → ``completed`` / ``failed``),
    aggregate metrics across all rows, and owns the per-row :class:`EvalResult`
    records via a cascading one-to-many relationship.
    """

    __tablename__ = "eval_runs"
    __table_args__ = (
        Index(
            "ix_eval_runs_org_project_created_at",
            "org_id",
            "project_id",
            text("created_at DESC"),
        ),
        Index("ix_eval_runs_status", "status"),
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
    # Foreign keys
    # -------------------------------------------------------------------------

    org_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("projects.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    env_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("environments.id", ondelete="CASCADE"),
        nullable=False,
    )
    api_key_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("api_keys.id", ondelete="CASCADE"),
        nullable=False,
    )
    dataset_version_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("dataset_versions.id", ondelete="CASCADE"),
        nullable=False,
    )
    eval_config_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("eval_configs.id", ondelete="CASCADE"),
        nullable=False,
    )

    # -------------------------------------------------------------------------
    # Run configuration
    # -------------------------------------------------------------------------

    feature: Mapped[str] = mapped_column(
        String(200),
        nullable=False,
    )
    prompt_version: Mapped[Optional[str]] = mapped_column(
        String(100),
        nullable=True,
    )
    model: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
    )

    # -------------------------------------------------------------------------
    # Execution state & aggregates
    # -------------------------------------------------------------------------

    status: Mapped[str] = mapped_column(
        String(32),
        default="running",
        server_default=text("'running'"),
        nullable=False,
    )
    row_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )
    error_count: Mapped[int] = mapped_column(
        Integer,
        default=0,
        server_default=text("0"),
        nullable=False,
    )
    aggregate_score: Mapped[Optional[float]] = mapped_column(
        Float,
        nullable=True,
    )
    total_cost_usd: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(12, 6),
        nullable=True,
    )
    total_latency_ms: Mapped[Optional[int]] = mapped_column(
        Integer,
        nullable=True,
    )

    # -------------------------------------------------------------------------
    # Timestamps
    # -------------------------------------------------------------------------

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    completed_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    # -------------------------------------------------------------------------
    # Relationships
    # -------------------------------------------------------------------------

    results: Mapped[list["EvalResult"]] = relationship(
        "EvalResult",
        back_populates="run",
        cascade="all, delete-orphan",
        passive_deletes=True,
        lazy="raise",
        order_by="EvalResult.row_index",
    )

    def __repr__(self) -> str:
        return (
            f"<EvalRun(id={self.id}, status={self.status!r}, "
            f"model={self.model!r}, row_count={self.row_count})>"
        )
