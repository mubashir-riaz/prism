"""End-to-end integration test for Phase 7 — EvalRun pipeline with JudgeEvaluator + JudgeCache.

Mocks ONLY:
- ``app.services.eval_run_service.run_and_log`` (system-under-test LLM)
- ``OpenAIProvider.complete`` (judge LLM)

Everything else — ``start_eval_run``, ``run_evaluators``, ``ExactMatchEvaluator``,
``JudgeEvaluator``, ``judge_cache``, and the database — runs for real.
"""

from __future__ import annotations

import json
import uuid
from unittest.mock import AsyncMock

import pytest
import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

import app.core.judge_cache as judge_cache_module
from app.core.config import settings
from app.core.judge_cache import init_judge_cache
from app.integrations.llm.base import LLMResponse
from app.integrations.llm.openai_provider import OpenAIProvider
from app.models.dataset_version import DatasetVersion
from app.models.eval_config import EvalConfig
from app.models.eval_result import EvalResult
from app.schemas.eval_config import EvaluatorSpec
from app.schemas.eval_run import EvalRunIn
from app.services import dataset_service, eval_config_service
from app.services.eval_run_service import start_eval_run
from tests.conftest import APIKeyHeaders, SeededOrg


# ---------------------------------------------------------------------------
# Helpers & Fixtures
# ---------------------------------------------------------------------------


def _make_jsonl(rows: list[dict]) -> bytes:
    return b"\n".join(json.dumps(r).encode() for r in rows) + b"\n"


THREE_SENTIMENT_ROWS = [
    {"input": "Loved this product!", "expected": "POSITIVE"},
    {"input": "Terrible delivery.", "expected": "NEGATIVE"},
    {"input": "Works great, very happy.", "expected": "POSITIVE"},
]


def _llm_response(output: str, model: str = "gpt-4o-mini") -> LLMResponse:
    return LLMResponse(
        output=output,
        model=model,
        prompt_tokens=15,
        completion_tokens=6,
        total_tokens=21,
        latency_ms=45,
    )


@pytest_asyncio.fixture
async def judge_run_context(
    test_db: AsyncEngine,
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_for_project: APIKeyHeaders,
    monkeypatch: pytest.MonkeyPatch,
) -> tuple[DatasetVersion, EvalConfig]:
    """Seed a 3-row dataset version + with-judge config and initialise judge_cache."""
    monkeypatch.setattr(settings, "OPENAI_API_KEY", "test-openai-key")
    previous = judge_cache_module._session_maker
    init_judge_cache(
        async_sessionmaker(test_db, class_=AsyncSession, expire_on_commit=False)
    )

    ds = await dataset_service.create_dataset(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_for_project.project.id,
        name=f"judge-e2e-ds-{uuid.uuid4().hex[:8]}",
    )
    dv, _ = await dataset_service.upload_version(
        db_session,
        dataset_id=ds.id,
        org_id=seeded_org.org_id,
        file_bytes=_make_jsonl(THREE_SENTIMENT_ROWS),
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
# End-to-end integration test (done-when)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_eval_run_with_judge_caches_across_runs(
    monkeypatch: pytest.MonkeyPatch,
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_for_project: APIKeyHeaders,
    judge_run_context: tuple[DatasetVersion, EvalConfig],
):
    dv, cfg = judge_run_context

    # Mock SUT LLM (run_and_log) with deterministic outputs
    mock_sut = AsyncMock(return_value=_llm_response("POSITIVE"))
    monkeypatch.setattr("app.services.eval_run_service.run_and_log", mock_sut)

    # Mock judge LLM (OpenAIProvider.complete) with deterministic JSON evaluation
    mock_judge = AsyncMock(
        return_value=_llm_response(
            '{"score": 4, "rationale": "Clear sentiment classification."}'
        )
    )
    monkeypatch.setattr(OpenAIProvider, "complete", mock_judge)

    payload = EvalRunIn(
        dataset_version_id=dv.id,
        eval_config_id=cfg.id,
        feature="sentiment",
        model="gpt-4o-mini",
    )

    # --- Run 1: populates judge_cache ---
    run1 = await start_eval_run(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_for_project.project.id,
        env_id=api_key_for_project.environment.id,
        api_key_id=api_key_for_project.key_record.id,
        payload=payload,
    )

    assert run1.status == "completed"
    assert run1.error_count == 0
    assert run1.aggregate_score is not None
    assert mock_judge.call_count == 3

    run1_results = list(
        (
            await db_session.execute(
                select(EvalResult)
                .where(EvalResult.run_id == run1.id)
                .order_by(EvalResult.row_index.asc())
            )
        )
        .scalars()
        .all()
    )
    assert len(run1_results) == 3
    for res in run1_results:
        judge_entries = [s for s in res.scores if s.get("name") == "judge"]
        assert len(judge_entries) == 1
        assert judge_entries[0]["rationale"]
        assert judge_entries[0]["value"] == pytest.approx(0.75)

    # --- Run 2: all 3 rows hit judge_cache, zero new judge LLM calls ---
    run2 = await start_eval_run(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_for_project.project.id,
        env_id=api_key_for_project.environment.id,
        api_key_id=api_key_for_project.key_record.id,
        payload=payload,
    )

    assert run2.status == "completed"
    assert run2.error_count == 0
    assert mock_judge.call_count == 3  # no new judge calls on run 2
    assert run2.aggregate_score == pytest.approx(run1.aggregate_score)
