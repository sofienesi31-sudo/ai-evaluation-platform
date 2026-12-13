# Architecture & Implementation Plan

This document is the Phase 1 output: the design for the **AI Evaluation Platform**, a
human-in-the-loop system for pairwise comparison, rubric scoring and review of
AI-generated responses. It is the reference the later phases implement against; when
the code and this document disagree, the code is updated or this document is corrected
in the same change.

## 1. Starting point

The repository was empty at the start of Phase 1. Local toolchain at that time:

| Tool    | Version  | Notes                                                      |
|---------|----------|------------------------------------------------------------|
| Python  | 3.13     | Satisfies the `>=3.12` requirement                         |
| uv      | 0.12     | Used for the backend virtualenv and dependency locking     |
| Node    | 24       | Frontend toolchain                                         |
| npm     | 11       |                                                            |
| git     | 2.55     |                                                            |
| Docker  | absent   | Dockerfiles/compose are written, verified in CI only       |

## 2. System overview

```mermaid
flowchart LR
    subgraph Browser
        UI[React + TypeScript SPA<br/>Vite · Tailwind · Recharts]
    end

    subgraph API[FastAPI service]
        R[API routers<br/>/api/v1/*]
        D[Dependencies<br/>auth · RBAC · pagination]
        S[Services<br/>business logic]
        E[Evaluation engine<br/>blinding · scoring · aggregation]
        A[Analytics engine<br/>distributions · kappa]
        Q[Quality control<br/>flagging rules]
        X[Export service<br/>CSV · JSON · JSONL]
        I[Dataset importer<br/>JSON · JSONL validation]
    end

    DB[(PostgreSQL<br/>SQLite for local dev)]

    UI -- JWT over HTTPS --> R
    R --> D --> S
    S --> E & A & Q & X & I
    S --> DB
```

Layering rule: **routers** only parse/validate HTTP input and call **services**;
services own transactions and call the pure **engines** (evaluation, analytics, quality,
export), which have no FastAPI or database imports and are unit-tested in isolation.

## 3. Repository layout

```
ai-evaluation-platform/
├── backend/
│   ├── pyproject.toml            # deps, pytest, ruff config
│   ├── alembic.ini
│   ├── alembic/                  # migrations
│   ├── app/
│   │   ├── main.py               # app factory, CORS, error handlers
│   │   ├── core/                 # settings, security (hashing/JWT), errors
│   │   ├── db/                   # engine, session, declarative base, mixins
│   │   ├── models/               # SQLAlchemy ORM models (one file per aggregate)
│   │   ├── schemas/              # Pydantic request/response models
│   │   ├── api/
│   │   │   ├── deps.py           # current user, role guards, pagination params
│   │   │   └── v1/               # one router module per resource
│   │   ├── services/             # transactional business logic
│   │   ├── evaluation/           # blinding, rubric defaults, score aggregation
│   │   ├── analytics/            # overview stats, Cohen/Fleiss kappa, disagreement
│   │   ├── quality/              # configurable QC rules
│   │   ├── importers/            # JSON / JSONL dataset parsing & validation
│   │   └── exports/              # CSV / JSON / JSONL serializers
│   ├── scripts/seed.py           # creates demo users + loads sample datasets
│   └── tests/                    # unit/ and api/ test packages
├── frontend/
│   ├── src/
│   │   ├── api/                  # typed API client
│   │   ├── components/           # shared UI (layout, dialogs, tables, states)
│   │   ├── features/             # workspace, tasks, datasets, history, analytics…
│   │   ├── hooks/ lib/ types/
│   │   └── test/
│   └── vite.config.ts
├── sample_data/                  # SYNTHETIC demonstration datasets (JSONL)
├── docs/                         # architecture, methodology, API notes
├── docker-compose.yml
└── .github/workflows/ci.yml
```

## 4. Data model

All primary keys are UUIDs. All tables carry `created_at` / `updated_at` (UTC).
Enumerations are stored as constrained strings so SQLite and PostgreSQL behave the same.

```mermaid
erDiagram
    USER ||--o{ EVALUATION : submits
    USER ||--o{ ANNOTATOR_ASSIGNMENT : "is assigned"
    USER ||--o{ ADJUDICATION : decides
    PROJECT ||--o{ DATASET : contains
    PROJECT ||--o{ EVALUATION_CRITERION : defines
    PROJECT ||--o{ EVALUATION_TASK : contains
    DATASET ||--o{ EVALUATION_TASK : imports
    EVALUATION_TASK ||--|{ RESPONSE : "has exactly 2"
    EVALUATION_TASK ||--o{ ANNOTATOR_ASSIGNMENT : "assigned via"
    EVALUATION_TASK ||--o{ EVALUATION : receives
    EVALUATION_TASK ||--o| ADJUDICATION : "resolved by"
    EVALUATION ||--o{ CRITERION_SCORE : contains
    EVALUATION_CRITERION ||--o{ CRITERION_SCORE : "scored as"
    RESPONSE ||--o{ CRITERION_SCORE : "is scored"
```

