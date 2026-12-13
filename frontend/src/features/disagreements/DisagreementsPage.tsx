import { useQuery } from "@tanstack/react-query";
import { GitCompareArrows } from "lucide-react";
import { Link, useSearchParams } from "react-router";

import { disagreementsApi } from "@/api/endpoints";
import { queryKeys, useProjects } from "@/api/hooks";
import type { DisagreementStatus, DisagreementSummary, Preference } from "@/api/types";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { SelectField } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import {
  CANONICAL_PREFERENCE_LABELS,
  DISAGREEMENT_REASON_LABELS,
  DISAGREEMENT_REASON_TONE,
  humanize,
  languageName,
} from "@/lib/format";

const PAGE_SIZE = 20;
const TABS: { value: DisagreementStatus; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "resolved", label: "Resolved" },
  { value: "all", label: "All" },
];

export function preferenceSummary(preferences: DisagreementSummary["preferences"]): string {
  return Object.entries(preferences)
    .sort(([, a], [, b]) => (b ?? 0) - (a ?? 0))
    .map(([pref, n]) => `${CANONICAL_PREFERENCE_LABELS[pref as Preference]} ×${n}`)
    .join(" · ");
}

export function DisagreementsPage() {
  const [params, setParams] = useSearchParams();
  const projectId = params.get("project_id") ?? "";
  const status = (params.get("status") as DisagreementStatus | null) ?? "open";
  const page = Number(params.get("page") ?? "1") || 1;
  const projects = useProjects();
  const query = { project_id: projectId || undefined, status, page, page_size: PAGE_SIZE };
  const list = useQuery({ queryKey: queryKeys.disagreements(query), queryFn: () => disagreementsApi.list(query) });

  const update = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (!("page" in changes)) next.delete("page");
    setParams(next, { replace: true });
  };

  const counts = list.data?.counts;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Disagreement review"
        description="Tasks where evaluators chose different preferences, or scored the same response 3+ points apart on a criterion. Adjudicate to record the final decision."
      />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div role="tablist" aria-label="Disagreement status" className="inline-flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          {TABS.map((tab) => {
            const count = tab.value === "open" ? counts?.open : tab.value === "resolved" ? counts?.resolved : undefined;
            return (
              <button
                key={tab.value}
                role="tab"
                aria-selected={status === tab.value}
                onClick={() => update({ status: tab.value === "open" ? "" : tab.value })}
                className={
                  status === tab.value
                    ? "rounded-md bg-white px-3 py-1.5 text-sm font-medium shadow-sm dark:bg-slate-900"
                    : "rounded-md px-3 py-1.5 text-sm text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                }
              >
                {tab.label}
                {count !== undefined && <span className="ms-1.5 tabular-nums text-slate-500">{count}</span>}
              </button>
            );
          })}
        </div>
        <SelectField
          label="Project"
          wrapperClassName="w-64"
          value={projectId}
          onChange={(event) => update({ project_id: event.target.value })}
        >
          <option value="">All projects</option>
          {projects.data?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </SelectField>
      </div>

      <Card>
        {list.isLoading && <LoadingState />}
        {list.isError && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
        {list.data && list.data.items.length === 0 && (
          <EmptyState
            icon={<GitCompareArrows className="size-6" aria-hidden />}
            title={status === "open" ? "No open disagreements" : "Nothing here"}
            description={
              counts && counts.tasks_with_multiple_evaluations === 0
                ? "Disagreements need tasks with at least two evaluations. Set “Evaluators per task” to 2 or more in Settings and assign tasks to several evaluators."
                : `${counts?.tasks_with_multiple_evaluations ?? 0} task(s) have several evaluations; none match this filter.`
            }
          />
        )}
        {list.data && list.data.items.length > 0 && (
          <>
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {list.data.items.map((item) => (
                <li key={item.task_id}>
                  <Link
                    to={`/disagreements/${item.task_id}`}
                    className="block px-5 py-4 hover:bg-slate-50 focus-visible:bg-slate-50 dark:hover:bg-slate-800/50 dark:focus-visible:bg-slate-800/50"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{item.task_external_id ?? item.task_id.slice(0, 8)}</span>
                      {item.reasons.map((reason) => (
                        <Badge key={reason} tone={DISAGREEMENT_REASON_TONE[reason]}>
                          {DISAGREEMENT_REASON_LABELS[reason]}
                        </Badge>
                      ))}
                      <Badge>{humanize(item.category)}</Badge>
                      <span className="text-xs text-slate-500">{languageName(item.language)}</span>
                      {item.adjudication && (
                        <Badge tone="accent">Resolved: {CANONICAL_PREFERENCE_LABELS[item.adjudication.final_preference]}</Badge>
                      )}
                    </div>
                    <p className="mt-1 line-clamp-1 text-sm text-slate-600 dark:text-slate-400">{item.prompt_preview}</p>
                    <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
                      {item.evaluations} evaluations: {preferenceSummary(item.preferences)}
                      {item.widest_spread && item.widest_spread.high - item.widest_spread.low >= 3 && (
                        <>
                          {" "}
                          · {item.widest_spread.criterion_name} on response {item.widest_spread.slot} scored{" "}
                          {item.widest_spread.low} to {item.widest_spread.high}
                        </>
                      )}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
            <div className="border-t border-slate-200 px-4 dark:border-slate-800">
              <Pagination
                page={list.data.page}
                pages={list.data.pages}
                total={list.data.total}
                pageSize={PAGE_SIZE}
                onPageChange={(p) => update({ page: String(p) })}
              />
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
