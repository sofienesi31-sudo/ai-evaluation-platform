import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Play } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { evaluationsApi, queueApi, tasksApi } from "@/api/endpoints";
import { queryKeys, useClaimNext, useProjects } from "@/api/hooks";
import type { TaskStatus } from "@/api/types";
import { useAuth } from "@/auth/AuthContext";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { CONFIDENCE_LABELS, PREFERENCE_LABELS, formatDateTime, humanize, languageName } from "@/lib/format";
import { hasRole } from "@/lib/roles";

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <Card className="p-5">
      <p className="text-sm text-slate-600 dark:text-slate-400">{label}</p>
      <p className="mt-1 text-3xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
    </Card>
  );
}

const TASK_STATUSES: TaskStatus[] = ["pending", "assigned", "completed", "reviewed"];

function TaskStatusStats() {
  const counts = useQuery({
    queryKey: ["tasks", "status-counts"],
    queryFn: async () =>
      Object.fromEntries(
        await Promise.all(
          TASK_STATUSES.map(async (status) => [status, (await tasksApi.list({ status, page_size: 1 })).total] as const),
        ),
      ) as Record<TaskStatus, number>,
  });
  if (counts.isError) return null;
  return (
    <>
      {TASK_STATUSES.map((status) => (
        <Stat key={status} label={`${humanize(status)} tasks`} value={counts.data?.[status] ?? "…"} />
      ))}
    </>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  const isReviewer = hasRole(user?.role, "reviewer");
  const queue = useQuery({ queryKey: queryKeys.queue(), queryFn: () => queueApi.mine() });
  const recent = useQuery({
    queryKey: queryKeys.evaluations({ recent: true, mine: !isReviewer }),
    queryFn: () => evaluationsApi.list({ page_size: 5, evaluator_id: user?.id }),
  });
  const projects = useProjects();
  const claim = useClaimNext();

  const open = queue.data?.filter((a) => a.status !== "completed") ?? [];
  const completed = queue.data?.filter((a) => a.status === "completed").length ?? 0;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={`Welcome back, ${user?.full_name.split(" ")[0] ?? ""}`} description="Your evaluation work at a glance." />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Open assignments" value={queue.isLoading ? "…" : open.length} hint="Assigned to you and not yet submitted" />
        <Stat label="Your completed evaluations" value={queue.isLoading ? "…" : completed} />
        {isReviewer && <TaskStatusStats />}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Continue evaluating"
            actions={
              <Link to="/queue" className="text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400">
                All my tasks
              </Link>
            }
          />
          {queue.isLoading && <LoadingState />}
          {queue.isError && <ErrorState error={queue.error} onRetry={() => queue.refetch()} />}
          {queue.isSuccess && open.length === 0 && (
            <EmptyState title="Nothing assigned right now" description="Claim the next task from a project below." />
          )}
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {open.slice(0, 5).map((item) => (
              <li key={item.assignment_id} className="flex items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{item.prompt_preview}</p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {item.project_name} · {humanize(item.category)} · {languageName(item.language)}
                  </p>
                </div>
                <Link
                  to={`/workspace/${item.assignment_id}`}
                  className="inline-flex items-center gap-1 text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  {item.status === "in_progress" ? "Continue" : "Start"}
                  <ArrowRight className="size-4" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader title="Projects" description="Claim the oldest task that still needs an evaluator." />
          {claim.isError && (
            <div className="px-5 pt-4">
              <InlineAlert>{errorMessage(claim.error)}</InlineAlert>
            </div>
          )}
          {projects.isLoading && <LoadingState />}
          {projects.isError && <ErrorState error={projects.error} onRetry={() => projects.refetch()} />}
          {projects.isSuccess && projects.data.length === 0 && (
            <EmptyState
              title="No projects yet"
              description={hasRole(user?.role, "admin") ? "Create one in Settings." : "Ask an admin to create a project."}
            />
          )}
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {projects.data?.map((project) => (
              <li key={project.id} className="flex items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{project.name}</p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {project.blind_mode ? "Blind" : "Identities visible"} · {project.annotations_per_task} evaluator
                    {project.annotations_per_task === 1 ? "" : "s"} per task
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Play className="size-4" aria-hidden />}
                  loading={claim.isPending && claim.variables === project.id}
                  onClick={() => claim.mutate(project.id)}
                >
                  Next task
                </Button>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader
            title="Your recent evaluations"
            actions={
              <Link to="/history" className="text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400">
                Full history
              </Link>
            }
          />
          {recent.isLoading && <LoadingState />}
          {recent.isError && <ErrorState error={recent.error} onRetry={() => recent.refetch()} />}
          {recent.isSuccess && recent.data.items.length === 0 && <EmptyState title="No evaluations submitted yet" />}
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {recent.data?.items.map((evaluation) => (
              <li key={evaluation.id}>
                <Link to={`/history/${evaluation.id}`} className="flex flex-wrap items-center gap-3 px-5 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <span className="text-sm font-medium">{evaluation.task_external_id ?? evaluation.task_id.slice(0, 8)}</span>
                  <Badge>{humanize(evaluation.category)}</Badge>
                  <span className="text-sm text-slate-600 dark:text-slate-400">{PREFERENCE_LABELS[evaluation.display_preference]}</span>
                  <span className="text-xs text-slate-500">Confidence: {CONFIDENCE_LABELS[evaluation.confidence]}</span>
                  <span className="ml-auto text-xs text-slate-500">{formatDateTime(evaluation.submitted_at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
