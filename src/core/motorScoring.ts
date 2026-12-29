import { KeyEvent, liveFeatures } from "./ksFeatures";
import { clip, mean, varianceSample } from "./math";
import {
  DEFAULT_KS_POP_STD,
  DEFAULT_Z_THRESHOLDS,
  getThresholdForCount,
} from "./priors";

export interface ExerciseDef {
  id: string;
  name: string;
  rule: string;
  reps: number;
  sentences: string[];
  desc: string;
}

export interface MotorSessionRecord {
  id: number;
  ts: string;
  exercise: string;
  kind: string;
  file: string;
  n_keys: number;
  violations: number;
  features: Record<string, number>;
  /** Optional DB UUID when persisted in Supabase. */
  db_id?: string;
}

export interface MotorBaselineStats {
  n: number;
  usable: string[];
  means: Record<string, number>;
  stds: Record<string, number>;
}

export interface MotorScoringOptions {
  popStd?: Readonly<Record<string, number>> | null;
  thresholds?: Readonly<Record<number, number>>;
  exercise?: string;
}

const BOTH = [
  "the quick brown fox jumps over the lazy dog",
  "she sells sea shells by the sea shore",
  "pack my box with five dozen liquor jugs",
  "how vexingly quick daft zebras jump",
  "a good teacher can change a whole life",
];

const LEFT = [
  "we saw a great cat",
  "a sad bear ate a cabbage",
  "fast cars were at a street race",
  "a red tree was at a west street",
  "we were at a great street",
];

const RIGHT = [
  "you pull my pink pony",
  "oh my, join my union hill",
  "you hook my pink pony in",
  "oh my, join mum in pink hill",
  "hmm, you look unhappy",
];

export const EXERCISES: ExerciseDef[] = [
  {
    id: "both",
    name: "Both hands",
    rule: "both",
    reps: 5,
    sentences: BOTH,
    desc: "Type each sentence normally with both hands.",
  },
  {
    id: "left",
    name: "Left hand only",
    rule: "left",
    reps: 8,
    sentences: LEFT,
    desc: "Use only your left hand. Right-hand letters are blocked.",
  },
  {
    id: "right",
    name: "Right hand only",
    rule: "right",
    reps: 8,
    sentences: RIGHT,
    desc: "Use only your right hand. Left-hand letters are blocked.",
  },
  {
    id: "fatigue",
    name: "Endurance (long)",
    rule: "both",
    reps: 12,
    sentences: BOTH,
    desc: "A longer test with both hands. Shows tiring over time.",
  },
];

export const EX_BY_ID: Record<string, ExerciseDef> = Object.fromEntries(
  EXERCISES.map((e) => [e.id, e])
);

export const FEATS = [
  "ks_dwell_mean_L",
  "ks_dwell_mean_R",
  "ks_dwell_mean_all",
  "ks_dwell_cv_all",
  "ks_flight_mean",
  "ks_latency_mean",
  "ks_flight_cv",
  "ks_asym_dwell",
  "ks_fatigue_dwell",
];

export const DOMAINS: Record<string, string[]> = {
  timing: [
    "ks_dwell_mean_L",
    "ks_dwell_mean_R",
    "ks_dwell_mean_all",
    "ks_dwell_cv_all",
    "ks_flight_mean",
    "ks_latency_mean",
    "ks_flight_cv",
  ],
  symmetry: ["ks_asym_dwell"],
  fatigue: ["ks_fatigue_dwell"],
};

export const WEIGHTS: Record<string, number> = {
  timing: 0.75,
  symmetry: 0.15,
  fatigue: 0.1,
};

export const K_PRIOR = 3;
export const MAXREF = 5;

export const LABEL: Record<string, string> = {
  ks_dwell_mean_L: "Left-hand key hold time",
  ks_dwell_mean_R: "Right-hand key hold time",
  ks_dwell_mean_all: "Overall key hold time",
  ks_dwell_cv_all: "Overall hold time variability",
  ks_asym_dwell: "Left-right hold time gap",
  ks_flight_mean: "Time between keys",
  ks_flight_cv: "Variability of time between keys",
  ks_latency_mean: "Key-to-key latency",
  ks_fatigue_dwell: "Fatigue drift in the session",
};

