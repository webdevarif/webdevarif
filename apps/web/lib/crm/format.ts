import type { GoalRow } from "@kit/database";

// ─── Formatting (safe for client components) ──────────────────────────────────────────────────────────

export function fmtNum(n: number, unit?: string | null): string {
  const v = Number.isInteger(n) ? n.toLocaleString("en-US") : n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (!unit) return v;
  if (unit === "$" || unit === "৳") return `${unit}${v}`;
  if (unit === "%") return `${v}%`;
  return `${v} ${unit}`;
}

/** 0–100, honouring goals that go down (e.g. churn). */
export function goalProgress(g: Pick<GoalRow, "startValue" | "currentValue" | "targetValue">): number {
  const span = g.targetValue - g.startValue;
  if (span === 0) return g.currentValue === g.targetValue ? 100 : 0;
  return Math.max(0, Math.min(100, Math.round(((g.currentValue - g.startValue) / span) * 100)));
}
