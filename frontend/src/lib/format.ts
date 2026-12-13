import type {
  AssignmentStatus,
  DisagreementReason,
  Confidence,
  DisplayPreference,
  EvaluationStatus,
  Preference,
  QCRule,
  TaskStatus,
} from "@/api/types";

export const PREFERENCE_LABELS: Record<DisplayPreference, string> = {
  left_better: "Response 1 is better",
  right_better: "Response 2 is better",
  both_good: "Both are equally good",
  both_poor: "Both are poor",
  cannot_determine: "Cannot determine",
};

export const CANONICAL_PREFERENCE_LABELS: Record<Preference, string> = {
  a_better: "A is better",
  b_better: "B is better",
  both_good: "Both good",
  both_poor: "Both poor",
  cannot_determine: "Cannot determine",
};

export const CONFIDENCE_LEVELS: Confidence[] = ["very_low", "low", "medium", "high", "very_high"];

export const CONFIDENCE_LABELS: Record<Confidence, string> = {
  very_low: "Very low",
  low: "Low",
  medium: "Medium",
  high: "High",
  very_high: "Very high",
};

export type Tone = "neutral" | "info" | "success" | "warning" | "danger" | "accent";

export const TASK_STATUS_TONE: Record<TaskStatus, Tone> = {
  pending: "neutral",
  assigned: "info",
  completed: "success",
  reviewed: "accent",
};

export const ASSIGNMENT_STATUS_TONE: Record<AssignmentStatus, Tone> = {
  assigned: "neutral",
  in_progress: "info",
  completed: "success",
};

export const EVALUATION_STATUS_TONE: Record<EvaluationStatus, Tone> = {
  submitted: "success",
  flagged: "warning",
  reviewed: "accent",
};

/** "Flagged" is shown as "Needs review": a flag asks for a second look, it is not a verdict. */
export const EVALUATION_STATUS_LABELS: Record<EvaluationStatus, string> = {
  submitted: "Submitted",
  flagged: "Needs review",
  reviewed: "Reviewed",
};

export const QC_RULE_LABELS: Record<QCRule, string> = {
  missing_justification: "Low scores without notes",
  too_fast: "Unusually fast",
  repetitive: "Repeated content",
  inconsistent: "Preference and scores disagree",
};

export const DISAGREEMENT_REASON_LABELS: Record<DisagreementReason, string> = {
  conflict: "Opposite preferences",
  split: "Mixed preferences",
  score_spread: "Score spread",
};

export const DISAGREEMENT_REASON_TONE: Record<DisagreementReason, Tone> = {
  conflict: "warning",
  split: "info",
  score_spread: "neutral",
};

export function humanize(value: string): string {
  const text = value.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const LANGUAGE_NAMES: Record<string, string> = { en: "English", ar: "Arabic", fr: "French" };

export function languageName(tag: string): string {
  return LANGUAGE_NAMES[tag.split("-")[0] ?? tag] ?? tag;
}

/** Right-to-left scripts need dir="rtl" so punctuation and layout render correctly. */
export function textDirection(tag: string): "rtl" | "ltr" {
  return ["ar", "he", "fa", "ur"].includes(tag.split("-")[0] ?? "") ? "rtl" : "ltr";
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(iso),
  );
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null) return "—";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${Math.round(seconds % 60)}s`;
}

export function formatScore(score: number | null): string {
  return score === null ? "—" : score.toFixed(0);
}
