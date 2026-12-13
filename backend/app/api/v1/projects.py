import uuid

from fastapi import APIRouter, status

from app.api.deps import AdminUser, CurrentUser, DbSession
from app.schemas.project import (
    CriteriaReplace,
    CriterionRead,
    ProjectCreate,
    ProjectRead,
    ProjectUpdate,
)
from app.services import projects as project_service

router = APIRouter(prefix="/projects", tags=["projects"])


@router.get("", response_model=list[ProjectRead])
def list_projects(db: DbSession, _: CurrentUser):
    return project_service.list_projects(db)


@router.post("", response_model=ProjectRead, status_code=status.HTTP_201_CREATED)
def create_project(data: ProjectCreate, db: DbSession, admin: AdminUser):
    """Create a project; it starts with the default seven-criterion rubric."""
    return project_service.create_project(db, data, admin)


@router.get("/{project_id}", response_model=ProjectRead)
def get_project(project_id: uuid.UUID, db: DbSession, _: CurrentUser):
    return project_service.get_project(db, project_id)


@router.patch("/{project_id}", response_model=ProjectRead)
def update_project(project_id: uuid.UUID, data: ProjectUpdate, db: DbSession, _: AdminUser):
    return project_service.update_project(db, project_id, data)


@router.get("/{project_id}/criteria", response_model=list[CriterionRead])
def get_criteria(project_id: uuid.UUID, db: DbSession, _: CurrentUser):
    return project_service.get_project(db, project_id).criteria


@router.put("/{project_id}/criteria", response_model=list[CriterionRead])
def replace_criteria(project_id: uuid.UUID, data: CriteriaReplace, db: DbSession, _: AdminUser):
    """Replace the rubric. Criteria are matched by `key`; order follows the request."""
    return project_service.replace_criteria(db, project_id, data)
