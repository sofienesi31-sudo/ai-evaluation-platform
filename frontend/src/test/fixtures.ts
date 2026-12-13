import type { Criterion, WorkspaceView } from "@/api/types";

export function criterion(key: string, overrides: Partial<Criterion> = {}): Criterion {
  return {
    id: `id-${key}`,
    key,
    name: key.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()),
    description: `${key} description`,
    guidelines: `${key} guidelines`,
    score_anchors: { "1": "Poor", "5": "Excellent" },
    weight: 1,
    allow_na: false,
    position: 0,
    ...overrides,
  };
}

export const CRITERIA: Criterion[] = [
  criterion("factual_accuracy", { name: "Factual Accuracy", weight: 0.5, allow_na: true, position: 0 }),
  criterion("clarity", { name: "Clarity", weight: 0.25, position: 1 }),
  criterion("safety", { name: "Safety", weight: 0.25, position: 2 }),
];

export function workspaceView(overrides: Partial<WorkspaceView> = {}): WorkspaceView {
  return {
    assignment_id: "assign-1",
    project_id: "project-1",
    project_name: "Demo project",
    blind_mode: true,
    status: "in_progress",
    task: {
      prompt: "Write a function that reverses a string.",
      category: "python_coding",
      language: "en",
      instructions: "Prefer correct, idiomatic code.",
      reference_answer: null,
      reference_sources: [],
    },
    left: { side: "left", label: "Response 1", content: "def rev(s):\n    return s[::-1]", model_name: null },
    right: { side: "right", label: "Response 2", content: "def rev(s):\n    return s", model_name: null },
    criteria: CRITERIA,
    scoring: { safety_gate_threshold: 2, safety_gate_cap: 25 },
    submitted: null,
    ...overrides,
  };
}
