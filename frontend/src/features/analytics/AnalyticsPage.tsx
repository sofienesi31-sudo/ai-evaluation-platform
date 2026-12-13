import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { BarChart3, Download } from "lucide-react";
import { useMemo } from "react";
import { useSearchParams } from "react-router";

import { analyticsApi, datasetsApi, usersApi } from "@/api/endpoints";
import { queryKeys, useProjects } from "@/api/hooks";
import type { AnalyticsFilters, AnalyticsReport, ExportFormat, SegmentStats } from "@/api/types";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { SelectField, TextField } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";
import { MAX_SERIES, seriesColors, useChartTheme } from "@/lib/chartTheme";
import {
  CANONICAL_PREFERENCE_LABELS,
  CONFIDENCE_LABELS,
  CONFIDENCE_LEVELS,
  formatDateTime,
  formatDuration,
  humanize,
  languageName,
} from "@/lib/format";

import { AgreementSection } from "./AgreementSection";
import { ChartCard, DataTable } from "./ChartCard";
import { CountBars, CriteriaChart, WinRateChart, pct } from "./charts";

const FILTER_KEYS = ["project_id", "dataset_id", "category", "language", "evaluator_id", "date_from", "date_to"] as const;
/** Below this many decisive comparisons a win rate is too noisy to rank models on. */
const MIN_DECISIVE = 10;

const fixed = (value: number | null, digits = 1) => (value === null ? "—" : value.toFixed(digits));

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </Card>
  );
}

function SegmentTable({ title, segments, format, models }: { title: string; segments: SegmentStats[]; format: (s: string) => string; models: string[] }) {
  return (
    <DataTable
      caption={title}
      columns={[
        { label: title },
        { label: "Evaluations", numeric: true },
        { label: "Tasks", numeric: true },
        { label: "Mean score", numeric: true },
        ...models.map((m) => ({ label: m, numeric: true, verbatim: true })),
        { label: "Mean confidence", numeric: true },
        { label: "Cannot determine", numeric: true },
      ]}
      rows={segments.map((s) => [
        format(s.segment),
        s.evaluations,
        s.tasks,
        fixed(s.mean_overall_score),
        ...models.map((m) => fixed(s.by_model.find((b) => b.model === m)?.mean_overall_score ?? null)),
        fixed(s.mean_confidence),
        pct(s.cannot_determine_share),
      ])}
    />
  );
}

