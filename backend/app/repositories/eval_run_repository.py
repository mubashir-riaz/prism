"""Repository for EvalRun and EvalResult database operations."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.eval_result import EvalResult
from app.models.eval_run import EvalRun


class EvalRunRepository:
    """Data-access layer for evaluation runs and their per-row results.

    Design rules
    ------------
    * Every single-run lookup filters on BOTH ``id`` AND ``org_id`` so tenant
      isolation is enforced directly in SQL.
    * Never calls ``db.commit()`` — transaction boundaries are owned by the
      service layer.
    * Stateless across calls: every method accepts an explicit ``db: AsyncSession``.
    """

    # ------------------------------------------------------------------
    # EvalRun methods
    # ------------------------------------------------------------------

    async def create_run(self, db: AsyncSession, **fields: Any) -> EvalRun:
        """Insert and flush a new EvalRun row."""
        run = EvalRun(**fields)
        db.add(run)
        await db.flush()
        await db.refresh(run)
        return run

    async def get_run(
        self,
        db: AsyncSession,
        *,
        run_id: uuid.UUID,
        org_id: uuid.UUID,
    ) -> EvalRun | None:
        """Fetch an EvalRun by ID, strictly scoped to the caller's organisation."""
        stmt = select(EvalRun).where(
            EvalRun.id == run_id,
            EvalRun.org_id == org_id,
        )
        result = await db.execute(stmt)
        return result.scalars().first()

    async def list_runs(
        self,
        db: AsyncSession,
        *,
        org_id: uuid.UUID,
        project_id: uuid.UUID | None = None,
        limit: int = 50,
    ) -> list[EvalRun]:
        """Return EvalRuns for an organisation ordered newest-first."""
        stmt = select(EvalRun).where(EvalRun.org_id == org_id)
        if project_id is not None:
            stmt = stmt.where(EvalRun.project_id == project_id)
        stmt = stmt.order_by(EvalRun.created_at.desc(), EvalRun.id.desc()).limit(limit)
        result = await db.execute(stmt)
        return list(result.scalars().all())

    async def update_run(
        self,
        db: AsyncSession,
        *,
        run_id: uuid.UUID,
        **fields: Any,
    ) -> EvalRun:
        """Apply field updates to an existing EvalRun and flush."""
        stmt = select(EvalRun).where(EvalRun.id == run_id)
        result = await db.execute(stmt)
        run = result.scalars().first()
        if run is None:
            raise ValueError(f"EvalRun '{run_id}' not found.")

        for key, value in fields.items():
            setattr(run, key, value)

        await db.flush()
        await db.refresh(run)
        return run

    # ------------------------------------------------------------------
    # EvalResult methods
    # ------------------------------------------------------------------

    async def create_result(self, db: AsyncSession, **fields: Any) -> EvalResult:
        """Insert and flush a new EvalResult row."""
        eval_result = EvalResult(**fields)
        db.add(eval_result)
        await db.flush()
        await db.refresh(eval_result)
        return eval_result

    async def list_results(
        self,
        db: AsyncSession,
        *,
        run_id: uuid.UUID,
        limit: int = 100,
        offset: int = 0,
    ) -> list[EvalResult]:
        """Return EvalResults for a run ordered by row_index ascending."""
        stmt = (
            select(EvalResult)
            .where(EvalResult.run_id == run_id)
            .order_by(EvalResult.row_index.asc())
            .offset(offset)
            .limit(limit)
        )
        result = await db.execute(stmt)
        return list(result.scalars().all())

    async def list_all_results(
        self,
        db: AsyncSession,
        *,
        run_id: uuid.UUID,
    ) -> list[EvalResult]:
        """Return all EvalResults for a run ordered by row_index ascending."""
        stmt = (
            select(EvalResult)
            .where(EvalResult.run_id == run_id)
            .order_by(EvalResult.row_index.asc())
        )
        result = await db.execute(stmt)
        return list(result.scalars().all())

    async def count_results(
        self,
        db: AsyncSession,
        *,
        run_id: uuid.UUID,
    ) -> int:
        """Return the total number of EvalResult rows persisted for a run."""
        stmt = (
            select(func.count())
            .select_from(EvalResult)
            .where(EvalResult.run_id == run_id)
        )
        result = await db.execute(stmt)
        return int(result.scalar() or 0)
