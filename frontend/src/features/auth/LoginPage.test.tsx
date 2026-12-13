import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { tokenStore } from "@/api/client";
import { mockApi } from "@/test/mockApi";
import { renderRoutes } from "@/test/render";

import { LoginPage, validateCredentials } from "./LoginPage";

const USER = { id: "u1", email: "ada@example.com", full_name: "Ada Lovelace", role: "evaluator", is_active: true, created_at: "2026-01-01T00:00:00Z" };
const ROUTES = [
  { path: "/login", element: <LoginPage /> },
  { path: "/", element: <h1>Dashboard home</h1> },
];

describe("validateCredentials", () => {
  const base = { email: "ada@example.com", password: "Analytical1", full_name: "Ada", confirm: "Analytical1" };
  it("accepts valid input", () => {
    expect(validateCredentials("register", base)).toEqual({});
  });
  it.each([
    [{ email: "ada" }, "email"],
    [{ password: "short1", confirm: "short1" }, "password"],
    [{ password: "allletterspass", confirm: "allletterspass" }, "password"],
    [{ confirm: "different1" }, "confirm"],
    [{ full_name: "  " }, "full_name"],
  ])("rejects %o on registration", (override, field) => {
    expect(validateCredentials("register", { ...base, ...override })).toHaveProperty(field);
  });
});

describe("LoginPage", () => {
  it("validates before calling the API", async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({});
    renderRoutes(ROUTES, "/login", { withAuth: true });
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByText("Enter a valid email address.")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
    expect(calls).toHaveLength(0);
  });

  it("signs in, stores the token and goes to the dashboard", async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({
      "POST /api/v1/auth/login": () => ({ body: { access_token: "jwt-token", token_type: "bearer", expires_in: 3600, user: USER } }),
    });
    renderRoutes(ROUTES, "/login", { withAuth: true });
    await user.type(screen.getByLabelText("Email"), "ada@example.com");
    await user.type(screen.getByLabelText("Password"), "Analytical1");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("heading", { name: "Dashboard home" })).toBeInTheDocument();
    expect(tokenStore.get()).toBe("jwt-token");
    expect(calls[0]!.body).toEqual({ email: "ada@example.com", password: "Analytical1" });
  });

  it("shows the server's message on bad credentials", async () => {
    const user = userEvent.setup();
    mockApi({
      "POST /api/v1/auth/login": () => ({ status: 401, body: { error: { code: "unauthenticated", message: "Incorrect email or password" } } }),
    });
    renderRoutes(ROUTES, "/login", { withAuth: true });
    await user.type(screen.getByLabelText("Email"), "ada@example.com");
    await user.type(screen.getByLabelText("Password"), "wrong-password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Incorrect email or password");
    expect(tokenStore.get()).toBeNull();
  });

  it("registers then signs in", async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({
      "POST /api/v1/auth/register": () => ({ status: 201, body: USER }),
      "POST /api/v1/auth/login": () => ({ body: { access_token: "t", token_type: "bearer", expires_in: 3600, user: USER } }),
    });
    renderRoutes(ROUTES, "/login", { withAuth: true });
    await user.click(screen.getByRole("tab", { name: "Create account" }));
    await user.type(screen.getByLabelText("Full name"), "Ada Lovelace");
    await user.type(screen.getByLabelText("Email"), "ada@example.com");
    await user.type(screen.getByLabelText("Password"), "Analytical1");
    await user.type(screen.getByLabelText("Confirm password"), "Analytical1");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("heading", { name: "Dashboard home" })).toBeInTheDocument();
    expect(calls.map((c) => c.path)).toEqual(["/api/v1/auth/register", "/api/v1/auth/login"]);
  });
});
