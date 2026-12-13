/** Pure state and validation for the evaluation form. Mirrors the server's rules. */
import type { Confidence, Criterion, DisplayPreference, EvaluationSubmit, Side } from "@/api/types";

export const SIDES: Side[] = ["left", "right"];
export const MIN_EXPLANATION = 40;

export interface CellState {
  score: number | null;
  na: boolean;
  justification: string;
}

export type RubricState = Record<string, Record<Side, CellState>>;

export interface FormState {
  rubric: RubricState;
  preference: DisplayPreference | null;
  explanation: string;
  confidence: Confidence | null;
}

export interface FormErrors {
  rubric: Record<string, Partial<Record<Side, string>>>;
  preference?: string;
  explanation?: string;
  confidence?: string;
}

const emptyCell = (): CellState => ({ score: null, na: false, justification: "" });

export function emptyForm(criteria: Pick<Criterion, "key">[]): FormState {
  const rubric: RubricState = {};
  for (const c of criteria) rubric[c.key] = { left: emptyCell(), right: emptyCell() };
  return { rubric, preference: null, explanation: "", confidence: null };
}

export function isCellDone(cell: CellState | undefined): boolean {
  return !!cell && (cell.na || cell.score !== null);
}

export function progress(state: FormState, criteria: Pick<Criterion, "key">[]) {
  let done = 0;
  for (const c of criteria) for (const side of SIDES) if (isCellDone(state.rubric[c.key]?.[side])) done += 1;
  return { done, total: criteria.length * SIDES.length };
}

export function countErrors(errors: FormErrors): number {
  const rubric = Object.values(errors.rubric).reduce((n, sides) => n + Object.keys(sides).length, 0);
  return rubric + [errors.preference, errors.explanation, errors.confidence].filter(Boolean).length;
}

export function validateForm(state: FormState, criteria: Criterion[]): FormErrors {
  const errors: FormErrors = { rubric: {} };
  for (const c of criteria) {
    for (const side of SIDES) {
      const cell = state.rubric[c.key]?.[side];
      let message: string | undefined;
      if (!isCellDone(cell)) message = c.allow_na ? "Score this response or mark it N/A." : "Score this response.";
      else if (cell!.na && !c.allow_na) message = `${c.name} cannot be marked N/A.`;
      if (message) (errors.rubric[c.key] ??= {})[side] = message;
    }
  }
  if (!state.preference) errors.preference = "Choose which response is better.";
  const explanation = state.explanation.trim();
  if (explanation.length < MIN_EXPLANATION)
    errors.explanation = `Explain your decision in at least ${MIN_EXPLANATION} characters (${explanation.length} so far). Name specific strengths, errors or missing information.`;
  if (!state.confidence) errors.confidence = "Rate your confidence.";
  return errors;
}

/** Low scores without a justification are allowed but worth a nudge (QC flags them later). */
export function needsJustification(cell: CellState | undefined): boolean {
  return !!cell && !cell.na && cell.score !== null && cell.score <= 2 && !cell.justification.trim();
}

export function sideScores(state: FormState, side: Side): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  for (const [key, sides] of Object.entries(state.rubric)) {
    const cell = sides[side];
    out[key] = cell.na ? null : cell.score;
  }
  return out;
}

export function isDirty(state: FormState): boolean {
  return (
    state.preference !== null ||
    state.confidence !== null ||
    state.explanation.trim() !== "" ||
    Object.values(state.rubric).some((sides) => SIDES.some((s) => isCellDone(sides[s]) || sides[s].justification.trim() !== ""))
  );
}

export function toPayload(assignmentId: string, state: FormState, criteria: Criterion[]): EvaluationSubmit {
  return {
    assignment_id: assignmentId,
    preference: state.preference!,
    explanation: state.explanation.trim(),
    confidence: state.confidence!,
    scores: criteria.flatMap((c) =>
      SIDES.map((side) => {
        const cell = state.rubric[c.key]![side];
        return {
          criterion_key: c.key,
          side,
          score: cell.na ? null : cell.score,
          not_applicable: cell.na,
          justification: cell.justification.trim() || null,
        };
      }),
    ),
  };
}