/** Exact port of Motor_Monitor/app.py `compute_features`. */
export function computeFeatures(
  keys: KeyEvent[]
): { features: Record<string, number> | null; error: string | null } {
  const res = liveFeatures({
    user_id: "me",
    session_id: `s${Date.now()}`,
    keys,
    mouse: [],
  });
  if (res.error || !res.features) {
    return { features: null, error: res.error || "Feature extraction failed" };
  }
  const clean: Record<string, number> = {};
  for (const [k, v] of Object.entries(res.features)) {
    const num = Number(v);
    if (Number.isFinite(num)) {
      clean[k] = num;
    }
  }
  for (const k of ["ks_asym_dwell", "ks_asym_cv"]) {
    if (k in clean && Number.isFinite(clean[k])) {
      clean[k] = Math.abs(clean[k]);
    }
  }
  return { features: clean, error: null };
}

function getUsableFeatures(allSets: Record<string, number>[]): string[] {
  const isFiniteNum = (v: unknown): v is number =>
    typeof v === "number" && Number.isFinite(v);
  return FEATS.filter((f) => allSets.every((x) => f in x && isFiniteNum(x[f])));
}

/** Exact Motor_Monitor empirical-Bayes baseline computation. */
export function computeMotorBaseline(
  baseFeats: Record<string, number>[],
  pop: Readonly<Record<string, number>> | null = DEFAULT_KS_POP_STD
): MotorBaselineStats | null {
  const n = baseFeats.length;
  if (n === 0) return null;
  const usable = getUsableFeatures(baseFeats);
  if (usable.length === 0) return null;

  const means: Record<string, number> = {};
  const stds: Record<string, number> = {};
  for (const f of usable) {
    const vals = baseFeats.map((b) => b[f]);
    const mu = mean(vals);
    const p = pop && f in pop ? pop[f] : 0.15 * Math.abs(mu) + 0.02;
    const ownVar = n >= 2 ? varianceSample(vals) : 0.0;
    const nEff = Math.max(n - 1, 0);
    const variance = (nEff * ownVar + K_PRIOR * p * p) / (nEff + K_PRIOR);
    means[f] = mu;
    stds[f] = Math.max(Math.sqrt(variance), 1e-9) * Math.sqrt(1 + 1 / n);
  }
  return { n, usable, means, stds };
}

function statusOf(
  Zt: number,
  n: number,
  thresholds: Readonly<Record<number, number>>
): string {
  const thr = getThresholdForCount(n, thresholds);
  if (Zt > thr) return "declined";
  if (Zt < -thr) return "improved";
  return "normal";
}

function scoreOne(
  test: Record<string, number>,
  baseFeats: Record<string, number>[],
  pop: Readonly<Record<string, number>> | null,
  usable: string[],
  doms: Record<string, string[]>,
  weights: Record<string, number>
): { index: number; domainZ: Record<string, number>; z: Record<string, number> } {
  const n = baseFeats.length;
  const z: Record<string, number> = {};
  for (const f of usable) {
    const vals = baseFeats.map((b) => b[f]);
    const mu = mean(vals);
    const p = pop && f in pop ? pop[f] : 0.15 * Math.abs(mu) + 0.02;
    const ownVar = n >= 2 ? varianceSample(vals) : 0.0;
    const nEff = Math.max(n - 1, 0);
    const variance = (nEff * ownVar + K_PRIOR * p * p) / (nEff + K_PRIOR);
    const s = Math.max(Math.sqrt(variance), 1e-9) * Math.sqrt(1 + 1 / n);
    z[f] = clip((test[f] - mu) / s, -4, 4);
  }
  const domainZ: Record<string, number> = {};
  for (const [d, fs] of Object.entries(doms)) {
    domainZ[d] = mean(fs.map((f) => z[f]));
  }
  let overallZ = 0;
  for (const [d, w] of Object.entries(weights)) {
    overallZ += w * domainZ[d];
  }
  const index = clip(50 - 15 * overallZ, 0, 100);
  return { index, domainZ, z };
}

