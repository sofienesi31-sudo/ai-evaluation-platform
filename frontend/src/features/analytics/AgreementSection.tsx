import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "react-router";

import { analyticsApi } from "@/api/endpoints";
import { queryKeys } from "@/api/hooks";
import type { AgreementReport, AnalyticsFilters, AnalyticsReport, PairAgreement } from "@/api/types";
import { Card } from "@/components/ui/Card";
import { ErrorState, LoadingState } from "@/components/ui/States";
import { QC_RULE_LABELS } from "@/lib/format";

import { ChartCard, DataTable } from "./ChartCard";
import { pct } from "./charts";

const kappa = (value: number | null) => (value === null ? "—" : value.toFixed(2));

export function kappaReading(pair: PairAgreement, minShared: number): string {
  if (pair.status === "insufficient_data") return `Fewer than ${minShared} shared tasks`;
  if (pair.status === "undefined") return "Undefined (one label used throughout)";
  return pair.interpretation ?? "—";
}

function Tile({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      <p className="mt-0.5 text-xs text-slate-500">{hint}</p>
    </Card>
  );
}

function Body({ data, quality }: { data: AgreementReport; quality: AnalyticsReport["quality"] }) {
  const { fleiss } = data;
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile
          label="Raw agreement"
          value={pct(data.raw_agreement.value)}
          hint={`Same preference, averaged over ${data.raw_agreement.tasks} task(s) with 2+ evaluations`}
        />
        <Tile
          label="Fleiss’ κ"
          value={kappa(fleiss.value)}
          hint={
            fleiss.raters_per_task
              ? `${fleiss.interpretation ?? "undefined"} · ${fleiss.tasks_included} task(s) with ${fleiss.raters_per_task} raters${fleiss.tasks_excluded ? `, ${fleiss.tasks_excluded} excluded` : ""}`
              : "Needs tasks with 2+ evaluations"
          }
        />
        <Tile
          label="Flagged for review"
          value={String(quality.flagged)}
          hint={quality.flagged_share === null ? "No evaluations" : `${pct(quality.flagged_share)} of evaluations`}
        />
        <Tile
          label="Awaiting review"
          value={String(quality.awaiting_review)}
          hint={`${quality.reviewed} already reviewed`}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <ChartCard
          title="Evaluator pairs"
          description={`Cohen’s κ on overall preference, for pairs with at least ${data.min_shared_tasks} shared tasks.`}
          chart={null}
          table={
            data.pairs.length ? (
              <DataTable
                caption="Agreement between evaluator pairs"
                columns={[
                  { label: "Pair" },
                  { label: "Shared tasks", numeric: true },
                  { label: "Raw agreement", numeric: true },
                  { label: "Cohen’s κ", numeric: true },
                  { label: "Reading" },
                ]}
                rows={data.pairs.map((p) => [
                  `${p.evaluator_a.name} · ${p.evaluator_b.name}`,
                  p.shared_tasks,
                  pct(p.raw_agreement),
                  kappa(p.kappa),
                  kappaReading(p, data.min_shared_tasks),
                ])}
              />
            ) : (
              <p className="px-5 py-4 text-sm text-slate-600 dark:text-slate-400">No two evaluators have rated the same task yet.</p>
            )
          }
        />
        <ChartCard
          title="Criterion agreement"
          description="How far apart evaluators score the same response, per criterion (1–5 scale)."
          chart={null}
          table={
            data.criteria.some((c) => c.pairs > 0) ? (
              <DataTable
                caption="Score agreement per criterion"
                columns={[
                  { label: "Criterion" },
                  { label: "Score pairs", numeric: true },
                  { label: "Mean difference", numeric: true },
                  { label: "Within 1 point", numeric: true },
                ]}
                rows={data.criteria.map((c) => [
                  c.name,
                  c.pairs,
                  c.mean_abs_difference === null ? "—" : c.mean_abs_difference.toFixed(2),
                  pct(c.within_one_point),
                ])}
              />
            ) : (
              <p className="px-5 py-4 text-sm text-slate-600 dark:text-slate-400">No criterion has been scored by two evaluators yet.</p>
            )
          }
        />
        <ChartCard
          title="Agreement with adjudication"
          description={
            <>
              How often each evaluator’s preference matched the final decision on{" "}
              <Link to="/disagreements?status=resolved" className="text-indigo-600 hover:underline dark:text-indigo-400">
                adjudicated tasks
              </Link>
              . Adjudicated tasks are the disputed ones, so rates run lower than overall accuracy.
            </>
          }
          chart={null}
          table={
            data.adjudication.length ? (
              <DataTable
                caption="Evaluator agreement with adjudicated decisions"
                columns={[
                  { label: "Evaluator" },
                  { label: "Adjudicated tasks", numeric: true },
                  { label: "Matched", numeric: true },
                  { label: "Match rate", numeric: true },
                ]}
                rows={data.adjudication.map((a) => [a.name, a.tasks, a.matches, pct(a.match_rate)])}
              />
            ) : (
              <p className="px-5 py-4 text-sm text-slate-600 dark:text-slate-400">No adjudicated tasks in this selection.</p>
            )
          }
        />
        <ChartCard
          title="Quality-control flags"
          description="Automatic checks that route evaluations to a reviewer. A flag is a prompt for a second look, not a finding."
          chart={null}
          table={
            quality.by_rule.length ? (
              <DataTable
                caption="Evaluations flagged per rule"
                columns={[{ label: "Check" }, { label: "Evaluations", numeric: true }]}
                rows={quality.by_rule.map((r) => [QC_RULE_LABELS[r.rule] ?? r.rule, r.count])}
              />
            ) : (
              <p className="px-5 py-4 text-sm text-slate-600 dark:text-slate-400">No evaluations were flagged.</p>
            )
          }
        />
      </div>

      <details className="rounded-lg border border-slate-200 px-4 py-3 text-sm text-slate-600 dark:border-slate-800 dark:text-slate-400">
        <summary className="cursor-pointer font-medium text-slate-800 dark:text-slate-200">How to read these numbers</summary>
        <ul className="mt-2 list-disc space-y-1 ps-5">
          <li>κ corrects raw agreement for agreement expected by chance. Readings follow Landis &amp; Koch (1977): a convention, not a quality bar.</li>
          <li>When one preference dominates, κ can be low even with high raw agreement (the “kappa paradox”). Read both together.</li>
          <li>On small samples κ swings widely; pairs with fewer than {data.min_shared_tasks} shared tasks are not scored.</li>
          <li>The five preferences, including “Cannot determine”, are treated as unordered categories.</li>
          <li>Fleiss’ κ needs the same number of raters per task, so it uses the most common count and reports the rest as excluded.</li>
        </ul>
      </details>
    </div>
  );
}

export function AgreementSection({ filters, quality }: { filters: AnalyticsFilters; quality: AnalyticsReport["quality"] }) {
  const query = useQuery({
    queryKey: queryKeys.agreement(filters),
    queryFn: () => analyticsApi.agreement(filters),
    placeholderData: keepPreviousData,
  });
  return (
    <section aria-labelledby="agreement-heading" className="space-y-4">
      <h2 id="agreement-heading" className="text-lg font-semibold">
        Agreement and quality
      </h2>
      {query.isPending ? (
        <LoadingState label="Computing agreement…" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <Body data={query.data} quality={quality} />
      )}
    </section>
  );
}
