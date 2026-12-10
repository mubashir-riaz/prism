"""Unit and integration tests for app/core/judge_cache.py and JudgeCache model."""

from __future__ import annotations

import hashlib

import pytest
import pytest_asyncio
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

import app.core.judge_cache as judge_cache_module
from app.core.judge_cache import (
    get_cached_judge_score,
    init_judge_cache,
    set_cached_judge_score,
)
from app.models.judge_cache import JudgeCache


# ---------------------------------------------------------------------------
# Helpers & Fixtures
# ---------------------------------------------------------------------------


def _key(tag: str) -> str:
    return hashlib.sha256(tag.encode()).hexdigest()


@pytest_asyncio.fixture
async def initialized_cache(test_db: AsyncEngine, db_session: AsyncSession):
    """Point judge_cache at the test database engine and restore previous state."""
    previous = judge_cache_module._session_maker
    init_judge_cache(
        async_sessionmaker(test_db, class_=AsyncSession, expire_on_commit=False)
    )
    try:
        yield
    finally:
        judge_cache_module._session_maker = previous


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_set_then_get_returns_stored_tuple(initialized_cache):
    cache_key = _key("hit-case")
    await set_cached_judge_score(
        cache_key=cache_key,
        model="gpt-4o-mini",
        rubric_hash="abcd1234efgh5678",
        score=0.75,
        rationale="Clear and accurate response.",
        raw_response='{"score": 4, "rationale": "Clear and accurate response."}',
    )

    cached = await get_cached_judge_score(cache_key=cache_key)
    assert cached is not None
    score, rationale = cached
    assert score == pytest.approx(0.75)
    assert rationale == "Clear and accurate response."


@pytest.mark.asyncio
async def test_get_missing_key_returns_none(initialized_cache):
    assert await get_cached_judge_score(cache_key=_key("nonexistent")) is None


@pytest.mark.asyncio
async def test_set_twice_with_same_key_is_idempotent(
    initialized_cache,
    db_session: AsyncSession,
):
    cache_key = _key("duplicate-case")
    await set_cached_judge_score(
        cache_key=cache_key,
        model="gpt-4o-mini",
        rubric_hash="1111222233334444",
        score=1.0,
        rationale="First score wins.",
        raw_response='{"score": 5}',
    )
    # Second write with the same key must no-op (ON CONFLICT DO NOTHING)
    await set_cached_judge_score(
        cache_key=cache_key,
        model="gpt-4o-mini",
        rubric_hash="1111222233334444",
        score=0.25,
        rationale="Second score ignored.",
        raw_response='{"score": 2}',
    )

    cached = await get_cached_judge_score(cache_key=cache_key)
    assert cached is not None
    assert cached[0] == pytest.approx(1.0)
    assert cached[1] == "First score wins."

    count_stmt = (
        select(func.count())
        .select_from(JudgeCache)
        .where(JudgeCache.cache_key == cache_key)
    )
    count = (await db_session.execute(count_stmt)).scalar()
    assert count == 1


@pytest.mark.asyncio
async def test_get_before_init_returns_none_fail_soft(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(judge_cache_module, "_session_maker", None)
    assert await get_cached_judge_score(cache_key=_key("uninitialized")) is None
    # set should also be a safe no-op when uninitialized
    await set_cached_judge_score(
        cache_key=_key("uninitialized"),
        model="gpt-4o-mini",
        rubric_hash="0000111122223333",
        score=0.5,
        rationale="ignored",
        raw_response=None,
    )
