import { createBrowserRouter, Link, RouterProvider } from "react-router";
import type { RouteObject } from "react-router";

import { RequireAuth, RequireRole } from "@/auth/guards";
import { AppLayout } from "@/components/layout/AppLayout";
import { LoadingState } from "@/components/ui/States";
import { LoginPage } from "@/features/auth/LoginPage";
import { DashboardPage } from "@/features/dashboard/DashboardPage";
import { DatasetsPage } from "@/features/datasets/DatasetsPage";
import { DisagreementDetailPage } from "@/features/disagreements/DisagreementDetailPage";
import { DisagreementsPage } from "@/features/disagreements/DisagreementsPage";
import { EvaluationDetailPage } from "@/features/history/EvaluationDetailPage";
import { HistoryPage } from "@/features/history/HistoryPage";
import { QueuePage } from "@/features/queue/QueuePage";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { TasksPage } from "@/features/tasks/TasksPage";
import { WorkspacePage } from "@/features/workspace/WorkspacePage";

function NotFound() {
  return (
    <div className="py-20 text-center">
      <p className="text-sm font-semibold text-indigo-600">404</p>
      <h1 className="mt-2 text-2xl font-semibold">Page not found</h1>
      <Link to="/" className="mt-4 inline-block text-sm font-medium text-indigo-600 hover:underline">
        Back to dashboard
      </Link>
    </div>
  );
}

export const routes: RouteObject[] = [
  { path: "/login", element: <LoginPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <DashboardPage /> },
          { path: "queue", element: <QueuePage /> },
          { path: "workspace/:assignmentId", element: <WorkspacePage /> },
          { path: "history", element: <HistoryPage /> },
          { path: "history/:evaluationId", element: <EvaluationDetailPage /> },
          { path: "settings", element: <SettingsPage /> },
          {
            element: <RequireRole minimum="reviewer" />,
            children: [
              { path: "tasks", element: <TasksPage /> },
              { path: "datasets", element: <DatasetsPage /> },
              { path: "disagreements", element: <DisagreementsPage /> },
              { path: "disagreements/:taskId", element: <DisagreementDetailPage /> },
              {
                path: "analytics",
                // Code-split: Recharts is only downloaded by people who open Analytics.
                lazy: async () => ({ Component: (await import("@/features/analytics/AnalyticsPage")).AnalyticsPage }),
                hydrateFallbackElement: <LoadingState label="Loading analytics…" />,
              },
            ],
          },
          { path: "*", element: <NotFound /> },
        ],
      },
    ],
  },
];

const router = createBrowserRouter(routes);

export function App() {
  return <RouterProvider router={router} />;
}
