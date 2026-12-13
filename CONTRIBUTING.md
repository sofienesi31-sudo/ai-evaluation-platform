# Contributing

Thanks for your interest. Bug reports, questions and pull requests are welcome.

## Reporting a problem

Open an issue with what you did, what you expected and what happened instead. Include
the steps to reproduce it and, for API problems, the request and the error response.
Please don't include real credentials or personal data.

For a security problem, don't open a public issue: use GitHub's
[private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)
on this repository.

## Setting up

Follow [Local development](README.md#local-development) in the README. You need Python
3.12+ with [uv](https://docs.astral.sh/uv/) and Node 20+; Docker is optional.

## Making a change

1. Branch from `main`.
2. Make the change, with tests (see below).
3. Run the checks:

   ```bash
   cd backend
   uv run ruff check . && uv run ruff format --check .
   uv run pytest

   cd ../frontend
   npm test
   npm run build
   ```

4. Open a pull request that explains what changed and why. CI runs the backend suite on
   SQLite and PostgreSQL, the frontend tests and build, and a Docker smoke test; all must
   pass.

## Guidelines

**Tests.** A bug fix comes with a test that fails without the fix. A new feature is
tested at the level where its logic lives: pure functions in `backend/tests/unit`,
endpoints in `backend/tests/api`, pages in a `*.test.tsx` beside the component.

**New API routes** need an entry in the role table in
`backend/tests/api/test_permissions.py`; the suite fails until the route has one. If an
evaluator can call the route, add it to `backend/tests/api/test_blinding_leaks.py` too,
so it is checked for model names and other unblinded fields.

**Database changes** need an Alembic migration:

```bash
cd backend
uv run alembic revision --autogenerate -m "short description"
```

Read the generated file before committing; autogenerate misses some changes, such as
renames. `tests/test_migrations.py` fails if the migrations and the models disagree. If
you can, run the suite against PostgreSQL too (`TEST_DATABASE_URL`, see the README).

**Style.** Python is formatted and linted with ruff (line length 100). TypeScript is
strict and must pass `tsc`. Keep UI text plain and specific, and every control must do
something real: no placeholder buttons.

**Data.** Sample data must stay synthetic and labelled as such. Never commit real model
outputs you don't have the right to share, personal data or secrets.

## License

By contributing, you agree that your contributions are licensed under the
[MIT License](LICENSE).
