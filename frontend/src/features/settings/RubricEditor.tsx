import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import { projectsApi } from "@/api/endpoints";
import { queryKeys } from "@/api/hooks";
import type { CriterionInput } from "@/api/types";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { TextAreaField, TextField, controlClass } from "@/components/ui/Field";
import { ErrorState, InlineAlert, LoadingState, errorMessage } from "@/components/ui/States";

type Row = CriterionInput & { weightText: string };
const KEY_RE = /^[a-z][a-z0-9_]{1,63}$/;

export function validateRubric(rows: Row[]): string | null {
  if (rows.length === 0) return "The rubric needs at least one criterion.";
  const keys = rows.map((r) => r.key);
  if (keys.some((k) => !KEY_RE.test(k))) return "Keys must be lower_snake_case (2–64 characters, starting with a letter).";
  if (new Set(keys).size !== keys.length) return "Each criterion key must be unique.";
  if (rows.some((r) => !r.name.trim())) return "Every criterion needs a name.";
  if (rows.some((r) => !(Number(r.weightText) > 0) || Number(r.weightText) > 100)) return "Weights must be greater than 0 and at most 100.";
  return null;
}

export function RubricEditor({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const criteria = useQuery({ queryKey: queryKeys.criteria(projectId), queryFn: () => projectsApi.criteria(projectId) });
  const [rows, setRows] = useState<Row[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [removeIndex, setRemoveIndex] = useState<number | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (criteria.data) {
      setRows(criteria.data.map(({ id: _id, position: _p, ...c }) => ({ ...c, weightText: String(c.weight) })));
    }
  }, [criteria.data]);

  const save = useMutation({
    mutationFn: () => projectsApi.replaceCriteria(projectId, rows.map(({ weightText, ...c }) => ({ ...c, weight: Number(weightText) }))),
    onSuccess: (data) => {
      setSaved(true);
      queryClient.setQueryData(queryKeys.criteria(projectId), data);
    },
  });

  const total = rows.reduce((sum, r) => sum + (Number(r.weightText) > 0 ? Number(r.weightText) : 0), 0) || 1;
  const update = (index: number, patch: Partial<Row>) => {
    setSaved(false);
    setRows((rs) => rs.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };

  function onSave() {
    const error = validateRubric(rows);
    setLocalError(error);
    if (!error) save.mutate();
  }

  if (criteria.isLoading) return <Card><LoadingState /></Card>;
  if (criteria.isError) return <Card><ErrorState error={criteria.error} onRetry={() => criteria.refetch()} /></Card>;

  return (
    <Card>
      <CardHeader
        title="Rubric"
        description="Weights are relative. Each response's score is the weighted mean of its applicable criteria, rescaled to 0–100."
      />
      <div className="space-y-3 px-5 py-4">
        {localError && <InlineAlert>{localError}</InlineAlert>}
        {save.isError && <InlineAlert>{errorMessage(save.error)}</InlineAlert>}
        {saved && <InlineAlert tone="info">Rubric saved.</InlineAlert>}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500 uppercase">
              <tr>
                <th className="w-8" />
                <th className="py-2 pe-3 font-medium">Criterion</th>
                <th className="py-2 pe-3 font-medium">Key</th>
                <th className="w-24 py-2 pe-3 font-medium">Weight</th>
                <th className="w-16 py-2 pe-3 font-medium">Share</th>
                <th className="py-2 pe-3 font-medium">N/A allowed</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {rows.map((row, i) => (
                <FragmentRow
                  key={`${row.key}-${i}`}
                  row={row}
                  share={(Number(row.weightText) > 0 ? Number(row.weightText) : 0) / total}
                  expanded={expanded === row.key}
                  onToggle={() => setExpanded((e) => (e === row.key ? null : row.key))}
                  onChange={(patch) => update(i, patch)}
                  onRemove={() => setRemoveIndex(i)}
                />
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap justify-between gap-2">
          <Button
            variant="secondary"
            size="sm"
            icon={<Plus className="size-4" aria-hidden />}
            onClick={() => {
              setSaved(false);
              setRows((rs) => [...rs, { key: `criterion_${rs.length + 1}`, name: "", description: "", guidelines: "", score_anchors: {}, weight: 0.1, weightText: "0.1", allow_na: false }]);
            }}
          >
            Add criterion
          </Button>
          <Button onClick={onSave} loading={save.isPending}>
            Save rubric
          </Button>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Criteria that already have scores cannot be removed; the server will refuse the change.
        </p>
      </div>
      <ConfirmDialog
        open={removeIndex !== null}
        title="Remove this criterion?"
        confirmLabel="Remove"
        tone="danger"
        onConfirm={() => {
          setSaved(false);
          setRows((rs) => rs.filter((_, i) => i !== removeIndex));
          setRemoveIndex(null);
        }}
        onCancel={() => setRemoveIndex(null)}
      >
        It will be removed from the rubric when you save.
      </ConfirmDialog>
    </Card>
  );
}

function FragmentRow({
  row,
  share,
  expanded,
  onToggle,
  onChange,
  onRemove,
}: {
  row: Row;
  share: number;
  expanded: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<Row>) => void;
  onRemove: () => void;
}) {
  return (
    <>
      <tr>
        <td className="py-2">
          <button type="button" onClick={onToggle} aria-expanded={expanded} aria-label={`Edit guidelines for ${row.name || row.key}`} className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
            {expanded ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
          </button>
        </td>
        <td className="py-2 pe-3">
          <input aria-label="Criterion name" className={controlClass} value={row.name} onChange={(e) => onChange({ name: e.target.value })} />
        </td>
        <td className="py-2 pe-3">
          <input aria-label="Criterion key" className={`${controlClass} font-mono text-xs`} value={row.key} onChange={(e) => onChange({ key: e.target.value })} />
        </td>
        <td className="py-2 pe-3">
          <input aria-label={`Weight for ${row.name || row.key}`} type="number" min={0} step="any" className={controlClass} value={row.weightText} onChange={(e) => onChange({ weightText: e.target.value })} />
        </td>
        <td className="py-2 pe-3 tabular-nums">{Math.round(share * 100)}%</td>
        <td className="py-2 pe-3">
          <input type="checkbox" aria-label={`Allow N/A for ${row.name || row.key}`} className="size-4 accent-indigo-600" checked={row.allow_na} onChange={(e) => onChange({ allow_na: e.target.checked })} />
        </td>
        <td className="py-2">
          <button type="button" onClick={onRemove} aria-label={`Remove ${row.name || row.key}`} className="rounded p-1 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950">
            <Trash2 className="size-4" aria-hidden />
          </button>
        </td>
      </tr>
      {expanded && (
        <tr>
          <td />
          <td colSpan={6} className="space-y-3 pb-4">
            <TextField label="Description" value={row.description} onChange={(e) => onChange({ description: e.target.value })} />
            <TextAreaField label="Guidelines" rows={3} value={row.guidelines} onChange={(e) => onChange({ guidelines: e.target.value })} />
          </td>
        </tr>
      )}
    </>
  );
}
