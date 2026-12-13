from fastapi import APIRouter

from app.api.v1 import assignments, auth, evaluations, projects, tasks, users, workspace

api_router = APIRouter(prefix="/api/v1")
for module in (auth, users, projects, tasks, assignments, workspace, evaluations):
    api_router.include_router(module.router)
