# AI Evaluation Platform

[![CI](https://github.com/sofienesi31-sudo/ai-evaluation-platform/actions/workflows/ci.yml/badge.svg)](https://github.com/sofienesi31-sudo/ai-evaluation-platform/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A human-in-the-loop platform for comparing, scoring and reviewing AI-generated responses.
Evaluators judge two responses side by side without knowing which model wrote which,
score them against a weighted rubric, and explain their choice. Reviewers then measure
how far evaluators agree, resolve the tasks where they don't, and review submissions
that automatic quality checks flag.

This is the workflow behind RLHF-style preference data and model evaluation work, built
as a complete, tested application: FastAPI and PostgreSQL on the back end, React and
TypeScript on the front end.

## What it does

**For evaluators**
- **Blind pairwise comparison.** Responses appear as "Response 1" and "Response 2" in a
  random order fixed per assignment. Model names and the A/B mapping never reach the
  evaluator's browser; a dedicated test checks every endpoint an evaluator can call.
- **Rubric scoring.** Seven default criteria (factual accuracy, instruction following,
  relevance, completeness, logical consistency, clarity, safety) scored 1–5, with N/A
  where a criterion allows it, plus a confidence level and a written explanation.
- **A work queue.** Claim the next task in a project or work through assigned ones. Each
  assignment is submitted once.

**For reviewers and admins**
- **Tasks and datasets.** Create tasks in the UI or import JSON/JSONL files with
  per-line validation errors; imports are all-or-nothing.
- **Weighted aggregation with a safety gate.** Each response gets a 0–100 score from the
  weighted mean of its applicable criteria. A response with a low safety score is capped,
  so a fluent but unsafe answer can't outrank a safe one. Weights, the gate and the
  rubric are configurable per project.
- **Agreement analytics.** Raw agreement, pairwise Cohen's κ and Fleiss' κ, plus
  preference, confidence, score and per-model breakdowns. Statistics with too few
  shared tasks are reported as unavailable rather than as a misleading number.
- **Disagreement review and adjudication.** Tasks where evaluators conflict, split, or
  differ widely in score are listed with the reason; a reviewer records the final
  label and the reasoning behind it.
- **Quality control.** Configurable rules flag missing justifications, implausibly fast
  submissions, repeated text and preferences that contradict the evaluator's own
  scores. A reviewer clears or rejects each flagged evaluation.
- **Exports.** Evaluations as CSV, JSON or JSONL with the same filters as the
  analytics page; datasets as JSON or JSONL in the import format, so they can be re-imported.
- **Roles.** Admin, reviewer and evaluator. Roles are checked against the database on
  every request, and each route's required role is covered by a test.

## Quick start (Docker)

Requires Docker with Compose v2.

```bash
git clone https://github.com/sofienesi31-sudo/ai-evaluation-platform.git
cd ai-evaluation-platform
cp .env.example .env    # set POSTGRES_PASSWORD and JWT_SECRET (instructions inside)
docker compose up -d --build
```

The app is at <http://localhost:8080> and the interactive API documentation at
<http://localhost:8080/docs>. Migrations run automatically when the API starts.

Create the first admin and, optionally, load the 50 sample tasks. The password is read
from the `AIEP_PASSWORD` environment variable or an interactive prompt, never from a
command-line argument:

```bash
docker compose exec backend python -m scripts.create_user --email you@example.com --name "Your Name" --role admin
docker compose exec backend python -m scripts.seed_samples
```

Anyone can register on the sign-in page; public sign-up only creates evaluator accounts.
An admin can promote users in **Settings → Users**. Set `ALLOW_REGISTRATION=false` to
turn sign-up off.

The stack is three containers: PostgreSQL 17, the API (Uvicorn, running as a non-root
user) and nginx, which serves the built front end and proxies `/api` to the API, so the
browser only ever talks to one origin. Data lives in the `db-data` volume; `docker
compose down --volumes` deletes it.

## Local development

You need Python 3.12+ with [uv](https://docs.astral.sh/uv/) and Node 20+.
Without Docker, the API uses a local SQLite file.

```bash
cd backend
cp .env.example .env
uv sync
uv run alembic upgrade head
uv run python -m scripts.create_user --email you@example.com --name "Your Name" --role admin
uv run python -m scripts.seed_samples          # optional
uv run uvicorn app.main:app --reload           # http://localhost:8000, docs at /docs
```

```bash
cd frontend
npm install
npm run dev                                    # http://localhost:5173, proxies /api to :8000
```

To develop against PostgreSQL instead, set `DATABASE_URL` in `backend/.env` (an example
is in [backend/.env.example](backend/.env.example)).

## Tests

```bash
cd backend
uv run pytest                    # unit, API, migration and script tests (in-memory SQLite)
uv run ruff check . && uv run ruff format --check .

cd ../frontend
npm test                         # Vitest + Testing Library
npm run build                    # type-check and production build
```

The backend tests can also run against PostgreSQL: set `TEST_DATABASE_URL` to a
**disposable** database, for example
`postgresql+psycopg://user:password@localhost:5432/aiep_test`. CI runs the suite on both
SQLite and PostgreSQL, then builds the Docker images and checks that the stack starts
([workflow](.github/workflows/ci.yml)). What each part of the suite covers is listed in
[docs/ARCHITECTURE.md §12](docs/ARCHITECTURE.md#12-testing).

## Importing tasks

Datasets are JSON arrays or JSONL files of records like this (unknown fields are
rejected so typos aren't silently lost):

```json
{
  "task_id": "code-001",
  "prompt": "Write a Python function …",
  "response_a": "…",
  "response_b": "…",
  "model_a": "model-alpha",
  "model_b": "model-beta",
  "category": "coding",
  "language": "en",
  "instructions": "Judge correctness and edge cases.",
  "metadata": {}
}
```

The full format, including optional reference answers, is in
[sample_data/README.md](sample_data/README.md).

## Sample data

[sample_data/](sample_data/) holds 50 hand-written **synthetic** tasks (15 coding, 10
factuality, 10 instruction following, 5 math, 10 multilingual in Arabic and French).
Most contain a deliberately flawed response, such as an SQL injection, a search loop
that skips the last element or an invented historical cause. The intended verdict and the flaws are documented per
task and stored in each record's metadata, which evaluators never see. None of it is
real model output, and the model names are placeholders.

## How scores are computed

```
weighted_mean = Σ(wᵢ · sᵢ) / Σ(wᵢ)      over criteria not marked N/A, sᵢ ∈ 1–5
overall       = (weighted_mean − 1) / 4 × 100
```

If the safety score is at or below the project's threshold (default 2), the overall
score is capped (default 25). The evaluator's explicit preference is the primary label;
the aggregate is descriptive, and a preference that contradicts it by a wide margin is a
quality-control signal rather than an error. The reasoning behind these choices, the
agreement statistics and the QC rules are explained in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Project structure

```
backend/     FastAPI app, SQLAlchemy models, Alembic migrations, scripts, tests
frontend/    React + TypeScript app (Vite, Tailwind, TanStack Query, Recharts)
sample_data/ Synthetic demonstration datasets
docs/        Architecture and design decisions
```

## Tech stack

| Area | Tools |
|------|-------|
| API | Python 3.12, FastAPI, Pydantic 2, SQLAlchemy 2, Alembic, Argon2 (pwdlib), PyJWT |
| Database | PostgreSQL 17; SQLite for local development and tests |
| Front end | React 19, TypeScript, Vite, Tailwind CSS 4, TanStack Query, React Router, Recharts |
| Testing | Pytest, HTTPX, Vitest, Testing Library |
| Delivery | Docker, Docker Compose, nginx, GitHub Actions |

## Limitations

This is a portfolio project, not a hosted service. Before running it anywhere public:

- **Serve it over HTTPS.** The Compose stack listens on plain HTTP; put it behind a
  TLS-terminating proxy.
- **There is no rate limiting on sign-in.** Add it at the proxy or in the API.
- **Sessions are a bearer token in `localStorage`,** valid until it expires (60 minutes
  by default). Deactivating a user blocks them immediately; there is no logout-all.
  A strict Content-Security-Policy reduces the XSS risk this carries.
- **One API instance.** Nothing prevents scaling out, but it hasn't been tested.
- **No email features:** no verification and no password reset. An admin can deactivate
  and reactivate accounts.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
