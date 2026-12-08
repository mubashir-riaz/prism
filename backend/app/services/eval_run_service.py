"""EvalRun service — validation, run lifecycle management, and execution setup."""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.dataset import Dataset
from app.models.dataset_version import DatasetVersion
from app.models.eval_config import EvalConfig
from app.models.eval_run import EvalRun
from app.repositories.eval_run_repository import EvalRunRepository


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
