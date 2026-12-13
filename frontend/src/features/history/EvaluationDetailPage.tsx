import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { Link, useParams } from "react-router";

import { evaluationsApi } from "@/api/endpoints";
import { useAuth } from "@/auth/AuthContext";
import { queryKeys } from "@/api/hooks";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { ErrorState, LoadingState } from "@/components/ui/States";
import {
  CONFIDENCE_LABELS,
  EVALUATION_STATUS_LABELS,
  EVALUATION_STATUS_TONE,
  PREFERENCE_LABELS,
  formatDateTime,
  formatDuration,
  formatScore,
  humanize,
  languageName,
} from "@/lib/format";
import { hasRole } from "@/lib/roles";

import { canonicalPreferenceLabel } from "./evaluationLabels";
import { QualityFlagsCard } from "./QualityFlagsCard";

export function EvaluationDetailPage() {
  const { evaluationId = "" } = useParams();
  const { user } = useAuth();
  const query = useQuery({ queryKey: queryKeys.evaluation(evaluationId), queryFn: () => evaluationsApi.get(evaluationId) });
  if (query.isLoading) return <LoadingState />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  const e = query.data!;
  const criteria = [...new Map(e.scores.map((s) => [s.criterion_key, s.criterion_name])).entries()];
  const score = (key: string, side: "left" | "right") => e.scores.find((s) => s.criterion_key === key && s.side === side);
  const sideTitle = (side: "left" | "right") => {
    const model = side === "left" ? e.model_left : e.model_right;
    return `Response ${side === "left" ? 1 : 2}${model ? ` · ${model}` : ""}`;
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Link to="/history" className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900 dark:text-slate-400">
        <ArrowLeft className="size-4" aria-hidden /> History
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="me-2 text-2xl font-semibold">Evaluation {e.id.slice(0, 8)}</h1>
        <Badge tone={EVALUATION_STATUS_TONE[e.status]}>{EVALUATION_STATUS_LABELS[e.status]}</Badge>
        <Badge>{humanize(e.category)}</Badge>
        <Badge>{languageName(e.language)}</Badge>
      </div>

      <Card className="grid gap-4 p-5 text-sm sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Task", e.task_external_id ?? e.task_id.slice(0, 8)],
          ["Evaluator", e.evaluator_name],
          ["Submitted", formatDateTime(e.submitted_at)],
          ["Time spent", formatDuration(e.duration_seconds)],
          ["Selected", PREFERENCE_LABELS[e.display_preference]],
          ["Canonical preference", canonicalPreferenceLabel(e) ?? "Hidden (blind project)"],
          ["Confidence", CONFIDENCE_LABELS[e.confidence]],
          // The explanation and the rubric table below use the evaluator's own frame.
          ["Overall scores", `Response 1: ${formatScore(e.overall_score_left)} · Response 2: ${formatScore(e.overall_score_right)}`],
        ].map(([label, value]) => (
          <div key={label}>
            <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</p>
            <p className="mt-0.5 font-medium">{value}</p>
          </div>
        ))}
      </Card>

      <QualityFlagsCard evaluation={e} canReview={hasRole(user?.role, "reviewer") && user?.id !== e.evaluator_id} />

      <Card>
        <CardHeader title="Explanation" />
        <p className="px-5 py-4 text-sm whitespace-pre-wrap">{e.explanation}</p>
      </Card>

      <Card>
        <CardHeader title="Rubric scores" description="Scores are 1–5 per criterion. Hover a score to read its justification." />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 text-left text-xs text-slate-500 uppercase dark:border-slate-800">
              <tr>
                <th className="px-5 py-2.5 font-medium">Criterion</th>
                <th className="px-5 py-2.5 font-medium">{sideTitle("left")}</th>
                <th className="px-5 py-2.5 font-medium">{sideTitle("right")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {criteria.map(([key, name]) => (
                <tr key={key}>
                  <td className="px-5 py-2.5 font-medium">{name}</td>
                  {(["left", "right"] as const).map((side) => {
                    const s = score(key, side);
                    return (
                      <td key={side} className="px-5 py-2.5 align-top">
                        <span className="font-semibold tabular-nums">{s?.not_applicable ? "N/A" : (s?.score ?? "—")}</span>
                        {s?.justification && <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{s.justification}</p>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
