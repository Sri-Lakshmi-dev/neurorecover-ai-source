import { KeyEvent } from "./ksFeatures";
import { clip, mean, median, stdSample } from "./math";
import {
  MouseEventRecord,
  SPIRAL_REF,
  TARGETS,
  mouseFeatures,
} from "./msFeatures";

/** Exact port of neurorecover-main (1)/src/fusion/index.py `SIGN`. */
export const NEURO_SIGN: Record<string, number> = {
  ms_time_to_target_mean: +1,
  ms_time_to_target_cv: +1,
  ms_path_eff_mean: -1,
  ms_nj_mean: +1,
  ms_nj_cv: +1,
  ms_overshoot_mean: +1,
  ms_submove_mean: +1,
  ms_endpoint_err_mean: +1,
  ms_click_dwell_mean: +1,
  ms_click_dwell_cv: +1,
  ms_pause_mean: +1,
  ms_vel_mean: -1,
  ms_vel_cv: +1,
  ms_spiral_dev_mean: +1,
  ms_spiral_dev_cv: +1,
  ms_spiral_nj: +1,
  ms_spiral_tremor: +1,
  ms_asym_x: +1,
};

/** Exact port of neurorecover-main (1)/src/fusion/index.py `DOMAINS`. */
export const NEURO_DOMAINS: Record<string, string[]> = {
  mouse_smooth: [
    "ms_nj_mean",
    "ms_nj_cv",
    "ms_submove_mean",
    "ms_spiral_nj",
    "ms_spiral_tremor",
    "ms_pause_mean",
  ],
  mouse_accuracy: [
    "ms_path_eff_mean",
    "ms_overshoot_mean",
    "ms_endpoint_err_mean",
    "ms_spiral_dev_mean",
    "ms_spiral_dev_cv",
    "ms_time_to_target_mean",
    "ms_time_to_target_cv",
  ],
  mouse_other: [
    "ms_vel_mean",
    "ms_vel_cv",
    "ms_click_dwell_mean",
    "ms_click_dwell_cv",
    "ms_asym_x",
  ],
};

export const DEFAULT_DOMAIN_WEIGHTS: Record<string, number> = {
  mouse_smooth: 1.0,
  mouse_accuracy: 1.0,
  mouse_other: 1.0,
};

/** Exact port of neurorecover-main (1)/pipeline/run_pipeline.py `FEATURE_LABELS`. */
export const MOUSE_FEATURE_LABELS: Record<string, string> = {
  ms_time_to_target_mean: "Target acquisition speed",
  ms_time_to_target_cv: "Target timing consistency",
  ms_path_eff_mean: "Cursor path straightness",
  ms_nj_mean: "Movement smoothness (normalized jerk)",
  ms_nj_cv: "Movement smoothness consistency",
  ms_overshoot_mean: "Target overshoot control",
  ms_submove_mean: "Corrective submovements",
  ms_endpoint_err_mean: "Click endpoint precision",
  ms_click_dwell_mean: "Mouse click hold duration",
  ms_click_dwell_cv: "Click duration consistency",
  ms_pause_mean: "Mid-movement hesitation pauses",
  ms_vel_mean: "Peak movement velocity",
  ms_vel_cv: "Movement velocity consistency",
  ms_spiral_dev_mean: "Spiral tracing accuracy",
  ms_spiral_dev_cv: "Spiral tracing steadiness",
  ms_spiral_nj: "Spiral trace smoothness",
  ms_spiral_tremor: "4–12 Hz physiological tremor",
  ms_asym_x: "Directional speed asymmetry",
};

const ABS_FEATURES = new Set(["ks_asym_dwell", "ks_asym_cv", "ms_asym_x"]);

export type HandSide = "left" | "right";
export type NeuroBaselineMap = Record<string, { mean: number; std: number }>;

export interface NeuroSessionInput {
  user_id: string;
  session_id: string;
  received_at: string;
  hand?: HandSide | string;
  keys?: KeyEvent[];
  mouse?: MouseEventRecord[];
  /** Optional precomputed mouse features to avoid re-running Welch/DFT on unchanged rows. */
  mouse_features?: Record<string, number>;
  db_id?: string;
}

export interface HandFactorItem {
  feature: string;
  z: number;
  text: string;
}

export interface HandHistoryItem {
  session_id: string;
  db_id?: string;
  hand: HandSide;
  mri: number;
  delta_prev: number;
  received_at?: string;
}

export interface HandReport {
  ready: boolean;
  session_id: string;
  hand: HandSide;
  mri: number;
  delta_prev: number;
  day_status: string;
  trend_label: string;
  slope_per_week: number;
  baseline_ready: boolean;
  calib_count: number;
  domain_scores: Record<string, number>;
  top_factors: HandFactorItem[];
  history: HandHistoryItem[];
}

