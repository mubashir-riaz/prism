"""Integration tests for the /v1/evals/runs API endpoints.

Exercises the full HTTP stack (FastAPI → eval_run_service → EvalRunRepository →
SQLite in-memory / test DB) with ``run_and_log`` mocked at the service boundary.
"""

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
from app.schemas.project import ProjectCreate
from app.services import dataset_service, eval_config_service
from app.services.api_key_service import APIKeyService
from app.services.project_service import ProjectService
from tests.conftest import APIKeyHeaders, SeededOrg


# ---------------------------------------------------------------------------
# Helpers & Fixtures
# ---------------------------------------------------------------------------


def _make_jsonl(rows: list[dict]) -> bytes:
    return b"\n".join(json.dumps(r).encode() for r in rows) + b"\n"


def _llm_response(output: str = "yes", latency_ms: int = 80) -> LLMResponse:
    return LLMResponse(
        output=output,
        model="gpt-4o-mini",
        prompt_tokens=12,
        completion_tokens=4,
        total_tokens=16,
        latency_ms=latency_ms,
    )


def _run_payload(
    dataset_version_id: uuid.UUID,
    eval_config_id: uuid.UUID,
    *,
    max_rows: int | None = None,
) -> dict:
    payload: dict = {
        "dataset_version_id": str(dataset_version_id),
        "eval_config_id": str(eval_config_id),
        "feature": "qa-eval",
        "model": "gpt-4o-mini",
        "prompt_version": "v1",
    }
    if max_rows is not None:
        payload["max_rows"] = max_rows
    return payload


@pytest_asyncio.fixture
async def seeded_eval_assets(
    db_session: AsyncSession,
    seeded_org: SeededOrg,
    api_key_headers: APIKeyHeaders,
) -> tuple[DatasetVersion, EvalConfig]:
    """Create a 5-row DatasetVersion and an EvalConfig for api_key_headers' org."""
    rows = [
        {"input": f"q{i}", "expected": "yes" if i % 2 == 0 else "no"}
        for i in range(5)
    ]
    ds = await dataset_service.create_dataset(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_headers.project.id,
        name=f"api-ds-{uuid.uuid4().hex[:8]}",
    )
    dv, _ = await dataset_service.upload_version(
        db_session,
        dataset_id=ds.id,
        org_id=seeded_org.org_id,
        file_bytes=_make_jsonl(rows),
    )
    cfg = await eval_config_service.create_eval_config(
        db_session,
        org_id=seeded_org.org_id,
        project_id=api_key_headers.project.id,
        name=f"api-cfg-{uuid.uuid4().hex[:8]}",
        evaluators=[
            EvaluatorSpec(name="exact_match", weight=1.0),
            EvaluatorSpec(name="contains", weight=0.5),
        ],
    )
    return dv, cfg


@pytest_asyncio.fixture
async def other_org_assets(
    client: AsyncClient,
    db_session: AsyncSession,
) -> tuple[APIKeyHeaders, DatasetVersion, EvalConfig]:
    """Create a second isolated org + API key + DatasetVersion + EvalConfig."""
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
    record, plaintext = await key_svc.create_api_key(
        project_id=project.id,
        environment_id=dev_env.id,
        name=f"other-key-{suffix}",
        actor_user_id=owner.id,
    )
    await db_session.commit()

    other_headers = APIKeyHeaders(
        headers={"X-API-Key": plaintext},
        key_record=record,
        plaintext=plaintext,
        project=project,
        environment=dev_env,
    )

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
        file_bytes=_make_jsonl([{"input": "hi", "expected": "yes"}]),
    )
    cfg = await eval_config_service.create_eval_config(
        db_session,
        org_id=org.id,
        project_id=project.id,
        name=f"other-cfg-{suffix}",
        evaluators=[EvaluatorSpec(name="exact_match", weight=1.0)],
    )
    return other_headers, dv, cfg


# ---------------------------------------------------------------------------
# POST /v1/evals/runs
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_post_eval_run_valid_returns_201_completed(
    monkeypatch: pytest.MonkeyPatch,
    client: AsyncClient,
    api_key_headers: APIKeyHeaders,
    seeded_eval_assets: tuple[DatasetVersion, EvalConfig],
):
    dv, cfg = seeded_eval_assets
    monkeypatch.setattr(
        "app.services.eval_run_service.run_and_log",
        AsyncMock(return_value=_llm_response(output="yes")),
    )

    resp = await client.post(
        "/v1/evals/runs",
        json=_run_payload(dv.id, cfg.id),
        headers=dict(api_key_headers),
    )

    assert resp.status_code == 201
    data = resp.json()
    assert data["status"] == "completed"
    assert data["aggregate_score"] is not None
    assert data["row_count"] == 5
    assert data["error_count"] == 0
    assert data["completed_at"] is not None


