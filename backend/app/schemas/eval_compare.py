"""Pydantic schemas for comparing two EvalRuns and reporting regressions."""

from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class RunSummary(BaseModel):
    """Compact summary of a single EvalRun included in a comparison payload."""

    model_config = ConfigDict(from_attributes=True)

    run_id: UUID
    feature: str
    model: str
    prompt_version: str | None
    dataset_version_id: UUID
    eval_config_id: UUID
    status: str
    row_count: int
    error_count: int
    aggregate_score: float | None
    total_cost_usd: Decimal | None
    total_latency_ms: int | None


class ScoreDelta(BaseModel):
    """Comparison of a float score metric between run_a (baseline) and run_b (candidate)."""

    run_a: float | None
    run_b: float | None
    delta: float | None
    delta_pct: float | None


class EvaluatorDelta(ScoreDelta):
    """Per-evaluator mean score comparison between run_a and run_b."""

    name: str


class CostDelta(BaseModel):
    """Total USD cost comparison between run_a and run_b."""

    run_a: Decimal | None
    run_b: Decimal | None
    delta: Decimal | None
    delta_pct: float | None


class LatencyDelta(BaseModel):
    """Total latency (ms) comparison between run_a and run_b."""

    run_a: int | None
    run_b: int | None
    delta: int | None
    delta_pct: float | None


class CompareOut(BaseModel):
    """Structured diff and regression verdict for two EvalRuns."""

    run_a: RunSummary
    run_b: RunSummary
    aggregate: ScoreDelta
    per_evaluator: list[EvaluatorDelta]
    cost: CostDelta
    latency: LatencyDelta
    error_count_delta: int
    regression: bool
    regression_reasons: list[str]
    warnings: list[str]
