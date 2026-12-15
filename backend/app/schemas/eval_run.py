"""Pydantic schemas for EvalRun and EvalResult resources."""

from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class EvalRunIn(BaseModel):
    """Payload for starting a new synchronous evaluation run."""

    dataset_version_id: UUID
    eval_config_id: UUID
    feature: str = Field(..., min_length=1, max_length=200)
    model: str = Field(..., min_length=1, max_length=100)
    prompt_version: str | None = Field(default=None, max_length=100)
    max_rows: int | None = Field(default=None, ge=1, le=10_000)


class EvalResultOut(BaseModel):
    """Read representation of a single evaluated dataset row."""

    model_config = ConfigDict(from_attributes=True)

    row_index: int
    input: str
    expected: str
    actual: str | None
    scores: list[dict[str, Any]]
    row_score: float | None
    cost_usd: Decimal | None
    latency_ms: int | None
    error: str | None


class EvalRunOut(BaseModel):
    """Summary read representation of an EvalRun."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    status: str
    feature: str
    model: str
    prompt_version: str | None
    dataset_version_id: UUID
    eval_config_id: UUID
    row_count: int
    error_count: int
    aggregate_score: float | None
    total_cost_usd: Decimal | None
    total_latency_ms: int | None
    created_at: datetime
    completed_at: datetime | None


class EvalRunDetail(EvalRunOut):
    """Extended EvalRun representation including a preview of per-row results."""

    results_preview: list[EvalResultOut]
    results_truncated: bool