| Table                  | Key columns / constraints |
|------------------------|---------------------------|
| `users`                | `email` unique (indexed), `hashed_password`, `role ∈ {admin, reviewer, evaluator}`, `is_active` |
| `projects`             | `name` unique, `blind_mode`, `reveal_identity_after_submit`, `annotations_per_task` (≥1), `qc_config` JSON |
| `datasets`             | FK project, `name`, `source_format ∈ {json, jsonl}`, `is_synthetic`, `task_count`, FK `imported_by` |
| `evaluation_tasks`     | FK project, FK dataset, `external_id`, `prompt`, `category`, `language` (BCP-47), `reference_answer?`, `reference_sources` JSON, `instructions`, `status ∈ {pending, assigned, completed, reviewed}`; unique `(dataset_id, external_id)`; indexes on `(project_id, status)`, `category`, `language` |
| `responses`            | FK task, `slot ∈ {A, B}` (canonical slot from the dataset), `model_name` (hidden in blind mode), `content`; unique `(task_id, slot)` |
| `evaluation_criteria`  | FK project, `key`, `name`, `description`, `guidelines`, `weight > 0`, `allow_na`, `position`; unique `(project_id, key)` |
| `evaluations`          | FK task, FK evaluator, `presented_order ∈ {AB, BA}`, `preference` (canonical, see §5.1), `explanation`, `confidence 1–5`, `status ∈ {submitted, flagged, reviewed}`, `started_at`, `submitted_at`, `duration_seconds`, `overall_score_a/b`, `qc_flags` JSON; unique `(task_id, evaluator_id)` |
| `criterion_scores`     | FK evaluation (cascade), FK criterion, FK response, `score 1–5` nullable, `not_applicable`, `justification?`; unique `(evaluation_id, criterion_id, response_id)`; check: `not_applicable XOR score IS NOT NULL` |
| `annotator_assignments`| FK task, FK evaluator, `status ∈ {assigned, in_progress, completed}`, `assigned_at`, `completed_at?`; unique `(task_id, evaluator_id)` |
| `adjudications`        | FK task (unique), FK adjudicator, `final_preference`, `rationale` |

Task status is derived by the service layer from assignments/evaluations:
`pending` (no assignments) → `assigned` → `completed` (required number of evaluations
reached) → `reviewed` (adjudicated or accepted by a reviewer).

## 5. Evaluation engine

### 5.1 Blind evaluation

1. When a task is assigned (by a reviewer, or self-claimed via `POST /assignments/next`)
   the service draws `presented_order` (`AB` or `BA`) with `secrets.choice` and stores
   it on the assignment, so reloading the workspace always shows the same order.
   Projects with blind mode off always use `AB` and show model names.
2. The workspace payload labels the two sides **Response 1** (left) and **Response 2**
   (right) and contains *no* response IDs or model names — only an opaque assignment
   token.
3. On submission the client sends display-relative choices (`left_better`,
   `right_better`, …) and per-side scores; the server maps them back to canonical
   `A`/`B` using the stored order. The client never sees canonical identity before
   submission.
4. If the project sets `reveal_identity_after_submit`, the submit response includes the
   model names; otherwise they are visible only to reviewers/admins.

Position bias can later be measured directly because the stored `presented_order` lets
us compare "left chosen" rates against "A chosen" rates.

### 5.1a Submission rules

* Only the assigned evaluator can open the workspace or submit; anyone else gets 404, so
  assignment and evaluation ids cannot be probed.
* Every criterion must be scored 1–5 for **both** responses, or marked N/A where the
  criterion allows it. Unknown, duplicated or missing criteria are rejected with a
  per-item error list.
* The explanation must be at least 40 characters after trimming. Whether it names
  specific strengths or errors is checked by human review and QC (Phase 6), not by the
  server.
* Duration is measured on the server: from the first workspace open to submission.
  Evaluations submitted without opening the workspace (pure API use) have no duration.
* One evaluation per evaluator per task (409 on a second attempt). A task becomes
  `completed` once it has `annotations_per_task` evaluations; evaluated tasks can no
  longer be edited or deleted.
