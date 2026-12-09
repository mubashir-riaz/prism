"""Unit and pipeline tests for Phase 6 Step 4 — eval_run_service execution & finalization.

Covers:
1. 3 rows, all succeed → status="completed", error_count=0, aggregate_score=mean, 3 EvalResult rows
2. 3 rows, row_index=1 raises → status="completed", error_count=1, aggregate_score=mean(2), error persisted
3. All 3 rows raise → status="failed", error_count=3, aggregate_score=None, completed_at set
4. max_rows=2 on a 5-row dataset → only 2 EvalResult rows, row_count=2
5. _finalize_run pure-function unit tests (no DB)
"""

from __future__ import annotations

import json
import uuid
from decimal import Decimal
from unittest.mock import AsyncMock

import pytest
import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.integrations.llm.base import LLMResponse
from app.models.dataset_version import DatasetVersion
from app.models.eval_config import EvalConfig
from app.models.eval_result import EvalResult
from app.models.eval_run import EvalRun
from app.schemas.eval_config import EvaluatorSpec
from app.schemas.eval_run import EvalRunIn
from app.services import dataset_service, eval_config_service
from app.services.eval_run_service import _finalize_run, start_eval_run
from tests.conftest import APIKeyHeaders, SeededOrg


# ---------------------------------------------------------------------------
# Helpers & Fixtures
# ---------------------------------------------------------------------------


def _make_jsonl(rows: list[dict]) -> bytes:
    return b"\n".join(json.dumps(r).encode() for r in rows) + b"\n"


THREE_ROWS = [
    {"input": "q0", "expected": "match-a"},
    {"input": "q1", "expected": "mismatch-b"},
    {"input": "q2", "expected": "match-a"},
]

FIVE_ROWS = [
    {"input": "q0", "expected": "ok"},
    {"input": "q1", "expected": "ok"},
    {"input": "q2", "expected": "ok"},
    {"input": "q3", "expected": "ok"},
    {"input": "q4", "expected": "ok"},
]


def _llm_response(output: str = "match-a", latency_ms: int = 120) -> LLMResponse:
    return LLMResponse(
        output=output,
        model="gpt-4o-mini",
        prompt_tokens=10,
        completion_tokens=5,
        total_tokens=15,
        latency_ms=latency_ms,
    )


@pytest_asyncio.fixture
async def three_row_context(
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_for_project: APIKeyHeaders,
) -> tuple[DatasetVersion, EvalConfig]:
    ds = await dataset_service.create_dataset(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_for_project.project.id,
        name=f"pipe-ds-3-{uuid.uuid4().hex[:8]}",
    )
    dv, _ = await dataset_service.upload_version(
        db_session,
        dataset_id=ds.id,
        org_id=seeded_org.org_id,
        file_bytes=_make_jsonl(THREE_ROWS),
    )
    cfg = await eval_config_service.create_eval_config(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_for_project.project.id,
        name=f"pipe-cfg-{uuid.uuid4().hex[:8]}",
        evaluators=[EvaluatorSpec(name="exact_match", weight=1.0)],
    )
    return dv, cfg


@pytest_asyncio.fixture
async def five_row_context(
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_for_project: APIKeyHeaders,
) -> tuple[DatasetVersion, EvalConfig]:
    ds = await dataset_service.create_dataset(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_for_project.project.id,
        name=f"pipe-ds-5-{uuid.uuid4().hex[:8]}",
    )
    dv, _ = await dataset_service.upload_version(
        db_session,
        dataset_id=ds.id,
        org_id=seeded_org.org_id,
        file_bytes=_make_jsonl(FIVE_ROWS),
    )
    cfg = await eval_config_service.create_eval_config(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_for_project.project.id,
        name=f"pipe-cfg-5-{uuid.uuid4().hex[:8]}",
        evaluators=[EvaluatorSpec(name="exact_match", weight=1.0)],
    )
    return dv, cfg


