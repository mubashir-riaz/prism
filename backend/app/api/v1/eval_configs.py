"""EvalConfig CRUD endpoints."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_api_key
from app.db.session import get_db
from app.evaluation.registry import UnknownEvaluatorError
from app.models.api_key import APIKey
from app.schemas.eval_config import EvalConfigIn, EvalConfigOut
from app.services import eval_config_service

router = APIRouter()


@router.post(
    "",
    response_model=EvalConfigOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create an eval config",
    description="Create a named evaluator configuration scoped to a project.",
)
async def create_eval_config(
    payload: EvalConfigIn,
    api_key: APIKey = Depends(get_current_api_key),
    db: AsyncSession = Depends(get_db),
) -> EvalConfigOut:
    org_id: uuid.UUID = api_key.project.organization_id
    try:
        config = await eval_config_service.create_eval_config(
            db,
            org_id=org_id,
            project_id=payload.project_id,
            name=payload.name,
            evaluators=payload.evaluators,
        )
    except UnknownEvaluatorError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown evaluator: {exc.name}",
        )
    except IntegrityError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Config with this name already exists in this project",
        )
    return EvalConfigOut.model_validate(config)


@router.get(
    "",
    response_model=list[EvalConfigOut],
    status_code=status.HTTP_200_OK,
    summary="List eval configs",
    description="List all eval configs for the authenticated organisation, optionally filtered by project.",
)
async def list_eval_configs(
    project_id: uuid.UUID | None = Query(None, description="Filter by project UUID."),
    api_key: APIKey = Depends(get_current_api_key),
    db: AsyncSession = Depends(get_db),
) -> list[EvalConfigOut]:
    org_id: uuid.UUID = api_key.project.organization_id
    configs = await eval_config_service.list_eval_configs(
        db,
        org_id=org_id,
        project_id=project_id,
    )
    return [EvalConfigOut.model_validate(cfg) for cfg in configs]


@router.get(
    "/{config_id}",
    response_model=EvalConfigOut,
    status_code=status.HTTP_200_OK,
    summary="Get an eval config",
    description="Return a single eval config scoped to the authenticated organisation.",
)
async def get_eval_config(
    config_id: uuid.UUID,
    api_key: APIKey = Depends(get_current_api_key),
    db: AsyncSession = Depends(get_db),
) -> EvalConfigOut:
    org_id: uuid.UUID = api_key.project.organization_id
    config = await eval_config_service.get_eval_config(
        db,
        config_id=config_id,
        org_id=org_id,
    )
    if config is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Eval config not found",
        )
    return EvalConfigOut.model_validate(config)


__all__ = ["router"]
