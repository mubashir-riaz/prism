"""EvalRun service — validation, run lifecycle management, and execution setup."""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from decimal import Decimal
import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.evaluation.registry import run_evaluators, weighted_average
from app.models.dataset import Dataset
from app.models.dataset_version import DatasetVersion
from app.models.eval_config import EvalConfig
from app.models.eval_result import EvalResult
from app.models.eval_run import EvalRun
from app.repositories.eval_run_repository import EvalRunRepository
from app.schemas.eval_run import EvalResultOut, EvalRunDetail, EvalRunIn
from app.services.cost_service import calculate_cost
from app.services.llm_service import run_and_log


# ---------------------------------------------------------------------------
# Service exceptions
# ---------------------------------------------------------------------------


class EvalRunValidationError(Exception):
    """Raised when an eval run request fails domain validation."""


class DatasetVersionNotFoundError(Exception):
    """Raised when a DatasetVersion does not exist or belongs to another org."""


class EvalConfigNotFoundError(Exception):
    """Raised when an EvalConfig does not exist or belongs to another org."""


# ---------------------------------------------------------------------------
# Repository instance
# ---------------------------------------------------------------------------

_repo = EvalRunRepository()


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------


async def _load_context(
    db: AsyncSession,
    *,
    dataset_version_id: uuid.UUID,
    eval_config_id: uuid.UUID,
    org_id: uuid.UUID,
) -> tuple[DatasetVersion, EvalConfig]:
    """Fetch both by org-scoped query.

    Raises ``DatasetVersionNotFoundError`` or ``EvalConfigNotFoundError`` on
    miss. Never leaks whether the ID exists for another org — the caller gets
    the same not-found error in both cases.
    """
    dv_stmt = (
        select(DatasetVersion)
        .join(Dataset, DatasetVersion.dataset_id == Dataset.id)
        .where(
            DatasetVersion.id == dataset_version_id,
            Dataset.org_id == org_id,
        )
    )
    dv_result = await db.execute(dv_stmt)
    dataset_version = dv_result.scalars().first()
    if dataset_version is None:
        raise DatasetVersionNotFoundError(
            f"DatasetVersion '{dataset_version_id}' not found."
        )

    cfg_stmt = select(EvalConfig).where(
        EvalConfig.id == eval_config_id,
        EvalConfig.org_id == org_id,
    )
    cfg_result = await db.execute(cfg_stmt)
    eval_config = cfg_result.scalars().first()
    if eval_config is None:
        raise EvalConfigNotFoundError(
            f"EvalConfig '{eval_config_id}' not found."
        )

    return dataset_version, eval_config


async def _create_run(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
    project_id: uuid.UUID,
    env_id: uuid.UUID,
    api_key_id: uuid.UUID,
    dataset_version_id: uuid.UUID,
    eval_config_id: uuid.UUID,
    feature: str,
    model: str,
    prompt_version: str | None,
    row_count: int,
) -> EvalRun:
    """INSERT EvalRun with status="running", row_count=N, error_count=0.

    No results yet. Commits and returns the persisted run.
    """
    run = await _repo.create_run(
        db,
        org_id=org_id,
        project_id=project_id,
        env_id=env_id,
        api_key_id=api_key_id,
        dataset_version_id=dataset_version_id,
        eval_config_id=eval_config_id,
        feature=feature,
        model=model,
        prompt_version=prompt_version,
        status="running",
        row_count=row_count,
        error_count=0,
    )
    await db.commit()
    await db.refresh(run)
    return run


# ---------------------------------------------------------------------------
# Row executor & finalization
# ---------------------------------------------------------------------------


async def _execute_row(
    db: AsyncSession,
    *,
    run: EvalRun,
    row_index: int,
    row: dict[str, Any],
    eval_config: EvalConfig,
    semaphore: asyncio.Semaphore,
    db_lock: asyncio.Lock | None = None,
) -> EvalResult:
    """Acquire semaphore, call ``run_and_log``, run evaluators, compute ``row_score``.

    On ANY exception (including ``asyncio.TimeoutError``), returns an
    in-memory ``EvalResult`` with ``error=f"{type(e).__name__}: {e}"``,
    ``actual=None``, ``scores=[]``, and ``row_score=None``. This function NEVER
    raises and NEVER commits to the database.
    """
    row_input = row["input"]
    row_expected = row["expected"]

    try:
        async with semaphore:
            resp = await asyncio.wait_for(
                run_and_log(
                    db,
                    org_id=run.org_id,
                    project_id=run.project_id,
                    env_id=run.env_id,
                    api_key_id=run.api_key_id,
                    feature=run.feature,
                    prompt=row_input,
                    model=run.model,
                    prompt_version=run.prompt_version,
                    metadata={"eval_run_id": str(run.id), "row_index": row_index},
                ),
                timeout=settings.EVAL_PER_ROW_TIMEOUT_SEC,
            )

        scores = await run_evaluators(
            eval_config.evaluators,
            input=row_input,
            output=resp.output,
            expected=row_expected,
        )
        weights = [float(ev.get("weight", 1.0)) for ev in eval_config.evaluators]
        row_score = weighted_average(scores, weights)

        # Phase 3 amendment candidate (post-MVP): run_and_log returns LLMResponse
        # without cost_usd, so compute cost here via Phase 1's calculate_cost.
        # Guard the session lookup with db_lock so concurrent tasks finishing
        # run_and_log on the same tick do not overlap on a single AsyncSession.
        if db_lock is not None:
            async with db_lock:
                cost_usd = await calculate_cost(
                    db,
                    resp.model,
                    resp.prompt_tokens,
                    resp.completion_tokens,
                )
        else:
            cost_usd = await calculate_cost(
                db,
                resp.model,
                resp.prompt_tokens,
                resp.completion_tokens,
            )

        return EvalResult(
            run_id=run.id,
            row_index=row_index,
            input=row_input,
            expected=row_expected,
            actual=resp.output,
            scores=[
                {"name": s.name, "value": s.value, "rationale": s.rationale}
                for s in scores
            ],
            row_score=row_score,
            cost_usd=cost_usd,
            latency_ms=resp.latency_ms,
            error=None,
        )
    except Exception as exc:
        return EvalResult(
            run_id=run.id,
            row_index=row_index,
            input=row_input,
            expected=row_expected,
            actual=None,
            scores=[],
            row_score=None,
            cost_usd=None,
            latency_ms=None,
            error=f"{type(exc).__name__}: {exc}",
        )


