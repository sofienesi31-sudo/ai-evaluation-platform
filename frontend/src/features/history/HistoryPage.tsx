import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";

import { evaluationsApi, usersApi } from "@/api/endpoints";
import { queryKeys, useProjects } from "@/api/hooks";
import type { DisplayPreference, EvaluationRead } from "@/api/types";
import { useAuth } from "@/auth/AuthContext";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { SelectField, TextField } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import {
  CANONICAL_PREFERENCE_LABELS,
  CONFIDENCE_LABELS,
  CONFIDENCE_LEVELS,
  EVALUATION_STATUS_LABELS,
  EVALUATION_STATUS_TONE,
  QC_RULE_LABELS,
  PREFERENCE_LABELS,
  formatDateTime,
  formatScore,
  humanize,
  languageName,
} from "@/lib/format";
import { hasRole } from "@/lib/roles";
import { useDebouncedValue } from "@/lib/useDebounced";

const PAGE_SIZE = 20;
const FILTER_KEYS = ["project_id", "display_preference", "confidence", "category", "language", "status", "evaluator_id", "q", "from", "to"] as const;
const SORTS = [
  { value: "-submitted_at", label: "Newest first" },
  { value: "submitted_at", label: "Oldest first" },
  { value: "-confidence", label: "Confidence: high → low" },
  { value: "confidence", label: "Confidence: low → high" },
  { value: "duration_seconds", label: "Fastest first" },
  { value: "category", label: "Category" },
];

function selectedLabel(e: EvaluationRead): string {
  if (e.preference && (e.preference === "a_better" || e.preference === "b_better")) {
    const model = e.display_preference === "left_better" ? e.model_left : e.model_right;
    return `${CANONICAL_PREFERENCE_LABELS[e.preference]}${model ? ` (${model})` : ""}`;
  }
  return PREFERENCE_LABELS[e.display_preference];
}