export interface UserMouseReport {
  user_id: string;
  hands: Partial<Record<HandSide, HandReport>>;
  left_mri: number | null;
  right_mri: number | null;
  hand_gap: number | null;
}

export interface NeuroSummary {
  ready: boolean;
  message?: string;
  latest_user?: string;
  user_ids?: string[];
  users?: Record<string, UserMouseReport>;
  // Backward-compatible flat fields for single-user summaries
  user_id?: string;
  session_id?: string;
  mri?: number;
  day_status?: string;
  trend_label?: string;
  slope_per_week?: number;
  baseline_ready?: boolean;
  top_factors?: HandFactorItem[];
  history?: { session_id: string; mri: number; received_at?: string }[];
}

export function normalizeHand(rawHand?: string | null): HandSide {
  const h = String(rawHand ?? "right").trim().toLowerCase();
  return h === "left" ? "left" : "right";
}

/** Extract mouse features (reusing cached map when present). */
export function extractNeuroSessionFeatures(session: NeuroSessionInput): {
  features: Record<string, number>;
} {
  const feats =
    session.mouse_features ??
    (session.mouse && session.mouse.length > 0
      ? mouseFeatures(session.mouse, TARGETS, SPIRAL_REF)
      : {});

  const clean: Record<string, number> = {};
  for (const [k, v] of Object.entries(feats)) {
    const num = Number(v);
    if (Number.isFinite(num)) {
      clean[k] = num;
    }
  }
  return { features: clean };
}

/** Exact port of neurorecover-main (1)/pipeline/run_pipeline.py `compute_pop_std`. */
export function computeMousePopStd(
  featureRows: Record<string, number>[]
): Record<string, number> {
  const cols = new Set<string>();
  for (const r of featureRows) {
    for (const k of Object.keys(r)) {
      if (k in NEURO_SIGN) cols.add(k);
    }
  }

  const popStd: Record<string, number> = {};
  for (const col of cols) {
    const vals = featureRows
      .map((r) => r[col])
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    if (vals.length > 1) {
      popStd[col] = stdSample(vals);
    } else if (vals.length === 1) {
      popStd[col] = Math.max(Math.abs(vals[0]) * 0.15, 1e-4);
    } else {
      popStd[col] = 1e-4;
    }
  }
  return popStd;
}

/** Exact port of neurorecover-main (1)/pipeline/run_pipeline.py `build_hand_baseline`. */
export function buildHandBaseline(
  handFeatureRows: Record<string, number>[]
): NeuroBaselineMap {
  // Session 1 acts as immediate baseline; locks to 5-session median once 5 sessions exist
  const calib =
    handFeatureRows.length >= 5
      ? handFeatureRows.slice(0, 5)
      : handFeatureRows.slice(0, 1);

  const cols = new Set<string>();
  for (const r of calib) {
    for (const k of Object.keys(r)) {
      if (k in NEURO_SIGN) cols.add(k);
    }
  }

  const baseline: NeuroBaselineMap = {};
  for (const col of cols) {
    const vals = calib
      .map((r) => r[col])
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    if (vals.length === 0) continue;
    baseline[col] = {
      mean: median(vals),
      std: vals.length > 1 ? stdSample(vals) : 0.0,
    };
  }
  return baseline;
}

/** Exact port of neurorecover-main (1)/src/fusion/index.py `compute_index`. */
export function computeIndex(
  features: Record<string, number>,
  baseline: NeuroBaselineMap,
  popStd: Record<string, number>,
  weights: Record<string, number> = DEFAULT_DOMAIN_WEIGHTS
) {
  const zs: Record<string, number> = {};
  for (const [j, rawX] of Object.entries(features)) {
    if (!(j in baseline) || !(j in NEURO_SIGN)) continue;
    let x = rawX;
    let bMean = baseline[j].mean;
    const bStd = baseline[j].std ?? 0.0;
    if (ABS_FEATURES.has(j)) {
      x = Math.abs(x);
      bMean = Math.abs(bMean);
    }
    const s = Math.max(bStd, 0.5 * (popStd[j] ?? 0.0), 1e-9);
    zs[j] = clip((NEURO_SIGN[j] * (x - bMean)) / s, -4, 4);
  }

  const domainScores: Record<string, number> = {};
  for (const [d, feats] of Object.entries(NEURO_DOMAINS)) {
    const vals = feats.filter((f) => f in zs).map((f) => zs[f]);
    if (vals.length) {
      domainScores[d] = mean(vals);
    }
  }

  const active = Object.entries(weights).filter(([d]) => d in domainScores);
  const totalW = active.reduce((acc, [, w]) => acc + w, 0);
  const z =
    totalW > 0
      ? active.reduce((acc, [d, w]) => acc + (w / totalW) * domainScores[d], 0)
      : 0.0;

  const top = Object.entries(zs)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, 3);
  const topFactors: [string, number, string][] = top.map(([f, v]) => {
    const zStr = `${v >= 0 ? "+" : ""}${v.toFixed(2)}`;
    return [
      f,
      v,
      `${f} is ${v > 0 ? "higher" : "lower"} than your baseline (z=${zStr})`,
    ];
  });

  return {
    index: clip(50.0 - 15.0 * z, 0.0, 100.0),
    domain_scores: domainScores,
    top_factors: topFactors,
  };
}

