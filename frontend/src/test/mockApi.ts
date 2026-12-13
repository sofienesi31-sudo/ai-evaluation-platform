import { vi } from "vitest";

export interface MockRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}

type Reply = { status?: number; body?: unknown; headers?: Record<string, string>; raw?: string };
export type Handler = (request: MockRequest) => Reply | Promise<Reply>;

/** Stub global fetch with handlers keyed by "METHOD /api/v1/path". Records every call. */
export function mockApi(routes: Record<string, Handler>) {
  const calls: MockRequest[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const request: MockRequest = {
      method: init?.method ?? "GET",
      path: url.pathname,
      query: url.searchParams,
      body:
        init?.body instanceof FormData
          ? init.body
          : init?.body
            ? JSON.parse(String(init.body))
            : undefined,
    };
    calls.push(request);
    const handler = routes[`${request.method} ${request.path}`];
    const reply = handler
      ? await handler(request)
      : { status: 404, body: { error: { code: "not_found", message: `No mock for ${request.method} ${request.path}` } } };
    const status = reply.status ?? 200;
    return new Response(status === 204 ? null : (reply.raw ?? JSON.stringify(reply.body ?? null)), {
      status,
      headers: { "Content-Type": "application/json", ...reply.headers },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { calls, fetchMock };
}
