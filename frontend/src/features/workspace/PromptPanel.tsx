import { ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";

import type { WorkspaceView } from "@/api/types";
import { Card } from "@/components/ui/Card";
import { textDirection } from "@/lib/format";

import { ResponseContent } from "./ResponseContent";

function Source({ value }: { value: string }) {
  if (/^https?:\/\//i.test(value)) {
    return (
      <a href={value} target="_blank" rel="noopener noreferrer" className="break-all text-indigo-600 hover:underline dark:text-indigo-400">
        {value}
      </a>
    );
  }
  return <span>{value}</span>;
}

export function PromptPanel({ task }: { task: WorkspaceView["task"] }) {
  const [open, setOpen] = useState(true);
  const dir = textDirection(task.language);
  return (
    <Card>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between px-5 py-3 text-left"
      >
        <span className="text-sm font-semibold">User prompt</span>
        {open ? <ChevronUp className="size-4" aria-hidden /> : <ChevronDown className="size-4" aria-hidden />}
      </button>
      {open && (
        <div className="space-y-4 border-t border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="max-h-64 overflow-y-auto">
            <ResponseContent text={task.prompt} dir={dir} />
          </div>
          {task.instructions && (
            <div className="rounded-lg bg-indigo-50 px-4 py-3 text-sm text-indigo-950 dark:bg-indigo-950/50 dark:text-indigo-100">
              <p className="mb-1 font-semibold">Evaluation instructions</p>
              <p className="whitespace-pre-wrap">{task.instructions}</p>
            </div>
          )}
          {(task.reference_answer || task.reference_sources.length > 0) && (
            <details className="rounded-lg border border-slate-200 px-4 py-3 text-sm dark:border-slate-700">
              <summary className="cursor-pointer font-semibold">Reference material</summary>
              {task.reference_answer && (
                <div className="mt-2">
                  <p className="mb-1 text-xs font-medium tracking-wide text-slate-500 uppercase">Reference answer</p>
                  <ResponseContent text={task.reference_answer} dir={dir} />
                </div>
              )}
              {task.reference_sources.length > 0 && (
                <div className="mt-3">
                  <p className="mb-1 text-xs font-medium tracking-wide text-slate-500 uppercase">Sources</p>
                  <ul className="list-disc space-y-1 ps-5">
                    {task.reference_sources.map((source) => (
                      <li key={source}>
                        <Source value={source} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </details>
          )}
        </div>
      )}
    </Card>
  );
}