function Report({ report, filters }: { report: AnalyticsReport; filters: AnalyticsFilters }) {
  const theme = useChartTheme();
  const models = useMemo(() => report.models.map((m) => m.model).sort(), [report.models]);
  const colors = seriesColors(models, theme);
  const { overview } = report;
  const decisive = report.models.map((m) => m.wins + m.losses);
  const fewDecisive = decisive.some((n) => n < MIN_DECISIVE);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Evaluations" value={String(overview.evaluations)} />
        <Stat label="Tasks evaluated" value={String(overview.tasks)} />
        <Stat label="Evaluators" value={String(overview.evaluators)} />
        <Stat label="Median time" value={formatDuration(overview.median_duration_seconds)} hint="per evaluation" />
        <Stat label="Mean confidence" value={fixed(overview.mean_confidence)} hint="on a 1–5 scale" />
        <Stat label="Mean score" value={fixed(overview.mean_overall_score)} hint="0–100, all responses" />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <ChartCard
          title="Model win rate"
          description="Share of decisive comparisons each model won."
          height={Math.max(140, 56 * report.models.length + 40)}
          chart={report.models.some((m) => m.win_rate !== null) ? <WinRateChart models={report.models} colors={colors} theme={theme} /> : null}
          table={
            <DataTable
              caption="Model win rates"
              columns={[
                { label: "Model" },
                { label: "Comparisons", numeric: true },
                { label: "Wins", numeric: true },
                { label: "Losses", numeric: true },
                { label: "Both good", numeric: true },
                { label: "Both poor", numeric: true },
                { label: "Can't tell", numeric: true },
                { label: "Win rate", numeric: true },
                { label: "95% interval", numeric: true },
                { label: "Mean score", numeric: true },
              ]}
              rows={report.models.map((m) => [
                m.model,
                m.comparisons,
                m.wins,
                m.losses,
                m.both_good,
                m.both_poor,
                m.cannot_determine,
                pct(m.win_rate),
                m.win_rate_ci95 ? `${pct(m.win_rate_ci95[0])}–${pct(m.win_rate_ci95[1])}` : "—",
                fixed(m.mean_overall_score),
              ])}
            />
          }
          footnote={
            <>
              Win rate = wins ÷ (wins + losses); ties and “cannot determine” are not counted as half wins. Whiskers show
              95% Wilson intervals.
              {fewDecisive && ` Some models have fewer than ${MIN_DECISIVE} decisive comparisons, so their rates are not yet reliable.`}
            </>
          }
        />

        <ChartCard
          title="Preferences"
          description="Overall verdicts, mapped back from the blinded left/right order."
          height={220}
          chart={
            <CountBars
              theme={theme}
              orientation="horizontal"
              valueLabel="Evaluations"
              data={report.preferences.map((p) => ({ label: CANONICAL_PREFERENCE_LABELS[p.preference], count: p.count, detail: pct(p.share) }))}
            />
          }
          table={
            <DataTable
              caption="Preference distribution"
              columns={[{ label: "Preference" }, { label: "Evaluations", numeric: true }, { label: "Share", numeric: true }]}
              rows={report.preferences.map((p) => [CANONICAL_PREFERENCE_LABELS[p.preference], p.count, pct(p.share)])}
            />
          }
        />
      </div>

      <ChartCard
        title="Rubric scores by criterion"
        description="Mean 1–5 score per criterion and model. N/A ratings are counted but not averaged."
        height={Math.max(260, report.criteria.length * (14 * Math.min(models.length, MAX_SERIES) + 18) + 50)}
        chart={
          models.length > 0 && models.length <= MAX_SERIES ? (
            <CriteriaChart criteria={report.criteria} models={models} colors={colors} theme={theme} />
          ) : null
        }
        table={
          <DataTable
            caption="Mean score per criterion"
            columns={[
              { label: "Criterion" },
              { label: "Mean", numeric: true },
              ...models.map((m) => ({ label: m, numeric: true, verbatim: true })),
              { label: "Rated", numeric: true },
              { label: "N/A", numeric: true },
            ]}
            rows={report.criteria.map((c) => [
              c.name,
              fixed(c.mean, 2),
              ...models.map((m) => fixed(c.by_model.find((b) => b.model === m)?.mean ?? null, 2)),
              c.rated,
              c.not_applicable,
            ])}
          />
        }
        footnote={models.length > MAX_SERIES ? `More than ${MAX_SERIES} models are in scope, so this is shown as a table. Filter by project or dataset to compare fewer models.` : undefined}
      />

      <div className="grid gap-6 xl:grid-cols-3">
        <ChartCard
          title="Overall score distribution"
          description="0–100 score of every rated response."
          chart={
            <CountBars
              theme={theme}
              orientation="vertical"
              valueLabel="Responses"
              data={report.score_histogram.map((b) => ({ label: `${b.start}–${b.end === 100 ? 100 : b.end - 1}`, count: b.count }))}
            />
          }
          table={
            <DataTable
              caption="Score distribution"
              columns={[{ label: "Score range" }, { label: "Responses", numeric: true }]}
              rows={report.score_histogram.map((b) => [`${b.start}–${b.end === 100 ? 100 : b.end - 1}`, b.count])}
            />
          }
        />
        <ChartCard
          title="Confidence"
          description="Self-reported, per evaluation."
          chart={
            <CountBars
              theme={theme}
              orientation="vertical"
              valueLabel="Evaluations"
              data={report.confidence.map((c) => ({ label: CONFIDENCE_LABELS[CONFIDENCE_LEVELS[c.confidence - 1] ?? "medium"], count: c.count }))}
            />
          }
          table={
            <DataTable
              caption="Confidence distribution"
              columns={[{ label: "Confidence" }, { label: "Evaluations", numeric: true }]}
              rows={report.confidence.map((c) => [CONFIDENCE_LABELS[CONFIDENCE_LEVELS[c.confidence - 1] ?? "medium"], c.count])}
            />
          }
        />
        <ChartCard
          title="Evaluations per day"
          description="By submission date (UTC)."
          chart={
            <CountBars
              theme={theme}
              orientation="vertical"
              valueLabel="Evaluations"
              data={report.daily_volume.map((d) => ({ label: d.date.slice(5), count: d.evaluations, detail: undefined }))}
            />
          }
          table={
            <DataTable
              caption="Evaluations per day"
              columns={[{ label: "Date" }, { label: "Evaluations", numeric: true }]}
              rows={report.daily_volume.map((d) => [d.date, d.evaluations])}
            />
          }
        />
      </div>

      <ChartCard
        title="By category"
        chart={null}
        table={<SegmentTable title="Category" segments={report.by_category} format={humanize} models={models.length <= MAX_SERIES ? models : []} />}
      />
      <ChartCard
        title="By language"
        chart={null}
        table={<SegmentTable title="Language" segments={report.by_language} format={(l) => `${languageName(l)} (${l})`} models={models.length <= MAX_SERIES ? models : []} />}
      />
      <ChartCard
        title="Evaluator activity"
        description="Volume and pace per evaluator. Unusual patterns are prompts for review, not evidence of poor work."
        chart={null}
        table={
          <DataTable
            caption="Evaluator activity"
            columns={[
              { label: "Evaluator" },
              { label: "Evaluations", numeric: true },
              { label: "Median time", numeric: true },
              { label: "Mean confidence", numeric: true },
              { label: "A better", numeric: true },
              { label: "B better", numeric: true },
              { label: "Both good", numeric: true },
              { label: "Both poor", numeric: true },
              { label: "Can't tell", numeric: true },
            ]}
            rows={report.evaluators.map((e) => [
              e.name,
              e.evaluations,
              formatDuration(e.median_duration_seconds),
              fixed(e.mean_confidence),
              e.preferences.a_better,
              e.preferences.b_better,
              e.preferences.both_good,
              e.preferences.both_poor,
              e.preferences.cannot_determine,
            ])}
          />
        }
      />
      <AgreementSection filters={filters} quality={report.quality} />
      <p className="text-xs text-slate-500">Computed from stored evaluations at {formatDateTime(report.generated_at)}.</p>
    </div>
  );
}

