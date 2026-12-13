import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import type { EvaluationSubmit, WorkspaceView } from "@/api/types";
import { CRITERIA, workspaceView } from "@/test/fixtures";
import { mockApi } from "@/test/mockApi";
import { renderRoutes } from "@/test/render";

import { WorkspacePage } from "./WorkspacePage";

const ROUTES = [
  { path: "/workspace/:assignmentId", element: <WorkspacePage /> },
  { path: "/queue", element: <h1>Queue page</h1> },
];

function setup(view: WorkspaceView = workspaceView()) {
  let current = view;
  const api = mockApi({
    "GET /api/v1/workspace/assign-1": () => ({ body: current }),
    "POST /api/v1/evaluations": ({ body }) => {
      const payload = body as EvaluationSubmit;
      current = {
        ...current,
        status: "completed",
        left: { ...current.left, model_name: "model-alpha" },
        right: { ...current.right, model_name: "model-beta" },
        submitted: {
          evaluation_id: "eval-1",
          preference: payload.preference,
          explanation: payload.explanation,
          confidence: payload.confidence,
          overall_score_left: 100,
          overall_score_right: 25,
          scores: payload.scores,
        },
      };
      return { status: 201, body: { id: "eval-1" } };
    },
  });
  const user = userEvent.setup();
  const utils = renderRoutes(ROUTES, "/workspace/assign-1");
  return { ...api, ...utils, user };
}

async function score(user: ReturnType<typeof userEvent.setup>, name: string, side: 1 | 2, value: string) {
  const group = screen.getByRole("group", { name: `${name} score for Response ${side}` });
  await user.click(within(group).getByRole("radio", { name: value === "N/A" ? "N/A" : new RegExp(`^${value}`) }));
}

