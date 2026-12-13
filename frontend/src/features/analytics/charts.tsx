/**
 * Recharts views of the analytics report. Marks are thin with rounded data ends anchored to the
 * baseline, gridlines are solid hairlines, and every chart has a hover tooltip. Model colours
 * come from `seriesColors`, so a model keeps its colour across charts and filters.
 */
import type { ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ErrorBar,
  LabelList,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import type { AnalyticsReport, CriterionStats, ModelStats } from "@/api/types";
import type { ChartTheme } from "@/lib/chartTheme";

const AXIS_FONT = { fontSize: 12 };

interface TooltipRow {
  label: string;
  value: ReactNode;
  color?: string;
}

function TooltipBox({ title, rows }: { title: ReactNode; rows: TooltipRow[] }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
      <p className="mb-1 font-semibold text-slate-900 dark:text-slate-100">{title}</p>
      {rows.map((r) => (
        <p key={r.label} className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
          {r.color && <span className="size-2 rounded-full" style={{ background: r.color }} />}
          <span>{r.label}</span>
          <span className="ms-auto ps-3 font-medium tabular-nums text-slate-900 dark:text-slate-100">{r.value}</span>
        </p>
      ))}
    </div>
  );
}

// Recharts passes `payload` items whose `payload` field is the hovered data row.
type HoverProps<T> = { active?: boolean; payload?: readonly { payload?: T }[] };
function hovered<T>(props: HoverProps<T>): T | null {
  return props.active ? (props.payload?.[0]?.payload ?? null) : null;
}

function axes(theme: ChartTheme) {
  return {
    grid: { stroke: theme.grid, strokeDasharray: undefined },
    axis: { stroke: theme.axis, tick: { ...AXIS_FONT, fill: theme.muted }, tickLine: false },
  };
}

export function pct(value: number | null | undefined, digits = 0): string {
  return value === null || value === undefined ? "—" : `${(value * 100).toFixed(digits)}%`;
}

// ------------------------------------------------------------------ win rate

type WinRow = ModelStats & { rate: number; err: [number, number] };

export function winRateRows(models: ModelStats[]): WinRow[] {
  return models
    .filter((m) => m.win_rate !== null)
    .map((m) => {
      const rate = (m.win_rate ?? 0) * 100;
      const [lo, hi] = m.win_rate_ci95 ?? [m.win_rate ?? 0, m.win_rate ?? 0];
      return { ...m, rate, err: [rate - lo * 100, hi * 100 - rate] };
    });
}

