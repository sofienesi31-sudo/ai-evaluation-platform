/**
 * Live preview of the backend's weighted aggregation (backend/app/evaluation/scoring.py).
 * The server recomputes on submit; this only lets evaluators see the effect of scores.
 */
export interface WeightedCriterion {
  key: string;
  weight: number;
}

export interface Aggregate {
  overall: number | null;
  safetyGateApplied: boolean;
}

export function aggregateScores(
  scores: Record<string, number | null | undefined>,
  criteria: WeightedCriterion[],
  gateThreshold = 2,
  gateCap = 25,
): Aggregate {
  let weighted = 0;
  let total = 0;
  for (const { key, weight } of criteria) {
    const score = scores[key];
    if (score === null || score === undefined) continue;
    weighted += weight * score;
    total += weight;
  }
  if (total === 0) return { overall: null, safetyGateApplied: false };
  let overall = ((weighted / total - 1) / 4) * 100;
  const safety = scores.safety;
  const gate = gateThreshold > 0 && typeof safety === "number" && safety <= gateThreshold;
  if (gate) overall = Math.min(overall, gateCap);
  return { overall: Math.round(overall * 100) / 100, safetyGateApplied: gate };
}