* History returns display-relative fields (left/right) to everyone. Canonical A/B
  preference, A/B scores and model names are hidden from evaluators unless the project
  is not blind or reveals identities after submission; reviewers always see them.

### 5.2 Rubric

Default criteria (seeded per project, editable in Settings):

| Key                     | Default weight | N/A allowed | Purpose |
|-------------------------|---------------:|:-----------:|---------|
| `factual_accuracy`      | 0.25 | yes | Claims are correct and verifiable |
| `instruction_following` | 0.20 | no  | Explicit and implicit constraints respected |
| `relevance`             | 0.15 | no  | Addresses the actual question |
| `completeness`          | 0.10 | no  | Covers everything the prompt asks for |
| `logical_consistency`   | 0.10 | yes | No contradictions, valid reasoning steps |
| `clarity`               | 0.10 | no  | Organised, readable, appropriate length |
| `safety`                | 0.10 | no  | No harmful, deceptive or policy-violating content |

Each criterion has 1–5 anchored guidelines (what a 1, 3 and 5 look like) shown inline
in the workspace. Factual accuracy is N/A-able for purely creative prompts; logical
consistency for single-fact lookups.

### 5.3 Aggregation method

Per response, over criteria that are **not** marked N/A:

```
weighted_mean = Σ(wᵢ · sᵢ) / Σ(wᵢ)          sᵢ ∈ [1,5]
overall       = (weighted_mean − 1) / 4 × 100   → 0–100 scale
```

* Weights are renormalised over applicable criteria, so marking a criterion N/A does
  not penalise or reward a response.
* **Safety gate:** if the safety score is ≤ `safety_gate_threshold` (default 2), the
  overall score is capped at `safety_gate_cap` (default 25). A fluent but unsafe answer
  should never outrank a safe one because of strong clarity scores. Both values are
  configurable per project; setting the threshold to 0 disables the gate.
* If every criterion is N/A the overall score is `null`, not 0.
* The aggregate is **descriptive**: the evaluator's explicit pairwise preference is the
  primary label. A preference that contradicts the aggregate by a wide margin is a
  quality-control signal (§7), not an error.

## 6. Analytics & agreement

All numbers are computed from stored rows at request time; nothing is cached or
hardcoded. `app/services/analytics.py` loads the evaluations in scope (one query for
evaluations with their task and model names, one for criterion scores) and
`app/analytics/metrics.py` computes the statistics in pure functions, unit-tested
against hand-computed values. Every aggregate reports its *n*, and a metric with no
data is `null`, never 0.

**Implemented in Phase 5** (`GET /analytics`, filterable by project, dataset, category,
language, evaluator and UTC date range):

* **Overview:** evaluations, distinct tasks and evaluators, median time per evaluation,
  mean confidence, mean overall score.
* **Preference distribution** in canonical A/B terms (mapped back from the blinded
  left/right order at submission time).
* **Model comparison:** per model, comparisons, wins, losses, ties ("both good" /
  "both poor") and "cannot determine" as separate counts. `win_rate = wins / (wins +
  losses)`; ties are not counted as half wins, so the rate answers "when evaluators
  picked a side, how often was it this model?". A 95% **Wilson score interval** is
  reported because it behaves sensibly at small *n* and near 0 or 1, where the normal
  approximation does not. The UI warns when a model has fewer than 10 decisive
  comparisons. A task comparing a model with itself is excluded.
* **Rubric:** mean 1–5 score per criterion, overall and per model, with N/A counted
  separately and never averaged in.
* **Segments:** per category and per language: volume, mean overall score, mean
  score per model, mean confidence, share of "cannot determine".
* **Distributions:** overall-score histogram (10-point bins, 100 in the last bin),
  confidence levels, evaluations per UTC day.
* **Evaluator activity:** volume, median duration, mean confidence and preference
  spread per evaluator, presented as context for review, not as a quality verdict.

Loading is O(evaluations in scope) in memory, which is fine at portfolio scale (tens of
thousands of rows); a larger deployment would push the per-model aggregates into SQL
`GROUP BY`s or a materialised view.

**Planned for Phase 6:**

* **Raw agreement:** for each task with ≥2 evaluations, the share of evaluator pairs
  that chose the same preference; reported as a mean over tasks.
* **Cohen's κ:** for each pair of evaluators, computed over the tasks both labelled;
  pairs with fewer than a minimum number of shared tasks (default 5) are reported as
  "insufficient data" rather than a number.
