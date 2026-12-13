import { useQuery } from "@tanstack/react-query";
import { Play } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import { queueApi } from "@/api/endpoints";
import { queryKeys, useClaimNext, useProjects } from "@/api/hooks";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { SelectField } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { ASSIGNMENT_STATUS_TONE, formatDateTime, humanize, languageName, textDirection } from "@/lib/format";

const FILTERS = [
  { value: "open", label: "Open" },
  { value: "completed", label: "Completed" },
  { value: "all", label: "All" },
] as const;
type Filter = (typeof FILTERS)[number]["value"];

export function QueuePage() {
  const [filter, setFilter] = useState<Filter>("open");
  const queue = useQuery({ queryKey: queryKeys.queue(), queryFn: () => queueApi.mine() });
  const projects = useProjects();
  const [projectId, setProjectId] = useState("");
  const claim = useClaimNext();

  const items = (queue.data ?? []).filter((item) =>
    filter === "all" ? true : filter === "completed" ? item.status === "completed" : item.status !== "completed",
  );
  const selectedProject = projectId || projects.data?.[0]?.id || "";

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="My tasks"
        description="Tasks assigned to you. Each task is evaluated blind unless the project says otherwise."
        actions={
          projects.data && projects.data.length > 0 ? (
            <div className="flex items-end gap-2">
              <SelectField label="Project" value={selectedProject} onChange={(e) => setProjectId(e.target.value)} wrapperClassName="w-56">
                {projects.data.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </SelectField>
              <Button icon={<Play className="size-4" aria-hidden />} loading={claim.isPending} onClick={() => claim.mutate(selectedProject)}>
                Claim next task
              </Button>
            </div>
          ) : null
        }
      />
      {claim.isError && (
        <div className="mb-4">
          <InlineAlert>{errorMessage(claim.error)}</InlineAlert>
        </div>
      )}

      <div role="tablist" aria-label="Filter tasks" className="mb-4 inline-flex rounded-lg bg-slate-100 p-1 text-sm dark:bg-slate-800">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            role="tab"
            type="button"
            aria-selected={filter === f.value}
            onClick={() => setFilter(f.value)}
            className={filter === f.value ? "rounded-md bg-white px-3 py-1 font-medium shadow-sm dark:bg-slate-900" : "rounded-md px-3 py-1 text-slate-600 dark:text-slate-400"}
          >
            {f.label}
          </button>
        ))}
      </div>

      <Card>
        {queue.isLoading && <LoadingState />}
        {queue.isError && <ErrorState error={queue.error} onRetry={() => queue.refetch()} />}
        {queue.isSuccess && items.length === 0 && (
          <EmptyState
            title={filter === "completed" ? "No completed tasks yet" : "No open tasks"}
            description={filter === "open" ? "Claim the next task from a project, or wait for a reviewer to assign one." : undefined}
          />
        )}
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {items.map((item) => (
            <li key={item.assignment_id} className="flex flex-wrap items-center gap-4 px-5 py-4">
              <div className="min-w-0 flex-1">
                <p dir={textDirection(item.language)} className="line-clamp-2 text-sm">
                  {item.prompt_preview}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <Badge tone={ASSIGNMENT_STATUS_TONE[item.status]}>{humanize(item.status)}</Badge>
                  <Badge>{humanize(item.category)}</Badge>
                  <span>{languageName(item.language)}</span>
                  <span>·</span>
                  <span>{item.project_name}</span>
                  <span>·</span>
                  <span>Assigned {formatDateTime(item.assigned_at)}</span>
                </div>
              </div>
              <Link
                to={`/workspace/${item.assignment_id}`}
                className="inline-flex h-9 items-center rounded-lg border border-slate-300 px-3 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                {item.status === "completed" ? "View" : item.status === "in_progress" ? "Continue" : "Start"}
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
