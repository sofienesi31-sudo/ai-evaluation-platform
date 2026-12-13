import clsx from "clsx";

import type { Confidence, DisplayPreference } from "@/api/types";
import { TextAreaField } from "@/components/ui/Field";
import { type FormErrors, type FormState, MIN_EXPLANATION } from "@/lib/evaluationForm";
import { CONFIDENCE_LABELS, CONFIDENCE_LEVELS, PREFERENCE_LABELS } from "@/lib/format";

const PREFERENCES = Object.keys(PREFERENCE_LABELS) as DisplayPreference[];

function RadioCard({ name, value, checked, onSelect, children }: { name: string; value: string; checked: boolean; onSelect: () => void; children: string }) {
  return (
    <label
      className={clsx(
        "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-indigo-500",
        checked
          ? "border-indigo-600 bg-indigo-50 font-medium text-indigo-900 dark:bg-indigo-950 dark:text-indigo-100"
          : "border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800",
      )}
    >
      <input type="radio" name={name} value={value} checked={checked} onChange={onSelect} className="accent-indigo-600" />
      {children}
    </label>
  );
}

interface DecisionPanelProps {
  state: FormState;
  errors: Pick<FormErrors, "preference" | "explanation" | "confidence">;
  onChange: (patch: Partial<Pick<FormState, "preference" | "explanation" | "confidence">>) => void;
}

export function DecisionPanel({ state, errors, onChange }: DecisionPanelProps) {
  const length = state.explanation.trim().length;
  return (
    <div className="space-y-5">
      <fieldset id="decision-preference" tabIndex={-1} aria-invalid={!!errors.preference}>
        <legend className="mb-2 text-sm font-semibold">Overall preference</legend>
        <div className="grid gap-1.5">
          {PREFERENCES.map((value) => (
            <RadioCard key={value} name="preference" value={value} checked={state.preference === value} onSelect={() => onChange({ preference: value })}>
              {PREFERENCE_LABELS[value]}
            </RadioCard>
          ))}
        </div>
        {errors.preference && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{errors.preference}</p>}
      </fieldset>

      <div id="decision-explanation" tabIndex={-1}>
        <TextAreaField
          label="Explanation"
          rows={5}
          maxLength={10000}
          value={state.explanation}
          onChange={(e) => onChange({ explanation: e.target.value })}
          error={errors.explanation}
          placeholder="What makes one response better? Name specific errors, strengths or missing information."
          hint={
            <span className={length >= MIN_EXPLANATION ? "text-emerald-700 dark:text-emerald-400" : undefined}>
              {length} / {MIN_EXPLANATION} characters minimum
            </span>
          }
        />
      </div>

      <fieldset id="decision-confidence" tabIndex={-1} aria-invalid={!!errors.confidence}>
        <legend className="mb-2 text-sm font-semibold">Your confidence</legend>
        <div className="grid grid-cols-5 gap-1">
          {CONFIDENCE_LEVELS.map((level) => (
            <label
              key={level}
              className={clsx(
                "cursor-pointer rounded-md border px-1 py-1.5 text-center text-xs transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-indigo-500",
                state.confidence === level
                  ? "border-indigo-600 bg-indigo-600 font-medium text-white"
                  : "border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800",
              )}
            >
              <input type="radio" name="confidence" value={level} checked={state.confidence === level} onChange={() => onChange({ confidence: level as Confidence })} className="sr-only" />
              {CONFIDENCE_LABELS[level]}
            </label>
          ))}
        </div>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">How sure are you of your judgement? This is recorded separately from the scores.</p>
        {errors.confidence && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{errors.confidence}</p>}
      </fieldset>
    </div>
  );
}
