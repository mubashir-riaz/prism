"""Integration tests for GET /v1/evals/compare."""

from __future__ import annotations

import json
import uuid
from unittest.mock import AsyncMock

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import hash_password
from app.integrations.llm.base import LLMResponse
from app.models.dataset_version import DatasetVersion
from app.models.enums import EnvironmentName, UserRole
from app.models.eval_config import EvalConfig
from app.repositories.organization_repository import OrganizationRepository
from app.repositories.user_repository import UserRepository
from app.schemas.eval_config import EvaluatorSpec
from app.schemas.eval_run import EvalRunIn
from app.schemas.project import ProjectCreate
from app.services import dataset_service, eval_config_service
from app.services.api_key_service import APIKeyService
from app.services.eval_run_service import start_eval_run
from app.services.project_service import ProjectService
from tests.conftest import APIKeyHeaders, SeededOrg


# ---------------------------------------------------------------------------
# Helpers & Fixtures
# ---------------------------------------------------------------------------


def _make_jsonl(rows: list[dict]) -> bytes:
    return b"\n".join(json.dumps(r).encode() for r in rows) + b"\n"


SENTIMENT_ROWS = [
    {"input": "Great product!", "expected": "POSITIVE"},
    {"input": "Very happy with it.", "expected": "POSITIVE"},
    {"input": "Awful experience.", "expected": "NEGATIVE"},
]


def _llm_response(output: str, latency_ms: int = 80) -> LLMResponse:
    return LLMResponse(
        output=output,
        model="gpt-4o-mini",
        prompt_tokens=10,
        completion_tokens=4,
        total_tokens=14,
        latency_ms=latency_ms,
    )


@pytest_asyncio.fixture
async def eval_assets(
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_headers: APIKeyHeaders,
) -> tuple[DatasetVersion, EvalConfig]:
    ds = await dataset_service.create_dataset(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_headers.project.id,
        name=f"cmp-api-ds-{uuid.uuid4().hex[:8]}",
    )
    dv, _ = await dataset_service.upload_version(
        db_session,
        dataset_id=ds.id,
        org_id=seeded_org.org_id,
        file_bytes=_make_jsonl(SENTIMENT_ROWS),
    )
    cfg = await eval_config_service.create_eval_config(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_headers.project.id,
        name=f"cmp-api-cfg-{uuid.uuid4().hex[:8]}",
        evaluators=[
            EvaluatorSpec(name="exact_match", weight=0.6),
            EvaluatorSpec(name="contains", weight=0.4),
        ],
    )
    return dv, cfg


@pytest_asyncio.fixture
async def other_org_key(
    client: AsyncClient,
    db_session: AsyncSession,
) -> APIKeyHeaders:
    suffix = uuid.uuid4().hex[:8]
    org = await OrganizationRepository(db_session).create(
        name=f"Other Org {suffix}",
        slug=f"other-{suffix}",
    )
    owner = await UserRepository(db_session).create(
        organization_id=org.id,
        email=f"other_{suffix}@test.com",
        hashed_password=hash_password("Password123!"),
        full_name="Other Owner",
        role=UserRole.OWNER,
        is_active=True,
    )
    await db_session.commit()

    project = await ProjectService(db_session).create_project(
        ProjectCreate(
            organization_id=org.id,
            name=f"Other Project {suffix}",
            slug=f"other-proj-{suffix}",
        )
    )
    dev_env = next(e for e in project.environments if e.name == EnvironmentName.DEV)
    record, plaintext = await APIKeyService(db_session).create_api_key(
        project_id=project.id,
        environment_id=dev_env.id,
        name=f"other-key-{suffix}",
        actor_user_id=owner.id,
    )
    await db_session.commit()

    return APIKeyHeaders(
        headers={"X-API-Key": plaintext},
        key_record=record,
        plaintext=plaintext,
        project=project,
        environment=dev_env,
    )


