import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { ChangeEvent, FormEvent } from "react";

import { ApiError } from "@/api/client";
import { tasksApi } from "@/api/endpoints";
import type { Project } from "@/api/types";
import { Button } from "@/components/ui/Button";
import { SelectField, TextAreaField, TextField } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { InlineAlert } from "@/components/ui/States";
import { type TaskFormValues, emptyTaskForm, toTaskCreate, validateTaskForm } from "@/lib/taskForm";

interface Props {
  open: boolean;
  projects: Project[];
  defaultProjectId: string;
  onClose: () => void;
}

export function TaskFormDialog({ open, projects, defaultProjectId, onClose }: Props) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState<TaskFormValues>(() => emptyTaskForm(defaultProjectId));
  const [errors, setErrors] = useState<Partial<Record<keyof TaskFormValues, string>>>({});
  const create = useMutation({
    mutationFn: () => tasksApi.create(toTaskCreate(values)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
      setValues(emptyTaskForm(values.project_id));
      setErrors({});
      onClose();
    },
    onError: (error) => {
      if (error instanceof ApiError) setErrors(error.fieldErrors() as typeof errors);
    },
  });

  const set = (field: keyof TaskFormValues) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setValues((v) => ({ ...v, [field]: e.target.value }));

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const found = validateTaskForm(values);
    setErrors(found);
    if (Object.keys(found).length === 0) create.mutate();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New evaluation task"
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="task-form" loading={create.isPending}>
            Create task
          </Button>
        </>
      }
    >
      <form id="task-form" onSubmit={onSubmit} noValidate className="space-y-4">
        {create.isError && <InlineAlert>{create.error.message}</InlineAlert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Project" value={values.project_id} onChange={set("project_id")} error={errors.project_id}>
            <option value="">Choose…</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </SelectField>
          <TextField label="Task ID (optional)" value={values.external_id} onChange={set("external_id")} error={errors.external_id} />
          <TextField label="Category" placeholder="python_coding" value={values.category} onChange={set("category")} error={errors.category} />
          <TextField label="Language" placeholder="en" value={values.language} onChange={set("language")} error={errors.language} />
        </div>
        <TextAreaField label="User prompt" rows={4} value={values.prompt} onChange={set("prompt")} error={errors.prompt} />
        <TextAreaField label="Evaluation instructions" rows={2} value={values.instructions} onChange={set("instructions")} />
        <div className="grid gap-4 sm:grid-cols-2">
          {(["a", "b"] as const).map((slot) => (
            <div key={slot} className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <p className="text-sm font-semibold">Response {slot.toUpperCase()}</p>
              <TextField label="Model name" value={values[`model_${slot}`]} onChange={set(`model_${slot}`)} error={errors[`model_${slot}`]} />
              <TextAreaField label="Response text" rows={6} value={values[`content_${slot}`]} onChange={set(`content_${slot}`)} error={errors[`content_${slot}`]} />
            </div>
          ))}
        </div>
        <TextAreaField label="Reference answer (optional)" rows={2} value={values.reference_answer} onChange={set("reference_answer")} />
        <TextAreaField
          label="Reference sources (optional)"
          hint="One per line."
          rows={2}
          value={values.reference_sources}
          onChange={set("reference_sources")}
          error={errors.reference_sources}
        />
      </form>
    </Modal>
  );
}
