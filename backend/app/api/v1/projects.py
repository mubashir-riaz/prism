"""Project endpoints — list and create projects (with default environments)."""

from __future__ import annotations

import re
from typing import Optional

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_role
from app.db.session import get_db
from app.models.enums import UserRole
from app.models.user import User
from app.repositories.project_repository import ProjectRepository
from app.schemas.project import ProjectCreate, ProjectRead
from app.services.project_service import ProjectService

router = APIRouter()


def _slugify(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug or "project"


class ProjectCreateRequest(BaseModel):
    """Payload for POST /v1/projects (organization_id derived from JWT user)."""

    name: str = Field(..., min_length=1, max_length=255, description="Project display name")
    slug: Optional[str] = Field(
        None,
        min_length=1,
        max_length=255,
        pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$",
        description="Optional URL-safe slug (auto-generated from name when omitted).",
    )
    description: Optional[str] = Field(None, description="Optional project description")


@router.get(
    "",
    response_model=list[ProjectRead],
    status_code=status.HTTP_200_OK,
    summary="List organization projects",
    description=(
        "Return all projects (with their environments) belonging to the "
        "authenticated user's organization."
    ),
)
async def list_projects(
    include_archived: bool = Query(False, description="Include archived projects."),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ProjectRead]:
    """List projects and environments scoped to the caller's organization."""
    repo = ProjectRepository(db)
    projects = await repo.list_by_org_with_environments(
        current_user.organization_id,
        include_archived=include_archived,
    )
    return [ProjectRead.model_validate(p) for p in projects]


@router.post(
    "",
    response_model=ProjectRead,
    status_code=status.HTTP_201_CREATED,
    summary="Create a project",
    description=(
        "Create a new project inside the caller's organization and automatically "
        "provision its dev (default), staging, and prod environments."
    ),
)
async def create_project(
    payload: ProjectCreateRequest,
    current_user: User = Depends(require_role(UserRole.OWNER, UserRole.ADMIN)),
    db: AsyncSession = Depends(get_db),
) -> ProjectRead:
    """Create a project with default environments (OWNER/ADMIN only)."""
    slug = payload.slug.strip() if payload.slug else _slugify(payload.name)
    service = ProjectService(db)
    project = await service.create_project(
        ProjectCreate(
            organization_id=current_user.organization_id,
            name=payload.name.strip(),
            slug=slug,
            description=payload.description.strip() if payload.description else None,
        )
    )
    return ProjectRead.model_validate(project)


__all__ = ["router"]