async def _run_eval(
    db_session: AsyncSession,
    *,
    seeded_org: SeededOrg,
    api_key_headers: APIKeyHeaders,
    dv: DatasetVersion,
    cfg: EvalConfig,
    prompt_version: str,
) -> uuid.UUID:
    run = await start_eval_run(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_headers.project.id,
        env_id=api_key_headers.environment.id,
        api_key_id=api_key_headers.key_record.id,
        payload=EvalRunIn(
            dataset_version_id=dv.id,
            eval_config_id=cfg.id,
            feature="sentiment",
            model="gpt-4o-mini",
            prompt_version=prompt_version,
        ),
    )
    return run.id


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_compare_valid_pair_returns_200_with_expected_fields(
    monkeypatch: pytest.MonkeyPatch,
    client: AsyncClient,
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_headers: APIKeyHeaders,
    eval_assets: tuple[DatasetVersion, EvalConfig],
):
    dv, cfg = eval_assets
    monkeypatch.setattr(
        "app.services.eval_run_service.run_and_log",
        AsyncMock(return_value=_llm_response("POSITIVE")),
    )

    run_a_id = await _run_eval(
        db_session,
        seeded_org=seeded_org,
        api_key_headers=api_key_headers,
        dv=dv,
        cfg=cfg,
        prompt_version="v1",
    )
    run_b_id = await _run_eval(
        db_session,
        seeded_org=seeded_org,
        api_key_headers=api_key_headers,
        dv=dv,
        cfg=cfg,
        prompt_version="v2",
    )

    resp = await client.get(
        f"/v1/evals/compare?run_a={run_a_id}&run_b={run_b_id}",
        headers=dict(api_key_headers),
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["run_a"]["run_id"] == str(run_a_id)
    assert data["run_b"]["run_id"] == str(run_b_id)
    assert "aggregate" in data
    assert "per_evaluator" in data
    assert "cost" in data
    assert "latency" in data
    assert "regression" in data
    assert "regression_reasons" in data
    assert "warnings" in data


@pytest.mark.asyncio
async def test_compare_nonexistent_run_a_returns_404(
    monkeypatch: pytest.MonkeyPatch,
    client: AsyncClient,
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_headers: APIKeyHeaders,
    eval_assets: tuple[DatasetVersion, EvalConfig],
):
    dv, cfg = eval_assets
    monkeypatch.setattr(
        "app.services.eval_run_service.run_and_log",
        AsyncMock(return_value=_llm_response("POSITIVE")),
    )
    run_b_id = await _run_eval(
        db_session,
        seeded_org=seeded_org,
        api_key_headers=api_key_headers,
        dv=dv,
        cfg=cfg,
        prompt_version="v1",
    )

    resp = await client.get(
        f"/v1/evals/compare?run_a={uuid.uuid4()}&run_b={run_b_id}",
        headers=dict(api_key_headers),
    )
    assert resp.status_code == 404
    assert resp.json()["detail"] == "Eval run not found"


@pytest.mark.asyncio
async def test_compare_nonexistent_run_b_returns_404(
    monkeypatch: pytest.MonkeyPatch,
    client: AsyncClient,
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_headers: APIKeyHeaders,
    eval_assets: tuple[DatasetVersion, EvalConfig],
):
    dv, cfg = eval_assets
    monkeypatch.setattr(
        "app.services.eval_run_service.run_and_log",
        AsyncMock(return_value=_llm_response("POSITIVE")),
    )
    run_a_id = await _run_eval(
        db_session,
        seeded_org=seeded_org,
        api_key_headers=api_key_headers,
        dv=dv,
        cfg=cfg,
        prompt_version="v1",
    )

    resp = await client.get(
        f"/v1/evals/compare?run_a={run_a_id}&run_b={uuid.uuid4()}",
        headers=dict(api_key_headers),
    )
    assert resp.status_code == 404
    assert resp.json()["detail"] == "Eval run not found"


@pytest.mark.asyncio
async def test_compare_cross_org_returns_404(
    monkeypatch: pytest.MonkeyPatch,
    client: AsyncClient,
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_headers: APIKeyHeaders,
    other_org_key: APIKeyHeaders,
    eval_assets: tuple[DatasetVersion, EvalConfig],
):
    dv, cfg = eval_assets
    monkeypatch.setattr(
        "app.services.eval_run_service.run_and_log",
        AsyncMock(return_value=_llm_response("POSITIVE")),
    )
    run_a_id = await _run_eval(
        db_session,
        seeded_org=seeded_org,
        api_key_headers=api_key_headers,
        dv=dv,
        cfg=cfg,
        prompt_version="v1",
    )

    resp = await client.get(
        f"/v1/evals/compare?run_a={run_a_id}&run_b={run_a_id}",
        headers=dict(other_org_key),
    )
    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_compare_self_compare_returns_no_regression_and_zero_deltas(
    monkeypatch: pytest.MonkeyPatch,
    client: AsyncClient,
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_headers: APIKeyHeaders,
    eval_assets: tuple[DatasetVersion, EvalConfig],
):
    dv, cfg = eval_assets
    monkeypatch.setattr(
        "app.services.eval_run_service.run_and_log",
        AsyncMock(return_value=_llm_response("POSITIVE")),
    )
    run_id = await _run_eval(
        db_session,
        seeded_org=seeded_org,
        api_key_headers=api_key_headers,
        dv=dv,
        cfg=cfg,
        prompt_version="v1",
    )

    resp = await client.get(
        f"/v1/evals/compare?run_a={run_id}&run_b={run_id}",
        headers=dict(api_key_headers),
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["regression"] is False
    assert data["regression_reasons"] == []
    assert data["aggregate"]["delta"] == pytest.approx(0.0)
    assert data["error_count_delta"] == 0
    assert data["latency"]["delta"] == 0
    assert data["cost"]["delta"] is None or float(data["cost"]["delta"]) == 0.0
    for ev in data["per_evaluator"]:
        assert ev["delta"] == pytest.approx(0.0)


@pytest.mark.asyncio
async def test_compare_end_to_end_regression_detection(
    monkeypatch: pytest.MonkeyPatch,
    client: AsyncClient,
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_headers: APIKeyHeaders,
    eval_assets: tuple[DatasetVersion, EvalConfig],
):
    """Run 1 answers all rows accurately; Run 2 degrades → regression=True."""
    dv, cfg = eval_assets

    # Run 1: returns exact expected label for every row
    async def _good_llm(*args, **kwargs) -> LLMResponse:
        idx = kwargs["metadata"]["row_index"]
        return _llm_response(SENTIMENT_ROWS[idx]["expected"])

    monkeypatch.setattr(
        "app.services.eval_run_service.run_and_log",
        AsyncMock(side_effect=_good_llm),
    )
    run_v1_id = await _run_eval(
        db_session,
        seeded_org=seeded_org,
        api_key_headers=api_key_headers,
        dv=dv,
        cfg=cfg,
        prompt_version="prompt-v1",
    )

    # Run 2: degraded output misses every row
    monkeypatch.setattr(
        "app.services.eval_run_service.run_and_log",
        AsyncMock(return_value=_llm_response("UNKNOWN")),
    )
    run_v2_id = await _run_eval(
        db_session,
        seeded_org=seeded_org,
        api_key_headers=api_key_headers,
        dv=dv,
        cfg=cfg,
        prompt_version="prompt-v2",
    )

    resp = await client.get(
        f"/v1/evals/compare?run_a={run_v1_id}&run_b={run_v2_id}",
        headers=dict(api_key_headers),
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["regression"] is True
    assert "aggregate" in data["regression_reasons"]
    assert "evaluator:exact_match" in data["regression_reasons"]
    assert data["aggregate"]["run_a"] == pytest.approx(1.0)
    assert data["aggregate"]["run_b"] == pytest.approx(0.0)
    assert data["aggregate"]["delta"] == pytest.approx(-1.0)
