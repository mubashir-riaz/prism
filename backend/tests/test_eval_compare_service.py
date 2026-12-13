"""Unit & service integration tests for app/services/eval_compare_service.py."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
import json
import uuid

import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.dataset_version import DatasetVersion
from app.models.eval_config import EvalConfig
from app.models.eval_result import EvalResult
from app.models.eval_run import EvalRun
from app.repositories.eval_run_repository import EvalRunRepository
from app.repositories.organization_repository import OrganizationRepository
from app.schemas.eval_compare import CostDelta, EvaluatorDelta, LatencyDelta, ScoreDelta
from app.schemas.eval_config import EvaluatorSpec
from app.services import dataset_service, eval_config_service
from app.services.eval_compare_service import (
    EvalRunNotFoundError,
    _build_warnings,
    _delta,
    _detect_regressions,
    _per_evaluator_means,
    compare_runs,
)
from tests.conftest import APIKeyHeaders, SeededOrg


# ---------------------------------------------------------------------------
# Pure helper factories (no DB)
# ---------------------------------------------------------------------------


def _res(
    row_index: int,
    scores: list[dict],
    *,
    error: str | None = None,
) -> EvalResult:
    return EvalResult(
        run_id=uuid.uuid4(),
        row_index=row_index,
        input="q",
        expected="e",
        actual="a" if error is None else None,
        scores=scores,
        row_score=0.5 if error is None else None,
        error=error,
    )


def _run(
    *,
    dataset_version_id: uuid.UUID | None = None,
    eval_config_id: uuid.UUID | None = None,
    model: str = "gpt-4o-mini",
    status: str = "completed",
) -> EvalRun:
    return EvalRun(
        id=uuid.uuid4(),
        org_id=uuid.uuid4(),
        project_id=uuid.uuid4(),
        env_id=uuid.uuid4(),
        api_key_id=uuid.uuid4(),
        dataset_version_id=dataset_version_id or uuid.uuid4(),
        eval_config_id=eval_config_id or uuid.uuid4(),
        feature="sentiment",
        model=model,
        status=status,
        row_count=3,
        error_count=0,
    )


def _neutral_score_delta() -> ScoreDelta:
    return ScoreDelta(run_a=0.9, run_b=0.9, delta=0.0, delta_pct=0.0)


def _neutral_cost_delta() -> CostDelta:
    return CostDelta(
        run_a=Decimal("0.010000"),
        run_b=Decimal("0.010000"),
        delta=Decimal("0.000000"),
        delta_pct=0.0,
    )


def _neutral_latency_delta() -> LatencyDelta:
    return LatencyDelta(run_a=100, run_b=100, delta=0, delta_pct=0.0)


# ---------------------------------------------------------------------------
# Pure unit tests (no DB)
# ---------------------------------------------------------------------------


class TestPerEvaluatorMeans:
    def test_computes_means_and_excludes_errored_rows(self):
        results = [
            _res(0, [{"name": "exact_match", "value": 1.0}, {"name": "judge", "value": 0.75}]),
            _res(1, [{"name": "exact_match", "value": 1.0}, {"name": "judge", "value": 0.50}]),
            _res(
                2,
                [{"name": "exact_match", "value": 0.0}, {"name": "judge", "value": 0.0}],
                error="TimeoutError: timed out",
            ),
        ]
        means = _per_evaluator_means(results)
        assert means["exact_match"] == pytest.approx(1.0)
        assert means["judge"] == pytest.approx(0.625)

    def test_empty_or_all_errored_returns_empty_dict(self):
        assert _per_evaluator_means([]) == {}
        all_errored = [
            _res(0, [], error="RuntimeError: fail 1"),
            _res(1, [], error="RuntimeError: fail 2"),
        ]
        assert _per_evaluator_means(all_errored) == {}


class TestDelta:
    def test_score_drop(self):
        d, dp = _delta(0.91, 0.82)
        assert d == pytest.approx(-0.09)
        assert dp == pytest.approx(-9.89010989, rel=1e-4)

    def test_none_input_returns_none_pair(self):
        assert _delta(None, 0.5) == (None, None)
        assert _delta(0.5, None) == (None, None)
        assert _delta(None, None) == (None, None)

    def test_zero_baseline_returns_delta_and_none_pct(self):
        d, dp = _delta(0.0, 0.4)
        assert d == pytest.approx(0.4)
        assert dp is None


class TestDetectRegressions:
    def test_no_regressions_returns_empty_list(self):
        reasons = _detect_regressions(
            aggregate=ScoreDelta(run_a=None, run_b=None, delta=None, delta_pct=None),
            per_evaluator=[],
            cost=CostDelta(run_a=None, run_b=None, delta=None, delta_pct=None),
            latency=LatencyDelta(run_a=None, run_b=None, delta=None, delta_pct=None),
            error_count_delta=0,
        )
        assert reasons == []

    def test_individual_triggers_fire(self):
        # Aggregate drop
        assert _detect_regressions(
            aggregate=ScoreDelta(run_a=0.90, run_b=0.80, delta=-0.10, delta_pct=-11.11),
            per_evaluator=[],
            cost=_neutral_cost_delta(),
            latency=_neutral_latency_delta(),
            error_count_delta=0,
        ) == ["aggregate"]

        # Per-evaluator drop
        assert _detect_regressions(
            aggregate=_neutral_score_delta(),
            per_evaluator=[
                EvaluatorDelta(
                    name="exact_match",
                    run_a=0.90,
                    run_b=0.80,
                    delta=-0.10,
                    delta_pct=-11.11,
                )
            ],
            cost=_neutral_cost_delta(),
            latency=_neutral_latency_delta(),
            error_count_delta=0,
        ) == ["evaluator:exact_match"]

        # Error count increase
        assert _detect_regressions(
            aggregate=_neutral_score_delta(),
            per_evaluator=[],
            cost=_neutral_cost_delta(),
            latency=_neutral_latency_delta(),
            error_count_delta=1,
        ) == ["error_count"]

        # Cost increase >= 20%
        assert _detect_regressions(
            aggregate=_neutral_score_delta(),
            per_evaluator=[],
            cost=CostDelta(
                run_a=Decimal("0.10"),
                run_b=Decimal("0.125"),
                delta=Decimal("0.025"),
                delta_pct=25.0,
            ),
            latency=_neutral_latency_delta(),
            error_count_delta=0,
        ) == ["cost"]

        # Latency increase >= 20%
        assert _detect_regressions(
            aggregate=_neutral_score_delta(),
            per_evaluator=[],
            cost=_neutral_cost_delta(),
            latency=LatencyDelta(run_a=100, run_b=130, delta=30, delta_pct=30.0),
            error_count_delta=0,
        ) == ["latency"]

    def test_multiple_triggers_are_sorted(self):
        reasons = _detect_regressions(
            aggregate=ScoreDelta(run_a=0.91, run_b=0.82, delta=-0.09, delta_pct=-9.89),
            per_evaluator=[
                EvaluatorDelta(name="judge", run_a=0.80, run_b=0.70, delta=-0.10, delta_pct=-12.5),
                EvaluatorDelta(name="exact_match", run_a=0.90, run_b=0.80, delta=-0.10, delta_pct=-11.11),
            ],
            cost=CostDelta(
                run_a=Decimal("0.10"),
                run_b=Decimal("0.15"),
                delta=Decimal("0.05"),
                delta_pct=50.0,
            ),
            latency=LatencyDelta(run_a=100, run_b=150, delta=50, delta_pct=50.0),
            error_count_delta=2,
        )
        assert reasons == sorted(reasons)
        assert reasons == [
            "aggregate",
            "cost",
            "error_count",
            "evaluator:exact_match",
            "evaluator:judge",
            "latency",
        ]


class TestBuildWarnings:
    def test_identical_finalized_runs_produce_no_warnings(self):
        dv_id = uuid.uuid4()
        cfg_id = uuid.uuid4()
        run_a = _run(dataset_version_id=dv_id, eval_config_id=cfg_id)
        run_b = _run(dataset_version_id=dv_id, eval_config_id=cfg_id)
        assert _build_warnings(run_a, run_b) == []

    def test_all_mismatch_and_running_warnings(self):
        run_a = _run(model="gpt-4o-mini", status="running")
        run_b = _run(model="gpt-4o", status="running")
        warnings = _build_warnings(run_a, run_b)
        assert "dataset_mismatch" in warnings
        assert "model_mismatch" in warnings
        assert "eval_config_mismatch" in warnings
        assert "run_a_not_finalized" in warnings
        assert "run_b_not_finalized" in warnings


# ---------------------------------------------------------------------------
# Service integration tests (in-memory / test DB)
# ---------------------------------------------------------------------------


@pytest_asyncio.fixture
async def seeded_assets(
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_for_project: APIKeyHeaders,
) -> tuple[DatasetVersion, EvalConfig, EvalConfig]:
    ds = await dataset_service.create_dataset(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_for_project.project.id,
        name=f"cmp-ds-{uuid.uuid4().hex[:8]}",
    )
    rows = [
        {"input": "q0", "expected": "a0"},
        {"input": "q1", "expected": "a1"},
    ]
    dv, _ = await dataset_service.upload_version(
        db_session,
        dataset_id=ds.id,
        org_id=seeded_org.org_id,
        file_bytes=b"\n".join(json.dumps(r).encode() for r in rows) + b"\n",
    )
    cfg1 = await eval_config_service.create_eval_config(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_for_project.project.id,
        name=f"cmp-cfg-1-{uuid.uuid4().hex[:8]}",
        evaluators=[
            EvaluatorSpec(name="exact_match", weight=0.5),
            EvaluatorSpec(name="contains", weight=0.5),
        ],
    )
    cfg2 = await eval_config_service.create_eval_config(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_for_project.project.id,
        name=f"cmp-cfg-2-{uuid.uuid4().hex[:8]}",
        evaluators=[
            EvaluatorSpec(name="exact_match", weight=0.5),
            EvaluatorSpec(name="length_bounds", weight=0.5),
        ],
    )
    return dv, cfg1, cfg2


async def _insert_run_with_results(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
    api_key: APIKeyHeaders,
    dv_id: uuid.UUID,
    cfg_id: uuid.UUID,
    prompt_version: str,
    aggregate_score: float,
    total_cost_usd: Decimal,
    total_latency_ms: int,
    per_row_scores: list[list[dict]],
    error_count: int = 0,
) -> EvalRun:
    repo = EvalRunRepository()
    run = await repo.create_run(
        db,
        org_id=org_id,
        project_id=api_key.project.id,
        env_id=api_key.environment.id,
        api_key_id=api_key.key_record.id,
        dataset_version_id=dv_id,
        eval_config_id=cfg_id,
        feature="sentiment",
        prompt_version=prompt_version,
        model="gpt-4o-mini",
        status="completed",
        row_count=len(per_row_scores),
        error_count=error_count,
        aggregate_score=aggregate_score,
        total_cost_usd=total_cost_usd,
        total_latency_ms=total_latency_ms,
        completed_at=datetime.now(timezone.utc),
    )
    for idx, scores in enumerate(per_row_scores):
        await repo.create_result(
            db,
            run_id=run.id,
            row_index=idx,
            input=f"q{idx}",
            expected=f"a{idx}",
            actual=f"a{idx}",
            scores=scores,
            row_score=aggregate_score,
            cost_usd=total_cost_usd / len(per_row_scores),
            latency_ms=total_latency_ms // len(per_row_scores),
            error=None,
        )
    await db.commit()
    return run


@pytest.mark.asyncio
async def test_compare_runs_detects_regression(
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_for_project: APIKeyHeaders,
    seeded_assets: tuple[DatasetVersion, EvalConfig, EvalConfig],
):
    dv, cfg1, _ = seeded_assets

    run_a = await _insert_run_with_results(
        db_session,
        org_id=seeded_org.org_id,
        api_key=api_key_for_project,
        dv_id=dv.id,
        cfg_id=cfg1.id,
        prompt_version="v1",
        aggregate_score=0.91,
        total_cost_usd=Decimal("0.010000"),
        total_latency_ms=200,
        per_row_scores=[
            [{"name": "exact_match", "value": 1.0}, {"name": "contains", "value": 1.0}],
            [{"name": "exact_match", "value": 0.8}, {"name": "contains", "value": 1.0}],
        ],
    )
    run_b = await _insert_run_with_results(
        db_session,
        org_id=seeded_org.org_id,
        api_key=api_key_for_project,
        dv_id=dv.id,
        cfg_id=cfg1.id,
        prompt_version="v2",
        aggregate_score=0.82,
        total_cost_usd=Decimal("0.010000"),
        total_latency_ms=200,
        per_row_scores=[
            [{"name": "exact_match", "value": 0.5}, {"name": "contains", "value": 1.0}],
            [{"name": "exact_match", "value": 0.5}, {"name": "contains", "value": 1.0}],
        ],
    )

    out = await compare_runs(
        db_session,
        org_id=seeded_org.org_id,
        run_a_id=run_a.id,
        run_b_id=run_b.id,
    )

    assert out.regression is True
    assert "aggregate" in out.regression_reasons
    assert "evaluator:exact_match" in out.regression_reasons
    assert out.aggregate.delta == pytest.approx(-0.09)
    assert out.warnings == []


@pytest.mark.asyncio
async def test_compare_identical_runs_has_no_regression_and_zero_deltas(
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_for_project: APIKeyHeaders,
    seeded_assets: tuple[DatasetVersion, EvalConfig, EvalConfig],
):
    dv, cfg1, _ = seeded_assets

    run_a = await _insert_run_with_results(
        db_session,
        org_id=seeded_org.org_id,
        api_key=api_key_for_project,
        dv_id=dv.id,
        cfg_id=cfg1.id,
        prompt_version="v1",
        aggregate_score=0.85,
        total_cost_usd=Decimal("0.020000"),
        total_latency_ms=300,
        per_row_scores=[
            [{"name": "exact_match", "value": 0.85}, {"name": "contains", "value": 0.85}],
        ],
    )

    out = await compare_runs(
        db_session,
        org_id=seeded_org.org_id,
        run_a_id=run_a.id,
        run_b_id=run_a.id,
    )

    assert out.regression is False
    assert out.regression_reasons == []
    assert out.aggregate.delta == pytest.approx(0.0)
    assert out.cost.delta == Decimal("0.000000")
    assert out.latency.delta == 0
    assert out.error_count_delta == 0
    assert all(ev.delta == pytest.approx(0.0) for ev in out.per_evaluator)


@pytest.mark.asyncio
async def test_compare_runs_missing_run_raises_not_found(
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_for_project: APIKeyHeaders,
    seeded_assets: tuple[DatasetVersion, EvalConfig, EvalConfig],
):
    dv, cfg1, _ = seeded_assets
    run_a = await _insert_run_with_results(
        db_session,
        org_id=seeded_org.org_id,
        api_key=api_key_for_project,
        dv_id=dv.id,
        cfg_id=cfg1.id,
        prompt_version="v1",
        aggregate_score=0.9,
        total_cost_usd=Decimal("0.01"),
        total_latency_ms=100,
        per_row_scores=[[{"name": "exact_match", "value": 0.9}]],
    )

    with pytest.raises(EvalRunNotFoundError):
        await compare_runs(
            db_session,
            org_id=seeded_org.org_id,
            run_a_id=run_a.id,
            run_b_id=uuid.uuid4(),
        )


@pytest.mark.asyncio
async def test_compare_runs_cross_org_raises_not_found(
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_for_project: APIKeyHeaders,
    seeded_assets: tuple[DatasetVersion, EvalConfig, EvalConfig],
):
    dv, cfg1, _ = seeded_assets
    run_a = await _insert_run_with_results(
        db_session,
        org_id=seeded_org.org_id,
        api_key=api_key_for_project,
        dv_id=dv.id,
        cfg_id=cfg1.id,
        prompt_version="v1",
        aggregate_score=0.9,
        total_cost_usd=Decimal("0.01"),
        total_latency_ms=100,
        per_row_scores=[[{"name": "exact_match", "value": 0.9}]],
    )

    # Create a separate org
    suffix = uuid.uuid4().hex[:8]
    other_org = await OrganizationRepository(db_session).create(
        name=f"Other Org {suffix}",
        slug=f"other-{suffix}",
    )
    await db_session.commit()

    with pytest.raises(EvalRunNotFoundError):
        await compare_runs(
            db_session,
            org_id=other_org.id,
            run_a_id=run_a.id,
            run_b_id=run_a.id,
        )


@pytest.mark.asyncio
async def test_compare_runs_different_eval_configs_unions_evaluators_and_warns(
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_for_project: APIKeyHeaders,
    seeded_assets: tuple[DatasetVersion, EvalConfig, EvalConfig],
):
    dv, cfg1, cfg2 = seeded_assets

    run_a = await _insert_run_with_results(
        db_session,
        org_id=seeded_org.org_id,
        api_key=api_key_for_project,
        dv_id=dv.id,
        cfg_id=cfg1.id,
        prompt_version="v1",
        aggregate_score=0.9,
        total_cost_usd=Decimal("0.01"),
        total_latency_ms=100,
        per_row_scores=[
            [{"name": "exact_match", "value": 0.9}, {"name": "contains", "value": 1.0}],
        ],
    )
    run_b = await _insert_run_with_results(
        db_session,
        org_id=seeded_org.org_id,
        api_key=api_key_for_project,
        dv_id=dv.id,
        cfg_id=cfg2.id,
        prompt_version="v2",
        aggregate_score=0.9,
        total_cost_usd=Decimal("0.01"),
        total_latency_ms=100,
        per_row_scores=[
            [{"name": "exact_match", "value": 0.9}, {"name": "length_bounds", "value": 1.0}],
        ],
    )

    out = await compare_runs(
        db_session,
        org_id=seeded_org.org_id,
        run_a_id=run_a.id,
        run_b_id=run_b.id,
    )

    assert "eval_config_mismatch" in out.warnings
    by_name = {ev.name: ev for ev in out.per_evaluator}
    assert sorted(by_name.keys()) == ["contains", "exact_match", "length_bounds"]
    assert by_name["contains"].run_a == pytest.approx(1.0)
    assert by_name["contains"].run_b is None
    assert by_name["contains"].delta is None
    assert by_name["length_bounds"].run_a is None
    assert by_name["length_bounds"].run_b == pytest.approx(1.0)
    assert by_name["length_bounds"].delta is None
