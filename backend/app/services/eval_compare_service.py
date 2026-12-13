"""EvalRun comparison and regression detection service."""

from __future__ import annotations

from collections import defaultdict
from decimal import Decimal
import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.eval_result import EvalResult
from app.models.eval_run import EvalRun
from app.repositories.eval_run_repository import EvalRunRepository
from app.schemas.eval_compare import (
    CompareOut,
    CostDelta,
    EvaluatorDelta,
    LatencyDelta,
    RunSummary,
    ScoreDelta,
)


# ---------------------------------------------------------------------------
# Service exception
# ---------------------------------------------------------------------------


class EvalRunNotFoundError(Exception):
    """Raised when an EvalRun does not exist or belongs to another org."""


# ---------------------------------------------------------------------------
# Repository instance
# ---------------------------------------------------------------------------

_repo = EvalRunRepository()


# ---------------------------------------------------------------------------
# Pure aggregation & comparison helpers
# ---------------------------------------------------------------------------


def _per_evaluator_means(results: list[EvalResult]) -> dict[str, float]:
    """Compute mean score per evaluator across all non-errored result rows.

    Rows where ``error is not None`` are excluded. Returns ``{}`` when no
    successful rows (or no evaluator scores) are present.
    """
    buckets: dict[str, list[float]] = defaultdict(list)
    for row in results:
        if row.error is not None:
            continue
        for entry in row.scores or []:
            name = entry.get("name")
            value = entry.get("value")
            if name is not None and value is not None:
                buckets[str(name)].append(float(value))

    return {
        name: sum(values) / len(values)
        for name, values in buckets.items()
        if values
    }


def _summarize_run(run: EvalRun) -> RunSummary:
    """Copy summary fields from an EvalRun ORM instance into a RunSummary schema."""
    return RunSummary(
        run_id=run.id,
        feature=run.feature,
        model=run.model,
        prompt_version=run.prompt_version,
        dataset_version_id=run.dataset_version_id,
        eval_config_id=run.eval_config_id,
        status=run.status,
        row_count=run.row_count,
        error_count=run.error_count,
        aggregate_score=run.aggregate_score,
        total_cost_usd=run.total_cost_usd,
        total_latency_ms=run.total_latency_ms,
    )


def _delta(
    a: float | None,
    b: float | None,
) -> tuple[float | None, float | None]:
    """Compute ``(delta, delta_pct)`` from baseline ``a`` to candidate ``b``.

    Returns ``(None, None)`` if either side is ``None``.
    ``delta_pct`` is ``None`` when ``a`` is zero (avoids division by zero).
    """
    if a is None or b is None:
        return None, None
    delta = b - a
    delta_pct = (delta / abs(a)) * 100.0 if a else None
    return delta, delta_pct


def _detect_regressions(
    *,
    aggregate: ScoreDelta,
    per_evaluator: list[EvaluatorDelta],
    cost: CostDelta,
    latency: LatencyDelta,
    error_count_delta: int,
) -> list[str]:
    """Evaluate all regression rules and return a sorted list of reason strings."""
    reasons: list[str] = []

    if (
        aggregate.delta is not None
        and aggregate.delta <= -settings.REGRESSION_SCORE_THRESHOLD
    ):
        reasons.append("aggregate")

    for ev in per_evaluator:
        if (
            ev.delta is not None
            and ev.delta <= -settings.REGRESSION_SCORE_THRESHOLD
        ):
            reasons.append(f"evaluator:{ev.name}")

    if error_count_delta >= 1:
        reasons.append("error_count")

    if (
        cost.delta_pct is not None
        and cost.delta_pct >= settings.REGRESSION_COST_PCT_THRESHOLD
    ):
        reasons.append("cost")

    if (
        latency.delta_pct is not None
        and latency.delta_pct >= settings.REGRESSION_LATENCY_PCT_THRESHOLD
    ):
        reasons.append("latency")

    return sorted(reasons)


