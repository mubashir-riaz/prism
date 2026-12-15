"""EvalRun comparison and regression detection endpoint."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_api_key
from app.db.session import get_db
from app.models.api_key import APIKey
from app.schemas.eval_compare import CompareOut
from app.services import eval_compare_service
from app.services.eval_compare_service import EvalRunNotFoundError

router = APIRouter()


@router.get(
    "",
    response_model=CompareOut,
    status_code=status.HTTP_200_OK,
    summary="Compare two eval runs",
    description=(
        "Compare a baseline eval run (run_a) against a candidate eval run (run_b) "
        "and return per-evaluator deltas, cost/latency deltas, and a regression verdict."
    ),
)
async def compare_eval_runs(
    run_a: uuid.UUID = Query(..., description="Baseline eval run UUID."),
    run_b: uuid.UUID = Query(..., description="Candidate eval run UUID."),
    api_key: APIKey = Depends(get_current_api_key),
    db: AsyncSession = Depends(get_db),
) -> CompareOut:
    org_id: uuid.UUID = api_key.project.organization_id
    try:
        return await eval_compare_service.compare_runs(
            db,
            org_id=org_id,
            run_a_id=run_a,
            run_b_id=run_b,
        )
    except EvalRunNotFoundError:
        # Generic 404 — never leak which side was missing or belongs to another org.
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Eval run not found",
        )


__all__ = ["router"]
