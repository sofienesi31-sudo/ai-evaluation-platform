import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Gavel } from "lucide-react";
import { useState, type FormEvent } from "react";

import { disagreementsApi } from "@/api/endpoints";
import type { DisagreementDetail, Preference } from "@/api/types";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { TextAreaField } from "@/components/ui/Field";
import { InlineAlert, errorMessage } from "@/components/ui/States";
import { CANONICAL_PREFERENCE_LABELS, formatDateTime } from "@/lib/format";

export const MIN_RATIONALE = 20;
const CHOICES = Object.keys(CANONICAL_PREFERENCE_LABELS) as Preference[];

export function validateAdjudication(preference: Preference | null, rationale: string): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!preference) errors.preference = "Choose the final preference.";
  if (rationale.trim().length < MIN_RATIONALE)
    errors.rationale = `Explain the decision in at least ${MIN_RATIONALE} characters.`;
  return errors;
}

interface Props {
  detail: DisagreementDetail;
  /** Why the current user may not adjudicate, if they may not. */
  blockedReason: string | null;
}

export function AdjudicationForm({ detail, blockedReason }: Props) {
  const queryClient = useQueryClient();
  const existing = detail.adjudication;
  const [editing, setEditing] = useState(!existing);
  const [preference, setPreference] = useState<Preference | null>(existing?.final_preference ?? null);
  const [rationale, setRationale] = useState(existing?.rationale ?? "");
  const [submitted, setSubmitted] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const errors = validateAdjudication(preference, rationale);

  const save = useMutation({
    mutationFn: () =>
      disagreementsApi.adjudicate(detail.task_id, { final_preference: preference!, rationale: rationale.trim() }),
    onSuccess: () => {
      setConfirming(false);
      setEditing(false);
      void queryClient.invalidateQueries({ queryKey: ["disagreements"] });
      void queryClient.invalidateQueries({ queryKey: ["tasks"] });
      void queryClient.invalidateQueries({ queryKey: ["analytics"] });
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (Object.keys(errors).length === 0) setConfirming(true);
  };

  return (
    <Card>
      <CardHeader
        title="Adjudication"
        description="The final decision for this task. It is kept next to the original evaluations, which are not changed."
      />
      <div className="px-5 py-4 text-sm">
        {existing && !editing && (
          <div className="space-y-3">
            <p>
              <span className="font-semibold">{CANONICAL_PREFERENCE_LABELS[existing.final_preference]}</span>
              <span className="text-slate-600 dark:text-slate-400">
                {" "}
                · decided by {existing.adjudicator_name}, {formatDateTime(existing.updated_at)}
              </span>
            </p>
            <p className="whitespace-pre-wrap">{existing.rationale}</p>
            {!blockedReason && (
              <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
                Revise decision
              </Button>
            )}
          </div>
        )}

        {editing && blockedReason && <InlineAlert tone="info">{blockedReason}</InlineAlert>}

        {editing && !blockedReason && (
          <form noValidate onSubmit={submit} className="space-y-4">
            <fieldset aria-describedby={submitted && errors.preference ? "adj-pref-error" : undefined}>
              <legend className="mb-2 font-medium">Final preference</legend>
              <div className="flex flex-wrap gap-2">
                {CHOICES.map((choice) => (
                  <label
                    key={choice}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 has-[:checked]:border-indigo-600 has-[:checked]:bg-indigo-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-indigo-500/40 dark:border-slate-700 dark:has-[:checked]:border-indigo-400 dark:has-[:checked]:bg-indigo-950"
                  >
                    <input
                      type="radio"
                      name="final_preference"
                      value={choice}
                      checked={preference === choice}
                      onChange={() => setPreference(choice)}
                      className="accent-indigo-600"
                    />
                    {CANONICAL_PREFERENCE_LABELS[choice]}
                  </label>
                ))}
              </div>
              {submitted && errors.preference && (
                <p id="adj-pref-error" className="mt-1 text-xs text-red-600 dark:text-red-400">
                  {errors.preference}
                </p>
              )}
            </fieldset>
            <TextAreaField
              label="Rationale"
              hint="Which evidence settled it: the reference, a test you ran, a guideline."
              rows={4}
              maxLength={5000}
              value={rationale}
              onChange={(event) => setRationale(event.target.value)}
              error={submitted ? errors.rationale : undefined}
            />
            <div className="flex gap-2">
              <Button type="submit" icon={<Gavel className="size-4" aria-hidden />}>
                {existing ? "Save revised decision" : "Record decision"}
              </Button>
              {existing && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setEditing(false);
                    setPreference(existing.final_preference);
                    setRationale(existing.rationale);
                    setSubmitted(false);
                  }}
                >
                  Cancel
                </Button>
              )}
            </div>
          </form>
        )}
      </div>

      <ConfirmDialog
        open={confirming}
        title={existing ? "Replace the recorded decision?" : "Record this decision?"}
        confirmLabel={existing ? "Replace decision" : "Record decision"}
        loading={save.isPending}
        onConfirm={() => save.mutate()}
        onCancel={() => {
          setConfirming(false);
          save.reset();
        }}
      >
        <p>
          Final preference: <strong>{preference ? CANONICAL_PREFERENCE_LABELS[preference] : ""}</strong>. The task will
          be marked Reviewed{existing ? " and the earlier decision replaced" : ""}.
        </p>
        {save.isError && (
          <div className="mt-3">
            <InlineAlert>{errorMessage(save.error)}</InlineAlert>
          </div>
        )}
      </ConfirmDialog>
    </Card>
  );
}
