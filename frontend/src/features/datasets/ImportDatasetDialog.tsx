import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FileUp } from "lucide-react";
import { useId, useState } from "react";

import { ApiError } from "@/api/client";
import { datasetsApi } from "@/api/endpoints";
import type { ImportProblem, ImportSummary, Project } from "@/api/types";
import { Button } from "@/components/ui/Button";
import { SelectField, TextAreaField, TextField } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { InlineAlert, errorMessage } from "@/components/ui/States";
import { humanize, languageName } from "@/lib/format";

const MAX_BYTES = 10 * 1024 * 1024;

export const EXAMPLE_RECORD = `{"task_id": "fact-001", "prompt": "What is the capital of Canada?",
 "response_a": "Toronto.", "response_b": "Ottawa.",
 "model_a": "model-x", "model_b": "model-y",
 "category": "factuality", "language": "en",
 "reference_answer": "Ottawa", "metadata": {"source": "my-team"}}`;

/** The import endpoint reports invalid records as [{location, message}] in error.details. */
export function importProblems(error: unknown): ImportProblem[] {
  if (!(error instanceof ApiError) || !Array.isArray(error.details)) return [];
  return error.details.filter(
    (d): d is ImportProblem =>
      typeof d === "object" && d !== null && "location" in d && "message" in d,
  );
}

export function validateImportForm(values: { projectId: string; name: string; file: File | null }) {
  const errors: Record<string, string> = {};
  if (!values.projectId) errors.projectId = "Choose a project.";
  if (!values.name.trim()) errors.name = "Give the dataset a name.";
  if (!values.file) errors.file = "Choose a .json or .jsonl file.";
  else if (!/\.(jsonl|ndjson|json)$/i.test(values.file.name))
    errors.file = "Only .json and .jsonl files can be imported.";
  else if (values.file.size > MAX_BYTES) errors.file = "The file is larger than 10 MB.";
  return errors;
}

