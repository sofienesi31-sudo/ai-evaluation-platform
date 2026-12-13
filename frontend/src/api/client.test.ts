import { describe, expect, it, vi } from "vitest";

import { mockApi } from "@/test/mockApi";

import { ApiError, api, buildUrl, tokenStore } from "./client";

describe("api client", () => {
  it("builds URLs and drops empty query values", () => {
    expect(buildUrl("/tasks", { page: 2, q: "", status: undefined, lang: null, ok: false })).toBe("/api/v1/tasks?page=2&ok=false");
  });

  it("sends the bearer token and JSON body", async () => {
    tokenStore.set("abc");
    const { fetchMock } = mockApi({ "POST /api/v1/things": () => ({ status: 201, body: { id: 1 } }) });
    await expect(api("/things", { method: "POST", body: { a: 1 } })).resolves.toEqual({ id: 1 });
    const init = fetchMock.mock.calls[0]![1]!;
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer abc");
    expect(init.body).toBe('{"a":1}');
  });

  it("turns the error envelope into an ApiError with field errors", async () => {
    mockApi({
      "POST /api/v1/x": () => ({
        status: 422,
        body: { error: { code: "validation_error", message: "Request validation failed", details: [{ loc: ["body", "email"], msg: "Value error, bad email" }] } },
      }),
    });
    const error = await api("/x", { method: "POST", body: {} }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).fieldErrors()).toEqual({ email: "bad email" });
  });

  it("clears the token and notifies listeners on 401", async () => {
    tokenStore.set("expired");
    const listener = vi.fn();
    const unsubscribe = tokenStore.onUnauthorized(listener);
    mockApi({ "GET /api/v1/auth/me": () => ({ status: 401, body: { error: { code: "unauthenticated", message: "Invalid or expired token" } } }) });
    await expect(api("/auth/me")).rejects.toMatchObject({ status: 401 });
    expect(tokenStore.get()).toBeNull();
    expect(listener).toHaveBeenCalledOnce();
    unsubscribe();
  });

  it("reports network failures clearly", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(api("/anything")).rejects.toMatchObject({ code: "network_error" });
  });
});