@pytest.mark.asyncio
async def test_post_eval_run_missing_dataset_version_returns_404(
    client: AsyncClient,
    api_key_headers: APIKeyHeaders,
    seeded_eval_assets: tuple[DatasetVersion, EvalConfig],
):
    _, cfg = seeded_eval_assets
    resp = await client.post(
        "/v1/evals/runs",
        json=_run_payload(uuid.uuid4(), cfg.id),
        headers=dict(api_key_headers),
    )
    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_post_eval_run_missing_eval_config_returns_404(
    client: AsyncClient,
    api_key_headers: APIKeyHeaders,
    seeded_eval_assets: tuple[DatasetVersion, EvalConfig],
):
    dv, _ = seeded_eval_assets
    resp = await client.post(
        "/v1/evals/runs",
        json=_run_payload(dv.id, uuid.uuid4()),
        headers=dict(api_key_headers),
    )
    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_post_eval_run_max_rows_limits_results(
    monkeypatch: pytest.MonkeyPatch,
    client: AsyncClient,
    api_key_headers: APIKeyHeaders,
    seeded_eval_assets: tuple[DatasetVersion, EvalConfig],
):
    dv, cfg = seeded_eval_assets
    monkeypatch.setattr(
        "app.services.eval_run_service.run_and_log",
        AsyncMock(return_value=_llm_response(output="yes")),
    )

    post_resp = await client.post(
        "/v1/evals/runs",
        json=_run_payload(dv.id, cfg.id, max_rows=2),
        headers=dict(api_key_headers),
    )
    assert post_resp.status_code == 201
    run_data = post_resp.json()
    assert run_data["row_count"] == 2

    get_resp = await client.get(
        f"/v1/evals/runs/{run_data['id']}",
        headers=dict(api_key_headers),
    )
    assert get_resp.status_code == 200
    detail = get_resp.json()
    assert len(detail["results_preview"]) == 2
    assert detail["results_truncated"] is False


@pytest.mark.asyncio
async def test_post_eval_run_all_rows_fail_returns_201_failed(
    monkeypatch: pytest.MonkeyPatch,
    client: AsyncClient,
    api_key_headers: APIKeyHeaders,
    seeded_eval_assets: tuple[DatasetVersion, EvalConfig],
):
    """Fail-safe proof: even when every LLM call raises, POST returns 201 status='failed'."""
    dv, cfg = seeded_eval_assets
    monkeypatch.setattr(
        "app.services.eval_run_service.run_and_log",
        AsyncMock(side_effect=RuntimeError("LLM outage")),
    )

    resp = await client.post(
        "/v1/evals/runs",
        json=_run_payload(dv.id, cfg.id),
        headers=dict(api_key_headers),
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["status"] == "failed"
    assert data["error_count"] == data["row_count"] == 5
    assert data["aggregate_score"] is None


# ---------------------------------------------------------------------------
# GET /v1/evals/runs & GET /v1/evals/runs/{id}
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_list_eval_runs_returns_only_caller_org(
    monkeypatch: pytest.MonkeyPatch,
    client: AsyncClient,
    api_key_headers: APIKeyHeaders,
    seeded_eval_assets: tuple[DatasetVersion, EvalConfig],
    other_org_assets: tuple[APIKeyHeaders, DatasetVersion, EvalConfig],
):
    dv_a, cfg_a = seeded_eval_assets
    other_headers, dv_b, cfg_b = other_org_assets

    monkeypatch.setattr(
        "app.services.eval_run_service.run_and_log",
        AsyncMock(return_value=_llm_response(output="yes")),
    )

    run_a_resp = await client.post(
        "/v1/evals/runs",
        json=_run_payload(dv_a.id, cfg_a.id),
        headers=dict(api_key_headers),
    )
    run_b_resp = await client.post(
        "/v1/evals/runs",
        json=_run_payload(dv_b.id, cfg_b.id),
        headers=dict(other_headers),
    )
    assert run_a_resp.status_code == 201
    assert run_b_resp.status_code == 201

    list_resp = await client.get("/v1/evals/runs", headers=dict(api_key_headers))
    assert list_resp.status_code == 200
    run_ids = [r["id"] for r in list_resp.json()]
    assert run_a_resp.json()["id"] in run_ids
    assert run_b_resp.json()["id"] not in run_ids


@pytest.mark.asyncio
async def test_get_eval_run_detail_own_and_cross_org(
    monkeypatch: pytest.MonkeyPatch,
    client: AsyncClient,
    api_key_headers: APIKeyHeaders,
    seeded_eval_assets: tuple[DatasetVersion, EvalConfig],
    other_org_assets: tuple[APIKeyHeaders, DatasetVersion, EvalConfig],
):
    dv, cfg = seeded_eval_assets
    other_headers, _, _ = other_org_assets

    monkeypatch.setattr(
        "app.services.eval_run_service.run_and_log",
        AsyncMock(return_value=_llm_response(output="yes")),
    )

    post_resp = await client.post(
        "/v1/evals/runs",
        json=_run_payload(dv.id, cfg.id),
        headers=dict(api_key_headers),
    )
    assert post_resp.status_code == 201
    run_id = post_resp.json()["id"]

    # Own org receives 200 with all 5 preview rows and results_truncated=False
    own_resp = await client.get(
        f"/v1/evals/runs/{run_id}",
        headers=dict(api_key_headers),
    )
    assert own_resp.status_code == 200
    detail = own_resp.json()
    assert detail["id"] == run_id
    assert len(detail["results_preview"]) == 5
    assert detail["results_truncated"] is False

    # Cross-org receives 404 (no existence leak)
    cross_resp = await client.get(
        f"/v1/evals/runs/{run_id}",
        headers=dict(other_headers),
    )
    assert cross_resp.status_code == 404
