"""EvalConfig service — creation, registry validation, and org-scoped queries."""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.evaluation.registry import EVALUATORS, UnknownEvaluatorError
from app.models.eval_config import EvalConfig
from app.schemas.eval_config import EvaluatorSpec


async def create_eval_config(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
    project_id: uuid.UUID,
    name: str,
    evaluators: list[EvaluatorSpec],
) -> EvalConfig:
    """Validate evaluator names against the registry and persist a new EvalConfig.

    Validates every evaluator name up front so invalid configurations fail fast
    at creation time rather than later when an evaluation run executes.
    Duplicate ``(org_id, project_id, name)`` raises ``IntegrityError`` after
    rolling back the failed transaction so the route layer can return HTTP 409.
    """
    for spec in evaluators:
        if spec.name not in EVALUATORS:
            raise UnknownEvaluatorError(spec.name)

    config = EvalConfig(
        org_id=org_id,
        project_id=project_id,
        name=name,
        evaluators=[spec.model_dump() for spec in evaluators],
    )
    try:
        db.add(config)
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise

    await db.refresh(config)
    return config


async def list_eval_configs(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
    project_id: uuid.UUID | None = None,
) -> list[EvalConfig]:
    """Return all eval configs for an organisation, optionally filtered by project."""
    stmt = select(EvalConfig).where(EvalConfig.org_id == org_id)
    if project_id is not None:
        stmt = stmt.where(EvalConfig.project_id == project_id)
    stmt = stmt.order_by(EvalConfig.created_at.asc(), EvalConfig.name.asc())
    result = await db.execute(stmt)
    return list(result.scalars().all())


async def get_eval_config(
    db: AsyncSession,
    *,
    config_id: uuid.UUID,
    org_id: uuid.UUID,
) -> EvalConfig | None:
    """Fetch a single eval config by ID, strictly scoped to the caller's organisation."""
    stmt = select(EvalConfig).where(
        EvalConfig.id == config_id,
        EvalConfig.org_id == org_id,
    )
    result = await db.execute(stmt)
    return result.scalars().first()