# ---------------------------------------------------------------------------
# Pipeline tests (mocked run_and_log)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_start_eval_run_all_rows_succeed(
    monkeypatch: pytest.MonkeyPatch,
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_for_project: APIKeyHeaders,
    three_row_context: tuple[DatasetVersion, EvalConfig],
):
    dv, cfg = three_row_context
    mock_run_and_log = AsyncMock(return_value=_llm_response(output="match-a", latency_ms=100))
    monkeypatch.setattr("app.services.eval_run_service.run_and_log", mock_run_and_log)

    run = await start_eval_run(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_for_project.project.id,
        env_id=api_key_for_project.environment.id,
        api_key_id=api_key_for_project.key_record.id,
        payload=EvalRunIn(
            dataset_version_id=dv.id,
            eval_config_id=cfg.id,
            feature="qa-eval",
            model="gpt-4o-mini",
            prompt_version="v1",
        ),
    )

    assert run.status == "completed"
    assert run.row_count == 3
    assert run.error_count == 0
    assert run.completed_at is not None
    assert run.total_latency_ms == 300
    # Rows 0 & 2 match "match-a" (1.0), row 1 expects "mismatch-b" (0.0) → mean = 2/3
    assert run.aggregate_score == pytest.approx(2 / 3, rel=1e-6)

    stmt = (
        select(EvalResult)
        .where(EvalResult.run_id == run.id)
        .order_by(EvalResult.row_index.asc())
    )
    rows = list((await db_session.execute(stmt)).scalars().all())
    assert len(rows) == 3
    assert [r.row_index for r in rows] == [0, 1, 2]
    assert [r.row_score for r in rows] == [1.0, 0.0, 1.0]
    assert all(r.error is None for r in rows)


@pytest.mark.asyncio
async def test_start_eval_run_partial_failure_isolates_failed_row(
    monkeypatch: pytest.MonkeyPatch,
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_for_project: APIKeyHeaders,
    three_row_context: tuple[DatasetVersion, EvalConfig],
):
    dv, cfg = three_row_context

    async def _side_effect(*args, **kwargs) -> LLMResponse:
        if kwargs["metadata"]["row_index"] == 1:
            raise RuntimeError("Upstream 503 error")
        return _llm_response(output="match-a", latency_ms=150)

    monkeypatch.setattr(
        "app.services.eval_run_service.run_and_log",
        AsyncMock(side_effect=_side_effect),
    )

    run = await start_eval_run(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_for_project.project.id,
        env_id=api_key_for_project.environment.id,
        api_key_id=api_key_for_project.key_record.id,
        payload=EvalRunIn(
            dataset_version_id=dv.id,
            eval_config_id=cfg.id,
            feature="qa-eval",
            model="gpt-4o-mini",
        ),
    )

    assert run.status == "completed"
    assert run.row_count == 3
    assert run.error_count == 1
    assert run.completed_at is not None
    # Rows 0 & 2 both scored 1.0 → mean(2 scores) = 1.0
    assert run.aggregate_score == pytest.approx(1.0)
    assert run.total_latency_ms == 300

    stmt = (
        select(EvalResult)
        .where(EvalResult.run_id == run.id)
        .order_by(EvalResult.row_index.asc())
    )
    rows = list((await db_session.execute(stmt)).scalars().all())
    assert len(rows) == 3

    failed_row = rows[1]
    assert failed_row.row_index == 1
    assert failed_row.error is not None
    assert "RuntimeError" in failed_row.error
    assert failed_row.actual is None
    assert failed_row.row_score is None
    assert failed_row.scores == []


@pytest.mark.asyncio
async def test_start_eval_run_all_rows_fail_marks_run_failed(
    monkeypatch: pytest.MonkeyPatch,
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_for_project: APIKeyHeaders,
    three_row_context: tuple[DatasetVersion, EvalConfig],
):
    dv, cfg = three_row_context
    monkeypatch.setattr(
        "app.services.eval_run_service.run_and_log",
        AsyncMock(side_effect=RuntimeError("Provider unavailable")),
    )

    run = await start_eval_run(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_for_project.project.id,
        env_id=api_key_for_project.environment.id,
        api_key_id=api_key_for_project.key_record.id,
        payload=EvalRunIn(
            dataset_version_id=dv.id,
            eval_config_id=cfg.id,
            feature="qa-eval",
            model="gpt-4o-mini",
        ),
    )

    assert run.status == "failed"
    assert run.row_count == 3
    assert run.error_count == 3
    assert run.aggregate_score is None
    assert run.completed_at is not None


