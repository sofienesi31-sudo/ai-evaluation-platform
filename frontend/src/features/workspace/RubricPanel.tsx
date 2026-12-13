import clsx from "clsx";
import { Info, MessageSquarePlus } from "lucide-react";
import { useState } from "react";

import type { Criterion, Side } from "@/api/types";
import { controlClass } from "@/components/ui/Field";
import { type CellState, type FormErrors, type RubricState, SIDES, needsJustification } from "@/lib/evaluationForm";

export const SIDE_LABEL: Record<Side, string> = { left: "Response 1", right: "Response 2" };
const SIDE_DOT: Record<Side, string> = { left: "bg-sky-500", right: "bg-violet-500" };
const SCORES = [1, 2, 3, 4, 5];

interface ScoreSelectorProps {
  criterion: Criterion;
  side: Side;
  cell: CellState;
  invalid: boolean;
  onChange: (patch: Partial<CellState>) => void;
}

/** A native radio group, so arrow keys move between scores and screen readers announce it. */
export function ScoreSelector({ criterion, side, cell, invalid, onChange }: ScoreSelectorProps) {
  const name = `${criterion.key}-${side}`;
  const current = cell.na ? "na" : cell.score === null ? "" : String(cell.score);
  const options = [...SCORES.map(String), ...(criterion.allow_na ? ["na"] : [])];
  return (
    <fieldset className="min-w-0" aria-invalid={invalid}>
      <legend className="sr-only">
        {criterion.name} score for {SIDE_LABEL[side]}
      </legend>
      <div className="flex gap-1">
        {options.map((option) => {
          const checked = current === option;
          const anchor = criterion.score_anchors[option];
          return (
            <label
              key={option}
              title={anchor ?? (option === "na" ? "Not applicable" : undefined)}
              className={clsx(
                "relative grid h-8 cursor-pointer place-items-center rounded-md border text-sm font-medium tabular-nums transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-indigo-500",
                option === "na" ? "px-2" : "w-8",
                checked
                  ? "border-indigo-600 bg-indigo-600 text-white"
                  : invalid
                    ? "border-red-300 bg-white hover:bg-red-50 dark:border-red-800 dark:bg-slate-900"
                    : "border-slate-300 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800",
              )}
            >
              <input
                type="radio"
                name={name}
                value={option}
                checked={checked}
                onChange={() =>
                  onChange(option === "na" ? { na: true, score: null } : { na: false, score: Number(option) })
                }
                className="sr-only"
              />
              <span aria-hidden={option === "na" ? undefined : true}>{option === "na" ? "N/A" : option}</span>
              {option !== "na" && <span className="sr-only">{`${option}${anchor ? `: ${anchor}` : ""}`}</span>}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

interface CriterionRowProps {
  criterion: Criterion;
  share: number;
  cells: Record<Side, CellState>;
  errors: Partial<Record<Side, string>> | undefined;
  onChange: (side: Side, patch: Partial<CellState>) => void;
}

function CriterionRow({ criterion, share, cells, errors, onChange }: CriterionRowProps) {
  const [showGuide, setShowGuide] = useState(false);
  const [notesOpen, setNotesOpen] = useState<Record<Side, boolean>>({ left: false, right: false });
  const guideId = `guide-${criterion.key}`;
  return (
    <div id={`criterion-${criterion.key}`} tabIndex={-1} className="py-4 first:pt-0">
      <div className="mb-2 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold">
            {criterion.name}
            <span className="ms-2 text-xs font-normal text-slate-500 dark:text-slate-400">{Math.round(share * 100)}% weight</span>
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400">{criterion.description}</p>
        </div>
        <button
          type="button"
          onClick={() => setShowGuide((s) => !s)}
          aria-expanded={showGuide}
          aria-controls={guideId}
          className="rounded-md p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label={`${showGuide ? "Hide" : "Show"} guidelines for ${criterion.name}`}
        >
          <Info className="size-4" aria-hidden />
        </button>
      </div>
      {showGuide && (
        <div id={guideId} className="mb-3 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
          <p>{criterion.guidelines}</p>
          {Object.keys(criterion.score_anchors).length > 0 && (
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
              {Object.entries(criterion.score_anchors)
                .sort(([a], [b]) => Number(a) - Number(b))
                .map(([score, text]) => (
                  <div key={score} className="contents">
                    <dt className="font-semibold tabular-nums">{score}</dt>
                    <dd>{text}</dd>
                  </div>
                ))}
            </dl>
          )}
        </div>
      )}
      <div className="space-y-2">
        {SIDES.map((side) => {
          const cell = cells[side];
          const noteVisible = notesOpen[side] || cell.justification !== "";
          return (
            <div key={side}>
              <div className="flex items-center gap-1.5">
                <span className="flex w-24 shrink-0 items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
                  <span className={clsx("size-2 rounded-full", SIDE_DOT[side])} aria-hidden />
                  {SIDE_LABEL[side]}
                </span>
                <ScoreSelector criterion={criterion} side={side} cell={cell} invalid={!!errors?.[side]} onChange={(patch) => onChange(side, patch)} />
                {!noteVisible && (
                  <button
                    type="button"
                    onClick={() => setNotesOpen((n) => ({ ...n, [side]: true }))}
                    className={clsx(
                      "rounded-md p-1.5 transition-colors",
                      needsJustification(cell)
                        ? "bg-amber-100 text-amber-800 hover:bg-amber-200 dark:bg-amber-950 dark:text-amber-300"
                        : "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800",
                    )}
                    title={needsJustification(cell) ? "Low score: add a note on what is wrong" : "Add a justification"}
                    aria-label={`Add justification for ${criterion.name}, ${SIDE_LABEL[side]}`}
                  >
                    <MessageSquarePlus className="size-4" aria-hidden />
                  </button>
                )}
              </div>
              {errors?.[side] && <p className="mt-1 ms-26 text-xs text-red-600 dark:text-red-400">{errors[side]}</p>}
              {noteVisible && (
                <textarea
                  aria-label={`Justification for ${criterion.name}, ${SIDE_LABEL[side]}`}
                  value={cell.justification}
                  onChange={(e) => onChange(side, { justification: e.target.value })}
                  rows={2}
                  maxLength={5000}
                  placeholder={
                    needsJustification(cell)
                      ? "Low score: what specifically is wrong?"
                      : "Optional: what specifically earned this score?"
                  }
                  className={clsx(controlClass, "mt-1.5 text-xs")}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface RubricPanelProps {
  criteria: Criterion[];
  rubric: RubricState;
  errors: FormErrors["rubric"];
  onChange: (key: string, side: Side, patch: Partial<CellState>) => void;
}

export function RubricPanel({ criteria, rubric, errors, onChange }: RubricPanelProps) {
  const totalWeight = criteria.reduce((sum, c) => sum + c.weight, 0) || 1;
  return (
    <div className="divide-y divide-slate-200 dark:divide-slate-800">
      {criteria.map((criterion) => (
        <CriterionRow
          key={criterion.key}
          criterion={criterion}
          share={criterion.weight / totalWeight}
          cells={rubric[criterion.key]!}
          errors={errors[criterion.key]}
          onChange={(side, patch) => onChange(criterion.key, side, patch)}
        />
      ))}
    </div>
  );
}
