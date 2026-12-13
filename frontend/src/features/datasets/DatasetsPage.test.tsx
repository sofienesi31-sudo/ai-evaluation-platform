import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import type { Dataset, Project } from "@/api/types";
import { mockApi } from "@/test/mockApi";
import { renderRoutes } from "@/test/render";

import { DatasetsPage } from "./DatasetsPage";
import { validateImportForm } from "./ImportDatasetDialog";

const PROJECT = { id: "p1", name: "Synthetic samples" } as Project;
const DATASET: Dataset = {
  id: "d1",
  project_id: "p1",
  name: "Coding (synthetic)",
  description: "Hand-written tasks.",
  source_filename: "coding.jsonl",
  source_format: "jsonl",
  is_synthetic: true,
  task_count: 15,
  evaluated_task_count: 3,
  evaluation_count: 0,
  imported_by_name: "Ada Admin",
  created_at: "2026-12-13T10:00:00Z",
};
const ROUTES = [
  { path: "/datasets", element: <DatasetsPage /> },
  { path: "/tasks", element: <p>task list</p> },
];

function setup(datasets: Dataset[] = [DATASET], extra = {}) {
  const api = mockApi({
    "GET /api/v1/projects": () => ({ body: [PROJECT] }),
    "GET /api/v1/datasets": () => ({ body: datasets }),
    ...extra,
  });
  renderRoutes(ROUTES, "/datasets");
  return api;
}

describe("validateImportForm", () => {
  const file = (name: string, size = 10) => new File(["x".repeat(size)], name);
  it("requires a project, name and a json/jsonl file", () => {
    expect(validateImportForm({ projectId: "", name: " ", file: null })).toEqual({
      projectId: "Choose a project.",
      name: "Give the dataset a name.",
      file: "Choose a .json or .jsonl file.",
    });
    expect(validateImportForm({ projectId: "p", name: "n", file: file("a.csv") }).file).toMatch(/Only \.json/);
    expect(validateImportForm({ projectId: "p", name: "n", file: file("a.JSONL") })).toEqual({});
  });
});

describe("DatasetsPage", () => {
  it("lists datasets with their synthetic label and progress", async () => {
    setup();
    expect(await screen.findByRole("heading", { name: "Coding (synthetic)" })).toBeInTheDocument();
    expect(screen.getByText("Synthetic")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "3");
    expect(screen.getByText("20%")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View tasks" })).toHaveAttribute("href", "/tasks?project_id=p1");
  });

  it("shows an empty state", async () => {
    setup([]);
    expect(await screen.findByText("No datasets yet")).toBeInTheDocument();
  });

  it("validates a file first, then imports it", async () => {
    const user = userEvent.setup();
    const { calls } = setup([], {
      "POST /api/v1/datasets/import": (req: { body: unknown }) => {
        const form = req.body as FormData;
        const dryRun = form.get("dry_run") === "true";
        return {
          status: dryRun ? 200 : 201,
          body: {
            dry_run: dryRun,
            record_count: 2,
            categories: { math: 2 },
            languages: { fr: 2 },
            dataset: dryRun ? null : { ...DATASET, name: "tasks" },
          },
        };
      },
    });
    await user.click(await screen.findByRole("button", { name: "Import dataset" }));
    const dialog = await screen.findByRole("dialog");
    await user.upload(within(dialog).getByLabelText("File"), new File(['{"task_id":"a"}'], "tasks.jsonl"));
    expect(within(dialog).getByLabelText("Dataset name")).toHaveValue("tasks"); // from the file name
    await user.upload(within(dialog).getByLabelText("File"), new File(["{}"], "other.json"));
    expect(within(dialog).getByLabelText("Dataset name")).toHaveValue("other"); // follows the file
    await user.clear(within(dialog).getByLabelText("Dataset name"));
    await user.type(within(dialog).getByLabelText("Dataset name"), "tasks");
    await user.upload(within(dialog).getByLabelText("File"), new File(['{"task_id":"a"}'], "tasks-v2.jsonl"));
    expect(within(dialog).getByLabelText("Dataset name")).toHaveValue("tasks"); // typed name is kept
    await user.click(within(dialog).getByLabelText(/Synthetic data/));

    await user.click(within(dialog).getByRole("button", { name: "Validate" }));
    expect(await within(dialog).findByText(/2 valid tasks\. Nothing has been saved yet\./)).toBeInTheDocument();
    expect(within(dialog).getByText("French")).toBeInTheDocument();
    const dry = calls.at(-1)!.body as FormData;
    expect(dry.get("dry_run")).toBe("true");
    expect(dry.get("is_synthetic")).toBe("true");
    expect(dry.get("project_id")).toBe("p1");

    await user.click(within(dialog).getByRole("button", { name: "Import 2 tasks" }));
    expect(await screen.findByText(/Imported "tasks": 2 tasks are ready to assign\./)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("lists every invalid record the server reports", async () => {
    const user = userEvent.setup();
    setup([], {
      "POST /api/v1/datasets/import": () => ({
        status: 422,
        body: {
          error: {
            code: "validation_error",
            message: "2 invalid record(s); nothing was imported",
            details: [
              { location: "line 2", message: "response_b: Field required" },
              { location: "line 5", message: "duplicate task_id 'x'" },
            ],
          },
        },
      }),
    });
    await user.click(await screen.findByRole("button", { name: "Import dataset" }));
    const dialog = await screen.findByRole("dialog");
    await user.upload(within(dialog).getByLabelText("File"), new File(["{}"], "bad.jsonl"));
    await user.click(within(dialog).getByRole("button", { name: "Import" }));
    expect(await within(dialog).findByText("2 invalid record(s); nothing was imported")).toBeInTheDocument();
    expect(within(dialog).getByText("line 2")).toBeInTheDocument();
    expect(within(dialog).getByText("duplicate task_id 'x'")).toBeInTheDocument();
  });

  it("does not send a request when the form is incomplete", async () => {
    const user = userEvent.setup();
    const { calls } = setup([]);
    await user.click(await screen.findByRole("button", { name: "Import dataset" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Validate" }));
    expect(within(dialog).getByText("Choose a .json or .jsonl file.")).toBeInTheDocument();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("deletes after confirmation, and protects evaluated datasets", async () => {
    const user = userEvent.setup();
    const evaluated = { ...DATASET, id: "d2", name: "Math (synthetic)", evaluation_count: 4 };
    const { calls } = setup([DATASET, evaluated], { "DELETE /api/v1/datasets/d1": () => ({ status: 204 }) });
    expect(await screen.findByRole("button", { name: "Delete Math (synthetic)" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Delete Coding (synthetic)" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete dataset?" });
    expect(within(dialog).getByText(/cannot be undone/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Delete dataset" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE" && c.path === "/api/v1/datasets/d1")).toBe(true));
    expect(await screen.findByText(/Deleted "Coding \(synthetic\)" and its 15 tasks\./)).toBeInTheDocument();
  });
});