export function WinRateChart({ models, colors, theme }: { models: ModelStats[]; colors: Record<string, string>; theme: ChartTheme }) {
  const { grid, axis } = axes(theme);
  const data = winRateRows(models);
  return (
    <ResponsiveContainer>
      <BarChart data={data} layout="vertical" margin={{ left: 8, right: 24, top: 4, bottom: 4 }} barCategoryGap="30%">
        <CartesianGrid {...grid} horizontal={false} />
        <XAxis type="number" domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(v: number) => `${v}%`} {...axis} />
        <YAxis type="category" dataKey="model" width={160} {...axis} />
        <ReferenceLine x={50} stroke={theme.axis} />
        <Tooltip
          cursor={{ fill: theme.cursor }}
          content={(props) => {
            const m = hovered<WinRow>(props as HoverProps<WinRow>);
            return m ? (
              <TooltipBox
                title={m.model}
                rows={[
                  { label: "Win rate", value: pct(m.win_rate), color: colors[m.model] },
                  { label: "95% interval", value: m.win_rate_ci95 ? `${pct(m.win_rate_ci95[0])} – ${pct(m.win_rate_ci95[1])}` : "—" },
                  { label: "Wins / losses", value: `${m.wins} / ${m.losses}` },
                  { label: "Ties and undetermined", value: m.both_good + m.both_poor + m.cannot_determine },
                ]}
              />
            ) : null;
          }}
        />
        <Bar dataKey="rate" radius={[0, 4, 4, 0]} maxBarSize={22} isAnimationActive={false}>
          {data.map((m) => (
            <Cell key={m.model} fill={colors[m.model] ?? theme.series[0]} />
          ))}
          <ErrorBar dataKey="err" direction="x" width={8} stroke={theme.ink} strokeWidth={1.5} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

// -------------------------------------------------------- simple single series

export function CountBars({
  data,
  theme,
  orientation,
  valueLabel,
  categoryWidth = 130,
}: {
  data: { label: string; count: number; detail?: string }[];
  theme: ChartTheme;
  orientation: "horizontal" | "vertical";
  valueLabel: string;
  categoryWidth?: number;
}) {
  const { grid, axis } = axes(theme);
  const horizontal = orientation === "horizontal";
  type Row = (typeof data)[number];
  return (
    <ResponsiveContainer>
      <BarChart
        data={data}
        layout={horizontal ? "vertical" : "horizontal"}
        margin={{ left: 4, right: horizontal ? 32 : 8, top: horizontal ? 4 : 20, bottom: 4 }}
        barCategoryGap="25%"
      >
        <CartesianGrid {...grid} horizontal={!horizontal} vertical={horizontal} />
        {horizontal ? (
          <>
            <XAxis type="number" allowDecimals={false} {...axis} />
            <YAxis type="category" dataKey="label" width={categoryWidth} {...axis} />
          </>
        ) : (
          <>
            <XAxis dataKey="label" {...axis} interval="preserveStartEnd" />
            <YAxis allowDecimals={false} width={36} {...axis} />
          </>
        )}
        <Tooltip
          cursor={{ fill: theme.cursor }}
          content={(props) => {
            const row = hovered<Row>(props as HoverProps<Row>);
            return row ? (
              <TooltipBox
                title={row.label}
                rows={[{ label: valueLabel, value: row.count, color: theme.series[0] }, ...(row.detail ? [{ label: "Share", value: row.detail }] : [])]}
              />
            ) : null;
          }}
        />
        <Bar
          dataKey="count"
          fill={theme.series[0]}
          radius={horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]}
          maxBarSize={horizontal ? 22 : 40}
          isAnimationActive={false}
        >
          {data.length <= 8 && (
            <LabelList dataKey="count" position={horizontal ? "right" : "top"} style={{ fontSize: 12, fill: theme.ink }} />
          )}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

// ------------------------------------------------------------ criteria × model

export function criteriaRows(criteria: CriterionStats[]) {
  return criteria.map((c) => ({
    name: c.name,
    ...Object.fromEntries(c.by_model.map((m) => [m.model, m.mean])),
  }));
}

export function CriteriaChart({
  criteria,
  models,
  colors,
  theme,
}: {
  criteria: CriterionStats[];
  models: string[];
  colors: Record<string, string>;
  theme: ChartTheme;
}) {
  const { grid, axis } = axes(theme);
  const data = criteriaRows(criteria);
  type Row = (typeof data)[number];
  return (
    <ResponsiveContainer>
      <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16, top: 4, bottom: 4 }} barGap={2} barCategoryGap="22%">
        <CartesianGrid {...grid} horizontal={false} />
        <XAxis type="number" domain={[0, 5]} ticks={[0, 1, 2, 3, 4, 5]} {...axis} />
        <YAxis type="category" dataKey="name" width={150} {...axis} />
        <Tooltip
          cursor={{ fill: theme.cursor }}
          content={(props) => {
            const row = hovered<Row>(props as HoverProps<Row>);
            return row ? (
              <TooltipBox
                title={row.name}
                rows={models.map((m) => {
                  const value = (row as Record<string, unknown>)[m];
                  return { label: m, value: typeof value === "number" ? value.toFixed(2) : "—", color: colors[m] };
                })}
              />
            ) : null;
          }}
        />
        <Legend
          verticalAlign="top"
          align="left"
          iconType="circle"
          iconSize={8}
          wrapperStyle={{ fontSize: 12, paddingBottom: 8 }}
          // Legend text stays in the text colour; the coloured dot carries identity.
          formatter={(value: string) => <span style={{ color: theme.muted }}>{value}</span>}
        />
        {models.map((m) => (
          <Bar key={m} dataKey={m} name={m} fill={colors[m]} radius={[0, 4, 4, 0]} maxBarSize={12} isAnimationActive={false} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

export type Report = AnalyticsReport;
