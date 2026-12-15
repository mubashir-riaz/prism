"""Unit tests for Phase 6 Step 3 — eval_run_service context loading & run creation.

Covers:
- _load_context with valid org-scoped IDs
- _load_context with nonexistent dataset_version_id → DatasetVersionNotFoundError
- _load_context with nonexistent eval_config_id → EvalConfigNotFoundError
- _load_context with another org's IDs → correct *NotFoundError (no existence leak)
- _create_run → persists EvalRun with status="running", error_count=0, aggregate_score=None
"""

from __future__ import annotations

import json
import uuid

import pytest
import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import hash_password
from app.models.dataset_version import DatasetVersion
from app.models.enums import EnvironmentName, UserRole
from app.models.eval_config import EvalConfig
from app.models.eval_run import EvalRun
from app.repositories.organization_repository import OrganizationRepository
from app.repositories.user_repository import UserRepository
from app.schemas.eval_config import EvaluatorSpec
from app.schemas.project import ProjectCreate
from app.services import dataset_service, eval_config_service
from app.services.api_key_service import APIKeyService
from app.services.eval_run_service import (
    DatasetVersionNotFoundError,
    EvalConfigNotFoundError,
    _create_run,
    _load_context,
)
from app.services.project_service import ProjectService
from tests.conftest import APIKeyHeaders, SeededOrg


# ---------------------------------------------------------------------------
# Helpers & Fixtures
# ---------------------------------------------------------------------------


def _sample_jsonl() -> bytes:
    rows = [
        {"input": "What is 2+2?", "expected": "4"},
        {"input": "Capital of France?", "expected": "Paris"},
    ]
    return b"\n".join(json.dumps(r).encode() for r in rows) + b"\n"


@pytest_asyncio.fixture
async def seeded_context(
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_for_project: APIKeyHeaders,
) -> tuple[DatasetVersion, EvalConfig]:
    """Create a DatasetVersion + EvalConfig belonging to seeded_org."""
    ds = await dataset_service.create_dataset(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_for_project.project.id,
        name=f"ds-{uuid.uuid4().hex[:8]}",
    )
    dv, _ = await dataset_service.upload_version(
        db_session,
        dataset_id=ds.id,
        org_id=seeded_org.org_id,
        file_bytes=_sample_jsonl(),
    )
    cfg = await eval_config_service.create_eval_config(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_for_project.project.id,
        name=f"cfg-{uuid.uuid4().hex[:8]}",
        evaluators=[EvaluatorSpec(name="exact_match", weight=1.0)],
    )
    return dv, cfg


@pytest_asyncio.fixture
async def other_org_context(
    db_session: AsyncSession,
) -> tuple[uuid.UUID, DatasetVersion, EvalConfig]:
    """Create a separate org with its own DatasetVersion and EvalConfig."""
    suffix = uuid.uuid4().hex[:8]
    org_repo = OrganizationRepository(db_session)
    user_repo = UserRepository(db_session)

    org = await org_repo.create(name=f"Other Org {suffix}", slug=f"other-{suffix}")
    owner = await user_repo.create(
        organization_id=org.id,
        email=f"other_{suffix}@test.com",
        hashed_password=hash_password("Password123!"),
        full_name="Other Owner",
        role=UserRole.OWNER,
        is_active=True,
    )
    await db_session.commit()

    proj_svc = ProjectService(db_session)
    project = await proj_svc.create_project(
        ProjectCreate(
            organization_id=org.id,
            name=f"Other Project {suffix}",
            slug=f"other-proj-{suffix}",
        )
    )
    dev_env = next(e for e in project.environments if e.name == EnvironmentName.DEV)
    key_svc = APIKeyService(db_session)
    await key_svc.create_api_key(
        project_id=project.id,
        environment_id=dev_env.id,
        name=f"other-key-{suffix}",
        actor_user_id=owner.id,
    )
    await db_session.commit()

    ds = await dataset_service.create_dataset(
        db_session,
        org_id=org.id,
        project_id=project.id,
        name=f"other-ds-{suffix}",
    )
    dv, _ = await dataset_service.upload_version(
        db_session,
        dataset_id=ds.id,
        org_id=org.id,
        file_bytes=_sample_jsonl(),
    )
    cfg = await eval_config_service.create_eval_config(
        db_session,
        org_id=org.id,
        project_id=project.id,
        name=f"other-cfg-{suffix}",
        evaluators=[EvaluatorSpec(name="contains", weight=1.0)],
    )
    return org.id, dv, cfg


