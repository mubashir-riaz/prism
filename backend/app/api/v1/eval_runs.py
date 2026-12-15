"""EvalRun execution and retrieval endpoints."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_api_key
from app.db.session import get_db
from app.models.api_key import APIKey
from app.schemas.eval_run import EvalRunDetail, EvalRunIn, EvalRunOut
from app.services import eval_run_service
from app.services.eval_run_service import (
    DatasetVersionNotFoundError,
    EvalConfigNotFoundError,
    EvalRunValidationError,
)

router = APIRouter()


def _map_service_error(exc: Exception) -> HTTPException:
    """Translate eval_run_service exceptions into HTTPException instances."""
    if isinstance(exc, DatasetVersionNotFoundError):
        return HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Dataset version not found",
        )
    if isinstance(exc, EvalConfigNotFoundError):
        return HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Eval config not found",
        )
    if isinstance(exc, EvalRunValidationError):
        return HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        )
    raise exc


# NOTE: This endpoint runs synchronously. For datasets >~50 rows,
# pass `max_rows` to keep response time acceptable. Post-MVP: move to
# Celery (Phase 11) with async progress tracking.
@router.post(
    "",
    response_model=EvalRunOut,
    status_code=status.HTTP_201_CREATED,
    summary="Start and execute an eval run",
    description=(
        "Synchronously execute an eval config against a dataset version and "
        "return the finished EvalRun summary."
    ),
)
async def create_eval_run(
    payload: EvalRunIn,
    api_key: APIKey = Depends(get_current_api_key),
    db: AsyncSession = Depends(get_db),
) -> EvalRunOut:
    org_id: uuid.UUID = api_key.project.organization_id
    try:
        run = await eval_run_service.start_eval_run(
            db,
            org_id=org_id,
            project_id=api_key.project_id,
            env_id=api_key.environment_id,
            api_key_id=api_key.id,
            payload=payload,
        )
    except Exception as exc:
        raise _map_service_error(exc)
    return EvalRunOut.model_validate(run)


@router.get(
    "",
    response_model=list[EvalRunOut],
    status_code=status.HTTP_200_OK,
    summary="List eval runs",
    description="List eval runs for the authenticated organisation, optionally filtered by project.",
)
async def list_eval_runs(
    project_id: uuid.UUID | None = Query(None, description="Filter by project UUID."),
    limit: int = Query(50, ge=1, le=200, description="Maximum number of runs to return."),
    api_key: APIKey = Depends(get_current_api_key),
    db: AsyncSession = Depends(get_db),
) -> list[EvalRunOut]:
    org_id: uuid.UUID = api_key.project.organization_id
    runs = await eval_run_service.list_eval_runs(
        db,
        org_id=org_id,
        project_id=project_id,
        limit=limit,
    )
    return [EvalRunOut.model_validate(r) for r in runs]


@router.get(
    "/{run_id}",
    response_model=EvalRunDetail,
    status_code=status.HTTP_200_OK,
    summary="Get eval run detail",
    description="Return an eval run with a preview of its first 100 per-row results.",
)
async def get_eval_run(
    run_id: uuid.UUID,
    api_key: APIKey = Depends(get_current_api_key),
    db: AsyncSession = Depends(get_db),
) -> EvalRunDetail:
    org_id: uuid.UUID = api_key.project.organization_id
    detail = await eval_run_service.get_eval_run_detail(
        db,
        run_id=run_id,
        org_id=org_id,
        preview_limit=100,
    )
    if detail is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Eval run not found",
        )
    return detail


__all__ = ["router"]