@pytest.mark.asyncio
async def test_start_eval_run_max_rows_limits_executed_rows(
    monkeypatch: pytest.MonkeyPatch,
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_for_project: APIKeyHeaders,
    five_row_context: tuple[DatasetVersion, EvalConfig],
):
    dv, cfg = five_row_context
    mock_run_and_log = AsyncMock(return_value=_llm_response(output="ok"))
    monkeypatch.setattr("app.services.eval_run_service.run_and_log", mock_run_and_log)

    run = await start_eval_run(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_for_project.project.id,
        env_id=api_key_for_project.environment.id,
        api_key_id=api_key_for_project.key_record.id,
        payload=EvalRunIn(
            dataset_version_id=dv.id,
            eval_config_id=cfg.id,
            feature="smoke-eval",
            model="gpt-4o-mini",
            max_rows=2,
        ),
    )

    assert run.row_count == 2
    assert run.status == "completed"
    assert mock_run_and_log.await_count == 2

    stmt = select(EvalResult).where(EvalResult.run_id == run.id)
    rows = list((await db_session.execute(stmt)).scalars().all())
    assert len(rows) == 2
    assert sorted(r.row_index for r in rows) == [0, 1]


# ---------------------------------------------------------------------------
# Pure-function tests: _finalize_run (no DB)
# ---------------------------------------------------------------------------


def _make_run(row_count: int) -> EvalRun:
    return EvalRun(
        id=uuid.uuid4(),
        org_id=uuid.uuid4(),
        project_id=uuid.uuid4(),
        env_id=uuid.uuid4(),
        api_key_id=uuid.uuid4(),
        dataset_version_id=uuid.uuid4(),
        eval_config_id=uuid.uuid4(),
        feature="f",
        model="m",
        status="running",
        row_count=row_count,
        error_count=0,
    )


def _make_result(
    row_index: int,
    *,
    row_score: float | None,
    cost_usd: Decimal | None = None,
    latency_ms: int | None = None,
    error: str | None = None,
) -> EvalResult:
    return EvalResult(
        run_id=uuid.uuid4(),
        row_index=row_index,
        input="in",
        expected="exp",
        actual="act" if error is None else None,
        scores=[],
        row_score=row_score,
        cost_usd=cost_usd,
        latency_ms=latency_ms,
        error=error,
    )


class TestFinalizeRun:
    def test_all_successful_computes_mean_and_sums(self):
        run = _make_run(row_count=3)
        results = [
            _make_result(0, row_score=1.0, cost_usd=Decimal("0.001000"), latency_ms=100),
            _make_result(1, row_score=0.5, cost_usd=Decimal("0.002000"), latency_ms=200),
            _make_result(2, row_score=0.0, cost_usd=None, latency_ms=50),
        ]

        _finalize_run(run, results)

        assert run.status == "completed"
        assert run.error_count == 0
        assert run.aggregate_score == pytest.approx(0.5)
        assert run.total_cost_usd == Decimal("0.003000")
        assert run.total_latency_ms == 350
        assert run.completed_at is not None

    def test_partial_errors_excludes_failed_rows_from_aggregates(self):
        run = _make_run(row_count=3)
        results = [
            _make_result(0, row_score=1.0, cost_usd=Decimal("0.010000"), latency_ms=100),
            _make_result(1, row_score=None, error="TimeoutError: timed out"),
            _make_result(2, row_score=0.5, cost_usd=Decimal("0.020000"), latency_ms=250),
        ]

        _finalize_run(run, results)

        assert run.status == "completed"
        assert run.error_count == 1
        assert run.aggregate_score == pytest.approx(0.75)
        assert run.total_cost_usd == Decimal("0.030000")
        assert run.total_latency_ms == 350
        assert run.completed_at is not None

    def test_all_failed_marks_status_failed_and_nulls_aggregates(self):
        run = _make_run(row_count=2)
        results = [
            _make_result(0, row_score=None, error="RuntimeError: boom"),
            _make_result(1, row_score=None, error="RuntimeError: boom"),
        ]

        _finalize_run(run, results)

        assert run.status == "failed"
        assert run.error_count == 2
        assert run.aggregate_score is None
        assert run.total_cost_usd is None
        assert run.total_latency_ms is None
        assert run.completed_at is not None
