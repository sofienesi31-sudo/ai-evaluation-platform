import type { TaskCreate } from "@/api/types";

export interface TaskFormValues {
  project_id: string;
  external_id: string;
  prompt: string;
  category: string;
  language: string;
  instructions: string;
  reference_answer: string;
  reference_sources: string;
  model_a: string;
  content_a: string;
  model_b: string;
  content_b: string;
}

export const emptyTaskForm = (projectId = ""): TaskFormValues => ({
  project_id: projectId,
  external_id: "",
  prompt: "",
  category: "",
  language: "en",
  instructions: "",
  reference_answer: "",
  reference_sources: "",
  model_a: "",
  content_a: "",
  model_b: "",
  content_b: "",
});

// Same rules as backend/app/schemas/task.py.
const CATEGORY_RE = /^[a-z][a-z0-9_]{0,63}$/;
const LANGUAGE_RE = /^[a-z]{2,3}(-[A-Za-z]{4})?(-([A-Z]{2}|[0-9]{3}))?$/;

export function normaliseCategory(value: string): string {
  return value.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

export function validateTaskForm(v: TaskFormValues): Partial<Record<keyof TaskFormValues, string>> {
  const errors: Partial<Record<keyof TaskFormValues, string>> = {};
  if (!v.project_id) errors.project_id = "Choose a project.";
  if (!v.prompt.trim()) errors.prompt = "Enter the user prompt.";
  if (!CATEGORY_RE.test(normaliseCategory(v.category)))
    errors.category = "Use a short label such as python_coding.";
  if (!LANGUAGE_RE.test(v.language.trim())) errors.language = "Use a language tag such as en, ar or fr-CA.";
  for (const slot of ["a", "b"] as const) {
    if (!v[`model_${slot}`].trim()) errors[`model_${slot}`] = "Enter the model name.";
    if (!v[`content_${slot}`].trim()) errors[`content_${slot}`] = "Enter the response text.";
  }
  const sources = v.reference_sources.split("\n").filter((s) => s.trim());
  if (sources.length > 20) errors.reference_sources = "At most 20 sources.";
  return errors;
}

export function toTaskCreate(v: TaskFormValues): TaskCreate {
  return {
    project_id: v.project_id,
    external_id: v.external_id.trim() || null,
    prompt: v.prompt,
    category: normaliseCategory(v.category),
    language: v.language.trim(),
    instructions: v.instructions.trim(),
    reference_answer: v.reference_answer.trim() || null,
    reference_sources: v.reference_sources.split("\n").map((s) => s.trim()).filter(Boolean),
    responses: [
      { slot: "A", model_name: v.model_a.trim(), content: v.content_a },
      { slot: "B", model_name: v.model_b.trim(), content: v.content_b },
    ],
  };
}
