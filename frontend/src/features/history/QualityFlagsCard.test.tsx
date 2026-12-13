import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { tokenStore } from "@/api/client";
import type { EvaluationDetail, User } from "@/api/types";
import { mockApi } from "@/test/mockApi";
import { renderRoutes } from "@/test/render";

import { EvaluationDetailPage } from "./EvaluationDetailPage";

const FLAGGED: EvaluationDetail = {
  id: "ev1",
  task_id: "t1",
  task_external_id: "coding-001",
  project_id: "p1",
  category: "coding",
  language: "en",
  evaluator_id: "u1",
  evaluator_name: "Eve Evaluator",
  status: "flagged",
  confidence: "high",
  display_preference: "left_better",
  overall_score_left: 25,
  overall_score_right: 100,
  preference: "a_better",
  overall_score_a: 25,
  overall_score_b: 100,
  model_left: null,
  model_right: null,
  explanation: "Response 1 is better.",
  submitted_at: "2026-12-13T10:00:00Z",
  duration_seconds: 140,
  qc_flags: [{ rule: "inconsistent", message: "Response 1 was preferred, but its rubric score is 75 points below Response 2's." }],
  reviewed_by_name: null,
  reviewed_at: null,
  review_note: null,
  scores: [],
};

const person = (id: string, role: User["role"]): User => ({
  id,
  email: `${id}@example.com`,
  full_name: id,
  role,
  is_active: true,
  created_at: "2026-01-01T00:00:00Z",
});

function setup(viewer: User, evaluation = FLAGGED, extra = {}) {
  tokenStore.set("token");
  const api = mockApi({
    "GET /api/v1/auth/me": () => ({ body: viewer }),
    "GET /api/v1/evaluations/ev1": () => ({ body: evaluation }),
    ...extra,
  });
  renderRoutes([{ path: "/history/:evaluationId", element: <EvaluationDetailPage /> }], "/history/ev1", { withAuth: true });
  return api;
}

afterEach(() => tokenStore.clear());

describe("quality flags on an evaluation", () => {
  it("lets a reviewer mark a flagged evaluation reviewed, with a note", async () => {
    const user = userEvent.setup();
    const { calls } = setup(person("r1", "reviewer"), FLAGGED, {
      "POST /api/v1/evaluations/ev1/review": () => ({
        body: { ...FLAGGED, status: "reviewed", reviewed_by_name: "Rae Reviewer", reviewed_at: "2026-12-13T12:00:00Z", review_note: "Swapped by mistake." },
      }),
    });
    expect(await screen.findByText("Preference and scores disagree")).toBeInTheDocument();
    expect(screen.getByText("Needs review")).toBeInTheDocument();

    await user.type(await screen.findByLabelText("Review note (optional)"), "Swapped by mistake.");
    await user.click(screen.getByRole("button", { name: "Mark as reviewed" }));
    const dialog = await screen.findByRole("dialog", { name: "Mark this evaluation as reviewed?" });
    await user.click(within(dialog).getByRole("button", { name: "Mark as reviewed" }));

    expect(await screen.findByText(/Reviewed by Rae Reviewer/)).toBeInTheDocument();
    expect(screen.getByText("Swapped by mistake.")).toBeInTheDocument();
    await waitFor(() => expect(calls.find((c) => c.method === "POST")?.body).toEqual({ note: "Swapped by mistake." }));
  });

  it("shows evaluators their flags without review controls", async () => {
    setup(person("u1", "evaluator"));
    expect(await screen.findByText("A reviewer will look at this evaluation.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark as reviewed" })).not.toBeInTheDocument();
  });

  it("does not offer reviewers a review of their own evaluation", async () => {
    setup(person("u1", "reviewer"));
    expect(await screen.findByText("Preference and scores disagree")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Mark as reviewed" })).not.toBeInTheDocument());
  });

  it("hides the card when nothing was flagged", async () => {
    setup(person("r1", "reviewer"), { ...FLAGGED, status: "submitted", qc_flags: [] });
    expect(await screen.findByText("Response 1 is better.")).toBeInTheDocument();
    expect(screen.queryByText("Quality checks")).not.toBeInTheDocument();
  });
});
