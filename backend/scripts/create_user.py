"""Create a user with any role (e.g. the first admin).

    uv run python -m scripts.create_user --email admin@example.com --name "Admin" --role admin

The password is read from the AIEP_PASSWORD environment variable, or prompted for.
It is never accepted as a command-line argument (it would end up in shell history).
"""

import argparse
import getpass
import os
import sys

from pydantic import ValidationError

from app.core.config import get_settings
from app.core.errors import ConflictError
from app.db.session import build_engine, build_session_factory
from app.models import UserRole
from app.schemas.auth import RegisterRequest
from app.services.users import create_user


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--email", required=True)
    parser.add_argument("--name", required=True)
    parser.add_argument("--role", choices=[r.value for r in UserRole], default="evaluator")
    args = parser.parse_args()

    password = os.environ.get("AIEP_PASSWORD") or getpass.getpass("Password: ")
    # Reuse the API's validation rules for email and password strength.
    try:
        data = RegisterRequest(email=args.email, full_name=args.name, password=password)
    except ValidationError as exc:
        for error in exc.errors():
            field = ".".join(str(part) for part in error["loc"])
            print(f"error: {field}: {error['msg'].removeprefix('Value error, ')}", file=sys.stderr)
        return 2

    engine = build_engine(get_settings().database_url)
    with build_session_factory(engine)() as db:
        try:
            user = create_user(
                db,
                email=data.email,
                full_name=data.full_name,
                password=data.password,
                role=UserRole(args.role),
            )
        except ConflictError as exc:
            print(f"error: {exc.message}", file=sys.stderr)
            return 1
    print(f"Created {user.role.value} {user.email} ({user.id})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