/** Exact port of neurorecover-main (1)/src/fusion/trend.py `day_change`. */
export function dayChange(mriHistory: number[], calibMri: number[]) {
  if (mriHistory.length === 0) {
    return {
      status: "stable",
      current: null,
      baseline: null,
      threshold: null,
    };
  }
  const current = mriHistory[mriHistory.length - 1];
  const previous = mriHistory.slice(0, -1).slice(-3);
  const b = previous.length ? mean(previous) : current;
  const sem = Math.max(calibMri.length > 1 ? stdSample(calibMri) : 0.0, 2.0);
  const threshold = 1.96 * Math.sqrt(2.0) * sem;
  const delta = current - b;
  const status =
    delta > threshold
      ? "improved"
      : delta < -threshold
      ? "declined"
      : "stable";
  return { status, current, baseline: b, delta, threshold };
}

/** Exact port of neurorecover-main (1)/src/fusion/trend.py `trend_slope`. */
export function trendSlope(mriHistory: number[], days: number[]) {
  if (mriHistory.length !== days.length || mriHistory.length < 2) {
    return {
      slope_per_week: 0.0,
      ci_low: 0.0,
      ci_high: 0.0,
      label: "stable",
      ewma: [...mriHistory],
    };
  }
  const maxD = Math.max(...days);
  const cutoff = maxD - 14.0;
  const y: number[] = [];
  const d: number[] = [];
  for (let i = 0; i < days.length; i++) {
    if (days[i] >= cutoff) {
      y.push(mriHistory[i]);
      d.push(days[i]);
    }
  }
  if (y.length < 2) {
    return {
      slope_per_week: 0.0,
      ci_low: 0.0,
      ci_high: 0.0,
      label: "stable",
      ewma: [...y],
    };
  }

  const dMean = mean(d);
  const yMean = mean(y);
  const x = d.map((v) => v - dMean);
  const denom = x.reduce((acc, v) => acc + v * v, 0);
  const slope =
    denom > 0
      ? x.reduce((acc, xi, i) => acc + xi * (y[i] - yMean), 0) / denom
      : 0.0;
  const slopeWeek = slope * 7.0;
  const n = y.length;
  let margin = 0.0;
  if (n > 2 && denom > 0) {
    const residSum = y.reduce(
      (acc, yi, i) => acc + (yi - (yMean + slope * x[i])) ** 2,
      0
    );
    const se = Math.sqrt(residSum / (n - 2) / denom);
    margin = 1.96 * se * 7.0;
  }
  const lo = slopeWeek - margin;
  const hi = slopeWeek + margin;
  const label = lo > 0 ? "improving" : hi < 0 ? "declining" : "stable";

  const ewma: number[] = [];
  let v = y[0];
  for (const val of y) {
    v = 0.3 * val + 0.7 * v;
    ewma.push(v);
  }
  return {
    slope_per_week: slopeWeek,
    ci_low: lo,
    ci_high: hi,
    label,
    ewma,
  };
}

