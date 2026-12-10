"""Persistent cache accessor for LLM-as-judge scores.

Initialised once at application startup via :func:`init_judge_cache`.
When uninitialised (e.g. isolated unit tests), lookups fail-soft by returning
``None`` and writes become no-ops so evaluators stay testable without a DB.
"""

from __future__ import annotations

from decimal import Decimal
import uuid

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models.judge_cache import JudgeCache

_session_maker: async_sessionmaker[AsyncSession] | None = None


def init_judge_cache(session_maker: async_sessionmaker[AsyncSession]) -> None:
    """Register the async sessionmaker used by the judge cache.

    Called once at app startup from ``app/main.py``.
    """
    global _session_maker
    _session_maker = session_maker


async def get_cached_judge_score(*, cache_key: str) -> tuple[float, str] | None:
    """Return ``(score, rationale)`` for ``cache_key``, or ``None``.

    Returns ``None`` if the cache has not been initialised (fail-soft for tests).
    """
    if _session_maker is None:
        return None

    async with _session_maker() as session:
        stmt = select(JudgeCache.score, JudgeCache.rationale).where(
            JudgeCache.cache_key == cache_key
        )
        result = await session.execute(stmt)
        row = result.first()
        if row is None:
            return None
        return float(row[0]), str(row[1])


async def set_cached_judge_score(
    *,
    cache_key: str,
    model: str,
    rubric_hash: str,
    score: float,
    rationale: str,
    raw_response: str | None = None,
) -> None:
    """Insert a judge score with ``ON CONFLICT (cache_key) DO NOTHING``.

    Safe under concurrent evaluation rows and idempotent on repeated calls.
    No-ops when the cache has not been initialised.
    """
    if _session_maker is None:
        return

    values = {
        "id": uuid.uuid4(),
        "cache_key": cache_key,
        "model": model,
        "rubric_hash": rubric_hash,
        "score": Decimal(str(round(score, 3))),
        "rationale": rationale,
        "raw_response": raw_response,
    }

    async with _session_maker() as session:
        bind = session.get_bind()
        dialect_name = bind.dialect.name if bind is not None else ""

        if dialect_name == "postgresql":
            stmt = (
                pg_insert(JudgeCache)
                .values(**values)
                .on_conflict_do_nothing(index_elements=["cache_key"])
            )
            await session.execute(stmt)
            await session.commit()
        elif dialect_name == "sqlite":
            stmt = (
                sqlite_insert(JudgeCache)
                .values(**values)
                .on_conflict_do_nothing(index_elements=["cache_key"])
            )
            await session.execute(stmt)
            await session.commit()
        else:
            session.add(JudgeCache(**values))
            try:
                await session.commit()
            except IntegrityError:
                await session.rollback()