def _build_warnings(run_a: EvalRun, run_b: EvalRun) -> list[str]:
    """Return comparison caveat warnings when runs are not strictly apples-to-apples."""
    warnings: list[str] = []
    if run_a.dataset_version_id != run_b.dataset_version_id:
        warnings.append("dataset_mismatch")
    if run_a.model != run_b.model:
        warnings.append("model_mismatch")
    if run_a.eval_config_id != run_b.eval_config_id:
        warnings.append("eval_config_mismatch")
    if run_a.status == "running":
        warnings.append("run_a_not_finalized")
    if run_b.status == "running":
        warnings.append("run_b_not_finalized")
    return warnings


# ---------------------------------------------------------------------------
# Public orchestrator
# ---------------------------------------------------------------------------


async def compare_runs(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
    run_a_id: uuid.UUID,
    run_b_id: uuid.UUID,
) -> CompareOut:
    """Compare baseline ``run_a_id`` against candidate ``run_b_id`` within ``org_id``."""
    run_a = await _repo.get_run(db, run_id=run_a_id, org_id=org_id)
    if run_a is None:
        raise EvalRunNotFoundError(f"EvalRun '{run_a_id}' not found.")

    run_b = await _repo.get_run(db, run_id=run_b_id, org_id=org_id)
    if run_b is None:
        raise EvalRunNotFoundError(f"EvalRun '{run_b_id}' not found.")

    results_a = await _repo.list_all_results(db, run_id=run_a.id)
    results_b = await _repo.list_all_results(db, run_id=run_b.id)

    means_a = _per_evaluator_means(results_a)
    means_b = _per_evaluator_means(results_b)

    per_evaluator: list[EvaluatorDelta] = []
    for name in sorted(set(means_a.keys()) | set(means_b.keys())):
        val_a = means_a.get(name)
        val_b = means_b.get(name)
        d, dp = _delta(val_a, val_b)
        per_evaluator.append(
            EvaluatorDelta(
                name=name,
                run_a=val_a,
                run_b=val_b,
                delta=d,
                delta_pct=dp,
            )
        )

    agg_d, agg_dp = _delta(run_a.aggregate_score, run_b.aggregate_score)
    aggregate = ScoreDelta(
        run_a=run_a.aggregate_score,
        run_b=run_b.aggregate_score,
        delta=agg_d,
        delta_pct=agg_dp,
    )

    cost_a: Decimal | None = run_a.total_cost_usd
    cost_b: Decimal | None = run_b.total_cost_usd
    cost_delta: Decimal | None = (
        cost_b - cost_a if cost_a is not None and cost_b is not None else None
    )
    _, cost_dp = _delta(
        float(cost_a) if cost_a is not None else None,
        float(cost_b) if cost_b is not None else None,
    )
    cost = CostDelta(
        run_a=cost_a,
        run_b=cost_b,
        delta=cost_delta,
        delta_pct=cost_dp,
    )

    lat_a: int | None = run_a.total_latency_ms
    lat_b: int | None = run_b.total_latency_ms
    lat_delta: int | None = (
        lat_b - lat_a if lat_a is not None and lat_b is not None else None
    )
    _, lat_dp = _delta(
        float(lat_a) if lat_a is not None else None,
        float(lat_b) if lat_b is not None else None,
    )
    latency = LatencyDelta(
        run_a=lat_a,
        run_b=lat_b,
        delta=lat_delta,
        delta_pct=lat_dp,
    )

    error_count_delta = run_b.error_count - run_a.error_count
    reasons = _detect_regressions(
        aggregate=aggregate,
        per_evaluator=per_evaluator,
        cost=cost,
        latency=latency,
        error_count_delta=error_count_delta,
    )
    warnings = _build_warnings(run_a, run_b)

    return CompareOut(
        run_a=_summarize_run(run_a),
        run_b=_summarize_run(run_b),
        aggregate=aggregate,
        per_evaluator=per_evaluator,
        cost=cost,
        latency=latency,
        error_count_delta=error_count_delta,
        regression=len(reasons) > 0,
        regression_reasons=reasons,
        warnings=warnings,
    )
