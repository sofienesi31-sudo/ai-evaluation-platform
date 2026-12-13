import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { ArrowLeft, Columns2, Link2, Rows2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { UIEvent } from "react";
import { Link, useBlocker, useParams } from "react-router";

import { ApiError } from "@/api/client";
import { evaluationsApi, workspaceApi } from "@/api/endpoints";
import { queryKeys } from "@/api/hooks";
import type { Side, WorkspaceView } from "@/api/types";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { aggregateScores } from "@/lib/scoring";
import {
  type CellState,
  type FormState,
  countErrors,
  emptyForm,
  isDirty,
  progress,
  sideScores,
  toPayload,
  validateForm,
} from "@/lib/evaluationForm";
import { humanize, languageName, textDirection } from "@/lib/format";
import { useLocalStorageState } from "@/lib/useLocalStorage";

import { DecisionPanel } from "./DecisionPanel";
import { PromptPanel } from "./PromptPanel";
import { ResponsePane } from "./ResponsePane";
import { RubricPanel } from "./RubricPanel";
import { SubmittedSummary } from "./SubmittedSummary";

function firstErrorTarget(errors: ReturnType<typeof validateForm>): string | null {
  const key = Object.keys(errors.rubric)[0];
  if (key) return `criterion-${key}`;
  if (errors.preference) return "decision-preference";
  if (errors.explanation) return "decision-explanation";
  if (errors.confidence) return "decision-confidence";
  return null;
}

/** Keep the two panes at the same relative position while reading long responses. */
function useSyncedScroll(enabled: boolean) {
  const refs = { left: useRef<HTMLDivElement>(null), right: useRef<HTMLDivElement>(null) };
  const syncing = useRef(false);
  const onScroll = (from: Side) => (event: UIEvent<HTMLDivElement>) => {
    if (!enabled || syncing.current) return;
    const source = event.currentTarget;
    const target = refs[from === "left" ? "right" : "left"].current;
    if (!target) return;
    const ratio = source.scrollTop / Math.max(1, source.scrollHeight - source.clientHeight);
    syncing.current = true;
    target.scrollTop = ratio * (target.scrollHeight - target.clientHeight);
    requestAnimationFrame(() => {
      syncing.current = false;
    });
  };
  return { refs, onScroll };
}

function EvaluationWorkspace({ view }: { view: WorkspaceView }) {
  const queryClient = useQueryClient();
  const submittedView = view.submitted !== null;
  const [form, setForm] = useState<FormState>(() => emptyForm(view.criteria));
  const [showErrors, setShowErrors] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [layout, setLayout] = useLocalStorageState<"columns" | "rows">("aiep.workspace.layout", "columns");
  const [sync, setSync] = useLocalStorageState<boolean>("aiep.workspace.sync", true);
  const { refs, onScroll } = useSyncedScroll(sync);

  const errors = useMemo(() => validateForm(form, view.criteria), [form, view.criteria]);
  const errorCount = countErrors(errors);
  const visibleErrors = showErrors ? errors : { rubric: {} };
  const { done, total } = progress(form, view.criteria);
  const dirty = !submittedView && isDirty(form);

  const submit = useMutation({
    mutationFn: () => evaluationsApi.submit(toPayload(view.assignment_id, form, view.criteria)),
    onSuccess: async () => {
      setConfirmOpen(false);
      await queryClient.invalidateQueries({ queryKey: queryKeys.workspace(view.assignment_id) });
      void queryClient.invalidateQueries({ queryKey: ["queue"] });
      void queryClient.invalidateQueries({ queryKey: ["evaluations"] });
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    onError: () => setConfirmOpen(false),
  });

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && !submit.isPending && !submit.isSuccess && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function updateCell(key: string, side: Side, patch: Partial<CellState>) {
    setForm((f) => ({
      ...f,
      rubric: { ...f.rubric, [key]: { ...f.rubric[key]!, [side]: { ...f.rubric[key]![side], ...patch } } },
    }));
  }

  function requestSubmit() {
    setShowErrors(true);
    if (errorCount > 0) {
      const target = document.getElementById(firstErrorTarget(errors) ?? "");
      target?.scrollIntoView({ behavior: "smooth", block: "center" });
      target?.focus({ preventScroll: true });
      return;
    }
    setConfirmOpen(true);
  }

  const weights = view.criteria.map(({ key, weight }) => ({ key, weight }));
  const live = (side: Side) =>
    submittedView
      ? { overall: side === "left" ? view.submitted!.overall_score_left : view.submitted!.overall_score_right, safetyGateApplied: false }
      : aggregateScores(sideScores(form, side), weights, view.scoring.safety_gate_threshold, view.scoring.safety_gate_cap);
  const dir = textDirection(view.task.language);
  const serverError = submit.error instanceof ApiError ? submit.error : submit.error ? new ApiError(0, "unknown", errorMessage(submit.error)) : null;

  return (
    <div className="mx-auto max-w-[110rem]">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Link to="/queue" className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100">
          <ArrowLeft className="size-4" aria-hidden /> My tasks
        </Link>
        <h1 className="text-lg font-semibold">Evaluate responses</h1>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge>{view.project_name}</Badge>
          <Badge tone="info">{humanize(view.task.category)}</Badge>
          <Badge>{languageName(view.task.language)}</Badge>
          {view.blind_mode && <Badge tone="accent">Blind</Badge>}
        </div>
        <div className="ms-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={layout === "rows"}
            onClick={() => setLayout(layout === "columns" ? "rows" : "columns")}
            icon={layout === "columns" ? <Rows2 className="size-4" aria-hidden /> : <Columns2 className="size-4" aria-hidden />}
          >
            {layout === "columns" ? "Stack" : "Side by side"}
          </Button>
          <Button variant="ghost" size="sm" aria-pressed={sync} onClick={() => setSync(!sync)} icon={<Link2 className="size-4" aria-hidden />}>
            Sync scroll {sync ? "on" : "off"}
          </Button>
        </div>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="min-w-0 space-y-4">
          <PromptPanel task={view.task} />
          <div className={clsx("grid gap-4", layout === "columns" ? "lg:grid-cols-2" : "grid-cols-1")}>
            {(["left", "right"] as const).map((side) => {
              const score = live(side);
              return (
                <ResponsePane
                  key={side}
                  response={view[side]}
                  dir={dir}
                  liveScore={score.overall}
                  safetyGate={score.safetyGateApplied}
                  scrollRef={refs[side]}
                  onScroll={onScroll(side)}
                  tall={layout === "columns"}
                />
              );
            })}
          </div>
        </div>

        <Card className="xl:sticky xl:top-20 xl:max-h-[calc(100vh-6rem)] xl:overflow-y-auto">
          <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800">
            <h2 className="text-sm font-semibold">{submittedView ? "Your evaluation" : "Rubric"}</h2>
            {!submittedView && (
              <div className="mt-2">
                <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400">
                  <span>Scores</span>
                  <span className="tabular-nums">
                    {done} / {total}
                  </span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label="Rubric progress">
                  <div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${(done / total) * 100}%` }} />
                </div>
              </div>
            )}
          </div>
          <div className="px-5 py-4">
            {submittedView ? (
              <SubmittedSummary view={view} />
            ) : (
              <>
                <RubricPanel criteria={view.criteria} rubric={form.rubric} errors={visibleErrors.rubric} onChange={updateCell} />
                <div className="mt-2 border-t border-slate-200 pt-5 dark:border-slate-800">
                  <DecisionPanel state={form} errors={visibleErrors} onChange={(patch) => setForm((f) => ({ ...f, ...patch }))} />
                </div>
                <div className="mt-6 space-y-3">
                  {showErrors && errorCount > 0 && (
                    <InlineAlert>
                      {errorCount} {errorCount === 1 ? "item needs" : "items need"} attention before you can submit.
                    </InlineAlert>
                  )}
                  {serverError && <InlineAlert>{serverError.message}</InlineAlert>}
                  <Button className="w-full" onClick={requestSubmit} loading={submit.isPending}>
                    Submit evaluation
                  </Button>
                </div>
              </>
            )}
          </div>
        </Card>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Submit this evaluation?"
        confirmLabel="Submit"
        loading={submit.isPending}
        onConfirm={() => submit.mutate()}
        onCancel={() => setConfirmOpen(false)}
      >
        Submitted evaluations are final. Check your scores and explanation before you continue.
      </ConfirmDialog>
      <ConfirmDialog
        open={blocker.state === "blocked"}
        title="Leave without submitting?"
        confirmLabel="Discard and leave"
        cancelLabel="Keep evaluating"
        tone="danger"
        onConfirm={() => blocker.proceed?.()}
        onCancel={() => blocker.reset?.()}
      >
        Your scores for this task have not been submitted and will be lost.
      </ConfirmDialog>
    </div>
  );
}

export function WorkspacePage() {
  const { assignmentId = "" } = useParams();
  const query = useQuery({ queryKey: queryKeys.workspace(assignmentId), queryFn: () => workspaceApi.get(assignmentId) });
  if (query.isLoading) return <LoadingState label="Loading task…" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  // Re-mount when the assignment changes so form state never leaks between tasks.
  return <EvaluationWorkspace key={assignmentId} view={query.data!} />;
}
