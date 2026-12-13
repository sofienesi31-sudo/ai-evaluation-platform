# AI Evaluation Platform

A human-in-the-loop platform for blind pairwise comparison, rubric scoring and review of
AI-generated responses: RLHF-style preference collection, inter-annotator agreement and
quality control.

> **Status: under active development.** See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
> for the design and phase plan. Full documentation arrives in Phase 8.

## Backend quick start

```bash
cd backend
uv sync
uv run pytest
uv run uvicorn app.main:app --reload
```
