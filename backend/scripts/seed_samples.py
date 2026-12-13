"""Import the synthetic sample datasets from ../sample_data into a project.

    uv run python -m scripts.seed_samples [--project "Synthetic samples"] [--owner EMAIL]

Creates the project (with the default rubric) if it does not exist, then imports every
sample file that the project does not already have, so running it twice is safe.
Requires an existing admin user (see scripts/create_user.py).
"""

import argparse
import sys
from pathlib import Path

from sqlalchemy import select

from app.core.config import get_settings
from app.db.session import build_engine, build_session_factory
from app.importers.parser import ImportFormat, parse_dataset
from app.models import Dataset, Project, User, UserRole
from app.schemas.project import ProjectCreate
from app.services.datasets import import_dataset
from app.services.projects import create_project

SAMPLE_DIR = Path(__file__).resolve().parents[2] / "sample_data"
DATASETS = {
    "coding.jsonl": "Coding (synthetic)",
    "factuality.jsonl": "Factuality (synthetic)",
    "instruction_following.jsonl": "Instruction following (synthetic)",
    "math.jsonl": "Math (synthetic)",
    "multilingual.jsonl": "Multilingual: Arabic and French (synthetic)",
}
DESCRIPTION = (
    "Hand-written synthetic tasks for demonstrating the platform. Not real model output; "
    "model names are placeholders. See sample_data/README.md for the documented flaws."
)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--project", default="Synthetic samples")
    parser.add_argument("--owner", help="Email of the admin who owns the project")
    args = parser.parse_args()

    engine = build_engine(get_settings().database_url)
    with build_session_factory(engine)() as db:
        query = select(User).where(User.role == UserRole.ADMIN, User.is_active.is_(True))
        if args.owner:
            query = query.where(User.email == args.owner.lower())
        owner = db.scalars(query.order_by(User.created_at)).first()
        if owner is None:
            print("No matching active admin. Create one with scripts/create_user.py first.")
            return 1

        project = db.scalar(select(Project).where(Project.name == args.project))
        if project is None:
            project = create_project(
                db,
                ProjectCreate(name=args.project, description=DESCRIPTION, annotations_per_task=2),
                owner,
            )
            print(f"Created project '{project.name}'")

        existing = set(db.scalars(select(Dataset.name).where(Dataset.project_id == project.id)))
        for filename, name in DATASETS.items():
            if name in existing:
                print(f"  skip   {name} (already imported)")
                continue
            result = parse_dataset((SAMPLE_DIR / filename).read_bytes(), ImportFormat.JSONL)
            if not result.ok:
                for error in result.errors:
                    print(f"  {filename} {error.location}: {error.message}")
                return 1
            import_dataset(
                db,
                project_id=project.id,
                name=name,
                description=DESCRIPTION,
                is_synthetic=True,
                source_filename=filename,
                fmt=ImportFormat.JSONL,
                records=result.records,
                imported_by=owner,
            )
            print(f"  import {name}: {len(result.records)} tasks")
    return 0


if __name__ == "__main__":
    sys.exit(main())
