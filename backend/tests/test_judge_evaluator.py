"""Unit & integration tests for JudgeEvaluator and registry wiring."""

from __future__ import annotations

from unittest.mock import AsyncMock

import pytest
import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

import app.core.judge_cache as judge_cache_module
from app.core.config import settings
from app.core.judge_cache import init_judge_cache, set_cached_judge_score
from app.evaluation.judge.evaluator import JudgeEvaluator
from app.evaluation.registry import build_evaluator, run_evaluators
from app.integrations.llm.base import LLMResponse
from app.integrations.llm.openai_provider import OpenAIProvider
from app.models.judge_cache import JudgeCache


# ---------------------------------------------------------------------------
# Helpers & Fixtures
# ---------------------------------------------------------------------------


def _llm_response(output: str, model: str = "gpt-4o-mini") -> LLMResponse:
    return LLMResponse(
        output=output,
        model=model,
        prompt_tokens=20,
        completion_tokens=10,
        total_tokens=30,
        latency_ms=50,
    )


@pytest_asyncio.fixture
async def initialized_cache(
    test_db: AsyncEngine,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
):
    """Initialise judge_cache on test_db and ensure OpenAIProvider can construct."""
    monkeypatch.setattr(settings, "OPENAI_API_KEY", "test-openai-key")
    previous = judge_cache_module._session_maker
    init_judge_cache(
        async_sessionmaker(test_db, class_=AsyncSession, expire_on_commit=False)
    )
    try:
        yield
    finally:
        judge_cache_module._session_maker = previous


# ---------------------------------------------------------------------------
# Cache hit / miss tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_cache_hit_skips_llm_call(
    initialized_cache,
    monkeypatch: pytest.MonkeyPatch,
):
    evaluator = JudgeEvaluator(model="gpt-4o-mini")
    cache_key, rubric_hash = evaluator._cache_key(
        input="What is 2+2?",
        output="4",
        expected="4",
    )
    await set_cached_judge_score(
        cache_key=cache_key,
        model="gpt-4o-mini",
        rubric_hash=rubric_hash,
        score=1.0,
        rationale="[raw=5] Exact and clear.",
        raw_response='{"score": 5, "rationale": "Exact and clear."}',
    )

    mock_complete = AsyncMock(return_value=_llm_response('{"score": 1, "rationale": "unused"}'))
    monkeypatch.setattr(OpenAIProvider, "complete", mock_complete)

    score = await evaluator.score(input="What is 2+2?", output="4", expected="4")

    assert mock_complete.call_count == 0
    assert score.name == "judge"
    assert score.value == pytest.approx(1.0)
    assert score.rationale == "[raw=5] Exact and clear."


@pytest.mark.asyncio
async def test_cache_miss_then_hit_calls_llm_once_and_persists_row(
    initialized_cache,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
):
    mock_complete = AsyncMock(
        return_value=_llm_response('{"score": 4, "rationale": "good"}')
    )
    monkeypatch.setattr(OpenAIProvider, "complete", mock_complete)

    evaluator = JudgeEvaluator(model="gpt-4o-mini")

    first = await evaluator.score(input="Explain gravity", output="Mass attracts mass.", expected="")
    second = await evaluator.score(input="Explain gravity", output="Mass attracts mass.", expected="")

    assert mock_complete.call_count == 1
    assert first.value == pytest.approx(0.75)
    assert first.rationale == "[raw=4] good"
    assert second == first

    cache_key, _ = evaluator._cache_key(
        input="Explain gravity",
        output="Mass attracts mass.",
        expected="",
    )
    row = (
        await db_session.execute(
            select(JudgeCache).where(JudgeCache.cache_key == cache_key)
        )
    ).scalars().first()
    assert row is not None
    assert float(row.score) == pytest.approx(0.75)


# ---------------------------------------------------------------------------
# Fail-soft tests: LLM failure (uncached) vs Parse failure (cached)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_llm_failure_returns_zero_and_is_not_cached(
    initialized_cache,
    monkeypatch: pytest.MonkeyPatch,
):
    mock_complete = AsyncMock(
        side_effect=[
            RuntimeError("upstream timeout"),
            _llm_response('{"score": 5, "rationale": "recovered"}'),
        ]
    )
    monkeypatch.setattr(OpenAIProvider, "complete", mock_complete)

    evaluator = JudgeEvaluator(model="gpt-4o-mini")

    first = await evaluator.score(input="q", output="a", expected="a")
    assert first.value == pytest.approx(0.0)
    assert first.rationale is not None
    assert first.rationale.startswith("judge_error:")

    # Second call must retry the LLM (not cached) and succeed.
    second = await evaluator.score(input="q", output="a", expected="a")
    assert mock_complete.call_count == 2
    assert second.value == pytest.approx(1.0)
    assert second.rationale == "[raw=5] recovered"


