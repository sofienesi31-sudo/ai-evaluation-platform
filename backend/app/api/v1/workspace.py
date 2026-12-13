import uuid

from fastapi import APIRouter

from app.api.deps import CurrentUser, DbSession
from app.schemas.workspace import WorkspaceView
from app.services.workspace import open_workspace

router = APIRouter(prefix="/workspace", tags=["workspace"])


@router.get("/{assignment_id}", response_model=WorkspaceView)
def get_workspace(assignment_id: uuid.UUID, db: DbSession, user: CurrentUser):
    """Blinded comparison view for the assigned evaluator.

    Responses are labelled Response 1 (left) / Response 2 (right) in a per-assignment
    random order; no response ids or (in blind mode) model names are included. The first
    call records the server-side start time used for duration tracking.
    """
    return open_workspace(db, assignment_id, user)
