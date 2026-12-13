import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { tokenStore } from "@/api/client";
import type { EvaluationDetail, User } from "@/api/types";
import { mockApi } from "@/test/mockApi";
import { renderRoutes } from "@/test/render";

import { EvaluationDetailPage } from "./EvaluationDetailPage";

const REVIEWER: User = { id: "r1", email: "r@example.com", full_name: "Rhea", role: "reviewer", is_active: true, created_at: "2026-01-01T00:00:00Z" };

// B was shown on the left; the evaluator preferred the right-hand response, which was A.
const DETAIL = {
  id: "abcdef12-0000",
  task_id: "t1",
  task_external_id: "fact-001",
  project_id: "p1",
  category: "factuality",
  language: "en",
  evaluator_id: "e1",
  evaluator_name: "Eve",
  status: "submitted",
  confidence: "high",
  display_preference: "right_better",
  overall_score_left: 30,
  overall_score_right: 85,
  preference: "a_better",
  overall_score_a: 85,
  overall_score_b: 30,
  model_left: "model-beta",
  model_right: "model-alpha",
  explanation: "Response 2 is correct; Response 1 invents a date.",
  submitted_at: "2026-12-13T10:00:00Z",
  duration_seconds: 120,
  qc_flags: [],
  scores: [
    { criterion_key: "factual_accuracy", criterion_name: "Factual Accuracy", side: "left", score: 1, not_applicable: false, justification: "Invented date." },
    { criterion_key: "factual_accuracy", criterion_name: "Factual Accuracy", side: "right", score: 5, not_applicable: false, justification: null },
  ],
} as unknown as EvaluationDetail;

afterEach(() => tokenStore.clear());

describe("EvaluationDetailPage", () => {
  it("lets a reviewer match the canonical verdict to what the evaluator saw", async () => {
    tokenStore.set("token");
    mockApi({
      "GET /api/v1/auth/me": () => ({ body: REVIEWER }),
      "GET /api/v1/evaluations/abcdef12-0000": () => ({ body: DETAIL }),
    });
    renderRoutes([{ path: "/history/:evaluationId", element: <EvaluationDetailPage /> }], "/history/abcdef12-0000", { withAuth: true });

    expect(await screen.findByText("A is better (model-alpha)")).toBeInTheDocument();
    expect(screen.getByText("Response 2 is better")).toBeInTheDocument();
    // Overall scores and the rubric columns stay in the evaluator's frame, like the explanation.
    expect(screen.getByText("Response 1: 30 · Response 2: 85")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Response 2 · model-alpha" })).toBeInTheDocument();
  });
});
