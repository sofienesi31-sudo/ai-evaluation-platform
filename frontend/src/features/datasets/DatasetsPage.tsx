import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Database, Download, FileUp, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";

import { datasetsApi } from "@/api/endpoints";
import { queryKeys, useProjects } from "@/api/hooks";
import type { Dataset } from "@/api/types";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { SelectField } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { formatDateTime } from "@/lib/format";

import { ImportDatasetDialog } from "./ImportDatasetDialog";

function Progress({ done, total }: { done: number; total: number }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="w-60 shrink-0">
      <div className="flex justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
        <span>
          <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{done}</span> / {total} tasks evaluated
        </span>
        <span className="tabular-nums">{pct}%</span>
      </div>
      <div
        className="mt-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        aria-label="Tasks with at least one evaluation"
      >
        <div className="h-full rounded-full bg-indigo-600" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function DatasetsPage() {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const projectId = params.get("project_id") ?? "";
  const projects = useProjects();
  const datasets = useQuery({
    queryKey: queryKeys.datasets(projectId || undefined),
    queryFn: () => datasetsApi.list(projectId || undefined),
  });

  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Dataset | null>(null);

  const remove = useMutation({
    mutationFn: (dataset: Dataset) => datasetsApi.remove(dataset.id),
    onSuccess: (_, dataset) => {
      setDeleting(null);
      setNotice(`Deleted "${dataset.name}" and its ${dataset.task_count} tasks.`);
      void queryClient.invalidateQueries({ queryKey: ["datasets"] });
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
  const exporter = useMutation({
    mutationFn: ({ dataset, format }: { dataset: Dataset; format: "json" | "jsonl" }) =>
      datasetsApi.download(dataset, format),
  });

  const projectName = (id: string) => projects.data?.find((p) => p.id === id)?.name ?? "Unknown project";

  return (
    <div>
      <PageHeader
        title="Datasets"
        description="Import evaluation tasks from JSON or JSONL files and track how far each batch has been evaluated."
        actions={
          <Button
            icon={<FileUp className="size-4" aria-hidden />}
            onClick={() => {
              setNotice(null);
              setImporting(true);
            }}
            disabled={!projects.data?.length}
            title={projects.data?.length ? undefined : "Create a project in Settings first"}
          >
            Import dataset
          </Button>
        }
      />

      <div className="mb-4 max-w-xs">
        <SelectField
          label="Project"
          value={projectId}
          onChange={(e) => setParams(e.target.value ? { project_id: e.target.value } : {})}
        >
          <option value="">All projects</option>
          {projects.data?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </SelectField>
      </div>

      {notice && (
        <div className="mb-4" role="status">
          <InlineAlert tone="info">{notice}</InlineAlert>
        </div>
      )}
      {exporter.isError && (
        <div className="mb-4">
          <InlineAlert>Export failed: {errorMessage(exporter.error)}</InlineAlert>
        </div>
      )}

      {datasets.isPending ? (
        <LoadingState label="Loading datasets…" />
      ) : datasets.isError ? (
        <ErrorState error={datasets.error} onRetry={() => void datasets.refetch()} />
      ) : datasets.data.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Database className="size-8" aria-hidden />}
            title="No datasets yet"
            description={
              <>
                Import a .json or .jsonl file of tasks. The repository's <code>sample_data</code> folder has 50
                synthetic tasks you can use.
              </>
            }
          />
        </Card>
      ) : (
        <ul className="space-y-3">
          {datasets.data.map((d) => (
            <li key={d.id}>
              <Card className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold">{d.name}</h2>
                      {d.is_synthetic && <Badge tone="warning">Synthetic</Badge>}
                      <Badge>{d.source_format.toUpperCase()}</Badge>
                    </div>
                    <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
                      {projectName(d.project_id)}
                      {d.source_filename && <> · {d.source_filename}</>} · imported {formatDateTime(d.created_at)}
                      {d.imported_by_name && <> by {d.imported_by_name}</>}
                    </p>
                    {d.description && <p className="mt-2 max-w-2xl text-sm">{d.description}</p>}
                  </div>
                  <Progress done={d.evaluated_task_count} total={d.task_count} />
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <span className="me-auto text-sm text-slate-600 dark:text-slate-400">
                    <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{d.evaluation_count}</span>{" "}
                    {d.evaluation_count === 1 ? "evaluation" : "evaluations"}
                  </span>
                  <Link
                    to={`/tasks?project_id=${d.project_id}`}
                    className="rounded-lg px-2.5 py-1.5 text-sm font-medium text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950"
                  >
                    View tasks
                  </Link>
                  {(["jsonl", "json"] as const).map((format) => (
                    <Button
                      key={format}
                      size="sm"
                      variant="secondary"
                      icon={<Download className="size-4" aria-hidden />}
                      loading={exporter.isPending && exporter.variables?.dataset.id === d.id && exporter.variables.format === format}
                      onClick={() => exporter.mutate({ dataset: d, format })}
                      aria-label={`Export ${d.name} as ${format.toUpperCase()}`}
                    >
                      {format.toUpperCase()}
                    </Button>
                  ))}
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Trash2 className="size-4" aria-hidden />}
                    disabled={d.evaluation_count > 0}
                    title={d.evaluation_count > 0 ? "Datasets with evaluations cannot be deleted" : undefined}
                    onClick={() => {
                      remove.reset();
                      setDeleting(d);
                    }}
                    aria-label={`Delete ${d.name}`}
                  >
                    Delete
                  </Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {importing && projects.data && (
        <ImportDatasetDialog
          projects={projects.data}
          defaultProjectId={projectId || projects.data[0]?.id || ""}
          onClose={() => setImporting(false)}
          onImported={(summary) => {
            setImporting(false);
            setNotice(`Imported "${summary.dataset?.name}": ${summary.record_count} tasks are ready to assign.`);
          }}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        title="Delete dataset?"
        tone="danger"
        confirmLabel="Delete dataset"
        loading={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting)}
        onCancel={() => setDeleting(null)}
      >
        <p>
          This permanently deletes <strong>{deleting?.name}</strong> and its {deleting?.task_count} tasks, including
          their assignments. It cannot be undone.
        </p>
        {remove.isError && (
          <div className="mt-3">
            <InlineAlert>{errorMessage(remove.error)}</InlineAlert>
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
