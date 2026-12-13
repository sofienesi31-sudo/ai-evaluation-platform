import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import type { Page, Project, TaskSummary } from "@/api/types";
import { mockApi } from "@/test/mockApi";
import { renderRoutes } from "@/test/render";

import { TasksPage } from "./TasksPage";

const PROJECT = { id: "p1", name: "Synthetic samples" } as Project;
const TASK: TaskSummary = {
  id: "t1",
  project_id: "p1",
  external_id: "ml-ar-001",
  prompt: "ما هي عاصمة فرنسا؟",
  category: "multilingual",
  language: "ar",
  status: "assigned",
  created_at: "2026-12-13T10:00:00Z",
} as TaskSummary;

const page = (items: TaskSummary[], total = items.length): Page<TaskSummary> => ({
  items,
  total,
  page: 1,
  page_size: 20,
  pages: Math.ceil(total / 20),
});

function setup(tasks: TaskSummary[] = [TASK], extra = {}, path = "/tasks") {
  const api = mockApi({
    "GET /api/v1/projects": () => ({ body: [PROJECT] }),
    "GET /api/v1/tasks": () => ({ body: page(tasks) }),
    ...extra,
  });
  renderRoutes([{ path: "/tasks", element: <TasksPage /> }], path);
  return api;
}

const lastQuery = (calls: ReturnType<typeof mockApi>["calls"]) =>
  calls.filter((c) => c.path === "/api/v1/tasks" && c.method === "GET").at(-1)!.query;

describe("TasksPage", () => {
  it("lists tasks, with right-to-left prompts marked as such", async () => {
    setup();
    const row = (await screen.findByRole("button", { name: "ml-ar-001" })).closest("tr")!;
    expect(within(row).getByText(TASK.prompt)).toHaveAttribute("dir", "rtl");
    expect(row).toHaveTextContent("Arabic");
    expect(row).toHaveTextContent("Assigned");
  });

  it("sends filters to the API, debouncing typed search", async () => {
    const user = userEvent.setup();
    const { calls } = setup();
    await screen.findByRole("button", { name: "ml-ar-001" });
    await user.selectOptions(screen.getByLabelText("Status"), "completed");
    await waitFor(() => expect(lastQuery(calls).get("status")).toBe("completed"));
    await user.type(screen.getByLabelText("Search"), "capital");
    await waitFor(() => expect(lastQuery(calls).get("q")).toBe("capital"));
    // One request for the finished word, not one per keystroke.
    expect(calls.filter((c) => c.query.get("q")?.startsWith("cap")).length).toBe(1);

    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(lastQuery(calls).has("status")).toBe(false));
  });

  it("starts filtered to the project given in the URL", async () => {
    const { calls } = setup([TASK], {}, "/tasks?project_id=p1");
    await screen.findByRole("button", { name: "ml-ar-001" });
    expect(lastQuery(calls).get("project_id")).toBe("p1");
  });

  it("tells an empty project apart from filters that match nothing", async () => {
    const user = userEvent.setup();
    setup([]);
    expect(await screen.findByText("No tasks yet")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Language"), "fr");
    expect(await screen.findByText("No tasks match these filters")).toBeInTheDocument();
  });

  it("validates a new task, then creates it and refreshes the list", async () => {
    const user = userEvent.setup();
    const { calls } = setup([], {
      "POST /api/v1/tasks": (request: { body: unknown }) => ({ status: 201, body: { ...TASK, ...(request.body as object) } }),
    });
    await user.click(await screen.findByRole("button", { name: "New task" }));
    const dialog = await screen.findByRole("dialog", { name: "New evaluation task" });
    await user.click(within(dialog).getByRole("button", { name: "Create task" }));
    expect(within(dialog).getByText("Enter the user prompt.")).toBeInTheDocument();
    expect(within(dialog).getAllByText("Enter the model name.")).toHaveLength(2);
    expect(calls.some((c) => c.method === "POST")).toBe(false);

    await user.type(within(dialog).getByLabelText("User prompt"), "Reverse a string in Python.");
    await user.type(within(dialog).getByLabelText("Category"), "Python Coding");
    const [modelA, modelB] = within(dialog).getAllByLabelText("Model name");
    const [textA, textB] = within(dialog).getAllByLabelText("Response text");
    await user.type(modelA!, "model-alpha");
    await user.type(textA!, "s[[::-1]"); // "[[" types a literal "["
    await user.type(modelB!, "model-beta");
    await user.type(textB!, "s");
    const listCalls = calls.filter((c) => c.path === "/api/v1/tasks" && c.method === "GET").length;
    await user.click(within(dialog).getByRole("button", { name: "Create task" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const post = calls.find((c) => c.method === "POST")!.body as Record<string, unknown>;
    expect(post).toMatchObject({
      project_id: "p1",
      category: "python_coding",
      language: "en",
      external_id: null,
      responses: [
        { slot: "A", model_name: "model-alpha", content: "s[::-1]" },
        { slot: "B", model_name: "model-beta", content: "s" },
      ],
    });
    await waitFor(() => expect(calls.filter((c) => c.path === "/api/v1/tasks" && c.method === "GET").length).toBeGreaterThan(listCalls));
  });

  it("keeps the dialog open and shows the server's reason when creation fails", async () => {
    const user = userEvent.setup();
    setup([], {
      "POST /api/v1/tasks": () => ({ status: 409, body: { error: { code: "conflict", message: "Task ID already exists in this project" } } }),
    });
    await user.click(await screen.findByRole("button", { name: "New task" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("User prompt"), "Q");
    await user.type(within(dialog).getByLabelText("Category"), "math");
    for (const field of within(dialog).getAllByLabelText("Model name")) await user.type(field, "m");
    for (const field of within(dialog).getAllByLabelText("Response text")) await user.type(field, "r");
    await user.click(within(dialog).getByRole("button", { name: "Create task" }));
    expect(await within(dialog).findByText("Task ID already exists in this project")).toBeInTheDocument();
  });
});
