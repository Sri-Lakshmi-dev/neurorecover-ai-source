export interface TimedScorePoint {
  recordedAt: string;
  score: number;
}

export interface SpikeAlert {
  label: string;
  zScore: number;
  severity: "moderate" | "high";
  current: number;
  priorMedian: number;
}

export interface IsolationForestResult {
  enabled: boolean;
  reason?: string;
  isAnomaly: boolean;
  anomalyScore: number | null;
  featuresUsed: string[];
}

export interface ForecastPoint {
  horizonDays: number;
  date: string;
  predicted: number;
  ciLow: number;
  ciHigh: number;
}

export interface TrajectoryForecast {
  status:
    | "calibrating"
    | "insufficient_span"
    | "recovering"
    | "stable_plateau"
    | "declining"
    | "high_volatility";
  confidence: "low" | "moderate" | "higher";
  message?: string;
  spanDays: number;
  slopePerWeek: number;
  slopeCi95Wk: [number, number] | null;
  points: ForecastPoint[];
}

export interface ModalityAnalytics {
  modality: string;
  nSessions: number;
  alerts: SpikeAlert[];
  isolationForest: IsolationForestResult;
  forecast: TrajectoryForecast;
  history: { label: string; score: number }[];
}

// Two-sided 95% Student-t critical values for df = 1..30
const T_CRIT_95 = [
  12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228,
  2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086,
  2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042,
];