export function HistoryPage() {
  const { user } = useAuth();
  const isReviewer = hasRole(user?.role, "reviewer");
  const [params, setParams] = useSearchParams();
  const get = (key: string) => params.get(key) ?? "";
  const page = Number(params.get("page") ?? "1") || 1;
  const sort = get("sort") || "-submitted_at";
  const q = useDebouncedValue(get("q"));
  const category = useDebouncedValue(get("category"));

  const projects = useProjects();
  const directory = useQuery({ queryKey: queryKeys.directory, queryFn: usersApi.directory, enabled: isReviewer });
  const query = {
    project_id: get("project_id"),
    display_preference: get("display_preference"),
    confidence: get("confidence"),
    category,
    language: get("language"),
    status: get("status"),
    evaluator_id: isReviewer ? get("evaluator_id") : "",
    q,
    // Date inputs are calendar days; the API compares in UTC.
    submitted_from: get("from") ? `${get("from")}T00:00:00Z` : "",
    submitted_to: get("to") ? `${get("to")}T23:59:59Z` : "",
    sort,
    page,
    page_size: PAGE_SIZE,
  };
  const evaluations = useQuery({ queryKey: queryKeys.evaluations(query), queryFn: () => evaluationsApi.list(query), placeholderData: keepPreviousData });

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setParams(next, { replace: true });
  };
  const bind = (key: string) => ({ value: get(key), onChange: (e: { target: { value: string } }) => setParam(key, e.target.value) });
  const hasFilters = FILTER_KEYS.some((k) => params.get(k));

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Evaluation history" description={isReviewer ? "All submitted evaluations." : "Evaluations you have submitted."} />
      <Card className="mb-4 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <TextField label="Search" placeholder="Explanation, prompt or task ID" {...bind("q")} wrapperClassName="lg:col-span-2" />
          <SelectField label="Project" {...bind("project_id")}>
            <option value="">All projects</option>
            {projects.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </SelectField>
          <SelectField label="Selected response" {...bind("display_preference")}>
            <option value="">Any</option>
            {(Object.keys(PREFERENCE_LABELS) as DisplayPreference[]).map((p) => (
              <option key={p} value={p}>
                {PREFERENCE_LABELS[p]}
              </option>
            ))}
          </SelectField>
          <SelectField label="Confidence" {...bind("confidence")}>
            <option value="">Any</option>
            {CONFIDENCE_LEVELS.map((c) => (
              <option key={c} value={c}>
                {CONFIDENCE_LABELS[c]}
              </option>
            ))}
          </SelectField>
          <TextField label="Category" placeholder="e.g. mathematics" {...bind("category")} />
          <SelectField label="Language" {...bind("language")}>
            <option value="">Any</option>
            <option value="en">English</option>
            <option value="ar">Arabic</option>
            <option value="fr">French</option>
          </SelectField>
          <SelectField label="Status" {...bind("status")}>
            <option value="">Any</option>
            <option value="submitted">Submitted</option>
            <option value="flagged">Needs review</option>
            <option value="reviewed">Reviewed</option>
          </SelectField>
          <TextField label="From" type="date" {...bind("from")} />
          <TextField label="To" type="date" {...bind("to")} />
          {isReviewer && (
            <SelectField label="Evaluator" {...bind("evaluator_id")}>
              <option value="">Everyone</option>
              {directory.data?.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name}
                </option>
              ))}
            </SelectField>
          )}
          <SelectField label="Sort by" value={sort} onChange={(e) => setParam("sort", e.target.value)}>
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </SelectField>
        </div>
        {hasFilters && (
          <div className="mt-3 flex justify-end">
            <Button variant="ghost" size="sm" onClick={() => setParams(sort !== "-submitted_at" ? { sort } : {}, { replace: true })}>
              Clear filters
            </Button>
          </div>
        )}
      </Card>

      <Card>
        {evaluations.isLoading && <LoadingState />}
        {evaluations.isError && <ErrorState error={evaluations.error} onRetry={() => evaluations.refetch()} />}
        {evaluations.isSuccess && evaluations.data.items.length === 0 && (
          <EmptyState title={hasFilters ? "No evaluations match these filters" : "No evaluations yet"} />
        )}
        {evaluations.data && evaluations.data.items.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-slate-200 text-left text-xs text-slate-500 uppercase dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Evaluation</th>
                  <th className="px-4 py-2.5 font-medium">Date</th>
                  <th className="px-4 py-2.5 font-medium">Task</th>
                  <th className="px-4 py-2.5 font-medium">Category</th>
                  <th className="px-4 py-2.5 font-medium">Selected response</th>
                  <th className="px-4 py-2.5 text-center font-medium" title="Weighted overall score, Response 1 / Response 2">Scores</th>
                  <th className="px-4 py-2.5 font-medium">Confidence</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  {isReviewer && <th className="px-4 py-2.5 font-medium">Evaluator</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {evaluations.data.items.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-4 py-2.5 font-mono text-xs">
                      <Link to={`/history/${e.id}`} className="text-indigo-600 hover:underline dark:text-indigo-400">
                        {e.id.slice(0, 8)}
                      </Link>
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-slate-600 dark:text-slate-400">{formatDateTime(e.submitted_at)}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">{e.task_external_id ?? e.task_id.slice(0, 8)}</td>
                    <td className="px-4 py-2.5">
                      <Badge>{humanize(e.category)}</Badge> <span className="text-xs text-slate-500">{languageName(e.language)}</span>
                    </td>
                    <td className="px-4 py-2.5">{selectedLabel(e)}</td>
                    <td className="px-4 py-2.5 text-center tabular-nums whitespace-nowrap">
                      {formatScore(e.overall_score_left)} / {formatScore(e.overall_score_right)}
                    </td>
                    <td className="px-4 py-2.5">{CONFIDENCE_LABELS[e.confidence]}</td>
                    <td className="px-4 py-2.5">
                      <span title={e.qc_flags.map((f) => QC_RULE_LABELS[f.rule]).join(", ") || undefined}>
                        <Badge tone={EVALUATION_STATUS_TONE[e.status]}>{EVALUATION_STATUS_LABELS[e.status]}</Badge>
                      </span>
                    </td>
                    {isReviewer && <td className="px-4 py-2.5 whitespace-nowrap">{e.evaluator_name}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {evaluations.data && (
          <div className="border-t border-slate-200 px-4 dark:border-slate-800">
            <Pagination
              page={evaluations.data.page}
              pages={evaluations.data.pages}
              total={evaluations.data.total}
              pageSize={PAGE_SIZE}
              onPageChange={(p) => setParam("page", String(p))}
            />
          </div>
        )}
      </Card>
    </div>
  );
}
