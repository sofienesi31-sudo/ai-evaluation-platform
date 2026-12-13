import clsx from "clsx";

interface Segment {
  kind: "text" | "code";
  value: string;
  language?: string;
}

/** Split text on ``` fences. Content is rendered as text only (never as HTML). */
export function splitFences(text: string): Segment[] {
  const segments: Segment[] = [];
  const fence = /```([\w+-]*)\n?([\s\S]*?)(?:```|$)/g;
  let last = 0;
  for (const match of text.matchAll(fence)) {
    if (match.index > last) segments.push({ kind: "text", value: text.slice(last, match.index) });
    segments.push({ kind: "code", value: (match[2] ?? "").replace(/\n$/, ""), language: match[1] || undefined });
    last = match.index + match[0].length;
  }
  if (last < text.length) segments.push({ kind: "text", value: text.slice(last) });
  return segments.filter((s) => s.kind === "code" || s.value.trim() !== "");
}

export function ResponseContent({ text, dir }: { text: string; dir: "ltr" | "rtl" }) {
  return (
    <div dir={dir} className="space-y-3 text-[0.9375rem] leading-relaxed">
      {splitFences(text).map((segment, i) =>
        segment.kind === "code" ? (
          <div key={i} dir="ltr" className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
            {segment.language && (
              <div className="border-b border-slate-200 bg-slate-100 px-3 py-1 font-mono text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                {segment.language}
              </div>
            )}
            <pre className="overflow-x-auto bg-slate-50 p-3 font-mono text-[0.8125rem] leading-snug dark:bg-slate-950">
              <code>{segment.value}</code>
            </pre>
          </div>
        ) : (
          <p key={i} className={clsx("break-words whitespace-pre-wrap")}>
            {segment.value.replace(/^\n+|\n+$/g, "")}
          </p>
        ),
      )}
    </div>
  );
}
