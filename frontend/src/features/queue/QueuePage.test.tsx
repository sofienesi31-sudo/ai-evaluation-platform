import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import type { Project, QueueItem } from "@/api/types";
import { mockApi } from "@/test/mockApi";
import { renderRoutes } from "@/test/render";

import { QueuePage } from "./QueuePage";

const item = (id: string, status: QueueItem["status"]): QueueItem => ({
  assignment_id: id,
  task_id: `t-${id}`,
  project_id: "p2",
  project_name: "Second project",
  category: "coding",
  language: "en",
  prompt_preview: `Prompt ${id}`,
  status,
  assigned_at: "2026-12-13T10:00:00Z",
});
const QUEUE = [item("a1", "assigned"), item("a2", "in_progress"), item("a3", "completed")];
const PROJECTS = [{ id: "p1", name: "First project" }, { id: "p2", name: "Second project" }] as Project[];

function setup(extra = {}) {
  const api = mockApi({
    "GET /api/v1/assignments/me": () => ({ body: QUEUE }),
    "GET /api/v1/projects": () => ({ body: PROJECTS }),
    ...extra,
  });
  const view = renderRoutes(
    [
      { path: "/queue", element: <QueuePage /> },
      { path: "/workspace/:id", element: <p>workspace</p> },
    ],
    "/queue",
  );
  return { ...api, ...view };
}

describe("QueuePage", () => {
  it("shows open tasks by default with the right action for each state", async () => {
    const user = userEvent.setup();
    setup();
    expect(await screen.findByRole("link", { name: "Start" })).toHaveAttribute("href", "/workspace/a1");
    expect(screen.getByRole("link", { name: "Continue" })).toHaveAttribute("href", "/workspace/a2");
    expect(screen.queryByText("Prompt a3")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Completed" }));
    expect(screen.getByRole("link", { name: "View" })).toHaveAttribute("href", "/workspace/a3");
    expect(screen.queryByText("Prompt a1")).not.toBeInTheDocument();
  });

  it("claims the next task in the chosen project and opens it", async () => {
    const user = userEvent.setup();
    const { calls, router } = setup({
      "POST /api/v1/assignments/next": () => ({ status: 201, body: { id: "a9", task_id: "t9", evaluator_id: "me", status: "assigned" } }),
    });
    await user.selectOptions(await screen.findByLabelText("Project"), "p2");
    await user.click(screen.getByRole("button", { name: "Claim next task" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/workspace/a9"));
    expect(calls.find((c) => c.method === "POST")?.query.get("project_id")).toBe("p2");
  });

  it("explains why nothing could be claimed", async () => {
    const user = userEvent.setup();
    setup({
      "POST /api/v1/assignments/next": () => ({ status: 404, body: { error: { code: "not_found", message: "No tasks are waiting for evaluation in this project" } } }),
    });
    await user.click(await screen.findByRole("button", { name: "Claim next task" }));
    expect(await screen.findByText("No tasks are waiting for evaluation in this project")).toBeInTheDocument();
  });
});
