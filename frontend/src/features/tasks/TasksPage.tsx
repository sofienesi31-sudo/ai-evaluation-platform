import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router";

import { tasksApi } from "@/api/endpoints";
import { queryKeys, useProjects } from "@/api/hooks";
import type { TaskStatus } from "@/api/types";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { SelectField, TextField } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { TASK_STATUS_TONE, formatDateTime, humanize, languageName, textDirection } from "@/lib/format";
import { useDebouncedValue } from "@/lib/useDebounced";

import { TaskDetailDrawer } from "./TaskDetailDrawer";
import { TaskFormDialog } from "./TaskFormDialog";

const PAGE_SIZE = 20;
const SORTS = [
  { value: "-created_at", label: "Newest first" },
  { value: "created_at", label: "Oldest first" },
  { value: "external_id", label: "Task ID" },
  { value: "category", label: "Category" },
  { value: "status", label: "Status" },
];

export function TasksPage() {
  const projects = useProjects();
  const [searchParams] = useSearchParams();
  const [filters, setFilters] = useState({ project_id: searchParams.get("project_id") ?? "", status: "", category: "", language: "", q: "", sort: "-created_at" });
  const [page, setPage] = useState(1);
  const [openTask, setOpenTask] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const search = useDebouncedValue(filters.q);
  const category = useDebouncedValue(filters.category);
  const params = { ...filters, q: search, category, page, page_size: PAGE_SIZE };
  const tasks = useQuery({ queryKey: queryKeys.tasks(params), queryFn: () => tasksApi.list(params), placeholderData: keepPreviousData });

  const update = (field: keyof typeof filters) => (e: { target: { value: string } }) => {
    setFilters((f) => ({ ...f, [field]: e.target.value }));
    setPage(1);
  };
  const hasFilters = Object.entries(filters).some(([k, v]) => k !== "sort" && v);

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Task management"
        description="Create tasks, assign evaluators and track progress."
        actions={
          <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setCreating(true)} disabled={!projects.data?.length}>
            New task
          </Button>
        }
      />
      <Card className="mb-4 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <TextField label="Search" placeholder="Prompt or task ID" value={filters.q} onChange={update("q")} wrapperClassName="lg:col-span-2" />
          <SelectField label="Project" value={filters.project_id} onChange={update("project_id")}>
            <option value="">All projects</option>
            {projects.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </SelectField>
          <SelectField label="Status" value={filters.status} onChange={update("status")}>
            <option value="">Any status</option>
            {(["pending", "assigned", "completed", "reviewed"] as TaskStatus[]).map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </SelectField>
          <TextField label="Category" placeholder="e.g. mathematics" value={filters.category} onChange={update("category")} />
          <SelectField label="Language" value={filters.language} onChange={update("language")}>
            <option value="">Any language</option>
            <option value="en">English</option>
            <option value="ar">Arabic</option>
            <option value="fr">French</option>
          </SelectField>
        </div>
        <div className="mt-3 flex items-end justify-between gap-3">
          <SelectField label="Sort by" value={filters.sort} onChange={update("sort")} wrapperClassName="w-48">
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </SelectField>
          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={() => setFilters({ project_id: "", status: "", category: "", language: "", q: "", sort: filters.sort })}>
              Clear filters
            </Button>
          )}
        </div>
      </Card>

      <Card>
        {tasks.isLoading && <LoadingState />}
        {tasks.isError && <ErrorState error={tasks.error} onRetry={() => tasks.refetch()} />}
        {tasks.isSuccess && tasks.data.items.length === 0 && (
          <EmptyState
            title={hasFilters ? "No tasks match these filters" : "No tasks yet"}
            description={hasFilters ? "Try clearing a filter." : "Create a task to get started."}
          />
        )}
        {tasks.data && tasks.data.items.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-slate-200 text-left text-xs text-slate-500 uppercase dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Task</th>
                  <th className="px-4 py-2.5 font-medium">Prompt</th>
                  <th className="px-4 py-2.5 font-medium">Category</th>
                  <th className="px-4 py-2.5 font-medium">Language</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {tasks.data.items.map((task) => (
                  <tr key={task.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-4 py-2.5 font-medium whitespace-nowrap">
                      <button type="button" onClick={() => setOpenTask(task.id)} className="text-indigo-600 hover:underline dark:text-indigo-400">
                        {task.external_id ?? task.id.slice(0, 8)}
                      </button>
                    </td>
                    <td className="max-w-md px-4 py-2.5">
                      <p dir={textDirection(task.language)} className="truncate">
                        {task.prompt}
                      </p>
                    </td>
                    <td className="px-4 py-2.5"><Badge>{humanize(task.category)}</Badge></td>
                    <td className="px-4 py-2.5">{languageName(task.language)}</td>
                    <td className="px-4 py-2.5"><Badge tone={TASK_STATUS_TONE[task.status]}>{humanize(task.status)}</Badge></td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-slate-500">{formatDateTime(task.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {tasks.data && (
          <div className="border-t border-slate-200 px-4 dark:border-slate-800">
            <Pagination page={tasks.data.page} pages={tasks.data.pages} total={tasks.data.total} pageSize={PAGE_SIZE} onPageChange={setPage} />
          </div>
        )}
      </Card>

      {creating && projects.data && (
        <TaskFormDialog open projects={projects.data} defaultProjectId={filters.project_id || projects.data[0]?.id || ""} onClose={() => setCreating(false)} />
      )}
      <TaskDetailDrawer key={openTask ?? "closed"} taskId={openTask} onClose={() => setOpenTask(null)} />
    </div>
  );
}
