import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2, UserPlus } from "lucide-react";
import { useState } from "react";

import { tasksApi, usersApi } from "@/api/endpoints";
import { queryKeys } from "@/api/hooks";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Modal } from "@/components/ui/Modal";
import { ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { ASSIGNMENT_STATUS_TONE, TASK_STATUS_TONE, formatDateTime, humanize, languageName, textDirection } from "@/lib/format";
import { ResponseContent } from "@/features/workspace/ResponseContent";

export function TaskDetailDrawer({ taskId, onClose }: { taskId: string | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const enabled = taskId !== null;
  const task = useQuery({ queryKey: queryKeys.task(taskId ?? ""), queryFn: () => tasksApi.get(taskId!), enabled });
  const assignments = useQuery({ queryKey: queryKeys.taskAssignments(taskId ?? ""), queryFn: () => tasksApi.assignments(taskId!), enabled });
  const directory = useQuery({ queryKey: queryKeys.directory, queryFn: usersApi.directory, enabled });
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["tasks"] });
    void queryClient.invalidateQueries({ queryKey: ["task", taskId] });
  };
  const assign = useMutation({
    mutationFn: () => tasksApi.assign(taskId!, selected),
    onSuccess: () => {
      setSelected([]);
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: () => tasksApi.remove(taskId!),
    onSuccess: () => {
      setConfirmDelete(false);
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
      onClose();
    },
    onError: () => setConfirmDelete(false),
  });

  const names = new Map(directory.data?.map((u) => [u.id, u.full_name]));
  const assigned = new Set(assignments.data?.map((a) => a.evaluator_id));
  const candidates = directory.data?.filter((u) => !assigned.has(u.id)) ?? [];
  const data = task.data;

  return (
    <Modal open={enabled} onClose={onClose} title={data?.external_id ?? "Task details"} variant="drawer">
      {task.isLoading && <LoadingState />}
      {task.isError && <ErrorState error={task.error} onRetry={() => task.refetch()} />}
      {data && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={TASK_STATUS_TONE[data.status]}>{humanize(data.status)}</Badge>
            <Badge>{humanize(data.category)}</Badge>
            <Badge>{languageName(data.language)}</Badge>
            <span className="text-xs text-slate-500">Created {formatDateTime(data.created_at)}</span>
          </div>

          <section>
            <h3 className="mb-1 text-sm font-semibold">Prompt</h3>
            <ResponseContent text={data.prompt} dir={textDirection(data.language)} />
            {data.instructions && <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">Instructions: {data.instructions}</p>}
          </section>

          <section className="grid gap-3 md:grid-cols-2">
            {data.responses.map((response) => (
              <div key={response.slot} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                <p className="mb-2 text-sm font-semibold">
                  Response {response.slot} <span className="font-normal text-slate-500">· {response.model_name}</span>
                </p>
                <div className="max-h-64 overflow-y-auto">
                  <ResponseContent text={response.content} dir={textDirection(data.language)} />
                </div>
              </div>
            ))}
          </section>

          <section>
            <h3 className="mb-2 text-sm font-semibold">Assignments</h3>
            {assignments.isLoading && <LoadingState />}
            {assignments.data?.length === 0 && <p className="text-sm text-slate-500">Not assigned to anyone yet.</p>}
            <ul className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
              {assignments.data?.map((a) => (
                <li key={a.id} className="flex items-center justify-between py-2">
                  <span>{names.get(a.evaluator_id) ?? a.evaluator_id.slice(0, 8)}</span>
                  <Badge tone={ASSIGNMENT_STATUS_TONE[a.status]}>{humanize(a.status)}</Badge>
                </li>
              ))}
            </ul>

            <fieldset className="mt-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <legend className="px-1 text-sm font-medium">Assign to</legend>
              {candidates.length === 0 ? (
                <p className="text-sm text-slate-500">Everyone active already has this task.</p>
              ) : (
                <div className="max-h-48 space-y-1 overflow-y-auto">
                  {candidates.map((user) => (
                    <label key={user.id} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="accent-indigo-600"
                        checked={selected.includes(user.id)}
                        onChange={(e) => setSelected((s) => (e.target.checked ? [...s, user.id] : s.filter((id) => id !== user.id)))}
                      />
                      {user.full_name} <span className="text-xs text-slate-500">({user.role})</span>
                    </label>
                  ))}
                </div>
              )}
              {assign.isError && <div className="mt-2"><InlineAlert>{errorMessage(assign.error)}</InlineAlert></div>}
              <Button
                size="sm"
                className="mt-3"
                disabled={selected.length === 0}
                loading={assign.isPending}
                icon={<UserPlus className="size-4" aria-hidden />}
                onClick={() => assign.mutate()}
              >
                Assign {selected.length > 0 ? `(${selected.length})` : ""}
              </Button>
            </fieldset>
          </section>

          <section className="border-t border-slate-200 pt-4 dark:border-slate-800">
            {remove.isError && <div className="mb-2"><InlineAlert>{errorMessage(remove.error)}</InlineAlert></div>}
            <Button variant="danger" size="sm" icon={<Trash2 className="size-4" aria-hidden />} onClick={() => setConfirmDelete(true)}>
              Delete task
            </Button>
            <p className="mt-1 text-xs text-slate-500">Tasks that already have evaluations cannot be deleted.</p>
          </section>
        </div>
      )}
      <ConfirmDialog
        open={confirmDelete}
        title="Delete this task?"
        confirmLabel="Delete task"
        tone="danger"
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirmDelete(false)}
      >
        The task, its two responses and any open assignments will be permanently deleted.
      </ConfirmDialog>
    </Modal>
  );
}
