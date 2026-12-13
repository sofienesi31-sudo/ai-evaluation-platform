# AI Evaluation Platform

A human-in-the-loop platform for blind pairwise comparison, rubric scoring and review of
AI-generated responses: RLHF-style preference collection, inter-annotator agreement and
quality control.

> **Status: under active development.** See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
> for the design and phase plan. Full documentation arrives in Phase 8.

## Backend quick start

```bash
cd backend
uv sync                                   # install dependencies
uv run pytest                             # run the test suite
uv run alembic upgrade head               # create the SQLite database
uv run python -m scripts.create_user --email you@example.com --name "Your Name" --role admin
uv run uvicorn app.main:app --reload      # API on http://localhost:8000, docs at /docs
```

Configuration is read from environment variables or `backend/.env`; see
[.env.example](.env.example).
