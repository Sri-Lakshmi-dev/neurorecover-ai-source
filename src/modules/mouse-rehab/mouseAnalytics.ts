// src/modules/mouse-rehab/mouseAnalytics.ts
// Pure mouse-only longitudinal trend analytics (Theil-Sen slope + MAD z-score + Isolation Forest).
// Zero keyboard dynamics. Designed for variable day-to-day motor-impaired sessions.

import type {
  MouseAlert,
  MouseAnalyticsReport,
  MouseAnomalyResult,
  MouseForecastPoint,
  MouseSessionPoint,
} from "./types";

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const roundTo = (v: number, decimals = 2): number => {
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
};

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  if (s.length % 2 === 1) return s[mid] ?? 0;
  return ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
}

function mad(values: number[], med?: number): number {
  if (values.length === 0) return 0;
  const m = med !== undefined ? med : median(values);
  return median(values.map((v) => Math.abs(v - m)));
}

function formatDateLabel(date: Date): string {
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cFactor(n: number): number {
  if (n <= 1) return 0;
  if (n === 2) return 1;
  const h = Math.log(n - 1) + 0.5772156649;
  return 2 * h - (2 * (n - 1)) / n;
}

interface IsoNode {
  leafSize?: number;
  splitDim?: number;
  splitVal?: number;
  left?: IsoNode;
  right?: IsoNode;
}

function buildIsoTree(
  rows: number[][],
  depth: number,
  maxDepth: number,
  rng: () => number
): IsoNode {
  const firstRow = rows[0];
  if (!firstRow || rows.length <= 1 || depth >= maxDepth) {
    return { leafSize: rows.length };
  }
  const dims = firstRow.length;
  const dim = Math.floor(rng() * dims);
  const col = rows.map((r) => r[dim] ?? 0);
  const minVal = Math.min(...col);
  const maxVal = Math.max(...col);
  if (maxVal - minVal < 1e-6) {
    return { leafSize: rows.length };
  }
  const splitVal = minVal + rng() * (maxVal - minVal);
  const leftRows: number[][] = [];
  const rightRows: number[][] = [];
  for (const r of rows) {
    if ((r[dim] ?? 0) < splitVal) leftRows.push(r);
    else rightRows.push(r);
  }
  if (leftRows.length === 0 || rightRows.length === 0) {
    return { leafSize: rows.length };
  }
  return {
    splitDim: dim,
    splitVal,
    left: buildIsoTree(leftRows, depth + 1, maxDepth, rng),
    right: buildIsoTree(rightRows, depth + 1, maxDepth, rng),
  };
}

function pathLength(node: IsoNode, point: number[], depth: number): number {
  if (node.leafSize !== undefined || node.splitDim === undefined || node.splitVal === undefined) {
    return depth + cFactor(node.leafSize ?? 0);
  }
  const val = point[node.splitDim] ?? 0;
  if (val < node.splitVal && node.left) return pathLength(node.left, point, depth + 1);
  if (node.right) return pathLength(node.right, point, depth + 1);
  return depth;
}

function runIsolationForest(sessions: MouseSessionPoint[]): MouseAnomalyResult {
  if (sessions.length < 6) {
    return {
      enabled: false,
      isAnomaly: false,
      anomalyScore: 0,
      reason: `Requires at least 6 mouse sessions (currently ${sessions.length}).`,
    };
  }
  const rows = sessions.map((s) => [s.overall, s.smoothness, s.accuracy, s.throughputBps, s.reentryAvg]);
  const latest = rows[rows.length - 1];
  if (!latest) {
    return { enabled: false, isAnomaly: false, anomalyScore: 0, reason: "Missing latest session." };
  }

  const rng = mulberry32(42108);
  const nTrees = 40;
  const subSize = Math.min(rows.length, 32);
  const maxDepth = Math.ceil(Math.log2(Math.max(2, subSize)));
  let totalPath = 0;

  for (let t = 0; t < nTrees; t++) {
    const sample = rows.slice();
    for (let i = sample.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = sample[i];
      const swp = sample[j];
      if (tmp && swp) {
        sample[i] = swp;
        sample[j] = tmp;
      }
    }
    const tree = buildIsoTree(sample.slice(0, subSize), 0, maxDepth, rng);
    totalPath += pathLength(tree, latest, 0);
  }

  const avgPath = totalPath / nTrees;
  const denom = cFactor(subSize);
  const anomalyScore = denom > 0 ? roundTo(Math.pow(2, -avgPath / denom), 3) : 0;
  return {
    enabled: true,
    isAnomaly: anomalyScore >= 0.6,
    anomalyScore,
    reason: null,
  };
}

export function analyzeMouseSessions(rawSessions: MouseSessionPoint[]): MouseAnalyticsReport {
  const sorted = rawSessions
    .filter((s) => Number.isFinite(s.overall) && !Number.isNaN(Date.parse(s.recordedAtIso)))
    .slice()
    .sort((a, b) => Date.parse(a.recordedAtIso) - Date.parse(b.recordedAtIso));

  const n = sorted.length;
  const history = sorted.map((s) => ({
    label: formatDateLabel(new Date(s.recordedAtIso)),
    overall: roundTo(clamp(s.overall, 0, 100), 1),
  }));
  const iso = runIsolationForest(sorted);

  if (n < 4) {
    return {
      status: "calibrating",
      confidence: "low",
      nSessions: n,
      slopePerWeek: 0,
      slopeCi95Wk: null,
      history,
      forecast: [],
      alerts: [],
      isolationForest: iso,
      message: "Collecting personal baseline - complete at least 4 mouse sessions to unlock trend forecasting.",
    };
  }

  const first = sorted[0];
  const last = sorted[n - 1];
  if (!first || !last) {
    return {
      status: "calibrating",
      confidence: "low",
      nSessions: 0,
      slopePerWeek: 0,
      slopeCi95Wk: null,
      history,
      forecast: [],
      alerts: [],
      isolationForest: iso,
      message: "No valid mouse session dates found.",
    };
  }

  const t0Ms = Date.parse(first.recordedAtIso);
  const days = sorted.map((s, idx) => {
    const rawDay = (Date.parse(s.recordedAtIso) - t0Ms) / 86400000;
    return rawDay > 0 || idx === 0 ? rawDay : idx * 0.01;
  });
  const scores = sorted.map((s) => clamp(s.overall, 0, 100));

  // Theil-Sen median slope (pts/week) - resistant to single pain/medication-off days
  const slopesPerDay: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dx = (days[j] ?? 0) - (days[i] ?? 0);
      if (dx > 0.01) {
        slopesPerDay.push(((scores[j] ?? 0) - (scores[i] ?? 0)) / dx);
      }
    }
  }
  slopesPerDay.sort((a, b) => a - b);
  const medSlopeDay = slopesPerDay.length > 0 ? median(slopesPerDay) : 0;
  const slopePerWeek = roundTo(medSlopeDay * 7, 2);

  let slopeCi95Wk: [number, number] | null = null;
  if (slopesPerDay.length >= 6) {
    const m = slopesPerDay.length;
    const varS = (n * (n - 1) * (2 * n + 5)) / 18;
    const cAlpha = 1.96 * Math.sqrt(varS);
    const loIdx = clamp(Math.floor((m - cAlpha) / 2), 0, m - 1);
    const hiIdx = clamp(Math.ceil((m + cAlpha) / 2) - 1, 0, m - 1);
    slopeCi95Wk = [
      roundTo((slopesPerDay[loIdx] ?? medSlopeDay) * 7, 2),
      roundTo((slopesPerDay[hiIdx] ?? medSlopeDay) * 7, 2),
    ];
  }

  const medX = median(days);
  const medY = median(scores);
  const residuals = days.map((x, i) => (scores[i] ?? 0) - (medY + medSlopeDay * (x - medX)));
  const sigmaRobust = Math.max(2.5, 1.4826 * mad(residuals));
  const sxx = Math.max(1, days.reduce((s, x) => s + (x - medX) ** 2, 0));

  const lastDay = days[n - 1] ?? 0;
  const lastDate = new Date(last.recordedAtIso);
  const forecast: MouseForecastPoint[] = [7, 14, 21].map((horizonDays) => {
    const xh = lastDay + horizonDays;
    const pred = clamp(medY + medSlopeDay * (xh - medX), 0, 100);
    const band = 1.96 * sigmaRobust * Math.sqrt(1 + 1 / n + ((xh - medX) ** 2) / sxx);
    const targetDate = new Date(lastDate);
    targetDate.setDate(lastDate.getDate() + horizonDays);
    return {
      horizonDays,
      dateLabel: formatDateLabel(targetDate),
      predicted: Math.round(pred),
      ciLow: Math.round(clamp(pred - band, 0, 100)),
      ciHigh: Math.round(clamp(pred + band, 0, 100)),
    };
  });

  // Modified z-score drop detection vs prior median/MAD
  const priorScores = scores.slice(0, -1);
  const currentScore = roundTo(scores[n - 1] ?? 0, 1);
  const priorMedian = roundTo(median(priorScores), 1);
  const priorScale = Math.max(2.5, 1.4826 * mad(priorScores, priorMedian));
  const modifiedZ = roundTo((currentScore - priorMedian) / priorScale, 2);

  const alerts: MouseAlert[] = [];
  if (modifiedZ <= -2.5) {
    alerts.push({
      severity: "high",
      label: "Substantial drop vs. personal median (check fatigue, pain, or hardware shift)",
      modifiedZ,
      current: currentScore,
      priorMedian,
    });
  } else if (modifiedZ <= -1.8) {
    alerts.push({
      severity: "moderate",
      label: "Mild dip vs. personal median",
      modifiedZ,
      current: currentScore,
      priorMedian,
    });
  }

  let status: MouseAnalyticsReport["status"] = "plateau";
  if (sigmaRobust >= 14) status = "high_volatility";
  else if (alerts.some((a) => a.severity === "high") || slopePerWeek <= -1.5) status = "declining";
  else if (slopePerWeek >= 1.2) status = "recovering";

  return {
    status,
    confidence: n >= 8 ? "moderate" : "low",
    nSessions: n,
    slopePerWeek,
    slopeCi95Wk,
    history,
    forecast,
    alerts,
    isolationForest: iso,
    message: null,
  };
}