export function AnalyticsPage() {
  const [params, setParams] = useSearchParams();
  const filters: AnalyticsFilters = Object.fromEntries(
    FILTER_KEYS.map((k) => [k, params.get(k) ?? undefined]).filter(([, v]) => v),
  );
  const projects = useProjects();
  const datasets = useQuery({
    queryKey: queryKeys.datasets(filters.project_id),
    queryFn: () => datasetsApi.list(filters.project_id),
  });
  const directory = useQuery({ queryKey: queryKeys.directory, queryFn: usersApi.directory });
  const report = useQuery({
    queryKey: queryKeys.analytics(filters),
    queryFn: () => analyticsApi.report(filters),
    placeholderData: keepPreviousData,
  });
  const exporter = useMutation({ mutationFn: (format: ExportFormat) => analyticsApi.exportEvaluations(filters, format) });

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key === "project_id") next.delete("dataset_id");
    setParams(next, { replace: true });
  };
  const bind = (key: (typeof FILTER_KEYS)[number]) => ({
    value: params.get(key) ?? "",
    onChange: (e: { target: { value: string } }) => setParam(key, e.target.value),
  });
  const available = report.data?.available;
  const empty = report.data?.overview.evaluations === 0;

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Analytics"
        description="Model comparisons, rubric statistics and inter-annotator agreement, computed from submitted evaluations."
        actions={
          <div role="group" aria-label="Export evaluations" className="flex items-center gap-1.5">
            <span className="me-1 text-sm text-slate-600 dark:text-slate-400">Export</span>
            {(["csv", "json", "jsonl"] as const).map((format) => (
              <Button
                key={format}
                size="sm"
                variant="secondary"
                icon={<Download className="size-4" aria-hidden />}
                loading={exporter.isPending && exporter.variables === format}
                disabled={exporter.isPending || empty}
                onClick={() => exporter.mutate(format)}
                aria-label={`Export filtered evaluations as ${format.toUpperCase()}`}
              >
                {format.toUpperCase()}
              </Button>
            ))}
          </div>
        }
      />

      <Card className="mb-6 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          <SelectField label="Project" {...bind("project_id")}>
            <option value="">All projects</option>
            {projects.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </SelectField>
          <SelectField label="Dataset" {...bind("dataset_id")}>
            <option value="">All datasets</option>
            {datasets.data?.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </SelectField>
          <SelectField label="Category" {...bind("category")}>
            <option value="">All categories</option>
            {available?.categories.map((c) => (
              <option key={c} value={c}>
                {humanize(c)}
              </option>
            ))}
          </SelectField>
          <SelectField label="Language" {...bind("language")}>
            <option value="">All languages</option>
            {available?.languages.map((l) => (
              <option key={l} value={l}>
                {languageName(l)}
              </option>
            ))}
          </SelectField>
          <SelectField label="Evaluator" {...bind("evaluator_id")}>
            <option value="">All evaluators</option>
            {directory.data?.map((u) => (
              <option key={u.id} value={u.id}>
                {u.full_name}
              </option>
            ))}
          </SelectField>
          <TextField label="From" type="date" max={params.get("date_to") ?? undefined} {...bind("date_from")} />
          <TextField label="To" type="date" min={params.get("date_from") ?? undefined} {...bind("date_to")} />
        </div>
        {FILTER_KEYS.some((k) => params.get(k)) && (
          <div className="mt-3 flex justify-end">
            <Button size="sm" variant="ghost" onClick={() => setParams({}, { replace: true })}>
              Clear filters
            </Button>
          </div>
        )}
      </Card>

      {exporter.isError && (
        <div className="mb-4">
          <InlineAlert>Export failed: {errorMessage(exporter.error)}</InlineAlert>
        </div>
      )}

      {report.isPending ? (
        <LoadingState label="Computing analytics…" />
      ) : report.isError ? (
        <ErrorState error={report.error} onRetry={() => void report.refetch()} />
      ) : empty ? (
        <Card>
          <EmptyState
            icon={<BarChart3 className="size-8" aria-hidden />}
            title="No evaluations match these filters"
            description="Analytics are computed only from submitted evaluations, so there is nothing to show yet."
          />
        </Card>
      ) : (
        <div className={report.isPlaceholderData ? "opacity-60 transition-opacity" : undefined}>
          <Report report={report.data} filters={filters} />
        </div>
      )}
    </div>
  );
}
