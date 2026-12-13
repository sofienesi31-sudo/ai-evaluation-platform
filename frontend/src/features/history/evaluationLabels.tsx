import type { EvaluationRead } from "@/api/types";
import { CANONICAL_PREFERENCE_LABELS, PREFERENCE_LABELS, formatScore } from "@/lib/format";

/*
 * An evaluation has two frames of reference. The evaluator saw "Response 1" and
 * "Response 2" in a random order; reviewers (and evaluators, once a project reveals
 * identities) also get the canonical A/B frame. Every label and score shown together
 * must come from the same frame, and say which one it is.
 */

/** Whether the canonical A/B frame is visible to this viewer. */
export function hasCanonicalFrame(e: EvaluationRead): boolean {
  return e.preference !== null;
}

/** The canonical verdict, naming the winning model when there is one: "A is better (model-x)". */
export function canonicalPreferenceLabel(e: EvaluationRead): string | null {
  if (e.preference === null) return null;
  if (e.preference === "a_better" || e.preference === "b_better") {
    const model = e.display_preference === "left_better" ? e.model_left : e.display_preference === "right_better" ? e.model_right : null;
    return `${CANONICAL_PREFERENCE_LABELS[e.preference]}${model ? ` (${model})` : ""}`;
  }
  return CANONICAL_PREFERENCE_LABELS[e.preference];
}

/** The verdict in the frame this viewer can see. */
export function selectedLabel(e: EvaluationRead): string {
  return canonicalPreferenceLabel(e) ?? PREFERENCE_LABELS[e.display_preference];
}

/** Both overall scores, labelled, in the same frame as `selectedLabel`. */
export function ScorePair({ evaluation: e }: { evaluation: EvaluationRead }) {
  const canonical = hasCanonicalFrame(e);
  const pairs: [string, string, number | null][] = canonical
    ? [["A", "Response A", e.overall_score_a], ["B", "Response B", e.overall_score_b]]
    : [["1", "Response 1", e.overall_score_left], ["2", "Response 2", e.overall_score_right]];
  return (
    <span className="inline-flex items-baseline gap-2 tabular-nums whitespace-nowrap">
      {pairs.map(([short, long, score]) => (
        <span key={short}>
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400" aria-hidden>
            {short}
          </span>{" "}
          <span className="sr-only">{long}: </span>
          {formatScore(score)}
        </span>
      ))}
    </span>
  );
}
