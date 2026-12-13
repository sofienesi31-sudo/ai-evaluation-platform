import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { AgreementReport, AnalyticsReport, Project } from "@/api/types";
import { mockApi } from "@/test/mockApi";
import { renderRoutes } from "@/test/render";

import { AnalyticsPage } from "./AnalyticsPage";
import { winRateRows } from "./charts";

const segment = (name: string, n: number) => ({
  segment: name,
  evaluations: n,
  tasks: n,
  mean_overall_score: 62.5,
  mean_confidence: 4,
  cannot_determine_share: 0,
  by_model: [{ model: "synthetic-model-alpha", mean_overall_score: 80, responses: n }],
});

export const REPORT: AnalyticsReport = {
  overview: { evaluations: 12, tasks: 9, evaluators: 2, median_duration_seconds: 95, mean_confidence: 3.75, mean_overall_score: 61.2 },
  preferences: [
    { preference: "a_better", count: 7, share: 0.5833 },
    { preference: "b_better", count: 3, share: 0.25 },
    { preference: "both_good", count: 1, share: 0.0833 },
    { preference: "both_poor", count: 1, share: 0.0833 },
    { preference: "cannot_determine", count: 0, share: 0 },
  ],
  confidence: [1, 2, 3, 4, 5].map((confidence) => ({ confidence, count: confidence === 4 ? 12 : 0 })),
  score_histogram: Array.from({ length: 10 }, (_, i) => ({ start: i * 10, end: i * 10 + 10, count: i })),
  models: [
    { model: "synthetic-model-alpha", comparisons: 12, wins: 7, losses: 3, both_good: 1, both_poor: 1, cannot_determine: 0, win_rate: 0.7, win_rate_ci95: [0.3968, 0.8922], mean_overall_score: 70 },
    { model: "synthetic-model-beta", comparisons: 12, wins: 3, losses: 7, both_good: 1, both_poor: 1, cannot_determine: 0, win_rate: 0.3, win_rate_ci95: [0.1078, 0.6032], mean_overall_score: 52.4 },
  ],
  criteria: [
    {
      key: "factual_accuracy",
      name: "Factual Accuracy",
      position: 0,
      mean: 3.6,
      rated: 22,
      not_applicable: 2,
      by_model: [
        { model: "synthetic-model-alpha", mean: 4.2, rated: 11 },
        { model: "synthetic-model-beta", mean: 3.0, rated: 11 },
      ],
    },
  ],
  by_category: [segment("coding", 8), segment("math", 4)],
  by_language: [segment("ar", 12)],
  evaluators: [
    {
      evaluator_id: "u1",
      name: "Eve Evaluator",
      evaluations: 12,
      median_duration_seconds: 95,
      mean_confidence: 3.75,
      preferences: { a_better: 7, b_better: 3, both_good: 1, both_poor: 1, cannot_determine: 0 },
    },
  ],
  daily_volume: [{ date: "2026-12-13", evaluations: 12 }],
  quality: {
    flagged: 3,
    awaiting_review: 2,
    reviewed: 1,
    flagged_share: 0.25,
    by_rule: [
      { rule: "inconsistent", count: 2 },
      { rule: "too_fast", count: 1 },
    ],
  },
  available: { categories: ["coding", "math"], languages: ["ar", "en"] },
  generated_at: "2026-12-13T12:00:00Z",
};

export const AGREEMENT: AgreementReport = {
  tasks_with_multiple_ratings: 6,
  raw_agreement: { value: 0.8333, tasks: 6 },
  fleiss: { value: 0.7714, interpretation: "substantial", raters_per_task: 2, tasks_included: 6, tasks_excluded: 1 },
  pairs: [
    {
      evaluator_a: { id: "u1", name: "Eve Evaluator" },
      evaluator_b: { id: "u2", name: "Sam Scorer" },
      shared_tasks: 6,
      raw_agreement: 0.8333,
      kappa: 0.7692,
      interpretation: "substantial",
      status: "ok",
    },
    {
      evaluator_a: { id: "u1", name: "Eve Evaluator" },
      evaluator_b: { id: "u3", name: "Nia New" },
      shared_tasks: 2,
      raw_agreement: 0.5,
      kappa: null,
      interpretation: null,
      status: "insufficient_data",
    },
  ],
  criteria: [{ key: "clarity", name: "Clarity", position: 0, pairs: 12, mean_abs_difference: 0.42, within_one_point: 0.9167 }],
  adjudication: [{ evaluator_id: "u1", name: "Eve Evaluator", tasks: 2, matches: 1, match_rate: 0.5 }],
  min_shared_tasks: 5,
  generated_at: "2026-12-13T12:00:00Z",
};

function setup(report: AnalyticsReport = REPORT, path = "/analytics") {
  const api = mockApi({
    "GET /api/v1/projects": () => ({ body: [{ id: "p1", name: "Synthetic samples" } as Project] }),
    "GET /api/v1/datasets": () => ({ body: [] }),
    "GET /api/v1/users/directory": () => ({ body: [{ id: "u1", full_name: "Eve Evaluator", email: "e@x", role: "evaluator" }] }),
    "GET /api/v1/analytics": () => ({ body: report }),
    "GET /api/v1/analytics/agreement": () => ({ body: AGREEMENT }),
    "GET /api/v1/exports/evaluations": () => ({ raw: "x", headers: { "Content-Disposition": 'attachment; filename="e.csv"' } }),
  });
  const view = renderRoutes([{ path: "/analytics", element: <AnalyticsPage /> }], path);
  return { ...api, ...view };
}

