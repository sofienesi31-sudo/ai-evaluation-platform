import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router";
import { describe, expect, it } from "vitest";

import { tokenStore } from "@/api/client";
import { mockApi } from "@/test/mockApi";
import { renderRoutes } from "@/test/render";

import { useAuth } from "./AuthContext";
import { RequireAuth, RequireRole } from "./guards";

const USER = { id: "u1", email: "e@example.com", full_name: "Eve", role: "evaluator", is_active: true, created_at: "2026-01-01T00:00:00Z" };

function LoginProbe() {
  const from = (useLocation().state as { from?: { pathname: string } } | null)?.from?.pathname;
  return <p>login, from: {from ?? "none"}</p>;
}

function Secret() {
  const { logout } = useAuth();
  return (
    <button type="button" onClick={logout}>
      Sign out
    </button>
  );
}

const ROUTES = [
  { path: "/login", element: <LoginProbe /> },
  {
    element: <RequireAuth />,
    children: [
      { path: "/secret", element: <Secret /> },
      { element: <RequireRole minimum="reviewer" />, children: [{ path: "/reviewers", element: <p>reviewer area</p> }] },
      { path: "/", element: <p>home</p> },
    ],
  },
];

describe("route guards", () => {
  it("sends anonymous users to login and remembers where they were going", async () => {
    mockApi({});
    renderRoutes(ROUTES, "/secret", { withAuth: true });
    expect(await screen.findByText("login, from: /secret")).toBeInTheDocument();
  });

  it("remembers the page when a session expires", async () => {
    tokenStore.set("expired");
    mockApi({ "GET /api/v1/auth/me": () => ({ status: 401, body: { error: { code: "unauthenticated", message: "expired" } } }) });
    renderRoutes(ROUTES, "/secret", { withAuth: true });
    expect(await screen.findByText("login, from: /secret")).toBeInTheDocument();
  });

  it("forgets the page after an explicit sign-out", async () => {
    tokenStore.set("valid");
    mockApi({ "GET /api/v1/auth/me": () => ({ body: USER }) });
    renderRoutes(ROUTES, "/secret", { withAuth: true });
    await userEvent.setup().click(await screen.findByRole("button", { name: "Sign out" }));
    expect(await screen.findByText("login, from: none")).toBeInTheDocument();
    expect(tokenStore.get()).toBeNull();
  });

  it("keeps evaluators out of reviewer pages", async () => {
    tokenStore.set("valid");
    mockApi({ "GET /api/v1/auth/me": () => ({ body: USER }) });
    renderRoutes(ROUTES, "/reviewers", { withAuth: true });
    expect(await screen.findByText("home")).toBeInTheDocument();
    expect(screen.queryByText("reviewer area")).not.toBeInTheDocument();
  });
});
