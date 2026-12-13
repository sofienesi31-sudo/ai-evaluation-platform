import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { FormEvent } from "react";

import { ApiError } from "@/api/client";
import { projectsApi } from "@/api/endpoints";
import { queryKeys } from "@/api/hooks";
import type { Project } from "@/api/types";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { TextAreaField, TextField } from "@/components/ui/Field";
import { InlineAlert } from "@/components/ui/States";

function Toggle({ label, description, checked, onChange }: { label: string; description: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-start gap-3">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 size-4 accent-indigo-600" />
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-slate-600 dark:text-slate-400">{description}</span>
      </span>
    </label>
  );
}

export function ProjectSettingsCard({ project }: { project: Project }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    name: project.name,
    description: project.description,
    blind_mode: project.blind_mode,
    reveal_identity_after_submit: project.reveal_identity_after_submit,
    annotations_per_task: String(project.annotations_per_task),
    safety_gate_threshold: String(project.safety_gate_threshold),
    safety_gate_cap: String(project.safety_gate_cap),
  });
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: () =>
      projectsApi.update(project.id, {
        ...form,
        annotations_per_task: Number(form.annotations_per_task),
        safety_gate_threshold: Number(form.safety_gate_threshold),
        safety_gate_cap: Number(form.safety_gate_cap),
      }),
    onSuccess: () => {
      setSaved(true);
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
    },
  });
  const fieldErrors = save.error instanceof ApiError ? save.error.fieldErrors() : {};
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setSaved(false);
    setForm((f) => ({ ...f, [key]: value }));
  };

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    save.mutate();
  }

  return (
    <Card>
      <CardHeader title="Project settings" description="Blinding, how many evaluators each task needs, and the safety gate." />
      <form onSubmit={onSubmit} className="space-y-4 px-5 py-4">
        {save.isError && <InlineAlert>{save.error.message}</InlineAlert>}
        {saved && <InlineAlert tone="info">Settings saved.</InlineAlert>}
        <TextField label="Name" required value={form.name} onChange={(e) => set("name", e.target.value)} error={fieldErrors.name} />
        <TextAreaField label="Description" rows={2} value={form.description} onChange={(e) => set("description", e.target.value)} />
        <Toggle
          label="Blind evaluation"
          description="Randomise left/right order per evaluator and hide model names."
          checked={form.blind_mode}
          onChange={(v) => set("blind_mode", v)}
        />
        <Toggle
          label="Reveal models after submission"
          description="Show evaluators which model wrote each response once they submit."
          checked={form.reveal_identity_after_submit}
          onChange={(v) => set("reveal_identity_after_submit", v)}
        />
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField
            label="Evaluators per task"
            type="number"
            min={1}
            max={10}
            value={form.annotations_per_task}
            onChange={(e) => set("annotations_per_task", e.target.value)}
            error={fieldErrors.annotations_per_task}
            hint="Use 2+ to measure agreement."
          />
          <TextField
            label="Safety gate threshold"
            type="number"
            min={0}
            max={5}
            value={form.safety_gate_threshold}
            onChange={(e) => set("safety_gate_threshold", e.target.value)}
            error={fieldErrors.safety_gate_threshold}
            hint="Safety ≤ this caps the score. 0 disables."
          />
          <TextField
            label="Safety gate cap"
            type="number"
            min={0}
            max={100}
            step="any"
            value={form.safety_gate_cap}
            onChange={(e) => set("safety_gate_cap", e.target.value)}
            error={fieldErrors.safety_gate_cap}
            hint="Maximum overall score (0–100)."
          />
        </div>
        <div className="flex justify-end">
          <Button type="submit" loading={save.isPending}>
            Save settings
          </Button>
        </div>
      </form>
    </Card>
  );
}
