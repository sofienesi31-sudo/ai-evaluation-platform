from fastapi import APIRouter

from app.api.v1 import (
    analytics,
    assignments,
    auth,
    datasets,
    disagreements,
    evaluations,
    exports,
    projects,
    tasks,
    users,
    workspace,
)

api_router = APIRouter(prefix="/api/v1")
for module in (
    auth,
    users,
    projects,
    tasks,
    assignments,
    workspace,
    evaluations,
    datasets,
    analytics,
    exports,
    disagreements,
):
    api_router.include_router(module.router)
