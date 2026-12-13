import clsx from "clsx";
import { BarChart3, Table2 } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import { Card, CardHeader } from "@/components/ui/Card";

/**
 * A chart with a table view of the same numbers, so nothing is conveyed by colour or shape
 * alone and screen-reader users get the data. The chart itself is hidden from assistive tech.
 */
export function ChartCard({
  title,
  description,
  chart,
  table,
  footnote,
  height = 260,
  defaultView = "chart",
}: {
  title: string;
  description?: ReactNode;
  chart: ReactNode | null;
  table: ReactNode;
  footnote?: ReactNode;
  height?: number;
  defaultView?: "chart" | "table";
}) {
  const [view, setView] = useState<"chart" | "table">(chart ? defaultView : "table");
  const showChart = chart !== null && view === "chart";
  return (
    <Card>
      <CardHeader
        title={title}
        description={description}
        actions={
          chart !== null && (
            <button
              type="button"
              onClick={() => setView(showChart ? "table" : "chart")}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label={showChart ? `Show ${title} as a table` : `Show ${title} as a chart`}
            >
              {showChart ? <Table2 className="size-3.5" aria-hidden /> : <BarChart3 className="size-3.5" aria-hidden />}
              {showChart ? "Table" : "Chart"}
            </button>
          )
        }
      />
      <div className="px-5 py-4">
        {showChart ? (
          <div style={{ height }} aria-hidden>
            {chart}
          </div>
        ) : (
          <div className="overflow-x-auto">{table}</div>
        )}
        {footnote && <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">{footnote}</p>}
      </div>
    </Card>
  );
}

export function DataTable({
  caption,
  columns,
  rows,
}: {
  caption: string;
  /** `verbatim` headers (e.g. model names) keep their case instead of the uppercase style. */
  columns: { label: string; numeric?: boolean; verbatim?: boolean }[];
  rows: (ReactNode[] & { key?: string })[];
}) {
  return (
    <table className="w-full min-w-max text-sm">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500 dark:border-slate-800">
          {columns.map((c) => (
            <th
              key={c.label}
              scope="col"
              className={clsx(
                "px-2 py-2 font-medium",
                c.numeric && "text-right",
                c.verbatim && "font-mono normal-case tracking-normal",
              )}
            >
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((cells, i) => (
          <tr key={i} className="border-b border-slate-100 last:border-0 dark:border-slate-800/60">
            {cells.map((cell, j) =>
              j === 0 ? (
                <th key={j} scope="row" className="px-2 py-2 text-left font-medium">
                  {cell}
                </th>
              ) : (
                <td key={j} className={columns[j]?.numeric ? "px-2 py-2 text-right tabular-nums" : "px-2 py-2"}>
                  {cell}
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