describe("winRateRows", () => {
  it("turns the interval into error offsets and skips models without decisive comparisons", () => {
    const rows = winRateRows([...REPORT.models, { ...REPORT.models[0]!, model: "tie-only", win_rate: null, win_rate_ci95: null }]);
    expect(rows.map((r) => r.model)).toEqual(["synthetic-model-alpha", "synthetic-model-beta"]);
    expect(rows[0]!.rate).toBeCloseTo(70);
    expect(rows[0]!.err[0]).toBeCloseTo(30.32);
    expect(rows[0]!.err[1]).toBeCloseTo(19.22);
  });
});

describe("AnalyticsPage", () => {
  it("shows the headline numbers from the report", async () => {
    setup();
    const stat = async (label: string) => (await screen.findByText(label, { selector: "p" })).parentElement!;
    expect(await stat("Evaluations")).toHaveTextContent("12");
    expect(await stat("Tasks evaluated")).toHaveTextContent("9");
    expect(await stat("Mean confidence")).toHaveTextContent("3.8"); // 3.75 rounded
    expect(await stat("Mean score")).toHaveTextContent("61.2");
    // Both models have exactly 10 decisive comparisons, so no reliability warning.
    expect(screen.queryByText(/fewer than 10 decisive comparisons/)).not.toBeInTheDocument();
  });

  it("offers every chart as a table", async () => {
    const user = userEvent.setup();
    setup();
    await user.click(await screen.findByRole("button", { name: "Show Model win rate as a table" }));
    const table = screen.getByRole("table", { name: "Model win rates" });
    const alpha = within(table).getByRole("row", { name: /synthetic-model-alpha/ });
    expect(within(alpha).getByText("70%")).toBeInTheDocument();
    expect(within(alpha).getByText("40%–89%")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Show Rubric scores by criterion as a table" }));
    const criteria = screen.getByRole("table", { name: "Mean score per criterion" });
    expect(within(criteria).getByRole("row", { name: /Factual Accuracy/ })).toHaveTextContent("4.20");
    // Segment tables are always tables.
    expect(screen.getByRole("table", { name: "Language" })).toHaveTextContent("Arabic (ar)");
  });

  it("sends filters to the API and keeps them in the URL", async () => {
    const user = userEvent.setup();
    const { calls, router } = setup();
    await screen.findByText("Tasks evaluated");
    await user.selectOptions(screen.getByLabelText("Category"), "math");
    await waitFor(() => expect(calls.some((c) => c.path === "/api/v1/analytics" && c.query.get("category") === "math")).toBe(true));
    expect(router.state.location.search).toBe("?category=math");
  });

  it("exports the filtered evaluations in the chosen format", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const { calls } = setup(REPORT, "/analytics?language=ar");
    await user.click(await screen.findByRole("button", { name: "Export filtered evaluations as JSONL" }));
    await waitFor(() => {
      const call = calls.find((c) => c.path === "/api/v1/exports/evaluations");
      expect(call?.query.get("format")).toBe("jsonl");
      expect(call?.query.get("language")).toBe("ar");
    });
  });

  it("reports agreement and quality-control figures", async () => {
    const { calls } = setup(REPORT, "/analytics?language=ar");
    const tile = async (label: string) => (await screen.findByText(label, { selector: "p" })).parentElement!;
    expect(await tile("Raw agreement")).toHaveTextContent("83%");
    expect(await tile("Fleiss’ κ")).toHaveTextContent("0.77substantial · 6 task(s) with 2 raters, 1 excluded");
    expect(await tile("Flagged for review")).toHaveTextContent("325% of evaluations");
    expect(await tile("Awaiting review")).toHaveTextContent("2");

    const pairs = screen.getByRole("table", { name: "Agreement between evaluator pairs" });
    expect(within(pairs).getByRole("row", { name: /Sam Scorer/ })).toHaveTextContent("0.77");
    expect(within(pairs).getByRole("row", { name: /Nia New/ })).toHaveTextContent("Fewer than 5 shared tasks");
    expect(screen.getByRole("table", { name: "Evaluations flagged per rule" })).toHaveTextContent(
      "Preference and scores disagree2",
    );
    // The agreement request carries the same filters as the report.
    expect(calls.find((c) => c.path === "/api/v1/analytics/agreement")?.query.get("language")).toBe("ar");
  });

  it("warns when win rates rest on few decisive comparisons", async () => {
    setup({ ...REPORT, models: [{ ...REPORT.models[0]!, wins: 2, losses: 1 }, REPORT.models[1]!] });
    expect(await screen.findByText(/fewer than 10 decisive comparisons/)).toBeInTheDocument();
  });

  it("explains an empty result instead of drawing zeros", async () => {
    setup({ ...REPORT, overview: { ...REPORT.overview, evaluations: 0 } });
    expect(await screen.findByText("No evaluations match these filters")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export filtered evaluations as CSV" })).toBeDisabled();
  });
});