function Counts({ title, counts, format }: { title: string; counts: Record<string, number>; format: (key: string) => string }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{title}</p>
      <ul className="mt-1 flex flex-wrap gap-1.5">
        {Object.entries(counts).map(([key, n]) => (
          <li key={key} className="rounded-md bg-slate-100 px-2 py-0.5 text-xs dark:bg-slate-800">
            {format(key)} <span className="font-semibold tabular-nums">{n}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface Props {
  projects: Project[];
  defaultProjectId: string;
  onClose: () => void;
  onImported: (summary: ImportSummary) => void;
}

export function ImportDatasetDialog({ projects, defaultProjectId, onClose, onImported }: Props) {
  const queryClient = useQueryClient();
  const fileId = useId();
  const [projectId, setProjectId] = useState(defaultProjectId);
  const [name, setName] = useState("");
  // The name follows the chosen file until the user types their own.
  const [nameEdited, setNameEdited] = useState(false);
  const [description, setDescription] = useState("");
  const [synthetic, setSynthetic] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<ImportSummary | null>(null);

  const mutation = useMutation({
    mutationFn: (dryRun: boolean) => {
      const form = new FormData();
      form.set("project_id", projectId);
      form.set("name", name.trim());
      form.set("description", description.trim());
      form.set("is_synthetic", String(synthetic));
      form.set("dry_run", String(dryRun));
      form.set("file", file as File);
      return datasetsApi.import(form);
    },
    onSuccess: (summary) => {
      if (summary.dry_run) {
        setPreview(summary);
        return;
      }
      void queryClient.invalidateQueries({ queryKey: ["datasets"] });
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
      onImported(summary);
    },
  });

  const run = (dryRun: boolean) => {
    const found = validateImportForm({ projectId, name, file });
    setErrors(found);
    if (Object.keys(found).length === 0) mutation.mutate(dryRun);
  };

  // Any change to the inputs invalidates an earlier validation result.
  const changed = () => {
    setPreview(null);
    mutation.reset();
  };

  const problems = importProblems(mutation.error);
  const validated = preview !== null && !mutation.isError;

  return (
    <Modal
      open
      size="lg"
      title="Import dataset"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="secondary"
            onClick={() => run(true)}
            loading={mutation.isPending && mutation.variables === true}
            disabled={mutation.isPending}
          >
            Validate
          </Button>
          <Button
            onClick={() => run(false)}
            loading={mutation.isPending && mutation.variables === false}
            disabled={mutation.isPending}
            icon={<FileUp className="size-4" aria-hidden />}
          >
            {validated ? `Import ${preview.record_count} tasks` : "Import"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <SelectField
          label="Project"
          value={projectId}
          error={errors.projectId}
          onChange={(e) => {
            setProjectId(e.target.value);
            changed();
          }}
        >
          <option value="">Choose a project…</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </SelectField>

        <div>
          <label htmlFor={fileId} className="mb-1 block text-sm font-medium">
            File
          </label>
          <input
            id={fileId}
            type="file"
            accept=".json,.jsonl,.ndjson,application/json"
            aria-invalid={errors.file ? true : undefined}
            aria-describedby={`${fileId}-hint`}
            onChange={(e) => {
              const chosen = e.target.files?.[0] ?? null;
              setFile(chosen);
              if (chosen && (!nameEdited || !name.trim())) setName(chosen.name.replace(/\.(jsonl|ndjson|json)$/i, ""));
              changed();
            }}
            className="block w-full text-sm file:me-3 file:rounded-lg file:border-0 file:bg-indigo-50 file:px-3 file:py-2 file:text-sm file:font-medium file:text-indigo-700 hover:file:bg-indigo-100 dark:file:bg-indigo-950 dark:file:text-indigo-300"
          />
          <p id={`${fileId}-hint`} className="mt-1 text-xs text-slate-500">
            JSON Lines (one task per line) or a JSON array, up to 10 MB. Files are parsed as data; nothing in them is run.
          </p>
          {errors.file && <p className="mt-1 text-sm text-red-600 dark:text-red-400">{errors.file}</p>}
        </div>

        <TextField
          label="Dataset name"
          value={name}
          error={errors.name}
          maxLength={200}
          onChange={(e) => {
            setName(e.target.value);
            setNameEdited(true);
            changed();
          }}
        />
        <TextAreaField
          label="Description (optional)"
          rows={2}
          value={description}
          maxLength={5000}
          onChange={(e) => setDescription(e.target.value)}
        />
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4 rounded border-slate-300"
            checked={synthetic}
            onChange={(e) => setSynthetic(e.target.checked)}
          />
          <span>
            <span className="font-medium">Synthetic data</span>
            <span className="block text-slate-500">Label the dataset as synthetic wherever it is listed.</span>
          </span>
        </label>

        <details className="rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-800">
          <summary className="cursor-pointer font-medium">Record format</summary>
          <p className="mt-2 text-slate-600 dark:text-slate-400">
            Required: <code>task_id</code>, <code>prompt</code>, <code>response_a</code>, <code>response_b</code>,{" "}
            <code>category</code>, <code>language</code>. Optional: <code>model_a</code>, <code>model_b</code>,{" "}
            <code>reference_answer</code>, <code>reference_sources</code>, <code>instructions</code>,{" "}
            <code>metadata</code> (shown to reviewers only). Unknown fields are rejected.
          </p>
          <pre className="mt-2 overflow-x-auto rounded-md bg-slate-100 p-2 text-xs dark:bg-slate-950">{EXAMPLE_RECORD}</pre>
        </details>

        {mutation.isError && (
          <div role="alert" className="space-y-2">
            <InlineAlert>{errorMessage(mutation.error)}</InlineAlert>
            {problems.length > 0 && (
              <ul className="max-h-48 overflow-y-auto rounded-lg border border-red-200 text-sm dark:border-red-900">
                {problems.map((p) => (
                  <li key={`${p.location}-${p.message}`} className="flex gap-3 border-b border-red-100 px-3 py-1.5 last:border-0 dark:border-red-950">
                    <span className="w-16 shrink-0 font-mono text-xs text-red-700 dark:text-red-400">{p.location}</span>
                    <span className="min-w-0 break-words">{p.message}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {validated && (
          <div role="status" className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/40">
            <p className="flex items-center gap-2 text-sm font-medium text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="size-4" aria-hidden />
              {preview.record_count} valid tasks. Nothing has been saved yet.
            </p>
            <Counts title="Categories" counts={preview.categories} format={humanize} />
            <Counts title="Languages" counts={preview.languages} format={languageName} />
          </div>
        )}
      </div>
    </Modal>
  );
}
