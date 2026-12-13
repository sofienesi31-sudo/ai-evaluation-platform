import { afterEach, describe, expect, it, vi } from "vitest";

import { mockApi } from "@/test/mockApi";

import { api, download, filenameFrom, tokenStore } from "./client";

describe("uploads and downloads", () => {
  afterEach(() => vi.restoreAllMocks());

  it("sends FormData as-is and lets the browser set the multipart header", async () => {
    tokenStore.set("abc");
    const { fetchMock } = mockApi({ "POST /api/v1/upload": () => ({ status: 201, body: { ok: true } }) });
    const form = new FormData();
    form.set("name", "x");
    await api("/upload", { method: "POST", body: form });
    const init = fetchMock.mock.calls[0]![1]!;
    expect(init.body).toBe(form);
    expect((init.headers as Record<string, string>)["Content-Type"]).toBeUndefined();
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer abc");
  });

  it("reads the filename from Content-Disposition", () => {
    expect(filenameFrom('attachment; filename="evaluations-1.csv"', "x")).toBe("evaluations-1.csv");
    expect(filenameFrom(null, "fallback.csv")).toBe("fallback.csv");
  });

  it("downloads an authenticated file through an object URL", async () => {
    tokenStore.set("abc");
    const createObjectURL = vi.fn(() => "blob:mock");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const { calls } = mockApi({
      "GET /api/v1/exports/evaluations": () => ({
        raw: "a,b\n1,2\n",
        headers: { "Content-Disposition": 'attachment; filename="evaluations-20260101.csv"' },
      }),
    });
    await expect(download("/exports/evaluations", { format: "csv", category: "math" }, "x.csv")).resolves.toBe(
      "evaluations-20260101.csv",
    );
    expect(calls[0]!.query.get("format")).toBe("csv");
    expect(calls[0]!.query.get("category")).toBe("math");
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
  });

  it("surfaces API errors from a failed download", async () => {
    mockApi({ "GET /api/v1/exports/evaluations": () => ({ status: 403, body: { error: { code: "forbidden", message: "Nope" } } }) });
    await expect(download("/exports/evaluations", {}, "x")).rejects.toMatchObject({ status: 403, message: "Nope" });
  });
});
