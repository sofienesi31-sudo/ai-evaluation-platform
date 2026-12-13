import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { tokenStore } from "@/api/client";
import type { Criterion, User } from "@/api/types";
import { mockApi } from "@/test/mockApi";
import { renderRoutes } from "@/test/render";

import { RubricEditor, validateRubric } from "./RubricEditor";
import { UsersCard } from "./UsersCard";

const user = (id: string, role: User["role"], is_active = true): User => ({
  id,
  email: `${id}@example.com`,
  full_name: id === "me" ? "Ada Admin" : `User ${id}`,
  role,
  is_active,
  created_at: "2026-01-01T00:00:00Z",
});
const USERS = [user("me", "admin"), user("u2", "evaluator")];

function setupUsers(extra = {}) {
  tokenStore.set("token");
  const api = mockApi({
    "GET /api/v1/auth/me": () => ({ body: USERS[0] }),
    "GET /api/v1/users": () => ({ body: { items: USERS, total: 2, page: 1, page_size: 10, pages: 1 } }),
    "PATCH /api/v1/users/u2": (r: { body: unknown }) => ({ body: { ...USERS[1], ...(r.body as object) } }),
    ...extra,
  });
  renderRoutes([{ path: "/", element: <UsersCard /> }], "/", { withAuth: true });
  return api;
}

afterEach(() => tokenStore.clear());

describe("UsersCard", () => {
  it("does not let admins change their own role or deactivate themselves", async () => {
    setupUsers();
    const own = await screen.findByLabelText("Role for Ada Admin");
    await waitFor(() => expect(own).toBeDisabled());
    const ownRow = own.closest("tr")!;
    expect(within(ownRow).queryByRole("button", { name: "Deactivate" })).not.toBeInTheDocument();
  });

  it("changes another user's role", async () => {
    const u = userEvent.setup();
    const { calls } = setupUsers();
    await u.selectOptions(await screen.findByLabelText("Role for User u2"), "reviewer");
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ role: "reviewer" }));
  });

  it("deactivates only after confirmation", async () => {
    const u = userEvent.setup();
    const { calls } = setupUsers();
    const row = (await screen.findByText("User u2")).closest("tr")!;
    await u.click(within(row).getByRole("button", { name: "Deactivate" }));
    const dialog = await screen.findByRole("dialog", { name: "Deactivate User u2?" });
    await u.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);

    await u.click(within(row).getByRole("button", { name: "Deactivate" }));
    await u.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Deactivate" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ is_active: false }));
  });

  it("shows the server's reason when an update is refused", async () => {
    const u = userEvent.setup();
    setupUsers({ "PATCH /api/v1/users/u2": () => ({ status: 409, body: { error: { code: "conflict", message: "The last admin cannot be demoted" } } }) });
    await u.selectOptions(await screen.findByLabelText("Role for User u2"), "admin");
    expect(await screen.findByText("The last admin cannot be demoted")).toBeInTheDocument();
  });
});

const criterion = (key: string, name: string, weight: number, position: number): Criterion =>
  ({ id: key, key, name, description: "", guidelines: "", score_anchors: {}, weight, allow_na: false, position }) as Criterion;
const CRITERIA = [criterion("accuracy", "Accuracy", 3, 0), criterion("clarity", "Clarity", 1, 1)];

function setupRubric() {
  const api = mockApi({
    "GET /api/v1/projects/p1/criteria": () => ({ body: CRITERIA }),
    "PUT /api/v1/projects/p1/criteria": (r: { body: unknown }) => ({
      body: (r.body as { criteria: Criterion[] }).criteria.map((c, i) => ({ ...c, id: c.key, position: i })),
    }),
  });
  renderRoutes([{ path: "/", element: <RubricEditor projectId="p1" /> }], "/");
  return api;
}

describe("RubricEditor", () => {
  it("shows each weight as a share of the total and updates it live", async () => {
    const u = userEvent.setup();
    setupRubric();
    const weight = await screen.findByLabelText("Weight for Accuracy");
    expect(weight.closest("tr")).toHaveTextContent("75%");
    await u.clear(weight);
    await u.type(weight, "1");
    expect(weight.closest("tr")).toHaveTextContent("50%");
  });

  it("refuses invalid rubrics before calling the API", () => {
    const row = (key: string, weightText = "1", name = "N") => ({ ...CRITERIA[0]!, key, name, weightText });
    expect(validateRubric([])).toMatch(/at least one/);
    expect(validateRubric([row("Bad Key")])).toMatch(/lower_snake_case/);
    expect(validateRubric([row("a1"), row("a1")])).toMatch(/unique/);
    expect(validateRubric([row("a1", "1", " ")])).toMatch(/needs a name/);
    expect(validateRubric([row("a1", "0")])).toMatch(/greater than 0/);
    expect(validateRubric([row("a1", "101")])).toMatch(/at most 100/);
    expect(validateRubric([row("a1", "0.5")])).toBeNull();
  });

  it("removes a criterion only after confirmation, then saves the whole rubric", async () => {
    const u = userEvent.setup();
    const { calls } = setupRubric();
    await u.click(await screen.findByRole("button", { name: "Remove Clarity" }));
    await u.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Remove" }));
    expect(screen.queryByLabelText("Weight for Clarity")).not.toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: "Save rubric" }));
    expect(await screen.findByText("Rubric saved.")).toBeInTheDocument();
    const body = calls.find((c) => c.method === "PUT")!.body as { criteria: { key: string; weight: number }[] };
    expect(body.criteria.map((c) => [c.key, c.weight])).toEqual([["accuracy", 3]]);
  });
});
