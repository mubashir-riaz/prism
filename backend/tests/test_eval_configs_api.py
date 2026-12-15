"""Integration tests for the /v1/eval-configs API endpoints.

Exercises the full HTTP stack (FastAPI → eval_config_service → SQLAlchemy →
test database), including fail-fast registry validation, unique constraint
handling, Pydantic bounds validation, and strict cross-org isolation.
"""

from __future__ import annotations

import uuid

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import hash_password
from app.models.enums import EnvironmentName, UserRole
from app.repositories.organization_repository import OrganizationRepository
from app.repositories.user_repository import UserRepository
from app.schemas.project import ProjectCreate
from app.services.api_key_service import APIKeyService
from app.services.project_service import ProjectService
from tests.conftest import APIKeyHeaders


# ---------------------------------------------------------------------------
# Helpers & Fixtures
# ---------------------------------------------------------------------------


def _valid_evaluators() -> list[dict]:
    return [
        {"name": "exact_match", "weight": 1.0},
        {"name": "contains", "weight": 0.5},
        {"name": "length_bounds", "weight": 0.5, "params": {"min_len": 5, "max_len": 500}},
    ]


def _config_payload(
    project_id: uuid.UUID,
    *,
    name: str = "default-eval-config",
    evaluators: list[dict] | None = None,
) -> dict:
    return {
        "name": name,
        "project_id": str(project_id),
        "evaluators": _valid_evaluators() if evaluators is None else evaluators,
    }


@pytest_asyncio.fixture
async def other_org_key(
    client: AsyncClient,
    db_session: AsyncSession,
) -> APIKeyHeaders:
    """Create an isolated second org + project + API key for cross-org tests."""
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

    return APIKeyHeaders(
        headers={"X-API-Key": plaintext},
        key_record=record,
        plaintext=plaintext,
        project=project,
        environment=dev_env,
    )


# ---------------------------------------------------------------------------
# POST /v1/eval-configs
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_create_eval_config_valid_returns_201_with_three_evaluators(
    client: AsyncClient,
    api_key_headers: APIKeyHeaders,
):
    payload = _config_payload(api_key_headers.project.id, name="qa-eval")
    resp = await client.post(
        "/v1/eval-configs",
        json=payload,
        headers=dict(api_key_headers),
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["name"] == "qa-eval"
    assert data["project_id"] == str(api_key_headers.project.id)
    assert "id" in data
    assert "org_id" in data
    assert "created_at" in data
    assert len(data["evaluators"]) == 3
    assert [ev["name"] for ev in data["evaluators"]] == [
        "exact_match",
        "contains",
        "length_bounds",
    ]
    assert data["evaluators"][2]["params"] == {"min_len": 5, "max_len": 500}


@pytest.mark.asyncio
async def test_create_eval_config_unknown_evaluator_returns_400_fail_fast(
    client: AsyncClient,
    api_key_headers: APIKeyHeaders,
):
    payload = _config_payload(
        api_key_headers.project.id,
        name="bad-config",
        evaluators=[
            {"name": "exact_match", "weight": 1.0},
            {"name": "nonexistent_grader", "weight": 1.0},
        ],
    )
    resp = await client.post(
        "/v1/eval-configs",
        json=payload,
        headers=dict(api_key_headers),
    )
    assert resp.status_code == 400
    assert "Unknown evaluator" in resp.json()["detail"]
    assert "nonexistent_grader" in resp.json()["detail"]

    # Verify nothing was persisted
    list_resp = await client.get("/v1/eval-configs", headers=dict(api_key_headers))
    assert list_resp.status_code == 200
    assert list_resp.json() == []


@pytest.mark.asyncio
async def test_create_eval_config_duplicate_name_same_project_returns_409(
    client: AsyncClient,
    api_key_headers: APIKeyHeaders,
):
    payload = _config_payload(api_key_headers.project.id, name="duplicate-cfg")
    headers = dict(api_key_headers)

    resp1 = await client.post("/v1/eval-configs", json=payload, headers=headers)
    assert resp1.status_code == 201

    resp2 = await client.post("/v1/eval-configs", json=payload, headers=headers)
    assert resp2.status_code == 409


@pytest.mark.asyncio
async def test_create_eval_config_negative_weight_returns_422(
    client: AsyncClient,
    api_key_headers: APIKeyHeaders,
):
    payload = _config_payload(
        api_key_headers.project.id,
        name="neg-weight-cfg",
        evaluators=[{"name": "exact_match", "weight": -0.5}],
    )
    resp = await client.post(
        "/v1/eval-configs",
        json=payload,
        headers=dict(api_key_headers),
    )
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_create_eval_config_empty_evaluators_returns_422(
    client: AsyncClient,
    api_key_headers: APIKeyHeaders,
):
    payload = _config_payload(
        api_key_headers.project.id,
        name="empty-evaluators-cfg",
        evaluators=[],
    )
    resp = await client.post(
        "/v1/eval-configs",
        json=payload,
        headers=dict(api_key_headers),
    )
    assert resp.status_code == 422


# ---------------------------------------------------------------------------
# GET /v1/eval-configs
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_list_eval_configs_returns_only_caller_org(
    client: AsyncClient,
    api_key_headers: APIKeyHeaders,
    other_org_key: APIKeyHeaders,
):
    await client.post(
        "/v1/eval-configs",
        json=_config_payload(api_key_headers.project.id, name="org-a-cfg"),
        headers=dict(api_key_headers),
    )
    await client.post(
        "/v1/eval-configs",
        json=_config_payload(other_org_key.project.id, name="org-b-cfg"),
        headers=dict(other_org_key),
    )

    resp = await client.get("/v1/eval-configs", headers=dict(api_key_headers))
    assert resp.status_code == 200
    names = [cfg["name"] for cfg in resp.json()]
    assert names == ["org-a-cfg"]

    # Filtering by project_id should also work cleanly
    filtered_resp = await client.get(
        f"/v1/eval-configs?project_id={api_key_headers.project.id}",
        headers=dict(api_key_headers),
    )
    assert filtered_resp.status_code == 200
    assert [cfg["name"] for cfg in filtered_resp.json()] == ["org-a-cfg"]


# ---------------------------------------------------------------------------
# GET /v1/eval-configs/{config_id}
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_get_eval_config_own_returns_200_cross_org_returns_404(
    client: AsyncClient,
    api_key_headers: APIKeyHeaders,
    other_org_key: APIKeyHeaders,
):
    create_resp = await client.post(
        "/v1/eval-configs",
        json=_config_payload(api_key_headers.project.id, name="org-a-only"),
        headers=dict(api_key_headers),
    )
    assert create_resp.status_code == 201
    config_id = create_resp.json()["id"]

    # Caller's own org receives 200
    own_resp = await client.get(
        f"/v1/eval-configs/{config_id}",
        headers=dict(api_key_headers),
    )
    assert own_resp.status_code == 200
    assert own_resp.json()["id"] == config_id
    assert own_resp.json()["name"] == "org-a-only"

    # Cross-org receives 404 (no existence leak)
    cross_resp = await client.get(
        f"/v1/eval-configs/{config_id}",
        headers=dict(other_org_key),
    )
    assert cross_resp.status_code == 404

    # Nonexistent UUID receives 404
    missing_resp = await client.get(
        f"/v1/eval-configs/{uuid.uuid4()}",
        headers=dict(api_key_headers),
    )
    assert missing_resp.status_code == 404


@pytest.mark.asyncio
async def test_eval_configs_require_api_key(client: AsyncClient):
    resp = await client.get("/v1/eval-configs")
    assert resp.status_code == 401