@pytest.mark.asyncio
async def test_parse_failure_returns_zero_and_is_cached(
    initialized_cache,
    monkeypatch: pytest.MonkeyPatch,
):
    mock_complete = AsyncMock(return_value=_llm_response("garbage non-json output"))
    monkeypatch.setattr(OpenAIProvider, "complete", mock_complete)

    evaluator = JudgeEvaluator(model="gpt-4o-mini")

    first = await evaluator.score(input="q-bad", output="a-bad", expected="exp")
    assert first.value == pytest.approx(0.0)
    assert first.rationale is not None
    assert first.rationale.startswith("parse_error:")

    # Second call hits cache — no second LLM call wasted.
    second = await evaluator.score(input="q-bad", output="a-bad", expected="exp")
    assert mock_complete.call_count == 1
    assert second.value == pytest.approx(0.0)
    assert second.rationale is not None
    assert second.rationale.startswith("parse_error:")


# ---------------------------------------------------------------------------
# Custom rubric & registry wiring
# ---------------------------------------------------------------------------


def test_different_rubrics_produce_different_cache_keys():
    ev_a = JudgeEvaluator(rubric="Check factual accuracy only.", model="gpt-4o-mini")
    ev_b = JudgeEvaluator(rubric="Check tone and politeness only.", model="gpt-4o-mini")

    key_a, hash_a = ev_a._cache_key(input="hi", output="hello", expected="hello")
    key_b, hash_b = ev_b._cache_key(input="hi", output="hello", expected="hello")

    assert hash_a != hash_b
    assert key_a != key_b


@pytest.mark.asyncio
async def test_registry_builds_judge_and_forwards_top_level_rubric(
    initialized_cache,
    monkeypatch: pytest.MonkeyPatch,
):
    assert isinstance(build_evaluator("judge"), JudgeEvaluator)

    captured_prompts: list[str] = []

    async def _fake_complete(self, prompt: str, *, model=None, temperature=None) -> LLMResponse:
        captured_prompts.append(prompt)
        return _llm_response('{"score": 5, "rationale": "matches rubric"}')

    monkeypatch.setattr(OpenAIProvider, "complete", _fake_complete)

    custom_rubric = "Score 5 iff output mentions photosynthesis."
    scores = await run_evaluators(
        [{"name": "judge", "weight": 1.0, "rubric": custom_rubric}],
        input="How do plants make food?",
        output="Plants use photosynthesis.",
        expected="",
    )

    assert len(scores) == 1
    assert scores[0].name == "judge"
    assert scores[0].value == pytest.approx(1.0)
    assert custom_rubric in captured_prompts[0]


@pytest.mark.asyncio
async def test_judge_uses_gemini_provider_for_gemini_models(
    initialized_cache,
    monkeypatch: pytest.MonkeyPatch,
):
    from unittest.mock import patch

    from app.integrations.llm.gemini_provider import GeminiProvider

    monkeypatch.setattr(settings, "GEMINI_API_KEY", "test-gemini-key")
    mock_complete = AsyncMock(
        return_value=_llm_response(
            '{"score": 5, "rationale": "accurate"}',
            model="gemini-3.8-flash",
        )
    )
    monkeypatch.setattr(GeminiProvider, "complete", mock_complete)

    evaluator = JudgeEvaluator(model="gemini-3.8-flash")
    with patch("app.integrations.llm.gemini_provider.genai.Client"):
        score = await evaluator.score(input="2+2?", output="4", expected="4")

    assert isinstance(evaluator._provider, GeminiProvider)
    assert mock_complete.call_count == 1
    assert mock_complete.call_args.kwargs["model"] == "gemini-3.8-flash"
    assert mock_complete.call_args.kwargs["temperature"] == settings.JUDGE_TEMPERATURE
    assert score.value == pytest.approx(1.0)
    assert score.rationale == "[raw=5] accurate"
