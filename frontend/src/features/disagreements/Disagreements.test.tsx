import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { tokenStore } from "@/api/client";
import type { DisagreementDetail, DisagreementPage, EvaluationDetail, Project } from "@/api/types";
import { mockApi, type Handler } from "@/test/mockApi";
import { renderRoutes } from "@/test/render";

import { validateAdjudication } from "./AdjudicationForm";
import { DisagreementDetailPage, scoreGrid } from "./DisagreementDetailPage";
import { DisagreementsPage, preferenceSummary } from "./DisagreementsPage";

const REVIEWER = { id: "r1", email: "r@example.com", full_name: "Rae Reviewer", role: "reviewer", is_active: true, created_at: "2026-01-01T00:00:00Z" };

const PAGE: DisagreementPage = {
  items: [
    {
      task_id: "t1",
      task_external_id: "coding-007",
      project_id: "p1",
      category: "coding",
      language: "en",
      prompt_preview: "Write a function that reverses a string.",
      evaluations: 2,
      preferences: { a_better: 1, b_better: 1 },
      reasons: ["conflict", "score_spread"],
      severity: 3,
      widest_spread: { criterion_key: "clarity", criterion_name: "Clarity", slot: "A", low: 1, high: 5 },
      adjudication: null,
    },
  ],
  total: 1,
  page: 1,
  page_size: 20,
  pages: 1,
  counts: { open: 1, resolved: 4, tasks_with_multiple_evaluations: 9 },
};

function evaluation(id: string, evaluator: string, preference: "a_better" | "b_better", a: number, b: number): EvaluationDetail {
  const scores = (["A", "B"] as const).map((slot) => ({
    criterion_key: "clarity",
    criterion_name: "Clarity",
    side: slot === "A" ? ("left" as const) : ("right" as const),
    slot,
    score: slot === "A" ? a : b,
    not_applicable: false,
    justification: slot === "A" && a <= 2 ? "Hard to follow." : null,
  }));
  return {
    id,
    task_id: "t1",
    task_external_id: "coding-007",
    project_id: "p1",
    category: "coding",
    language: "en",
    evaluator_id: id === "e1" ? "u1" : "u2",
    evaluator_name: evaluator,
    status: "submitted",
    confidence: "high",
    display_preference: preference === "a_better" ? "left_better" : "right_better",
    overall_score_left: a * 20,
    overall_score_right: b * 20,
    preference,
    overall_score_a: a * 20,
    overall_score_b: b * 20,
    model_left: "synthetic-model-alpha",
    model_right: "synthetic-model-beta",
    explanation: `${evaluator}'s reasoning.`,
    submitted_at: "2026-12-13T10:00:00Z",
    duration_seconds: 120,
    qc_flags: [],
    reviewed_by_name: null,
    reviewed_at: null,
    review_note: null,
    scores,
  };
}

const DETAIL: DisagreementDetail = {
  task_id: "t1",
  task_external_id: "coding-007",
  project_id: "p1",
  project_name: "Synthetic samples",
  status: "completed",
  prompt: "Write a function that reverses a string.",
  instructions: "",
  reference_answer: "def reverse(s): return s[::-1]",
  category: "coding",
  language: "en",
  responses: [
    { slot: "A", model_name: "synthetic-model-alpha", content: "def reverse(s): return s[::-1]" },
    { slot: "B", model_name: "synthetic-model-beta", content: "def reverse(s): return s" },
  ],
  reasons: ["conflict", "score_spread"],
  spreads: [{ criterion_key: "clarity", criterion_name: "Clarity", slot: "A", low: 1, high: 5 }],
  evaluations: [evaluation("e1", "Eve Evaluator", "a_better", 5, 2), evaluation("e2", "Sam Scorer", "b_better", 1, 4)],
  adjudication: null,
  spread_threshold: 3,
};

function setup(path: string, routes: Record<string, Handler> = {}, user = REVIEWER) {
  tokenStore.set("token");
  const api = mockApi({
    "GET /api/v1/auth/me": () => ({ body: user }),
    "GET /api/v1/projects": () => ({ body: [{ id: "p1", name: "Synthetic samples" } as Project] }),
    "GET /api/v1/disagreements": () => ({ body: PAGE }),
    "GET /api/v1/disagreements/t1": () => ({ body: DETAIL }),
    ...routes,
  });
  const view = renderRoutes(
    [
      { path: "/disagreements", element: <DisagreementsPage /> },
      { path: "/disagreements/:taskId", element: <DisagreementDetailPage /> },
    ],
    path,
    { withAuth: true },
  );
  return { ...api, ...view };
}

afterEach(() => tokenStore.clear());

describe("helpers", () => {
  it("summarises preferences, most common first", () => {
    expect(preferenceSummary({ b_better: 1, a_better: 2 })).toBe("A is better ×2 · B is better ×1");
  });

  it("lines up each evaluator's score per criterion and response", () => {
    const grid = scoreGrid(DETAIL.evaluations);
    expect(grid.map((r) => [r.slot, r.cells.map((c) => c?.score), r.spread])).toEqual([
      ["A", [5, 1], 4],
      ["B", [2, 4], 2],
    ]);
  });

  it("validates an adjudication", () => {
    expect(validateAdjudication(null, "short")).toEqual({
      preference: "Choose the final preference.",
      rationale: "Explain the decision in at least 20 characters.",
    });
    expect(validateAdjudication("a_better", "A is right, B returns the input.")).toEqual({});
  });
});