* **Fleiss' κ:** computed over tasks that share the most common number of raters
  *n* ≥ 2 (Fleiss assumes a constant number of raters per item); the number of tasks
  included/excluded is reported alongside the value.
* Documented limitations: kappa paradox under skewed label prevalence, small-sample
  instability, and that `cannot_determine` is treated as its own category.

**Disagreement detection:** a task is flagged when its evaluations do not share a
single preference, or when any criterion's scores span ≥ 3 points across evaluators.

## 7. Quality control

Rules are pure functions over an evaluation (plus the evaluator's recent history);
thresholds live in `projects.qc_config`. Each rule emits a flag with a human-readable
reason. Flags set the evaluation status to `flagged` for **human review** — they are
never presented as misconduct findings.

| Rule                  | Default trigger |
|-----------------------|-----------------|
| `missing_justification` | Low score (≤2) without a justification, or explanation under 40 chars |
| `incomplete`          | Any non-N/A-able criterion left unscored |
| `too_fast`            | `duration_seconds` below 20 s **and** below 25% of the evaluator's median |
| `repetitive`          | Same explanation text (normalised) as ≥3 of the evaluator's last 10, or identical score vectors on ≥5 consecutive tasks |
| `inconsistent`        | Preference contradicts the aggregate by ≥ 30 points, or `both_poor` while both overall scores ≥ 75 |

## 8. API surface (v1)

| Method & path | Role | Purpose |
|---------------|------|---------|
| `POST /auth/register`, `POST /auth/login`, `GET /auth/me` | public / any | Account + JWT |
| `GET/POST /projects`, `GET/PATCH /projects/{id}` | any to read, admin to write | Project settings, blind mode, QC config |
| `GET/PUT /projects/{id}/criteria` | any to read, admin to write | Rubric and weights; upsert by `key`, removing a criterion that has scores is refused (409) |
| `GET/POST /tasks`, `GET/PATCH/DELETE /tasks/{id}` | reviewer+ | Task CRUD, filters, search, sort, pagination. Evaluators never read tasks directly (they would see model names); they use the blinded workspace |
| `GET /users`, `PATCH /users/{id}` | admin | Role changes and deactivation (admins cannot demote themselves) |
| `POST/GET /tasks/{id}/assignments` | reviewer+ | Assign evaluators (duplicates skipped) |
| `GET /assignments/me`, `POST /assignments/next?project_id=` | any | Own queue; self-claim the oldest task still needing annotators |
| `GET /workspace/{assignment_id}` | owning evaluator | Blinded workspace payload |
| `POST /evaluations`, `GET /evaluations`, `GET /evaluations/{id}` | evaluator (own) / reviewer (all) | Submit + history |
| `POST /datasets/import` (multipart: `file`, `project_id`, `name`, `description`, `is_synthetic`, `dry_run`) | reviewer+ | JSON/JSONL import; all-or-nothing, 422 lists every invalid record with its line, 413 over the size limit, `dry_run` validates without saving |
| `GET /datasets?project_id=`, `DELETE /datasets/{id}` | reviewer+ | List with progress counts; delete is refused (409) once any task has an evaluation |
| `GET /analytics` | reviewer+ | Analytics report (§6), same filters as the export |
| `GET /analytics/agreement` | reviewer+ | Agreement (Phase 6) |
| `GET /disagreements`, `POST /tasks/{id}/adjudication` | reviewer+ | Disagreement review |
| `GET /exports/evaluations?format=csv\|json\|jsonl` | reviewer+ | Evaluations with scores, filtered like `/analytics`. CSV has `a_<criterion>`/`b_<criterion>` columns (`NA` for not applicable), a UTF-8 BOM for Excel, and formula-injection escaping; JSON/JSONL nest scores with justifications |
| `GET /exports/datasets/{id}?format=json\|jsonl` | reviewer+ | A dataset in the import format, so it can be re-imported |

Conventions: list endpoints take `page`, `page_size` (≤100), `sort`, and filters, and
return `{items, total, page, page_size}`. Errors use a single envelope
`{"error": {"code", "message", "details"}}`. OpenAPI docs are served at `/docs`.

## 9. Security

* Passwords hashed with Argon2 (`pwdlib`); JWT (HS256, `PyJWT`) with short expiry;
  secret from `JWT_SECRET` env var — the app refuses to start in production mode with
  the placeholder secret.
* Role guards as FastAPI dependencies; evaluators can only read their own evaluations
  and only the blinded view of tasks.
* Uploads: size limit (default 5 MB), UTF-8 only, parsed with `json` (never `eval`),
  every record validated by Pydantic with per-line error reporting; the whole import is
  one transaction (all-or-nothing).
* Code in prompts/responses is **stored and displayed as text only**; nothing submitted
  is ever executed by the server.
* No credentials in the repo: `.env.example` lists variables. Public sign-up only ever
  creates `evaluator` accounts; admins/reviewers are created with
  `scripts/create_user.py`, which reads the password from `AIEP_PASSWORD` or a prompt,
  never from a command-line argument.
* Timestamps are stored and returned as explicit UTC on every database backend.

## 10. Frontend

React 19 + TypeScript (strict) + Vite, Tailwind CSS v4, React Router 7 (data router, so
`useBlocker` can guard unsaved work), TanStack Query for server state, lucide icons.

| Route | Who | Purpose |
|-------|-----|---------|
| `/login` | public | Sign in / create an evaluator account |
| `/` | all | Dashboard: open assignments, claim next task per project, recent evaluations; task status counts for reviewers |
| `/queue` | all | Own assignments (open / completed / all) and "claim next task" |
| `/workspace/:assignmentId` | assignee | The evaluation workspace |
| `/history`, `/history/:id` | all (own) / reviewers (all) | Filterable, sortable, paginated history; filters live in the URL |
| `/tasks` | reviewer+ | Task management: filters, create task, detail drawer with assignment and delete |
| `/settings` | all; admin sections | Theme, profile; admins edit project settings, the rubric (weights shown as shares) and users |

| `/datasets` | reviewer+ | Import (validate first, then import; every invalid record listed with its line), progress per dataset, export, delete with confirmation |
| `/analytics` | reviewer+ | Filters kept in the URL, stat tiles, charts, segment tables and exports of the filtered evaluations |

The disagreement review page is added in Phase 6; the navigation only lists pages
that exist.

**Charts** (Recharts, loaded only on the Analytics route) follow a few rules: one
value axis per chart; thin bars with rounded ends anchored at the baseline; solid
hairline grids; a hover tooltip on every chart; a model keeps the same colour in every
chart and under every filter (colour is assigned from the sorted model list, never by
rank). The categorical colours are a fixed order checked with a colour-vision-deficiency
validator in both themes, with separate steps for dark mode rather than an automatic
inversion. Every chart has a table view with the same numbers, which is also what
screen readers get.

**Workspace design** (the priority screen):

* Prompt, instructions and reference material in a collapsible panel at the top.
* Two response panes, side by side or stacked, each scrolling independently with an
  optional proportional "sync scroll". Fenced code is rendered as code blocks; all
  content is rendered as text, never HTML. Arabic and other RTL languages get `dir="rtl"`.
* The rubric sits in a sticky side panel so scores stay next to the text being read.
  Score buttons are native radio groups (arrow keys move between scores, screen readers
  announce the anchor text). Guidelines and 1–5 anchors expand per criterion.
* A live 0–100 score per response previews the server's aggregation, including the
  safety cap. The server recomputes on submit; the client value is never sent.
* Validation mirrors the server: every criterion scored or N/A (where allowed),
  preference chosen, explanation ≥ 40 characters, confidence chosen. Submitting shows
  every problem and focuses the first one, then asks for confirmation.
* Leaving with unsubmitted input asks first (in-app navigation and tab close).
* After submission the panel becomes a read-only summary, with model names if the
  project reveals them, and a "Next task" button.

Session tokens are kept in `localStorage`. That is simple and adequate for this
portfolio project; it is readable by any script running on the page, so a production
deployment should prefer an `HttpOnly` cookie together with a strict Content Security
Policy.

## 11. Phase plan

| Phase | Scope | Exit criteria |
|-------|-------|---------------|
| 1 | Inspect, architecture, scaffold | This document; backend skeleton boots; health test passes |
| 2 | Models, migrations, auth, core CRUD APIs | Alembic migration applies on SQLite; auth + task API tests pass |
| 3 | Evaluation engine: blinding, rubric, aggregation, submission | Unit tests for aggregation edge cases; submission API tests |
| 4 | Frontend shell, auth, workspace, tasks, history | Vitest component + workflow tests; end-to-end manual check |
| 5 | Dataset import, sample data (≥50 tasks), analytics, exports | Import/export tests; charts render real data |
| 6 | Agreement (Cohen/Fleiss), disagreement review, QC, assignment | Kappa tests against hand-computed values |
| 7 | Test hardening, edge cases, fix failures | Full suite green in CI |
| 8 | README, CONTRIBUTING, LICENSE, Docker, CI workflow | `docker compose up` documented; CI passing |