# ---------------------------------------------------------------------------
# _load_context tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_load_context_valid_ids_returns_both_objects(
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    seeded_context: tuple[DatasetVersion, EvalConfig],
):
    expected_dv, expected_cfg = seeded_context

    dv, cfg = await _load_context(
        db_session,
        dataset_version_id=expected_dv.id,
        eval_config_id=expected_cfg.id,
        org_id=seeded_org.org_id,
    )

    assert dv.id == expected_dv.id
    assert cfg.id == expected_cfg.id
    assert cfg.org_id == seeded_org.org_id


@pytest.mark.asyncio
async def test_load_context_missing_dataset_version_raises_not_found(
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    seeded_context: tuple[DatasetVersion, EvalConfig],
):
    _, cfg = seeded_context

    with pytest.raises(DatasetVersionNotFoundError):
        await _load_context(
            db_session,
            dataset_version_id=uuid.uuid4(),
            eval_config_id=cfg.id,
            org_id=seeded_org.org_id,
        )


@pytest.mark.asyncio
async def test_load_context_missing_eval_config_raises_not_found(
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    seeded_context: tuple[DatasetVersion, EvalConfig],
):
    dv, _ = seeded_context

    with pytest.raises(EvalConfigNotFoundError):
        await _load_context(
            db_session,
            dataset_version_id=dv.id,
            eval_config_id=uuid.uuid4(),
            org_id=seeded_org.org_id,
        )


@pytest.mark.asyncio
async def test_load_context_other_orgs_dataset_version_raises_not_found(
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    seeded_context: tuple[DatasetVersion, EvalConfig],
    other_org_context: tuple[uuid.UUID, DatasetVersion, EvalConfig],
):
    _, own_cfg = seeded_context
    _, other_dv, _ = other_org_context

    with pytest.raises(DatasetVersionNotFoundError):
        await _load_context(
            db_session,
            dataset_version_id=other_dv.id,
            eval_config_id=own_cfg.id,
            org_id=seeded_org.org_id,
        )


@pytest.mark.asyncio
async def test_load_context_other_orgs_eval_config_raises_not_found(
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    seeded_context: tuple[DatasetVersion, EvalConfig],
    other_org_context: tuple[uuid.UUID, DatasetVersion, EvalConfig],
):
    own_dv, _ = seeded_context
    _, _, other_cfg = other_org_context

    with pytest.raises(EvalConfigNotFoundError):
        await _load_context(
            db_session,
            dataset_version_id=own_dv.id,
            eval_config_id=other_cfg.id,
            org_id=seeded_org.org_id,
        )


# ---------------------------------------------------------------------------
# _create_run tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_create_run_persists_running_row_with_defaults(
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_for_project: APIKeyHeaders,
    seeded_context: tuple[DatasetVersion, EvalConfig],
):
    dv, cfg = seeded_context

    run = await _create_run(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_for_project.project.id,
        env_id=api_key_for_project.environment.id,
        api_key_id=api_key_for_project.key_record.id,
        dataset_version_id=dv.id,
        eval_config_id=cfg.id,
        feature="qa-bot",
        model="gpt-4o-mini",
        prompt_version="v1",
        row_count=dv.row_count,
    )

    assert run.id is not None
    assert run.status == "running"
    assert run.row_count == dv.row_count
    assert run.error_count == 0
    assert run.aggregate_score is None
    assert run.completed_at is None

    # Confirm the row is genuinely persisted in the database
    stmt = select(EvalRun).where(EvalRun.id == run.id)
    fetched = (await db_session.execute(stmt)).scalars().first()
    assert fetched is not None
    assert fetched.status == "running"
    assert fetched.error_count == 0
    assert fetched.aggregate_score is None
