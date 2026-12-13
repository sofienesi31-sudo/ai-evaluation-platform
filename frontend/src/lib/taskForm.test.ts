import { describe, expect, it } from "vitest";

import { emptyTaskForm, normaliseCategory, toTaskCreate, validateTaskForm } from "./taskForm";

const valid = {
  ...emptyTaskForm("p1"),
  prompt: "What is 2 + 2?",
  category: "Math Reasoning",
  model_a: "m1",
  content_a: "4",
  model_b: "m2",
  content_b: "5",
};

describe("task form", () => {
  it("normalises categories like the server", () => {
    expect(normaliseCategory("  Python Coding ")).toBe("python_coding");
    expect(normaliseCategory("instruction-following")).toBe("instruction_following");
  });

  it("accepts a valid task and builds the payload", () => {
    expect(validateTaskForm(valid)).toEqual({});
    const payload = toTaskCreate({ ...valid, reference_sources: "https://a.example\n\n  b  " });
    expect(payload.category).toBe("math_reasoning");
    expect(payload.reference_sources).toEqual(["https://a.example", "b"]);
    expect(payload.external_id).toBeNull();
    expect(payload.responses.map((r) => r.slot)).toEqual(["A", "B"]);
  });

  it.each([
    [{ language: "English" }, "language"],
    [{ language: "en_US" }, "language"],
    [{ category: "1st" }, "category"],
    [{ prompt: "   " }, "prompt"],
    [{ content_b: "" }, "content_b"],
    [{ project_id: "" }, "project_id"],
  ])("rejects %o", (override, field) => {
    expect(validateTaskForm({ ...valid, ...override })).toHaveProperty(field);
  });
});