function tCrit95(df: number): number {
  if (df <= 0) return 1.96;
  if (df <= 30) return T_CRIT_95[df - 1];
  return 1.96;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function mean(arr: number[]): number {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}

function sampleStd(arr: number[]): number {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  const ss = arr.reduce((acc, v) => acc + (v - m) ** 2, 0);
  return Math.sqrt(ss / (arr.length - 1));
}

function median(arr: number[]): number {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

function modifiedZ(value: number, history: number[]): number {
  const med = median(history);
  const absDevs = history.map((v) => Math.abs(v - med));
  const mad = median(absDevs);
  if (mad > 1e-6) {
    return (0.6745 * (value - med)) / mad;
  }
  const sd = Math.max(sampleStd(history), 1e-4);
  return (value - med) / sd;
}

// Seeded LCG PRNG so Isolation Forest scores are reproducible
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

interface IsoNode {
  leaf: boolean;
  size: number;
  feature?: number;
  threshold?: number;
  left?: IsoNode;
  right?: IsoNode;
}

function cFactor(n: number): number {
  if (n <= 1) return 0;
  if (n === 2) return 1;
  return 2 * (Math.log(n - 1) + 0.5772156649) - (2 * (n - 1)) / n;
}

function buildIsoTree(
  rows: number[][],
  depth: number,
  maxDepth: number,
  rng: () => number
): IsoNode {
  if (depth >= maxDepth || rows.length <= 1) {
    return { leaf: true, size: rows.length };
  }
  const dims = rows[0].length;
  const feature = Math.floor(rng() * dims);
  let minV = Infinity;
  let maxV = -Infinity;
  for (const r of rows) {
    if (r[feature] < minV) minV = r[feature];
    if (r[feature] > maxV) maxV = r[feature];
  }
  if (maxV - minV <= 1e-9) {
    return { leaf: true, size: rows.length };
  }
  const threshold = minV + rng() * (maxV - minV);
  const leftRows = rows.filter((r) => r[feature] < threshold);
  const rightRows = rows.filter((r) => r[feature] >= threshold);
  if (!leftRows.length || !rightRows.length) {
    return { leaf: true, size: rows.length };
  }
  return {
    leaf: false,
    size: rows.length,
    feature,
    threshold,
    left: buildIsoTree(leftRows, depth + 1, maxDepth, rng),
    right: buildIsoTree(rightRows, depth + 1, maxDepth, rng),
  };
}

function pathLength(pt: number[], node: IsoNode, depth: number): number {
  if (node.leaf || node.feature === undefined || node.threshold === undefined) {
    return depth + cFactor(node.size);
  }
  return pt[node.feature] < node.threshold
    ? pathLength(pt, node.left!, depth + 1)
    : pathLength(pt, node.right!, depth + 1);
}

function runIsolationForest(
  points: { day: number; score: number }[]
): IsolationForestResult {
  if (points.length < 8) {
    return {
      enabled: false,
      reason: `Needs 8+ sessions (${points.length}/8)`,
      isAnomaly: false,
      anomalyScore: null,
      featuresUsed: [],
    };
  }

  const featureNames = ["score", "delta_prev", "days_gap"];
  const rawMatrix: number[][] = points.map((p, i) => [
    p.score,
    i === 0 ? 0 : p.score - points[i - 1].score,
    i === 0 ? 0 : Math.max(0, p.day - points[i - 1].day),
  ]);

  // Train strictly on prior sessions (exclude latest)
  const histRaw = rawMatrix.slice(0, -1);
  const curRaw = rawMatrix[rawMatrix.length - 1];

  const keepIdx: number[] = [];
  const means: number[] = [];
  const stds: number[] = [];
  for (let col = 0; col < featureNames.length; col++) {
    const colVals = histRaw.map((r) => r[col]);
    const sd = sampleStd(colVals);
    if (sd > 1e-6) {
      keepIdx.push(col);
      means.push(mean(colVals));
      stds.push(sd);
    }
  }
  if (keepIdx.length === 0) {
    return {
      enabled: false,
      reason: "Insufficient variation across prior sessions",
      isAnomaly: false,
      anomalyScore: null,
      featuresUsed: [],
    };
  }

  const XHist = histRaw.map((r) => keepIdx.map((ci, k) => (r[ci] - means[k]) / stds[k]));
  const XCur = keepIdx.map((ci, k) => (curRaw[ci] - means[k]) / stds[k]);

  const nTrees = 60;
  const subSize = Math.min(XHist.length, 64);
  const maxDepth = Math.max(1, Math.ceil(Math.log2(subSize)));
  const rng = createRng(42);

  let totalPath = 0;
  for (let t = 0; t < nTrees; t++) {
    const sample: number[][] = [];
    for (let i = 0; i < subSize; i++) {
      sample.push(XHist[Math.floor(rng() * XHist.length)]);
    }
    const tree = buildIsoTree(sample, 0, maxDepth, rng);
    totalPath += pathLength(XCur, tree, 0);
  }

  const avgPath = totalPath / nTrees;
  const denom = cFactor(subSize);
  const anomalyScore = denom > 0 ? Math.pow(2, -avgPath / denom) : 0.5;

  return {
    enabled: true,
    isAnomaly: anomalyScore >= 0.6,
    anomalyScore: Number(anomalyScore.toFixed(3)),
    featuresUsed: keepIdx.map((ci) => featureNames[ci]),
  };
}

export function analyzeModalitySeries(
  modality: string,
  rawSeries: TimedScorePoint[]
): ModalityAnalytics {
  const cleaned = rawSeries
    .filter((p) => Number.isFinite(p.score) && !Number.isNaN(Date.parse(p.recordedAt)))
    .map((p) => ({ ms: Date.parse(p.recordedAt), recordedAt: p.recordedAt, score: p.score }))
    .sort((a, b) => a.ms - b.ms);

  if (cleaned.length === 0) {
    return {
      modality,
      nSessions: 0,
      alerts: [],
      isolationForest: {
        enabled: false,
        reason: "No sessions recorded yet",
        isAnomaly: false,
        anomalyScore: null,
        featuresUsed: [],
      },
      forecast: {
        status: "calibrating",
        confidence: "low",
        message: "Need at least 3 sessions to estimate a trajectory.",
        spanDays: 0,
        slopePerWeek: 0,
        slopeCi95Wk: null,
        points: [],
      },
      history: [],
    };
  }

  const t0 = cleaned[0].ms;
  const pts = cleaned.map((p) => ({
    day: (p.ms - t0) / 86400000,
    score: p.score,
    ms: p.ms,
  }));

  // 1. Acute Modified Z-score alerts (needs >= 4 sessions)
  const alerts: SpikeAlert[] = [];
  if (pts.length >= 4) {
    const histScores = pts.slice(Math.max(0, pts.length - 11), -1).map((p) => p.score);
    const curScore = pts[pts.length - 1].score;
    const zDrop = -modifiedZ(curScore, histScores);
    if (zDrop >= 2.0) {
      alerts.push({
        label: `Sudden ${modality} score drop`,
        zScore: Number(zDrop.toFixed(2)),
        severity: zDrop >= 3.0 ? "high" : "moderate",
        current: Number(curScore.toFixed(1)),
        priorMedian: Number(median(histScores).toFixed(1)),
      });
    }

    const deltas = pts.slice(1).map((p, i) => Math.abs(p.score - pts[i].score));
    if (deltas.length >= 4) {
      const priorDeltas = deltas.slice(0, -1);
      const curDelta = deltas[deltas.length - 1];
      const zSwing = modifiedZ(curDelta, priorDeltas);
      if (zSwing >= 2.5 && curDelta >= 6) {
        alerts.push({
          label: `Abrupt ${modality} volatility / fatigue swing`,
          zScore: Number(zSwing.toFixed(2)),
          severity: zSwing >= 3.5 ? "high" : "moderate",
          current: Number(curDelta.toFixed(1)),
          priorMedian: Number(median(priorDeltas).toFixed(1)),
        });
      }
    }
  }

  // 2. Multivariate Isolation Forest (needs >= 8 sessions)
  const isolationForest = runIsolationForest(pts);

  // 3. Recovery trajectory forecast (7 / 14 / 30 days)
  const spanDays = pts[pts.length - 1].day;
  let forecast: TrajectoryForecast;

  if (pts.length < 3) {
    forecast = {
      status: "calibrating",
      confidence: "low",
      message: `Complete ${3 - pts.length} more session(s) to unlock forecasting.`,
      spanDays: Number(spanDays.toFixed(2)),
      slopePerWeek: 0,
      slopeCi95Wk: null,
      points: [],
    };
  } else if (spanDays < 1.0) {
    forecast = {
      status: "insufficient_span",
      confidence: "low",
      message: `Sessions span ${(spanDays * 24).toFixed(1)}h — record across 1+ full day for weekly forecasting.`,
      spanDays: Number(spanDays.toFixed(2)),
      slopePerWeek: 0,
      slopeCi95Wk: null,
      points: [],
    };
  } else {
    const n = pts.length;
    const xs = pts.map((p) => p.day);
    const ys = pts.map((p) => p.score);
    const xBar = mean(xs);
    const yBar = mean(ys);
    const sxx = xs.reduce((acc, x) => acc + (x - xBar) ** 2, 0);
    const sxy = xs.reduce((acc, x, i) => acc + (x - xBar) * (ys[i] - yBar), 0);
    const slopeDay = sxx > 1e-9 ? sxy / sxx : 0;
    const intercept = yBar - slopeDay * xBar;

    const sse = xs.reduce((acc, x, i) => acc + (ys[i] - (intercept + slopeDay * x)) ** 2, 0);
    const sErr = Math.sqrt(sse / Math.max(n - 2, 1));
    const tCrit = tCrit95(n - 2);
    const slopeSe = sxx > 1e-9 ? sErr / Math.sqrt(sxx) : 0;
    const slopeLoWk = (slopeDay - tCrit * slopeSe) * 7;
    const slopeHiWk = (slopeDay + tCrit * slopeSe) * 7;
    const slopeWk = slopeDay * 7;

    let status: TrajectoryForecast["status"] = "stable_plateau";
    if (sampleStd(ys) > 12 && slopeLoWk <= 0 && slopeHiWk >= 0) {
      status = "high_volatility";
    } else if (slopeLoWk > 0) {
      status = "recovering";
    } else if (slopeHiWk < 0) {
      status = "declining";
    }

    const confidence: TrajectoryForecast["confidence"] =
      n >= 10 && spanDays >= 14 ? "higher" : n >= 5 && spanDays >= 7 ? "moderate" : "low";

    const lastDay = xs[xs.length - 1];
    const lastMs = pts[pts.length - 1].ms;
    const forecastPoints: ForecastPoint[] = [7, 14, 30].map((horizon) => {
      const xStar = lastDay + horizon;
      const pred = intercept + slopeDay * xStar;
      const sePred = sErr * Math.sqrt(1 + 1 / n + ((xStar - xBar) ** 2) / Math.max(sxx, 1e-9));
      const margin = tCrit * sePred;
      return {
        horizonDays: horizon,
        date: new Date(lastMs + horizon * 86400000).toISOString().slice(0, 10),
        predicted: Number(clamp(pred, 0, 100).toFixed(1)),
        ciLow: Number(clamp(pred - margin, 0, 100).toFixed(1)),
        ciHigh: Number(clamp(pred + margin, 0, 100).toFixed(1)),
      };
    });

    forecast = {
      status,
      confidence,
      spanDays: Number(spanDays.toFixed(2)),
      slopePerWeek: Number(slopeWk.toFixed(2)),
      slopeCi95Wk: [Number(slopeLoWk.toFixed(2)), Number(slopeHiWk.toFixed(2))],
      points: forecastPoints,
    };
  }

  return {
    modality,
    nSessions: cleaned.length,
    alerts,
    isolationForest,
    forecast,
    history: cleaned.map((p) => ({
      label: p.recordedAt.slice(5, 10),
      score: Number(p.score.toFixed(1)),
    })),
  };
}