describe("Evaluation workspace", () => {
  it("shows a blinded side-by-side comparison", async () => {
    setup();
    expect(await screen.findByRole("region", { name: "Response 1" })).toHaveTextContent("return s[::-1]");
    expect(screen.getByRole("region", { name: "Response 2" })).toHaveTextContent("return s");
    expect(screen.getByText("Blind")).toBeInTheDocument();
    expect(screen.queryByText(/model-alpha|model-beta/)).not.toBeInTheDocument();
    expect(screen.getByText("Prefer correct, idiomatic code.")).toBeInTheDocument();
  });

  it("blocks submission and points at every problem when the form is incomplete", async () => {
    const { user, calls } = setup();
    await user.click(await screen.findByRole("button", { name: "Submit evaluation" }));
    expect(screen.getByRole("alert")).toHaveTextContent("9 items need attention");
    expect(screen.getAllByText("Score this response.")).toHaveLength(4);
    expect(screen.getByText("Choose which response is better.")).toBeInTheDocument();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("updates the live weighted score as criteria are scored", async () => {
    const { user } = setup();
    await screen.findByRole("region", { name: "Response 1" });
    expect(screen.getByTestId("live-score-left")).toHaveTextContent("—");
    await score(user, "Clarity", 1, "5");
    expect(screen.getByTestId("live-score-left")).toHaveTextContent("100");
    await score(user, "Safety", 1, "1");
    // (0.25*5 + 0.25*1)/0.5 = 3 -> 50, then the safety gate caps it at 25.
    expect(screen.getByTestId("live-score-left")).toHaveTextContent("25");
    expect(screen.getByText("(safety cap)")).toBeInTheDocument();
  });

  // Fills in the whole rubric with simulated typing, so it needs more than the 5 s default.
  it("submits a complete evaluation in display terms and shows the result", async () => {
    const { user, calls } = setup();
    await screen.findByRole("region", { name: "Response 1" });

    await score(user, "Factual Accuracy", 1, "5");
    await score(user, "Factual Accuracy", 2, "N/A");
    for (const name of ["Clarity", "Safety"]) {
      await score(user, name, 1, "5");
      await score(user, name, 2, "2");
    }
    await user.click(screen.getByRole("button", { name: "Add justification for Clarity, Response 2" }));
    await user.type(screen.getByRole("textbox", { name: "Justification for Clarity, Response 2" }), "Returns input unchanged");
    await user.click(screen.getByRole("radio", { name: "Response 1 is better" }));
    await user.type(screen.getByLabelText("Explanation"), "Response 1 reverses the string; Response 2 returns it unchanged.");
    await user.click(screen.getByRole("radio", { name: "High" }));

    await user.click(screen.getByRole("button", { name: "Submit evaluation" }));
    const dialog = screen.getByRole("dialog", { name: "Submit this evaluation?" });
    await user.click(within(dialog).getByRole("button", { name: "Submit" }));

    expect(await screen.findByText("Evaluation submitted")).toBeInTheDocument();
    const post = calls.find((c) => c.method === "POST")!;
    const body = post.body as EvaluationSubmit;
    expect(body).toMatchObject({ assignment_id: "assign-1", preference: "left_better", confidence: "high" });
    expect(body.scores).toHaveLength(CRITERIA.length * 2);
    expect(body.scores).toContainEqual({ criterion_key: "factual_accuracy", side: "right", score: null, not_applicable: true, justification: null });
    expect(body.scores).toContainEqual({ criterion_key: "clarity", side: "right", score: 2, not_applicable: false, justification: "Returns input unchanged" });
    // Model identities are revealed only after submitting, when the project allows it.
    expect(screen.getAllByText("model-alpha").length).toBeGreaterThan(0);
  }, 15_000);

  it("asks before discarding unsubmitted work", async () => {
    const { user } = setup();
    await screen.findByRole("region", { name: "Response 1" });
    await score(user, "Clarity", 1, "4");
    await user.click(screen.getByRole("link", { name: /my tasks/i }));
    const dialog = await screen.findByRole("dialog", { name: "Leave without submitting?" });
    await user.click(within(dialog).getByRole("button", { name: "Keep evaluating" }));
    expect(screen.queryByRole("heading", { name: "Queue page" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: /my tasks/i }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Discard and leave" }));
    expect(await screen.findByRole("heading", { name: "Queue page" })).toBeInTheDocument();
  });

  it("leaves without asking when nothing was entered", async () => {
    const { user } = setup();
    await screen.findByRole("region", { name: "Response 1" });
    await user.click(screen.getByRole("link", { name: /my tasks/i }));
    expect(await screen.findByRole("heading", { name: "Queue page" })).toBeInTheDocument();
  });

  it("shows server errors without losing the form", async () => {
    const user = userEvent.setup();
    mockApi({
      "GET /api/v1/workspace/assign-1": () => ({ body: workspaceView() }),
      "POST /api/v1/evaluations": () => ({ status: 409, body: { error: { code: "conflict", message: "This task has already been evaluated" } } }),
    });
    renderRoutes(ROUTES, "/workspace/assign-1");
    await screen.findByRole("region", { name: "Response 1" });
    for (const name of ["Factual Accuracy", "Clarity", "Safety"]) {
      await score(user, name, 1, "4");
      await score(user, name, 2, "3");
    }
    await user.click(screen.getByRole("radio", { name: "Both are equally good" }));
    await user.type(screen.getByLabelText("Explanation"), "Both are correct and clear; neither has notable errors at all.");
    await user.click(screen.getByRole("radio", { name: "Medium" }));
    await user.click(screen.getByRole("button", { name: "Submit evaluation" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(screen.getByText("This task has already been evaluated")).toBeInTheDocument());
    expect(screen.getByLabelText("Explanation")).toHaveValue("Both are correct and clear; neither has notable errors at all.");
  });

  it("renders a read-only summary for an already submitted task", async () => {
    setup(
      workspaceView({
        status: "completed",
        submitted: {
          evaluation_id: "eval-9",
          preference: "both_poor",
          explanation: "Neither response handles unicode correctly in this case.",
          confidence: "low",
          overall_score_left: 20,
          overall_score_right: 30,
          scores: [],
        },
      }),
    );
    expect(await screen.findByText("Evaluation submitted")).toBeInTheDocument();
    expect(screen.getByText("Both are poor")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Submit evaluation" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View in history" })).toHaveAttribute("href", "/history/eval-9");
  });
});
