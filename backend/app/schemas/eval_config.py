"""Pydantic schemas for EvalConfig resources."""

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class EvaluatorSpec(BaseModel):
    """Configuration entry for a single evaluator inside an EvalConfig.

    Fields
    ------
    name
        Registered evaluator name (e.g. ``"exact_match"``).
    weight
        Relative weight applied by ``weighted_average``. Must be >= 0.0.
    params
        Optional keyword arguments passed to the evaluator constructor.
    """

    model_config = ConfigDict(extra="allow")

    name: str = Field(..., min_length=1)
    weight: float = Field(default=1.0, ge=0.0)
    params: dict[str, Any] | None = None


class EvalConfigIn(BaseModel):
    """Payload for creating a new EvalConfig scoped to a project."""

    name: str = Field(..., min_length=1, max_length=200)
    project_id: UUID
    evaluators: list[EvaluatorSpec] = Field(..., min_length=1)


class EvalConfigOut(BaseModel):
    """Full read representation of an EvalConfig."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    org_id: UUID
    project_id: UUID
    name: str
    evaluators: list[EvaluatorSpec]
    created_at: datetime
