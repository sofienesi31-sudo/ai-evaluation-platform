from fastapi import APIRouter

from app.api.v1 import auth, projects, tasks, users

api_router = APIRouter(prefix="/api/v1")
for module in (auth, users, projects, tasks):
    api_router.include_router(module.router)
