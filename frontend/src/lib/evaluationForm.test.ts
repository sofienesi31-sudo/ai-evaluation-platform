import { describe, expect, it } from "vitest";

import { CRITERIA } from "@/test/fixtures";

import {
  type FormState,
  countErrors,
  emptyForm,
  isDirty,
  needsJustification,
  progress,
  toPayload,
  validateForm,
} from "./evaluationForm";

function filled(): FormState {
  const form = emptyForm(CRITERIA);
  for (const c of CRITERIA) {
    form.rubric[c.key]!.left = { score: 5, na: false, justification: "" };
    form.rubric[c.key]!.right = { score: 2, na: false, justification: " wrong output " };
  }
  return { ...form, preference: "left_better", confidence: "high", explanation: "Response 1 is correct; Response 2 returns the input unchanged." };
}

describe("validateForm", () => {
  it("reports every missing piece on an empty form", () => {
    const errors = validateForm(emptyForm(CRITERIA), CRITERIA);
    expect(Object.keys(errors.rubric)).toEqual(["factual_accuracy", "clarity", "safety"]);
    expect(errors.preference).toBeDefined();
    expect(errors.explanation).toMatch(/at least 40 characters \(0 so far\)/);
    expect(errors.confidence).toBeDefined();
    expect(countErrors(errors)).toBe(9);
  });

  it("accepts a complete form", () => {
    expect(countErrors(validateForm(filled(), CRITERIA))).toBe(0);
  });

  it("allows N/A only on criteria that permit it", () => {
    const form = filled();
    form.rubric.factual_accuracy!.left = { score: null, na: true, justification: "" };
    form.rubric.safety!.right = { score: null, na: true, justification: "" };
    const errors = validateForm(form, CRITERIA);
    expect(errors.rubric.factual_accuracy).toBeUndefined();
    expect(errors.rubric.safety?.right).toMatch(/cannot be marked N\/A/);
  });

  it("counts the trimmed explanation length", () => {
    const form = { ...filled(), explanation: `   ${"x".repeat(39)}   ` };
    expect(validateForm(form, CRITERIA).explanation).toMatch(/39 so far/);
  });
});

describe("helpers", () => {
  it("tracks progress across both sides", () => {
    const form = emptyForm(CRITERIA);
    expect(progress(form, CRITERIA)).toEqual({ done: 0, total: 6 });
    form.rubric.clarity!.left.score = 4;
    form.rubric.factual_accuracy!.right.na = true;
    expect(progress(form, CRITERIA)).toEqual({ done: 2, total: 6 });
  });

  it("nudges for justification on low scores only", () => {
    expect(needsJustification({ score: 2, na: false, justification: "" })).toBe(true);
    expect(needsJustification({ score: 2, na: false, justification: "off by one" })).toBe(false);
    expect(needsJustification({ score: 3, na: false, justification: "" })).toBe(false);
    expect(needsJustification({ score: null, na: true, justification: "" })).toBe(false);
  });

  it("knows when the form has unsaved input", () => {
    const form = emptyForm(CRITERIA);
    expect(isDirty(form)).toBe(false);
    expect(isDirty({ ...form, explanation: "  " })).toBe(false);
    expect(isDirty({ ...form, confidence: "low" })).toBe(true);
  });

  it("builds the API payload with trimmed text and N/A as null", () => {
    const form = filled();
    form.rubric.factual_accuracy!.left = { score: 4, na: true, justification: "" };
    const payload = toPayload("assign-1", form, CRITERIA);
    expect(payload.scores).toHaveLength(6);
    expect(payload.scores[0]).toEqual({ criterion_key: "factual_accuracy", side: "left", score: null, not_applicable: true, justification: null });
    expect(payload.scores[1]).toMatchObject({ side: "right", score: 2, justification: "wrong output" });
    expect(payload).toMatchObject({ assignment_id: "assign-1", preference: "left_better", confidence: "high" });
  });
});
