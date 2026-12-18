/**
 * Pure maths behind the growth calculators. No I/O — safe to run anywhere.
 * Ported from the old A/B-testing and marketing-funnel dashboard pages.
 */

/** Normal CDF approximation (Abramowitz & Stegun 26.2.17), accurate to ~1.5e-7. */
export function normalCDF(x: number): number {
  if (x < -8) return 0;
  if (x > 8) return 1;
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const p = 0.3275911;
  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x) / Math.sqrt(2);
  const t = 1 / (1 + p * absX);
  const y =
    1 -
    ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-absX * absX);
  return 0.5 * (1 + sign * y);
}

export type SignificanceResult = {
  /** Conversion rates in percent. */
  rateA: number;
  rateB: number;
  /** Relative lift of B over A, percent. */
  lift: number;
  zScore: number;
  pValue: number;
  significant: boolean;
  /** (1 - p) × 100. */
  confidence: number;
  winner: "A" | "B" | "none";
};

/** Two-proportion z-test, two-tailed, α = 0.05. */
export function abSignificance(
  visitorsA: number,
  conversionsA: number,
  visitorsB: number,
  conversionsB: number,
): SignificanceResult {
  const rateA = conversionsA / visitorsA;
  const rateB = conversionsB / visitorsB;
  const lift = rateA > 0 ? ((rateB - rateA) / rateA) * 100 : 0;
  const pooled = (conversionsA + conversionsB) / (visitorsA + visitorsB);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / visitorsA + 1 / visitorsB));
  const zScore = se > 0 ? (rateB - rateA) / se : 0;
  const pValue = 2 * (1 - normalCDF(Math.abs(zScore)));
  const significant = pValue < 0.05;
  return {
    rateA: round(rateA * 100, 3),
    rateB: round(rateB * 100, 3),
    lift: round(lift, 2),
    zScore: round(zScore, 4),
    pValue: round(pValue, 6),
    significant,
    confidence: round((1 - pValue) * 100, 2),
    winner: !significant ? "none" : rateB > rateA ? "B" : "A",
  };
}

/**
 * Visitors needed per variant: n = (Zα/2 + Zβ)² × [p1(1-p1) + p2(1-p2)] / (p2-p1)²
 * with 95% confidence and 80% power.
 */
export function abSampleSize(
  baselineRate: number,
  minDetectableLift: number,
  dailyTraffic: number,
): { samplePerVariant: number; totalSample: number; daysNeeded: number } {
  const zAlpha = 1.96;
  const zBeta = 0.84;
  const p1 = baselineRate;
  const p2 = baselineRate * (1 + minDetectableLift);
  const diff = p2 - p1;
  if (diff <= 0) return { samplePerVariant: 0, totalSample: 0, daysNeeded: 0 };
  const n = Math.ceil(
    ((zAlpha + zBeta) ** 2 * (p1 * (1 - p1) + p2 * (1 - p2))) / diff ** 2,
  );
  const totalSample = n * 2;
  return {
    samplePerVariant: n,
    totalSample,
    daysNeeded: Math.ceil(totalSample / dailyTraffic),
  };
}

export type FunnelStageMetric = {
  label: string;
  value: number;
  /** % of the previous stage that reached this one. null for the first stage. */
  conversionFromPrev: number | null;
  dropOff: number | null;
  dropOffPct: number | null;
  /** % of the first stage that reached this one. */
  conversionFromTop: number;
};

export function funnelMetrics(stages: { label: string; value: number }[]): {
  stages: FunnelStageMetric[];
  overallConversion: number;
  bottleneck: { label: string; dropOffPct: number; dropOff: number; severity: "critical" | "significant" | "moderate" } | null;
} {
  const first = stages[0]?.value ?? 0;
  const metrics: FunnelStageMetric[] = stages.map((s, i) => {
    const prev = i > 0 ? stages[i - 1]!.value : null;
    return {
      label: s.label,
      value: s.value,
      conversionFromPrev: prev != null && prev > 0 ? round((s.value / prev) * 100, 1) : null,
      dropOff: prev != null ? prev - s.value : null,
      dropOffPct: prev != null && prev > 0 ? round(((prev - s.value) / prev) * 100, 1) : null,
      conversionFromTop: first > 0 ? round((s.value / first) * 100, 1) : 0,
    };
  });

  const worst = metrics
    .filter((m) => m.dropOffPct != null)
    .sort((a, b) => (b.dropOffPct ?? 0) - (a.dropOffPct ?? 0))[0];

  const last = stages[stages.length - 1]?.value ?? 0;
  return {
    stages: metrics,
    overallConversion: first > 0 ? round((last / first) * 100, 2) : 0,
    bottleneck:
      worst && worst.dropOffPct != null
        ? {
            label: worst.label,
            dropOffPct: worst.dropOffPct,
            dropOff: worst.dropOff ?? 0,
            severity:
              worst.dropOffPct > 70 ? "critical" : worst.dropOffPct > 50 ? "significant" : "moderate",
          }
        : null,
  };
}

function round(n: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}
