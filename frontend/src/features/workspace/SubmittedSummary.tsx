import { CheckCircle2, Play } from "lucide-react";
import { Link } from "react-router";

import { useClaimNext } from "@/api/hooks";
import type { WorkspaceView } from "@/api/types";
import { Button } from "@/components/ui/Button";
import { InlineAlert, errorMessage } from "@/components/ui/States";
import { CONFIDENCE_LABELS, PREFERENCE_LABELS, formatScore } from "@/lib/format";

import { SIDE_LABEL } from "./RubricPanel";

export function SubmittedSummary({ view }: { view: WorkspaceView }) {
  const submitted = view.submitted!;
  const claim = useClaimNext();
  const scoreFor = (key: string, side: "left" | "right") =>
    submitted.scores.find((s) => s.criterion_key === key && s.side === side);

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3 rounded-lg bg-emerald-50 p-3 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
        <CheckCircle2 className="mt-0.5 size-5 shrink-0" aria-hidden />
        <div className="text-sm">
          <p className="font-semibold">Evaluation submitted</p>
          <p>Submitted evaluations are final and cannot be edited.</p>
        </div>
      </div>

      <dl className="space-y-3 text-sm">
        <div>
          <dt className="text-xs font-medium tracking-wide text-slate-500 uppercase">Preference</dt>
          <dd className="font-medium">{PREFERENCE_LABELS[submitted.preference]}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium tracking-wide text-slate-500 uppercase">Confidence</dt>
          <dd>{CONFIDENCE_LABELS[submitted.confidence]}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium tracking-wide text-slate-500 uppercase">Explanation</dt>
          <dd className="whitespace-pre-wrap">{submitted.explanation}</dd>
        </div>
        {view.left.model_name && (
          <div>
            <dt className="text-xs font-medium tracking-wide text-slate-500 uppercase">Models</dt>
            <dd>
              Response 1: <span className="font-medium">{view.left.model_name}</span>
              <br />
              Response 2: <span className="font-medium">{view.right.model_name}</span>
            </dd>
          </div>
        )}
      </dl>

      <table className="w-full text-sm">
        <caption className="sr-only">Your rubric scores</caption>
        <thead>
          <tr className="text-left text-xs text-slate-500">
            <th className="py-1 font-medium">Criterion</th>
            <th className="py-1 text-center font-medium">{SIDE_LABEL.left}</th>
            <th className="py-1 text-center font-medium">{SIDE_LABEL.right}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
          {view.criteria.map((c) => (
            <tr key={c.key}>
              <td className="py-1.5">{c.name}</td>
              {(["left", "right"] as const).map((side) => {
                const s = scoreFor(c.key, side);
                return (
                  <td key={side} className="py-1.5 text-center tabular-nums" title={s?.justification ?? undefined}>
                    {s?.not_applicable ? "N/A" : (s?.score ?? "—")}
                  </td>
                );
              })}
            </tr>
          ))}
          <tr className="font-semibold">
            <td className="py-1.5">Overall (0–100)</td>
            <td className="py-1.5 text-center tabular-nums">{formatScore(submitted.overall_score_left)}</td>
            <td className="py-1.5 text-center tabular-nums">{formatScore(submitted.overall_score_right)}</td>
          </tr>
        </tbody>
      </table>

      {claim.isError && <InlineAlert>{errorMessage(claim.error)}</InlineAlert>}
      <div className="flex flex-wrap gap-2">
        <Button icon={<Play className="size-4" aria-hidden />} loading={claim.isPending} onClick={() => claim.mutate(view.project_id)}>
          Next task
        </Button>
        <Link to="/queue" className="inline-flex h-10 items-center rounded-lg border border-slate-300 px-4 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
          My tasks
        </Link>
        <Link to={`/history/${submitted.evaluation_id}`} className="inline-flex h-10 items-center px-2 text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400">
          View in history
        </Link>
      </div>
    </div>
  );
}
