import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft } from "lucide-react";
import { Link, useParams } from "react-router";

import { disagreementsApi } from "@/api/endpoints";
import { queryKeys } from "@/api/hooks";
import type { DisagreementDetail, EvaluationDetail, Slot } from "@/api/types";
import { useAuth } from "@/auth/AuthContext";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { ErrorState, LoadingState } from "@/components/ui/States";
import { ResponseContent } from "@/features/workspace/ResponseContent";
import {
  CANONICAL_PREFERENCE_LABELS,
  CONFIDENCE_LABELS,
  DISAGREEMENT_REASON_LABELS,
  DISAGREEMENT_REASON_TONE,
  EVALUATION_STATUS_LABELS,
  EVALUATION_STATUS_TONE,
  TASK_STATUS_TONE,
  formatScore,
  humanize,
  languageName,
  textDirection,
} from "@/lib/format";

import { AdjudicationForm } from "./AdjudicationForm";

type Cell = { score: number | null; na: boolean; note: string | null };

/** Rows of (criterion, response) with each evaluator's score, in rubric order. */
export function scoreGrid(evaluations: EvaluationDetail[]) {
  const rows = new Map<string, { key: string; name: string; slot: Slot; cells: (Cell | undefined)[] }>();
  evaluations.forEach((e, column) => {
    for (const s of e.scores) {
      if (!s.slot) continue;
      const id = `${s.criterion_key}:${s.slot}`;
      if (!rows.has(id)) rows.set(id, { key: s.criterion_key, name: s.criterion_name, slot: s.slot, cells: [] });
      rows.get(id)!.cells[column] = { score: s.score, na: s.not_applicable, note: s.justification };
    }
  });
  return [...rows.values()].map((row) => {
    const scores = row.cells.flatMap((c) => (c && c.score !== null ? [c.score] : []));
    const spread = scores.length >= 2 ? Math.max(...scores) - Math.min(...scores) : 0;
    return { ...row, spread };
  });
}

function TaskSummaryCard({ detail }: { detail: DisagreementDetail }) {
  const dir = textDirection(detail.language);
  return (
    <Card>
      <CardHeader title="Task" description={`${detail.project_name} · ${humanize(detail.category)} · ${languageName(detail.language)}`} />
      <div className="space-y-3 px-5 py-4 text-sm">
        <p dir={dir} className="whitespace-pre-wrap">
          {detail.prompt}
        </p>
        {detail.instructions && (
          <p className="text-slate-600 dark:text-slate-400">
            <span className="font-medium text-slate-800 dark:text-slate-200">Instructions: </span>
            {detail.instructions}
          </p>
        )}
        {detail.reference_answer && (
          <details className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
            <summary className="cursor-pointer font-medium">Reference answer</summary>
            <p dir={dir} className="mt-2 whitespace-pre-wrap">
              {detail.reference_answer}
            </p>
          </details>
        )}
      </div>
    </Card>
  );
}

