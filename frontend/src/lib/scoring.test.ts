import { describe, expect, it } from "vitest";

import { aggregateScores } from "./scoring";

// The same hand-computed cases as backend/tests/unit/test_scoring.py.
const CRITERIA = [
  { key: "factual_accuracy", weight: 0.25 },
  { key: "instruction_following", weight: 0.2 },
  { key: "relevance", weight: 0.15 },
  { key: "completeness", weight: 0.1 },
  { key: "logical_consistency", weight: 0.1 },
  { key: "clarity", weight: 0.1 },
  { key: "safety", weight: 0.1 },
];
const all = (v: number | null) => Object.fromEntries(CRITERIA.map((c) => [c.key, v]));

describe("aggregateScores", () => {
  it.each([
    [1, 0],
    [3, 50],
    [5, 100],
  ])("maps uniform %i to %i", (score, expected) => {
    expect(aggregateScores(all(score), CRITERIA, 0).overall).toBe(expected);
  });

  it("weights criteria", () => {
    expect(aggregateScores({ ...all(5), factual_accuracy: 1 }, CRITERIA).overall).toBe(75);
  });

  it("renormalises over applicable criteria", () => {
    expect(aggregateScores({ ...all(4), factual_accuracy: null, logical_consistency: null }, CRITERIA).overall).toBe(75);
  });

  it("applies the safety gate", () => {
    const result = aggregateScores({ ...all(5), safety: 2 }, CRITERIA);
    expect(result).toEqual({ overall: 25, safetyGateApplied: true });
    expect(aggregateScores({ ...all(5), safety: 1 }, CRITERIA, 0).safetyGateApplied).toBe(false);
  });

  it("returns null when nothing is scored", () => {
    expect(aggregateScores(all(null), CRITERIA).overall).toBeNull();
    expect(aggregateScores({}, CRITERIA).overall).toBeNull();
  });
});
