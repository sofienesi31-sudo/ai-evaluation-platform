import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Flag } from "lucide-react";
import { useState } from "react";

import { evaluationsApi } from "@/api/endpoints";
import { queryKeys } from "@/api/hooks";
import type { EvaluationDetail } from "@/api/types";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { TextAreaField } from "@/components/ui/Field";
import { InlineAlert, errorMessage } from "@/components/ui/States";
import { QC_RULE_LABELS, formatDateTime } from "@/lib/format";

interface Props {
  evaluation: EvaluationDetail;
  /** Reviewers and admins, looking at someone else's evaluation. */
  canReview: boolean;
}

/** Automatic quality-control flags on one evaluation, and the reviewer's sign-off. */
export function QualityFlagsCard({ evaluation: e, canReview }: Props) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const review = useMutation({
    mutationFn: () => evaluationsApi.review(e.id, note),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKeys.evaluation(e.id), updated);
      void queryClient.invalidateQueries({ queryKey: ["evaluations"] });
      void queryClient.invalidateQueries({ queryKey: ["analytics"] });
      setConfirming(false);
    },
  });

  if (e.qc_flags.length === 0 && e.status !== "reviewed") return null;

  return (
    <Card>
      <CardHeader
        title="Quality checks"
        description="Automatic checks that ask for a second look. A flag is not a judgement on the evaluation."
      />
      <div className="space-y-4 px-5 py-4 text-sm">
        {e.qc_flags.length > 0 && (
          <ul className="space-y-2">
            {e.qc_flags.map((flag, i) => (
              <li key={i} className="flex gap-2.5">
                <Flag className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
                <div>
                  <p className="font-medium">{QC_RULE_LABELS[flag.rule] ?? flag.rule}</p>
                  <p className="text-slate-600 dark:text-slate-400">{flag.message}</p>
                </div>
              </li>
            ))}
          </ul>
        )}

        {e.status === "reviewed" && (
          <div className="flex gap-2.5 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
            <div>
              <p className="font-medium">
                Reviewed{e.reviewed_by_name ? ` by ${e.reviewed_by_name}` : ""}
                {e.reviewed_at ? ` · ${formatDateTime(e.reviewed_at)}` : ""}
              </p>
              {e.review_note && <p className="mt-0.5 text-slate-600 dark:text-slate-400">{e.review_note}</p>}
            </div>
          </div>
        )}

        {e.status === "flagged" && canReview && (
          <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <TextAreaField
              label="Review note (optional)"
              hint="What you checked and concluded. The evaluator can read this note."
              rows={2}
              maxLength={2000}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
            <Button variant="secondary" icon={<CheckCircle2 className="size-4" aria-hidden />} onClick={() => setConfirming(true)}>
              Mark as reviewed
            </Button>
          </div>
        )}
        {e.status === "flagged" && !canReview && (
          <p className="text-slate-600 dark:text-slate-400">A reviewer will look at this evaluation.</p>
        )}
      </div>

      <ConfirmDialog
        open={confirming}
        title="Mark this evaluation as reviewed?"
        confirmLabel="Mark as reviewed"
        loading={review.isPending}
        onConfirm={() => review.mutate()}
        onCancel={() => {
          setConfirming(false);
          review.reset();
        }}
      >
        <p>The flags stay on the record for the audit trail; the status changes to Reviewed.</p>
        {review.isError && (
          <div className="mt-3">
            <InlineAlert>{errorMessage(review.error)}</InlineAlert>
          </div>
        )}
      </ConfirmDialog>
    </Card>
  );
}
