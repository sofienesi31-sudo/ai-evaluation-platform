import { useEffect, useState } from "react";

/**
 * Chart colours. Categorical slots follow a fixed order validated for colour-vision
 * deficiency (adjacent-pair ΔE ≥ 11 in both modes); dark mode uses its own steps, not an
 * automatic inversion. Series are coloured by entity (model name, sorted), never by rank.
 */
const LIGHT = {
  series: ["#257de0", "#f47230", "#00b894", "#f2a600"],
  grid: "#e2e8f0",
  axis: "#cbd5e1",
  ink: "#0f172a",
  muted: "#475569",
  cursor: "rgba(15, 23, 42, 0.05)",
};
const DARK = {
  series: ["#338ced", "#e76624", "#00a888", "#d28e05"],
  grid: "#1e293b",
  axis: "#334155",
  ink: "#f1f5f9",
  muted: "#94a3b8",
  cursor: "rgba(241, 245, 249, 0.06)",
};

export type ChartTheme = typeof LIGHT;

/** Maximum number of models drawn as separate colours; more are shown as a table only. */
export const MAX_SERIES = LIGHT.series.length;

function isDark(): boolean {
  return document.documentElement.classList.contains("dark");
}

export function useChartTheme(): ChartTheme {
  const [dark, setDark] = useState(isDark);
  useEffect(() => {
    const observer = new MutationObserver(() => setDark(isDark()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  return dark ? DARK : LIGHT;
}

/** Stable colour per model: index in the alphabetically sorted list of all models. */
export function seriesColors(models: string[], theme: ChartTheme): Record<string, string> {
  const sorted = [...models].sort();
  return Object.fromEntries(
    sorted.map((model, index) => [model, theme.series[index % theme.series.length] ?? theme.ink]),
  );
}
