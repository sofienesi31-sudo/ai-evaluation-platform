import clsx from "clsx";
import type { Ref, UIEvent } from "react";

import type { WorkspaceResponse } from "@/api/types";
import { formatScore } from "@/lib/format";

import { ResponseContent } from "./ResponseContent";

interface ResponsePaneProps {
  response: WorkspaceResponse;
  dir: "ltr" | "rtl";
  liveScore: number | null;
  safetyGate: boolean;
  scrollRef: Ref<HTMLDivElement>;
  onScroll: (event: UIEvent<HTMLDivElement>) => void;
  tall: boolean;
}

export function ResponsePane({ response, dir, liveScore, safetyGate, scrollRef, onScroll, tall }: ResponsePaneProps) {
  const accent = response.side === "left" ? "bg-sky-500" : "bg-violet-500";
  return (
    <section
      aria-label={response.label}
      className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"
    >
      <header className="flex items-center gap-3 border-b border-slate-200 px-4 py-2.5 dark:border-slate-800">
        <span className={clsx("size-2.5 rounded-full", accent)} aria-hidden />
        <h2 className="text-sm font-semibold">{response.label}</h2>
        {response.model_name && <span className="text-xs text-slate-500 dark:text-slate-400">{response.model_name}</span>}
        <span className="ms-auto text-xs text-slate-500 dark:text-slate-400" title="Live weighted score from your rubric (0–100)">
          Score{" "}
          <span className="font-semibold text-slate-900 tabular-nums dark:text-slate-100" data-testid={`live-score-${response.side}`}>
            {formatScore(liveScore)}
          </span>
          {safetyGate && <span className="ms-1 text-amber-600 dark:text-amber-400">(safety cap)</span>}
        </span>
      </header>
      <div
        ref={scrollRef}
        onScroll={onScroll}
        tabIndex={0}
        className={clsx("overflow-y-auto px-5 py-4", tall ? "max-h-[68vh] min-h-40" : "max-h-[55vh]")}
      >
        <ResponseContent text={response.content} dir={dir} />
      </div>
    </section>
  );
}
