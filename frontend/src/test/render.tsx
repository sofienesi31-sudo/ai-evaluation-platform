import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import type { RouteObject } from "react-router";

import { AuthProvider } from "@/auth/AuthContext";
import { ThemeProvider } from "@/theme/ThemeContext";

/** Render routes inside the real providers, using a data router so useBlocker works. */
export function renderRoutes(routes: RouteObject[], initialPath: string, { withAuth = false } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [initialPath] });
  const tree = <RouterProvider router={router} />;
  const result = render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>{withAuth ? <AuthProvider>{tree}</AuthProvider> : tree}</ThemeProvider>
    </QueryClientProvider>,
  );
  return { ...result, router, queryClient };
}
