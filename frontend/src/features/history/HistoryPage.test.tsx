import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { tokenStore } from "@/api/client";
import type { EvaluationRead, Page, User } from "@/api/types";
import { mockApi } from "@/test/mockApi";
import { renderRoutes } from "@/test/render";

import { HistoryPage } from "./HistoryPage";

const person = (role: User["role"]): User => ({ id: `${role}-1`, email: `${role}@example.com`, full_name: role, role, is_active: true, created_at: "2026-01-01T00:00:00Z" });

const EVALUATION = {
  id: "abcdef12-0000",
  task_id: "t1",
  task_external_id: "math-001",
  category: "math",
  language: "fr",
  evaluator_name: "Eve Evaluator",
  status: "flagged",
  confidence: "high",
  display_preference: "right_better",
  preference: null,
  overall_score_left: 40,
  overall_score_right: 90,
  model_left: null,
  model_right: null,
  submitted_at: "2026-12-13T10:00:00Z",
  qc_flags: [{ rule: "too_fast", message: "Completed in 8 s." }],
} as unknown as EvaluationRead;

const page = (total: number): Page<EvaluationRead> => ({ items: [EVALUATION], total, page: 1, page_size: 20, pages: Math.ceil(total / 20) });

function setup(viewer: User, path = "/history", total = 1) {
  tokenStore.set("token");
  const api = mockApi({
    "GET /api/v1/auth/me": () => ({ body: viewer }),
    "GET /api/v1/projects": () => ({ body: [] }),
    "GET /api/v1/users/directory": () => ({ body: [{ id: "u9", full_name: "Sam Second", email: "s@x", role: "evaluator" }] }),
    "GET /api/v1/evaluations": () => ({ body: page(total) }),
  });
  const view = renderRoutes([{ path: "/history", element: <HistoryPage /> }], path, { withAuth: true });
  return { ...api, ...view };
}

const lastQuery = (calls: ReturnType<typeof mockApi>["calls"]) => calls.filter((c) => c.path === "/api/v1/evaluations").at(-1)!.query;

afterEach(() => tokenStore.clear());

describe("HistoryPage", () => {
  it("shows each evaluation in the evaluator's own terms, with flags worded for review", async () => {
    setup(person("evaluator"));
    const row = (await screen.findByRole("link", { name: "abcdef12" })).closest("tr")!;
    expect(row).toHaveTextContent("Response 2 is better");
    // An evaluator in a blind project sees scores in the order they saw the responses.
    expect(row).toHaveTextContent("Response 1: 40");
    expect(row).toHaveTextContent("Response 2: 90");
    expect(row).toHaveTextContent("Needs review");
  });

  it("shows reviewers scores in the same A/B terms as the verdict, whatever order the evaluator saw", async () => {
    tokenStore.set("token");
    mockApi({
      "GET /api/v1/auth/me": () => ({ body: person("reviewer") }),
      "GET /api/v1/projects": () => ({ body: [] }),
      "GET /api/v1/users/directory": () => ({ body: [] }),
      "GET /api/v1/evaluations": () => ({
        body: {
          // B was shown on the left; the evaluator preferred the right-hand response, which was A.
          items: [{ ...EVALUATION, display_preference: "right_better", preference: "a_better", overall_score_left: 30, overall_score_right: 85, overall_score_a: 85, overall_score_b: 30, model_left: "model-beta", model_right: "model-alpha" }],
          total: 1, page: 1, page_size: 20, pages: 1,
        },
      }),
    });
    renderRoutes([{ path: "/history", element: <HistoryPage /> }], "/history", { withAuth: true });
    const row = (await screen.findByRole("link", { name: "abcdef12" })).closest("tr")!;
    expect(row).toHaveTextContent("A is better (model-alpha)");
    expect(row).toHaveTextContent("Response A: 85");
    expect(row).toHaveTextContent("Response B: 30");
    expect(row).not.toHaveTextContent("Response 1:");
  });

  it("restores filters from the URL and turns calendar days into a UTC range", async () => {
    const { calls } = setup(person("reviewer"), "/history?language=fr&from=2026-12-01&to=2026-12-13&sort=-confidence");
    await screen.findByRole("link", { name: "abcdef12" });
    const query = lastQuery(calls);
    expect(query.get("language")).toBe("fr");
    expect(query.get("submitted_from")).toBe("2026-12-01T00:00:00Z");
    expect(query.get("submitted_to")).toBe("2026-12-13T23:59:59Z");
    expect(query.get("sort")).toBe("-confidence");
    expect(screen.getByLabelText("Language")).toHaveValue("fr");
  });

  it("keeps filters in the URL and goes back to page 1 when one changes", async () => {
    const user = userEvent.setup();
    const { calls, router } = setup(person("reviewer"), "/history?page=3", 100);
    await screen.findByRole("link", { name: "abcdef12" });
    expect(lastQuery(calls).get("page")).toBe("3");
    await screen.findByRole("option", { name: "Sam Second" });
    await user.selectOptions(screen.getByLabelText("Evaluator"), "u9");
    await waitFor(() => expect(lastQuery(calls).get("evaluator_id")).toBe("u9"));
    expect(router.state.location.search).toBe("?evaluator_id=u9");
  });

  it("offers evaluators no evaluator filter and ignores one in the URL", async () => {
    const { calls } = setup(person("evaluator"), "/history?evaluator_id=someone-else");
    await screen.findByRole("link", { name: "abcdef12" });
    expect(screen.queryByLabelText("Evaluator")).not.toBeInTheDocument();
    expect(lastQuery(calls).has("evaluator_id")).toBe(false);
    expect(calls.some((c) => c.path === "/api/v1/users/directory")).toBe(false);
  });
});