def _finalize_run(run: EvalRun, results: list[EvalResult]) -> None:
    """Compute aggregate metrics and final status on ``run`` in place.

    Pure function — performs no database calls.
    """
    successful = [r for r in results if r.error is None and r.row_score is not None]
    error_count = len(results) - len(successful)

    run.error_count = error_count
    run.aggregate_score = (
        sum(r.row_score for r in successful if r.row_score is not None) / len(successful)
        if successful
        else None
    )

    costs = [r.cost_usd for r in successful if r.cost_usd is not None]
    run.total_cost_usd = sum(costs, Decimal("0")) if costs else None

    latencies = [r.latency_ms for r in successful if r.latency_ms is not None]
    run.total_latency_ms = sum(latencies) if latencies else None

    total_rows = run.row_count if run.row_count is not None else len(results)
    run.status = "failed" if error_count == total_rows else "completed"
    run.completed_at = datetime.now(timezone.utc)


# ---------------------------------------------------------------------------
# Public orchestrator
# ---------------------------------------------------------------------------


async def start_eval_run(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
    project_id: uuid.UUID,
    env_id: uuid.UUID,
    api_key_id: uuid.UUID,
    payload: EvalRunIn,
) -> EvalRun:
    """Execute a synchronous evaluation run end-to-end and return the finished EvalRun."""
    dataset_version, eval_config = await _load_context(
        db,
        dataset_version_id=payload.dataset_version_id,
        eval_config_id=payload.eval_config_id,
        org_id=org_id,
    )

    rows = list(dataset_version.rows)
    if payload.max_rows is not None:
        rows = rows[: payload.max_rows]
    if not rows:
        raise EvalRunValidationError("Dataset version contains no rows to evaluate.")

    # Commits the run with status="running" before starting row execution.
    run = await _create_run(
        db,
        org_id=org_id,
        project_id=project_id,
        env_id=env_id,
        api_key_id=api_key_id,
        dataset_version_id=dataset_version.id,
        eval_config_id=eval_config.id,
        feature=payload.feature,
        model=payload.model,
        prompt_version=payload.prompt_version,
        row_count=len(rows),
    )

    semaphore = asyncio.Semaphore(settings.EVAL_CONCURRENCY)
    db_lock = asyncio.Lock()
    tasks = [
        _execute_row(
            db,
            run=run,
            row_index=i,
            row=row,
            eval_config=eval_config,
            semaphore=semaphore,
            db_lock=db_lock,
        )
        for i, row in enumerate(rows)
    ]
    results: list[EvalResult] = await asyncio.gather(*tasks)

    # Batch-persist all per-row results before finalizing aggregates.
    persisted_results: list[EvalResult] = []
    for r in results:
        persisted = await _repo.create_result(
            db,
            run_id=run.id,
            row_index=r.row_index,
            input=r.input,
            expected=r.expected,
            actual=r.actual,
            scores=r.scores,
            row_score=r.row_score,
            cost_usd=r.cost_usd,
            latency_ms=r.latency_ms,
            error=r.error,
        )
        persisted_results.append(persisted)
    await db.flush()

    _finalize_run(run, persisted_results)
    await db.commit()
    await db.refresh(run)
    return run


async def list_eval_runs(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
    project_id: uuid.UUID | None = None,
    limit: int = 50,
) -> list[EvalRun]:
    """Return eval runs for an organisation ordered newest-first."""
    return await _repo.list_runs(
        db,
        org_id=org_id,
        project_id=project_id,
        limit=limit,
    )


async def get_eval_run_detail(
    db: AsyncSession,
    *,
    run_id: uuid.UUID,
    org_id: uuid.UUID,
    preview_limit: int = 100,
) -> EvalRunDetail | None:
    """Return an EvalRun with its first ``preview_limit`` EvalResult rows, or ``None``."""
    run = await _repo.get_run(db, run_id=run_id, org_id=org_id)
    if run is None:
        return None

    results = await _repo.list_results(db, run_id=run.id, limit=preview_limit)
    total_count = await _repo.count_results(db, run_id=run.id)

    return EvalRunDetail(
        id=run.id,
        status=run.status,
        feature=run.feature,
        model=run.model,
        prompt_version=run.prompt_version,
        dataset_version_id=run.dataset_version_id,
        eval_config_id=run.eval_config_id,
        row_count=run.row_count,
        error_count=run.error_count,
        aggregate_score=run.aggregate_score,
        total_cost_usd=run.total_cost_usd,
        total_latency_ms=run.total_latency_ms,
        created_at=run.created_at,
        completed_at=run.completed_at,
        results_preview=[EvalResultOut.model_validate(r) for r in results],
        results_truncated=total_count > preview_limit,
    )
