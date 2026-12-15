"""Full end-to-end integration test mirroring scripts/demo_compare.py.

Exercises the complete Phase 4 → Phase 5 → Phase 6 → Phase 7 → Phase 8 stack:
DatasetVersion + with-judge EvalConfig → start_eval_run (Run A & Run B) →
compare_runs (regression detection + self-compare).
"""

from __future__ import annotations

import json
import uuid
from unittest.mock import AsyncMock

import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

import app.core.judge_cache as judge_cache_module
from app.core.config import settings
from app.core.judge_cache import init_judge_cache
from app.integrations.llm.base import LLMResponse
from app.integrations.llm.openai_provider import OpenAIProvider
from app.models.dataset_version import DatasetVersion
from app.models.eval_config import EvalConfig
from app.schemas.eval_config import EvaluatorSpec
from app.schemas.eval_run import EvalRunIn
from app.services import dataset_service, eval_config_service
from app.services.eval_compare_service import compare_runs
from app.services.eval_run_service import start_eval_run
from tests.conftest import APIKeyHeaders, SeededOrg


# ---------------------------------------------------------------------------
# Helpers & Fixtures
# ---------------------------------------------------------------------------


SENTIMENT_ROWS = [
    {"input": "The product arrived on time and works perfectly.", "expected": "POSITIVE"},
    {"input": "Absolutely love this service.", "expected": "POSITIVE"},
    {"input": "Great value for money.", "expected": "POSITIVE"},
    {"input": "Delivery was late and packaging was damaged.", "expected": "NEGATIVE"},
    {"input": "Terrible customer service.", "expected": "NEGATIVE"},
]


def _make_jsonl(rows: list[dict]) -> bytes:
    return b"\n".join(json.dumps(r).encode() for r in rows) + b"\n"


@pytest_asyncio.fixture
async def e2e_context(
    test_db: AsyncEngine,
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_for_project: APIKeyHeaders,
    monkeypatch: pytest.MonkeyPatch,
) -> tuple[DatasetVersion, EvalConfig]:
    monkeypatch.setattr(settings, "OPENAI_API_KEY", "test-openai-key")
    previous = judge_cache_module._session_maker
    init_judge_cache(
        async_sessionmaker(test_db, class_=AsyncSession, expire_on_commit=False)
    )

    ds = await dataset_service.create_dataset(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_for_project.project.id,
        name=f"sentiment-golden-{uuid.uuid4().hex[:8]}",
    )
    dv, _ = await dataset_service.upload_version(
        db_session,
        dataset_id=ds.id,
        org_id=seeded_org.org_id,
        file_bytes=_make_jsonl(SENTIMENT_ROWS),
    )
    cfg = await eval_config_service.create_eval_config(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_for_project.project.id,
        name="with-judge",
        evaluators=[
            EvaluatorSpec(name="exact_match", weight=0.3),
            EvaluatorSpec(name="judge", weight=0.7),
        ],
    )

    try:
        yield dv, cfg
    finally:
        judge_cache_module._session_maker = previous


# ---------------------------------------------------------------------------
# End-to-end comparison test
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_compare_runs_end_to_end_detects_regression_and_self_compare_is_clean(
    monkeypatch: pytest.MonkeyPatch,
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_for_project: APIKeyHeaders,
    e2e_context: tuple[DatasetVersion, EvalConfig],
):
    dv, cfg = e2e_context

    # Deterministic mock for JudgeEvaluator's OpenAIProvider.complete:
    # degraded outputs ("I'm not sure, but:") receive score 2; exact outputs receive score 5.
    async def _fake_judge(self, prompt: str, *, model=None, temperature=None) -> LLMResponse:
        if "I'm not sure, but:" in prompt:
            out = '{"score": 2, "rationale": "Uncertain and incomplete label."}'
        else:
            out = '{"score": 5, "rationale": "Exact and clear sentiment label."}'
        return LLMResponse(
            output=out,
            model=model or "gpt-4o-mini",
            prompt_tokens=40,
            completion_tokens=15,
            total_tokens=55,
            latency_ms=40,
        )

    monkeypatch.setattr(OpenAIProvider, "complete", _fake_judge)

    # --- Run A: exact expected outputs ---
    async def _sut_run_a(*args, **kwargs) -> LLMResponse:
        idx = kwargs["metadata"]["row_index"]
        return LLMResponse(
            output=SENTIMENT_ROWS[idx]["expected"],
            model="gpt-4o-mini",
            prompt_tokens=15,
            completion_tokens=4,
            total_tokens=19,
            latency_ms=100,
        )

    monkeypatch.setattr(
        "app.services.eval_run_service.run_and_log",
        AsyncMock(side_effect=_sut_run_a),
    )
    run_a = await start_eval_run(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_for_project.project.id,
        env_id=api_key_for_project.environment.id,
        api_key_id=api_key_for_project.key_record.id,
        payload=EvalRunIn(
            dataset_version_id=dv.id,
            eval_config_id=cfg.id,
            feature="sentiment",
            model="gpt-4o-mini",
            prompt_version="prompt-v1",
            max_rows=5,
        ),
    )

    # --- Run B: degraded outputs ---
    async def _sut_run_b(*args, **kwargs) -> LLMResponse:
        idx = kwargs["metadata"]["row_index"]
        expected = SENTIMENT_ROWS[idx]["expected"]
        return LLMResponse(
            output=f"I'm not sure, but: {expected[:1]}",
            model="gpt-4o-mini",
            prompt_tokens=15,
            completion_tokens=12,
            total_tokens=27,
            latency_ms=110,
        )

    monkeypatch.setattr(
        "app.services.eval_run_service.run_and_log",
        AsyncMock(side_effect=_sut_run_b),
    )
    run_b = await start_eval_run(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_for_project.project.id,
        env_id=api_key_for_project.environment.id,
        api_key_id=api_key_for_project.key_record.id,
        payload=EvalRunIn(
            dataset_version_id=dv.id,
            eval_config_id=cfg.id,
            feature="sentiment",
            model="gpt-4o-mini",
            prompt_version="prompt-v2",
            max_rows=5,
        ),
    )

    # 1. Compare Run A vs Run B → regression=True
    comparison = await compare_runs(
        db_session,
        org_id=seeded_org.org_id,
        run_a_id=run_a.id,
        run_b_id=run_b.id,
    )

    assert comparison.regression is True
    assert "aggregate" in comparison.regression_reasons
    assert "evaluator:exact_match" in comparison.regression_reasons
    assert "evaluator:judge" in comparison.regression_reasons
    assert comparison.aggregate.delta is not None and comparison.aggregate.delta < 0

    by_name = {ev.name: ev for ev in comparison.per_evaluator}
    assert by_name["exact_match"].delta is not None and by_name["exact_match"].delta < 0
    assert by_name["judge"].delta is not None and by_name["judge"].delta < 0

    # 2. Self-compare Run A vs Run A → regression=False
    self_comparison = await compare_runs(
        db_session,
        org_id=seeded_org.org_id,
        run_a_id=run_a.id,
        run_b_id=run_a.id,
    )

    assert self_comparison.regression is False
    assert self_comparison.regression_reasons == []
    assert self_comparison.aggregate.delta == pytest.approx(0.0)