describe("DisagreementsPage", () => {
  it("lists open disagreements with their reasons and counts", async () => {
    setup("/disagreements");
    const link = await screen.findByRole("link", { name: /coding-007/ });
    expect(link).toHaveAttribute("href", "/disagreements/t1");
    expect(link).toHaveTextContent("Opposite preferences");
    expect(link).toHaveTextContent("2 evaluations: A is better ×1 · B is better ×1 · Clarity on response A scored 1 to 5");
    expect(screen.getByRole("tab", { name: "Resolved 4" })).toHaveAttribute("aria-selected", "false");
  });

  it("switches status through the URL", async () => {
    const user = userEvent.setup();
    const { calls, router } = setup("/disagreements");
    await user.click(await screen.findByRole("tab", { name: /Resolved/ }));
    await waitFor(() => expect(calls.some((c) => c.path === "/api/v1/disagreements" && c.query.get("status") === "resolved")).toBe(true));
    expect(router.state.location.search).toBe("?status=resolved");
  });

  it("explains why the list can be empty", async () => {
    setup("/disagreements", {
      "GET /api/v1/disagreements": () => ({
        body: { ...PAGE, items: [], total: 0, pages: 0, counts: { open: 0, resolved: 0, tasks_with_multiple_evaluations: 0 } },
      }),
    });
    expect(await screen.findByText("No open disagreements")).toBeInTheDocument();
    expect(screen.getByText(/Set “Evaluators per task” to 2 or more/)).toBeInTheDocument();
  });
});

describe("DisagreementDetailPage", () => {
  it("shows every evaluation side by side and marks wide score spreads", async () => {
    setup("/disagreements/t1");
    const grid = await screen.findByRole("table", { name: "Rubric scores by evaluator" });
    const rowA = within(grid).getAllByRole("row")[1]!;
    expect(within(rowA).getAllByRole("cell").map((c) => c.textContent)).toEqual([
      "Clarity",
      "A",
      "5",
      "1. Note: Hard to follow.",
      "4",
    ]);
    expect(within(rowA).getByLabelText("Wide spread")).toBeInTheDocument();
    const decisions = screen.getByRole("table", { name: "Overall decision by evaluator" });
    expect(within(decisions).getByRole("row", { name: /Sam Scorer/ })).toHaveTextContent("B is better");
    expect(screen.getByText("Sam Scorer's reasoning.")).toBeInTheDocument();
    expect(screen.getByText("synthetic-model-beta")).toBeInTheDocument();
  });

  it("records an adjudication after validation and confirmation", async () => {
    const user = userEvent.setup();
    const { calls } = setup("/disagreements/t1", {
      "PUT /api/v1/tasks/t1/adjudication": (request) => ({
        body: { ...(request.body as object), adjudicator_name: "Rae Reviewer", created_at: "2026-12-13T11:00:00Z", updated_at: "2026-12-13T11:00:00Z" },
      }),
    });
    await user.click(await screen.findByRole("button", { name: "Record decision" }));
    expect(screen.getByText("Choose the final preference.")).toBeInTheDocument();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);

    await user.click(screen.getByRole("radio", { name: "A is better" }));
    await user.type(screen.getByLabelText("Rationale"), "A matches the reference; B returns its input unchanged.");
    await user.click(screen.getByRole("button", { name: "Record decision" }));
    const dialog = await screen.findByRole("dialog", { name: "Record this decision?" });
    await user.click(within(dialog).getByRole("button", { name: "Record decision" }));

    await waitFor(() => {
      const put = calls.find((c) => c.method === "PUT");
      expect(put?.body).toEqual({ final_preference: "a_better", rationale: "A matches the reference; B returns its input unchanged." });
    });
  });

  it("does not let a reviewer adjudicate a task they evaluated", async () => {
    setup("/disagreements/t1", {}, { ...REVIEWER, id: "u1" });
    expect(await screen.findByText("You evaluated this task, so another reviewer needs to adjudicate it.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record decision" })).not.toBeInTheDocument();
  });

  it("shows an existing decision and lets another reviewer revise it", async () => {
    const user = userEvent.setup();
    setup("/disagreements/t1", {
      "GET /api/v1/disagreements/t1": () => ({
        body: {
          ...DETAIL,
          status: "reviewed",
          adjudication: {
            final_preference: "a_better",
            rationale: "A is correct and B is not.",
            adjudicator_name: "Ada Admin",
            created_at: "2026-12-13T11:00:00Z",
            updated_at: "2026-12-13T11:00:00Z",
          },
        },
      }),
    });
    expect(await screen.findByText(/decided by Ada Admin/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Revise decision" }));
    expect(screen.getByRole("radio", { name: "A is better" })).toBeChecked();
    expect(screen.getByLabelText("Rationale")).toHaveValue("A is correct and B is not.");
  });
});
