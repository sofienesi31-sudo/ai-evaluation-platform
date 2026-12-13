import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, NotFoundError
from app.evaluation.rubric import DEFAULT_CRITERIA
from app.models import CriterionScore, EvaluationCriterion, Project, User
from app.schemas.project import CriteriaReplace, ProjectCreate, ProjectUpdate


def _ensure_unique_name(db: Session, name: str, exclude_id: uuid.UUID | None = None) -> None:
    query = select(Project.id).where(func.lower(Project.name) == name.lower())
    if exclude_id is not None:
        query = query.where(Project.id != exclude_id)
    if db.scalar(query) is not None:
        raise ConflictError(f"A project named '{name}' already exists")


def create_project(db: Session, data: ProjectCreate, creator: User) -> Project:
    name = data.name.strip()
    _ensure_unique_name(db, name)
    project = Project(**data.model_dump(exclude={"name"}), name=name, created_by_id=creator.id)
    project.criteria = [
        EvaluationCriterion(
            key=c.key,
            name=c.name,
            description=c.description,
            guidelines=c.guidelines,
            score_anchors=dict(c.score_anchors),
            weight=c.weight,
            allow_na=c.allow_na,
            position=i,
        )
        for i, c in enumerate(DEFAULT_CRITERIA)
    ]
    db.add(project)
    db.commit()
    db.refresh(project)
    return project


def get_project(db: Session, project_id: uuid.UUID) -> Project:
    project = db.get(Project, project_id)
    if project is None:
        raise NotFoundError("Project not found")
    return project


def list_projects(db: Session) -> list[Project]:
    return list(db.scalars(select(Project).order_by(Project.created_at)).all())


def update_project(db: Session, project_id: uuid.UUID, data: ProjectUpdate) -> Project:
    project = get_project(db, project_id)
    changes = data.model_dump(exclude_unset=True, exclude_none=True)
    if "name" in changes:
        changes["name"] = changes["name"].strip()
        _ensure_unique_name(db, changes["name"], exclude_id=project.id)
    for field, value in changes.items():
        setattr(project, field, value)
    db.commit()
    db.refresh(project)
    return project


def replace_criteria(
    db: Session, project_id: uuid.UUID, data: CriteriaReplace
) -> list[EvaluationCriterion]:
    """Upsert criteria by key. Removing a criterion that already has scores is refused."""
    project = get_project(db, project_id)
    existing = {c.key: c for c in project.criteria}
    incoming_keys = {c.key for c in data.criteria}

    removed = [c for key, c in existing.items() if key not in incoming_keys]
    if removed:
        used = db.scalars(
            select(EvaluationCriterion.key)
            .join(CriterionScore, CriterionScore.criterion_id == EvaluationCriterion.id)
            .where(EvaluationCriterion.id.in_([c.id for c in removed]))
            .distinct()
        ).all()
        if used:
            raise ConflictError(
                "Cannot remove criteria that already have scores", details={"keys": sorted(used)}
            )
        for criterion in removed:
            project.criteria.remove(criterion)

    for position, item in enumerate(data.criteria):
        criterion = existing.get(item.key)
        if criterion is None:
            criterion = EvaluationCriterion(key=item.key)
            project.criteria.append(criterion)
        for field, value in item.model_dump(exclude={"key"}).items():
            setattr(criterion, field, value)
        criterion.position = position

    db.commit()
    db.refresh(project)
    return list(project.criteria)