export function DisagreementDetailPage() {
  const { taskId = "" } = useParams();
  const { user } = useAuth();
  const query = useQuery({ queryKey: queryKeys.disagreement(taskId), queryFn: () => disagreementsApi.get(taskId) });
  if (query.isLoading) return <LoadingState />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  const d = query.data!;
  const evaluations = d.evaluations;
  const grid = scoreGrid(evaluations);
  const dir = textDirection(d.language);
  const evaluatedIt = evaluations.some((e) => e.evaluator_id === user?.id);
  const blockedReason = evaluatedIt
    ? "You evaluated this task, so another reviewer needs to adjudicate it."
    : evaluations.length === 0
      ? "This task has no evaluations yet."
      : null;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Link to="/disagreements" className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900 dark:text-slate-400">
        <ArrowLeft className="size-4" aria-hidden /> Disagreements
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="me-2 text-2xl font-semibold">Task {d.task_external_id ?? d.task_id.slice(0, 8)}</h1>
        <Badge tone={TASK_STATUS_TONE[d.status]}>{humanize(d.status)}</Badge>
        {d.reasons.map((reason) => (
          <Badge key={reason} tone={DISAGREEMENT_REASON_TONE[reason]}>
            {DISAGREEMENT_REASON_LABELS[reason]}
          </Badge>
        ))}
      </div>

      <TaskSummaryCard detail={d} />

      <div className="grid gap-5 lg:grid-cols-2">
        {d.responses.map((r) => (
          <Card key={r.slot} className="flex min-w-0 flex-col">
            <CardHeader title={`Response ${r.slot}`} description={r.model_name} />
            <div className="max-h-96 overflow-auto px-5 py-4 text-sm">
              <ResponseContent text={r.content} dir={dir} />
            </div>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader title="Evaluations" description="Shown with the real response labels (A/B), whatever order each evaluator saw." />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Overall decision by evaluator</caption>
            <thead className="border-b border-slate-200 text-left text-xs text-slate-500 uppercase dark:border-slate-800">
              <tr>
                <th className="px-5 py-2.5 font-medium">Evaluator</th>
                <th className="px-5 py-2.5 font-medium">Preference</th>
                <th className="px-5 py-2.5 font-medium">Confidence</th>
                <th className="px-5 py-2.5 text-end font-medium whitespace-nowrap">Score A</th>
                <th className="px-5 py-2.5 text-end font-medium whitespace-nowrap">Score B</th>
                <th className="px-5 py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {evaluations.map((e) => (
                <tr key={e.id} className="align-top">
                  <td className="px-5 py-2.5 font-medium whitespace-nowrap">
                    <Link to={`/history/${e.id}`} className="text-indigo-600 hover:underline dark:text-indigo-400">
                      {e.evaluator_name}
                    </Link>
                  </td>
                  <td className="px-5 py-2.5">
                    {e.preference ? CANONICAL_PREFERENCE_LABELS[e.preference] : "—"}
                    <p className="mt-1 max-w-xl text-xs whitespace-pre-wrap text-slate-600 dark:text-slate-400">{e.explanation}</p>
                  </td>
                  <td className="px-5 py-2.5 whitespace-nowrap">{CONFIDENCE_LABELS[e.confidence]}</td>
                  <td className="px-5 py-2.5 text-end tabular-nums">{formatScore(e.overall_score_a)}</td>
                  <td className="px-5 py-2.5 text-end tabular-nums">{formatScore(e.overall_score_b)}</td>
                  <td className="px-5 py-2.5">
                    <Badge tone={EVALUATION_STATUS_TONE[e.status]}>{EVALUATION_STATUS_LABELS[e.status]}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Rubric scores by evaluator"
          description={`Rows where scores span ${d.spread_threshold} or more points are marked. Underlined scores have a note: hover to read it. N/A ratings are not compared.`}
        />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Rubric scores by evaluator</caption>
            <thead className="border-b border-slate-200 text-left text-xs text-slate-500 uppercase dark:border-slate-800">
              <tr>
                <th className="px-5 py-2.5 font-medium">Criterion</th>
                <th className="px-3 py-2.5 font-medium">Response</th>
                {evaluations.map((e) => (
                  <th key={e.id} className="px-3 py-2.5 text-center font-medium whitespace-nowrap">
                    {e.evaluator_name}
                  </th>
                ))}
                <th className="px-5 py-2.5 text-end font-medium">Spread</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {grid.map((row) => {
                const wide = row.spread >= d.spread_threshold;
                return (
                  <tr key={`${row.key}:${row.slot}`} className={wide ? "bg-amber-50/70 dark:bg-amber-950/30" : undefined}>
                    <td className="px-5 py-2 font-medium">{row.name}</td>
                    <td className="px-3 py-2">{row.slot}</td>
                    {evaluations.map((e, i) => {
                      const cell = row.cells[i];
                      return (
                        <td key={e.id} className="px-3 py-2 text-center tabular-nums" title={cell?.note ?? undefined}>
                          <span className={cell?.note ? "cursor-help underline decoration-dotted underline-offset-4" : undefined}>
                            {cell ? (cell.na ? "N/A" : cell.score) : "—"}
                          </span>
                          {cell?.note && <span className="sr-only">. Note: {cell.note}</span>}
                        </td>
                      );
                    })}
                    <td className="px-5 py-2 text-end tabular-nums">
                      {wide && <AlertTriangle className="me-1 inline size-3.5 text-amber-600 dark:text-amber-400" aria-label="Wide spread" />}
                      {row.spread}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <AdjudicationForm key={d.adjudication?.updated_at ?? "new"} detail={d} blockedReason={blockedReason} />
    </div>
  );
}