/** Exact port of neurorecover-main (1)/pipeline/run_pipeline.py `score_hand_group`. */
export function scoreHandGroup(
  handSessions: {
    session_id: string;
    db_id?: string;
    hand: HandSide;
    received_at: string;
    timestampMs: number;
    features: Record<string, number>;
  }[],
  popStd: Record<string, number>
): HandReport {
  const sorted = [...handSessions].sort(
    (a, b) => a.timestampMs - b.timestampMs
  );
  const baseline = buildHandBaseline(sorted.map((s) => s.features));

  const mriList: number[] = [];
  const factorsList: [string, number, string][][] = [];
  let latestDomainScores: Record<string, number> = {};

  for (const row of sorted) {
    const res = computeIndex(row.features, baseline, popStd);
    mriList.push(Math.round(res.index * 10) / 10);
    factorsList.push(res.top_factors);
    latestDomainScores = res.domain_scores;
  }

  const calibCount = Math.min(sorted.length, 5);
  const calibMri = mriList.slice(0, calibCount);
  const t0 = sorted[0].timestampMs;
  const days = sorted.map((r) => (r.timestampMs - t0) / 86400000.0);

  const dc =
    mriList.length >= 2
      ? dayChange(mriList, calibMri)
      : { status: "baseline" };
  const ts =
    mriList.length >= 2
      ? trendSlope(mriList, days)
      : { label: "calibrating", slope_per_week: 0.0 };

  const history: HandHistoryItem[] = sorted.map((r, i) => {
    const prevMri = i > 0 ? mriList[i - 1] : mriList[i];
    const deltaPrev = Math.round((mriList[i] - prevMri) * 10) / 10;
    return {
      session_id: String(r.session_id),
      db_id: r.db_id,
      hand: r.hand,
      mri: mriList[i],
      delta_prev: deltaPrev,
      received_at: r.received_at,
    };
  });

  const cleanFactors: HandFactorItem[] = [];
  if (mriList.length >= 2) {
    for (const [f, z] of factorsList[factorsList.length - 1] ?? []) {
      const label = MOUSE_FEATURE_LABELS[f] ?? f;
      const direction =
        z > 0 ? "declined vs. baseline" : "improved vs. baseline";
      cleanFactors.push({
        feature: f,
        z: Math.round(z * 100) / 100,
        text: `${label} ${direction}`,
      });
    }
  }

  const latest = sorted[sorted.length - 1];
  return {
    ready: true,
    session_id: String(latest.session_id),
    hand: latest.hand,
    mri: mriList[mriList.length - 1],
    delta_prev: history[history.length - 1].delta_prev,
    day_status: dc.status,
    trend_label: ts.label,
    slope_per_week: Math.round(ts.slope_per_week * 100) / 100,
    baseline_ready: sorted.length >= 5,
    calib_count: calibCount,
    domain_scores: latestDomainScores,
    top_factors: cleanFactors,
    history,
  };
}

/**
 * Exact port of neurorecover-main (1)/pipeline/run_pipeline.py `main`
 * producing independent per-user and per-hand reports (`left_mri`, `right_mri`, `hand_gap`).
 */
export function runNeuroPipeline(
  sessions: NeuroSessionInput[],
  targetUserId?: string
): NeuroSummary {
  if (!sessions.length) {
    return {
      ready: false,
      message: "No sessions recorded yet.",
    };
  }

  const parsed = sessions.map((s) => {
    const { features } = extractNeuroSessionFeatures(s);
    const ts = Date.parse(s.received_at);
    return {
      user_id: String(s.user_id || "u1").trim() || "u1",
      session_id: String(s.session_id || "").trim(),
      db_id: s.db_id,
      hand: normalizeHand(s.hand),
      received_at: s.received_at,
      timestampMs: Number.isFinite(ts) ? ts : 0,
      features,
    };
  });

  const popStd = computeMousePopStd(parsed.map((r) => r.features));

  const byUser = new Map<string, typeof parsed>();
  for (const row of parsed) {
    const arr = byUser.get(row.user_id) ?? [];
    arr.push(row);
    byUser.set(row.user_id, arr);
  }

  const users: Record<string, UserMouseReport> = {};
  for (const [uid, userRows] of Array.from(byUser.entries()).sort((a, b) =>
    a[0].localeCompare(b[0])
  )) {
    const hands: Partial<Record<HandSide, HandReport>> = {};
    for (const h of ["left", "right"] as const) {
      const handRows = userRows.filter((r) => r.hand === h);
      if (handRows.length > 0) {
        hands[h] = scoreHandGroup(handRows, popStd);
      }
    }

    const leftMri = hands.left ? hands.left.mri : null;
    const rightMri = hands.right ? hands.right.mri : null;
    const handGap =
      leftMri !== null && rightMri !== null
        ? Math.round(Math.abs(leftMri - rightMri) * 10) / 10
        : null;

    users[uid] = {
      user_id: uid,
      hands,
      left_mri: leftMri,
      right_mri: rightMri,
      hand_gap: handGap,
    };
  }

  const sortedByTime = [...parsed].sort(
    (a, b) => a.timestampMs - b.timestampMs
  );
  const latestUser =
    targetUserId && users[targetUserId]
      ? targetUserId
      : sortedByTime[sortedByTime.length - 1].user_id;

  const activeUserReport = users[latestUser];
  const preferredHand: HandReport | undefined =
    activeUserReport?.hands.right ?? activeUserReport?.hands.left;

  return {
    ready: true,
    latest_user: latestUser,
    user_ids: Object.keys(users).sort(),
    users,
    user_id: latestUser,
    session_id: preferredHand?.session_id,
    mri: preferredHand?.mri,
    day_status: preferredHand?.day_status,
    trend_label: preferredHand?.trend_label,
    slope_per_week: preferredHand?.slope_per_week,
    baseline_ready: preferredHand?.baseline_ready,
    top_factors: preferredHand?.top_factors ?? [],
    history:
      preferredHand?.history.map((h) => ({
        session_id: h.session_id,
        mri: h.mri,
        received_at: h.received_at,
      })) ?? [],
  };
}
