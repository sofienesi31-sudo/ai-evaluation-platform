import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import type { Project, QCConfig } from "@/api/types";
import { mockApi } from "@/test/mockApi";
import { renderRoutes } from "@/test/render";

import { QualitySettingsCard, fromForm } from "./QualitySettingsCard";

const DEFAULTS: QCConfig = {
  missing_justification: true,
  low_score_threshold: 2,
  max_unjustified_low_scores: 1,
  too_fast: true,
  too_fast_seconds: 20,
  too_fast_median_ratio: 0.25,
  min_history_for_median: 5,
  repetitive: true,
  repetitive_window: 10,
  repetitive_min_matches: 3,
  straightline_run: 5,
  inconsistent: true,
  inconsistency_gap: 30,
};

const PROJECT = { id: "p1", name: "Synthetic samples", qc_config: DEFAULTS } as Project;

describe("QualitySettingsCard", () => {
  it("converts the median ratio between a percentage and a ratio", () => {
    expect(fromForm({ too_fast_median_ratio: "40", too_fast: false })).toEqual({ too_fast_median_ratio: 0.4, too_fast: false });
  });

  it("saves the whole config, with rules switched off and thresholds changed", async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({ "PATCH /api/v1/projects/p1": (r) => ({ body: { ...PROJECT, ...(r.body as object) } }) });
    renderRoutes([{ path: "/", element: <QualitySettingsCard project={PROJECT} /> }], "/");

    const fast = screen.getByRole("group", { name: "Unusually fast" });
    const median = within(fast).getByLabelText("And under % of own median");
    expect(median).toHaveValue(25);
    await user.clear(median);
    await user.type(median, "40");
    const inconsistent = screen.getByRole("group", { name: "Preference and scores disagree" });
    await user.click(within(inconsistent).getByRole("checkbox"));
    expect(within(inconsistent).getByLabelText("Gap (points of 100)")).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Save quality checks" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({
        qc_config: { ...DEFAULTS, too_fast_median_ratio: 0.4, inconsistent: false },
      }),
    );
    expect(await screen.findByText("Quality checks saved.")).toBeInTheDocument();
  });
});