/** Exact port of Motor_Monitor/app.py `score_exercise`. */
export function scoreExercise(
  test: Record<string, number>,
  bases: Record<string, number>[],
  options: MotorScoringOptions = {}
): {
  index: number;
  status: string;
  reasons: string[];
  provisional: boolean;
} | null {
  const n = bases.length;
  if (n === 0) return null;

  const pop = options.popStd === undefined ? DEFAULT_KS_POP_STD : options.popStd;
  const thresholds = options.thresholds ?? DEFAULT_Z_THRESHOLDS;
  const usable = getUsableFeatures([...bases, test]);

  const doms: Record<string, string[]> = {};
  for (const [d, fs] of Object.entries(DOMAINS)) {
    const filtered = fs.filter((f) => usable.includes(f));
    if (filtered.length > 0) doms[d] = filtered;
  }
  if (Object.keys(doms).length === 0) return null;

  const tw = Object.keys(doms).reduce((acc, d) => acc + WEIGHTS[d], 0);
  const w: Record<string, number> = {};
  for (const d of Object.keys(doms)) {
    w[d] = WEIGHTS[d] / tw;
  }

  const { index, domainZ, z } = scoreOne(test, bases, pop, usable, doms, w);
  let Zt = 0;
  for (const d of Object.keys(w)) {
    Zt += w[d] * domainZ[d];
  }
  const top = Object.keys(z)
    .sort((a, b) => Math.abs(z[b]) - Math.abs(z[a]))
    .slice(0, 3);
  const reasons = top.map((f) => {
    const signStr = z[f] >= 0 ? `+${z[f].toFixed(1)}` : z[f].toFixed(1);
    return `${LABEL[f]} ${z[f] > 0 ? "higher" : "lower"} than before (${signStr} SD)`;
  });

  return {
    index: Math.round(index * 10) / 10,
    status: statusOf(Zt, n, thresholds),
    reasons,
    provisional: n < 3,
  };
}

export interface HistoryPoint {
  id: number;
  db_id?: string;
  n: number;
  ts: string;
  n_keys: number;
  violations: number;
  index: number | null;
  status: string | null;
  reasons: string[];
  delta_prev: number | null;
  provisional: boolean;
  kind: "baseline" | "session";
}

/** Exact port of Motor_Monitor/app.py `history_payload`. */
export function buildHistoryPayload(
  sessions: MotorSessionRecord[],
  ex: string,
  options: Omit<MotorScoringOptions, "exercise"> = {}
) {
  const rows = sessions
    .filter((r) => r.exercise === ex)
    .sort((a, b) => a.id - b.id);
  const feats = rows.map((r) => r.features);
  const thresholds = options.thresholds ?? DEFAULT_Z_THRESHOLDS;
  const pts: HistoryPoint[] = [];
  let last: number | null = null;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const p: HistoryPoint = {
      id: r.id,
      db_id: r.db_id,
      n: i + 1,
      ts: r.ts,
      n_keys: r.n_keys,
      violations: r.violations,
      index: null,
      status: null,
      reasons: [],
      delta_prev: null,
      provisional: false,
      kind: i === 0 ? "baseline" : "session",
    };
    if (i === 0) {
      p.index = 50.0;
      p.status = "baseline";
      p.reasons = ["First session: this is your starting reference."];
      last = 50.0;
    } else {
      const res = scoreExercise(feats[i], feats.slice(0, Math.min(i, MAXREF)), {
        ...options,
      });
      if (res) {
        p.index = res.index;
        p.status = res.status;
        p.reasons = res.reasons;
        p.provisional = res.provisional;
        p.delta_prev =
          last !== null ? Math.round((res.index - last) * 10) / 10 : null;
        last = res.index;
      }
    }
    pts.push(p);
  }

  const nRef = rows.length ? Math.max(1, Math.min(rows.length - 1, MAXREF)) : 1;
  const band = Math.round(15 * getThresholdForCount(nRef, thresholds) * 10) / 10;
  return { points: pts, count: rows.length, band, n_ref: nRef };
}

export interface OverallPoint {
  id: number;
  ts: string;
  exercise: string;
  name: string;
  index: number;
  status: string | null;
  smooth?: number;
}

/** Exact port of Motor_Monitor/app.py `api_overall`. */
export function buildOverallPayload(
  sessions: MotorSessionRecord[],
  options: Omit<MotorScoringOptions, "exercise"> = {}
): {
  points: OverallPoint[];
  overall_now: number | null;
  latest: Record<string, number>;
} {
  const pts: OverallPoint[] = [];
  const latest: Record<string, number> = {};

  for (const e of EXERCISES) {
    const h = buildHistoryPayload(sessions, e.id, options);
    for (const p of h.points) {
      if (p.kind !== "baseline" && p.index !== null) {
        pts.push({
          id: p.id,
          ts: p.ts,
          exercise: e.id,
          name: e.name,
          index: p.index,
          status: p.status,
        });
        latest[e.id] = p.index;
      }
    }
  }

  pts.sort((a, b) => a.id - b.id);
  let s: number | null = null;
  for (const p of pts) {
    s = s === null ? p.index : 0.4 * p.index + 0.6 * s;
    p.smooth = Math.round(s * 10) / 10;
  }

  const latestVals = Object.values(latest);
  const overallNow = latestVals.length
    ? Math.round(
        (latestVals.reduce((a, b) => a + b, 0) / latestVals.length) * 10
      ) / 10
    : null;

  return { points: pts, overall_now: overallNow, latest };
}
