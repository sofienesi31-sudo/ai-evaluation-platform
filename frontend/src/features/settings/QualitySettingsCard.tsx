import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { ApiError } from "@/api/client";
import { projectsApi } from "@/api/endpoints";
import { queryKeys } from "@/api/hooks";
import type { Project, QCConfig } from "@/api/types";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { TextField } from "@/components/ui/Field";
import { InlineAlert } from "@/components/ui/States";
import { QC_RULE_LABELS } from "@/lib/format";

type NumberKey = { [K in keyof QCConfig]: QCConfig[K] extends number ? K : never }[keyof QCConfig];
type ToggleKey = "missing_justification" | "too_fast" | "repetitive" | "inconsistent";

interface NumberSpec {
  key: NumberKey;
  label: string;
  min: number;
  max: number;
  step?: number;
  hint?: string;
  /** Shown as a percentage, stored as a 0–1 ratio. */
  percent?: boolean;
}

const RULES: { rule: ToggleKey; description: string; fields: NumberSpec[] }[] = [
  {
    rule: "missing_justification",
    description: "Low scores should say what was wrong.",
    fields: [
      { key: "low_score_threshold", label: "Low score", min: 1, max: 4, hint: "Scores at or below this need a note." },
      { key: "max_unjustified_low_scores", label: "Allowed without a note", min: 0, max: 20 },
    ],
  },
  {
    rule: "too_fast",
    description: "Under the time guideline. For an evaluator whose usual pace is above it, a quick task is excused unless it is under this share of their median.",
    fields: [
      { key: "too_fast_seconds", label: "Under (seconds)", min: 0, max: 3600 },
      { key: "too_fast_median_ratio", label: "And under % of own median", min: 0, max: 100, percent: true },
    ],
  },
  {
    rule: "repetitive",
    description: "The same explanation or identical rubric scores, again and again.",
    fields: [
      { key: "repetitive_min_matches", label: "Same explanation", min: 1, max: 100, hint: "…this many times" },
      { key: "repetitive_window", label: "In the last", min: 2, max: 100, hint: "evaluations" },
      { key: "straightline_run", label: "Identical scores in a row", min: 2, max: 50 },
    ],
  },
  {
    rule: "inconsistent",
    description: "The preferred response scores far below the other one.",
    fields: [{ key: "inconsistency_gap", label: "Gap (points of 100)", min: 0, max: 100 }],
  },
];

function toForm(config: QCConfig): Record<string, string | boolean> {
  return Object.fromEntries(
    Object.entries(config).map(([k, v]) => [k, typeof v === "boolean" ? v : String(k === "too_fast_median_ratio" ? Math.round(Number(v) * 100) : v)]),
  );
}

export function fromForm(form: Record<string, string | boolean>): QCConfig {
  return Object.fromEntries(
    Object.entries(form).map(([k, v]) => [k, typeof v === "boolean" ? v : k === "too_fast_median_ratio" ? Number(v) / 100 : Number(v)]),
  ) as unknown as QCConfig;
}

function Rule({ label, description, enabled, onToggle, children }: { label: string; description: string; enabled: boolean; onToggle: (v: boolean) => void; children: ReactNode }) {
  return (
    <fieldset className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
      <legend className="px-1">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={enabled} onChange={(e) => onToggle(e.target.checked)} className="size-4 accent-indigo-600" />
          {label}
        </label>
      </legend>
      <p className="text-xs text-slate-600 dark:text-slate-400">{description}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">{children}</div>
    </fieldset>
  );
}

/** Admin-only: thresholds for the automatic quality checks run on each new submission. */
export function QualitySettingsCard({ project }: { project: Project }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(() => toForm(project.qc_config));
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: () => projectsApi.update(project.id, { qc_config: fromForm(form) }),
    onSuccess: () => {
      setSaved(true);
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
    },
  });
  const fieldErrors = save.error instanceof ApiError ? save.error.fieldErrors() : {};
  const set = (key: string, value: string | boolean) => {
    setSaved(false);
    setForm((f) => ({ ...f, [key]: value }));
  };

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    save.mutate();
  }

  return (
    <Card className="xl:col-span-2">
      <CardHeader
        title="Quality checks"
        description="Flags route an evaluation to a reviewer; they never reject it. Changes apply to new submissions."
      />
      <form onSubmit={onSubmit} className="space-y-4 px-5 py-4">
        {save.isError && <InlineAlert>{save.error.message}</InlineAlert>}
        {saved && <InlineAlert tone="info">Quality checks saved.</InlineAlert>}
        <div className="grid gap-4 lg:grid-cols-2">
          {RULES.map(({ rule, description, fields }) => (
            <Rule key={rule} label={QC_RULE_LABELS[rule]} description={description} enabled={Boolean(form[rule])} onToggle={(v) => set(rule, v)}>
              {fields.map((f) => (
                <TextField
                  key={f.key}
                  label={f.label}
                  type="number"
                  min={f.min}
                  max={f.max}
                  step={f.step ?? (f.key === "too_fast_seconds" || f.key === "inconsistency_gap" ? "any" : 1)}
                  required
                  disabled={!form[rule]}
                  value={String(form[f.key] ?? "")}
                  onChange={(e) => set(f.key, e.target.value)}
                  hint={f.hint}
                  error={fieldErrors[f.key]}
                />
              ))}
            </Rule>
          ))}
        </div>
        <div className="flex justify-end">
          <Button type="submit" loading={save.isPending}>
            Save quality checks
          </Button>
        </div>
      </form>
    </Card>
  );
}
