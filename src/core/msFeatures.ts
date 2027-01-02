import { extractMouseTrialMetrics } from "../modules/mouse-rehab/mouseDynamics";
import type { RawPointerSample } from "../modules/mouse-rehab/types";
import { cvSample, mean, median, stdSample } from "./math";

export interface TargetSpec {
  id: number;
  cx: number;
  cy: number;
  r: number;
}

export interface SpiralPoint {
  x: number;
  y: number;
}

export interface MouseEventRecord {
  x: number;
  y: number;
  t: number;
  type: string;
  task?: string;
  target_id?: number;
}

export const TARGETS: Record<number, [number, number, number]> = {
  0: [120, 180, 24],
  1: [260, 180, 24],
  2: [400, 180, 24],
  3: [540, 180, 24],
  4: [120, 320, 24],
  5: [260, 320, 24],
  6: [400, 320, 24],
  7: [540, 320, 24],
  8: [120, 460, 24],
  9: [260, 460, 24],
  10: [400, 460, 24],
  11: [540, 460, 24],
};

export const SPIRAL_REF: [number, number][] = Array.from(
  { length: 180 },
  (_, i) => [
    320 + (8 + 3 * i) * Math.cos(i / 8),
    320 + (8 + 3 * i) * Math.sin(i / 8),
  ]
);

const RESAMPLE_HZ = 60.0;
const EPS = 1e-9;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function estimatePollHz(events: MouseEventRecord[]): number {
  const sorted = events
    .filter((e) => Number.isFinite(e.t))
    .slice()
    .sort((a, b) => a.t - b.t);
  const dts: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1];
    const b = sorted[i];
    if (!a || !b) continue;
    const dt = b.t - a.t;
    if (dt >= 1 && dt <= 250) dts.push(dt);
  }
  if (dts.length === 0) return 60;
  const medDt = median(dts);
  return Math.round(clamp(1000 / Math.max(2, medDt), 15, 500));
}

function sanitizeSamples(points: RawPointerSample[]): RawPointerSample[] {
  const finite = points
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.t))
    .slice()
    .sort((a, b) => a.t - b.t);
  const deduped: RawPointerSample[] = [];
  for (const pt of finite) {
    const prev = deduped[deduped.length - 1];
    if (!prev || pt.t - prev.t >= 1) deduped.push(pt);
  }
  return deduped;
}

function resample60(points: RawPointerSample[]): { pts: RawPointerSample[]; stepSec: number } {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return { pts: [], stepSec: 1 / RESAMPLE_HZ };
  const durationMs = last.t - first.t;
  const desiredStepMs = 1000 / RESAMPLE_HZ;
  const stepMs = durationMs / desiredStepMs > 6000 ? durationMs / 6000 : desiredStepMs;
  const out: RawPointerSample[] = [];
  let j = 0;
  for (let t = first.t; t <= last.t + 1e-6; t += stepMs) {
    while (j + 1 < points.length) {
      const next = points[j + 1];
      if (next && next.t < t) j++;
      else break;
    }
    const p0 = points[j];
    const p1 = points[j + 1];
    if (!p0) break;
    if (!p1 || p1.t <= p0.t) {
      out.push({ x: p0.x, y: p0.y, t });
    } else {
      const alpha = clamp((t - p0.t) / (p1.t - p0.t), 0, 1);
      out.push({
        x: p0.x + (p1.x - p0.x) * alpha,
        y: p0.y + (p1.y - p0.y) * alpha,
        t,
      });
    }
  }
  return { pts: out, stepSec: stepMs / 1000 };
}

function smoothPass(points: RawPointerSample[]): RawPointerSample[] {
  if (points.length < 3) return points;
  const out: RawPointerSample[] = [];
  for (let i = 0; i < points.length; i++) {
    const cur = points[i];
    if (!cur) continue;
    if (i === 0 || i === points.length - 1) {
      out.push(cur);
      continue;
    }
    const prev = points[i - 1];
    const next = points[i + 1];
    if (!prev || !next) {
      out.push(cur);
      continue;
    }
    out.push({
      x: 0.25 * prev.x + 0.5 * cur.x + 0.25 * next.x,
      y: 0.25 * prev.y + 0.5 * cur.y + 0.25 * next.y,
      t: cur.t,
    });
  }
  return out;
}

function smooth1D(arr: number[]): number[] {
  if (arr.length < 3) return arr;
  return arr.map((v, i) => {
    if (i === 0 || i === arr.length - 1) return v;
    const prev = arr[i - 1] ?? v;
    const next = arr[i + 1] ?? v;
    return 0.25 * prev + 0.5 * v + 0.25 * next;
  });
}

function gradient(arr: number[], dt: number): number[] {
  const n = arr.length;
  const out = new Array<number>(n).fill(0);
  if (n < 2) return out;
  out[0] = ((arr[1] ?? 0) - (arr[0] ?? 0)) / dt;
  out[n - 1] = ((arr[n - 1] ?? 0) - (arr[n - 2] ?? 0)) / dt;
  for (let i = 1; i < n - 1; i++) {
    out[i] = ((arr[i + 1] ?? 0) - (arr[i - 1] ?? 0)) / (2 * dt);
  }
  return out;
}

function dimensionlessJerkSpiral(pts: RawPointerSample[], stepSec: number): number {
  if (pts.length < 6) return 0;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  let pathLen = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (a && b) pathLen += Math.hypot(b.x - a.x, b.y - a.y);
  }
  const first = pts[0];
  const last = pts[pts.length - 1];
  const durSec = first && last ? Math.max((last.t - first.t) / 1000, EPS) : EPS;
  if (pathLen < 10) return 0;

  const vx = gradient(xs, stepSec);
  const vy = gradient(ys, stepSec);
  const ax = gradient(vx, stepSec);
  const ay = gradient(vy, stepSec);
  const jx = gradient(ax, stepSec);
  const jy = gradient(ay, stepSec);
  let jerkSqInt = 0;
  for (let i = 0; i < jx.length; i++) {
    const jxi = jx[i] ?? 0;
    const jyi = jy[i] ?? 0;
    jerkSqInt += (jxi * jxi + jyi * jyi) * stepSec;
  }
  return (durSec ** 5 / (pathLen * pathLen + EPS)) * jerkSqInt;
}

function spectralBandRatio3to12(
  signal: number[],
  stepSec: number,
  rawPollHz: number,
  durSec: number
): number | null {
  if (rawPollHz < 24 || durSec < 1.0 || signal.length < 16) return null;
  const n = signal.length;
  const mu = mean(signal);
  const win = signal.map((v, i) => (v - mu) * 0.5 * (1 - Math.cos((2 * Math.PI * i) / Math.max(1, n - 1))));
  const maxFreq = Math.min(12.0, rawPollHz / 2 - 0.5);
  let totalPower = 0;
  let bandPower = 0;
  for (let f = 0.5; f <= maxFreq + 1e-6; f += 0.5) {
    let re = 0;
    let im = 0;
    const omega = 2 * Math.PI * f * stepSec;
    for (let i = 0; i < n; i++) {
      const s = win[i] ?? 0;
      re += s * Math.cos(omega * i);
      im -= s * Math.sin(omega * i);
    }
    const power = re * re + im * im;
    totalPower += power;
    if (f >= 3.0 && f <= 12.0) bandPower += power;
  }
  if (totalPower <= EPS) return null;
  return clamp(bandPower / totalPower, 0, 1);
}

interface MovementSummaryRow {
  timeMs: number;
  pathEff: number;
  dj: number;
  overshootTotal: number;
  submove: number;
  dwellSec: number | null;
  pauseSec: number;
  meanSpeed: number;
  velCv: number;
  endpointRatio: number;
}

function targetFeatures(
  events: MouseEventRecord[],
  targets: Record<number, [number, number, number]>,
  rawPollHz: number
): Record<string, number> {
  const byTarget = new Map<number, MouseEventRecord[]>();
  for (const e of events) {
    if (e.task !== "target_click") continue;
    const tid = e.target_id;
    if (tid === undefined || tid === null || !(tid in targets)) continue;
    const arr = byTarget.get(tid) ?? [];
    arr.push(e);
    byTarget.set(tid, arr);
  }

  const rows: MovementSummaryRow[] = [];
  for (const [tid, evsRaw] of byTarget.entries()) {
    const spec = targets[tid];
    if (!spec) continue;
    const [cx, cy, r] = spec;
    const evs = [...evsRaw].sort((a, b) => a.t - b.t);
    const moves = evs.filter((e) => e.type === "move");
    const downs = evs.filter((e) => e.type === "down");
    const ups = evs.filter((e) => e.type === "up");
    if (moves.length < 2) continue;

    const firstMove = moves[0];
    const lastMove = moves[moves.length - 1];
    if (!firstMove || !lastMove) continue;
    const clickT = downs[0]?.t ?? lastMove.t;
    const rawSamples: RawPointerSample[] = moves
      .filter((e) => e.t <= clickT)
      .map((e) => ({ x: e.x, y: e.y, t: e.t }));
    if (downs[0]) rawSamples.push({ x: downs[0].x, y: downs[0].y, t: downs[0].t });
    if (rawSamples.length < 4) continue;

    const startPt = rawSamples[0];
    if (!startPt) continue;

    const res = extractMouseTrialMetrics(
      rawSamples,
      {
        startX: startPt.x,
        startY: startPt.y,
        targetX: cx,
        targetY: cy,
        targetRadiusPx: r,
        shownAtMs: startPt.t,
      },
      {
        resampleHz: RESAMPLE_HZ,
        onsetThresholdPx: 6,
        rawPollHz,
      }
    );
    if (!res.valid) continue;

    const down0 = downs[0];
    const up0 = ups[0];
    const dwellRaw = down0 && up0 ? (up0.t - down0.t) / 1000.0 : null;
    const dwellSec = dwellRaw !== null && dwellRaw >= 0 && dwellRaw <= 5.0 ? dwellRaw : null;

    rows.push({
      timeMs: res.movementTimeMs,
      pathEff: res.pathEfficiency,
      dj: res.dimensionlessJerk,
      overshootTotal: res.overshootCount + res.reentryCount,
      submove: res.submovementCount,
      dwellSec,
      pauseSec: res.pauseCount > 0 ? res.totalPauseMs / res.pauseCount / 1000.0 : 0.0,
      meanSpeed: res.meanSpeedPxS,
      velCv: res.velocityCv,
      endpointRatio: res.clickOffsetPx / (r + EPS),
    });
  }

  if (rows.length === 0) return {};

  const out: Record<string, number> = {};
  const timeVals = rows.map((r) => r.timeMs);
  out["ms_time_to_target_mean"] = mean(timeVals);
  out["ms_time_to_target_cv"] = cvSample(timeVals, EPS);

  const njVals = rows.map((r) => r.dj);
  out["ms_nj_mean"] = mean(njVals);
  out["ms_nj_cv"] = cvSample(njVals, EPS);

  const dwellVals = rows.map((r) => r.dwellSec).filter((d): d is number => d !== null);
  if (dwellVals.length) {
    out["ms_click_dwell_mean"] = mean(dwellVals);
    out["ms_click_dwell_cv"] = cvSample(dwellVals, EPS);
  }

  out["ms_path_eff_mean"] = mean(rows.map((r) => r.pathEff));
  out["ms_overshoot_mean"] = mean(rows.map((r) => r.overshootTotal));
  out["ms_submove_mean"] = mean(rows.map((r) => r.submove));
  out["ms_endpoint_err_mean"] = mean(rows.map((r) => r.endpointRatio));
  out["ms_pause_mean"] = mean(rows.map((r) => r.pauseSec));
  out["ms_vel_mean"] = mean(rows.map((r) => r.meanSpeed));
  out["ms_vel_cv"] = mean(rows.map((r) => r.velCv));
  return out;
}

function spiralFeatures(
  events: MouseEventRecord[],
  spiralRef: [number, number][],
  rawPollHz: number
): Record<string, number> {
  const moves = events
    .filter((e) => e.task === "spiral" && e.type === "move")
    .map((e) => ({ x: e.x, y: e.y, t: e.t }));
  const clean = sanitizeSamples(moves);
  if (clean.length < 6 || spiralRef.length < 3) return {};

  const { pts: resampled, stepSec } = resample60(clean);
  const smoothed = smoothPass(smoothPass(resampled));
  if (smoothed.length < 6) return {};

  const absDist: number[] = [];
  const signedDist: number[] = [];
  for (const p of smoothed) {
    let bestJ = 0;
    let bestD2 = Infinity;
    for (let j = 0; j < spiralRef.length; j++) {
      const refPt = spiralRef[j];
      if (!refPt) continue;
      const dx = p.x - refPt[0];
      const dy = p.y - refPt[1];
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestJ = j;
      }
    }
    const rBest = spiralRef[bestJ];
    const rPrev = spiralRef[Math.max(0, bestJ - 1)];
    const rNext = spiralRef[Math.min(spiralRef.length - 1, bestJ + 1)];
    const dist = Math.sqrt(bestD2);
    absDist.push(dist);

    if (rBest && rPrev && rNext) {
      const tx = rNext[0] - rPrev[0];
      const ty = rNext[1] - rPrev[1];
      const tLen = Math.hypot(tx, ty);
      if (tLen > EPS) {
        const nx = -ty / tLen;
        const ny = tx / tLen;
        signedDist.push((p.x - rBest[0]) * nx + (p.y - rBest[1]) * ny);
      } else {
        signedDist.push(dist);
      }
    } else {
      signedDist.push(dist);
    }
  }

  const meanDist = mean(absDist);
  const out: Record<string, number> = {
    ms_spiral_dev_mean: meanDist,
    ms_spiral_dev_cv: absDist.length > 1 ? stdSample(absDist) / (meanDist + EPS) : 0.0,
    ms_spiral_nj: dimensionlessJerkSpiral(smoothed, stepSec),
  };

  // Signed radial error velocity avoids frequency-doubling from rectified speed
  const smoothedSigned = smooth1D(signedDist);
  const radialVel = gradient(smoothedSigned, stepSec);
  const first = smoothed[0];
  const last = smoothed[smoothed.length - 1];
  const durSec = first && last ? Math.max((last.t - first.t) / 1000, 0) : 0;
  const tremorRatio = spectralBandRatio3to12(radialVel, stepSec, rawPollHz, durSec);
  if (tremorRatio !== null) {
    out["ms_spiral_tremor"] = tremorRatio;
  }
  return out;
}

function asymmetry(events: MouseEventRecord[]): Record<string, number> {
  // Prefer target_click reaches so spiral geometry does not bias left/right speed
  const targetMoves = events.filter((e) => e.task === "target_click" && e.type === "move");
  const pool = targetMoves.length >= 4 ? targetMoves : events.filter((e) => e.type === "move");
  const evs = [...pool].sort((a, b) => a.t - b.t);
  if (evs.length < 4) return {};

  const right: number[] = [];
  const left: number[] = [];
  for (let i = 0; i < evs.length - 1; i++) {
    const a = evs[i];
    const b = evs[i + 1];
    if (!a || !b) continue;
    const dt = (b.t - a.t) / 1000.0;
    if (dt < 0.001 || dt > 0.5) continue;
    const dx = b.x - a.x;
    if (Math.abs(dx) < 1) continue;
    const v = Math.hypot(dx, b.y - a.y) / dt;
    if (dx > 0) right.push(v);
    else left.push(v);
  }
  if (right.length < 2 || left.length < 2) return {};
  const vr = median(right);
  const vl = median(left);
  return { ms_asym_x: Math.abs((vr - vl) / (vr + vl + EPS)) };
}

/** Validate that a mouse session contains enough target and/or spiral events to score. */
export function validateMouseSession(
  events: MouseEventRecord[]
): { ok: boolean; error?: string } {
  if (!Array.isArray(events) || events.length < 4) {
    return { ok: false, error: "Too few mouse events recorded." };
  }
  const targetMoves = events.filter(
    (e) => e.task === "target_click" && e.type === "move"
  ).length;
  const spiralMoves = events.filter(
    (e) => e.task === "spiral" && e.type === "move"
  ).length;
  if (targetMoves < 2 && spiralMoves < 2) {
    return {
      ok: false,
      error: "Session must include target-click or spiral movement events.",
    };
  }
  return { ok: true };
}

/** Extract calibrated, smoothed mouse kinematics, accuracy, and spiral oscillation proxy features. */
export function mouseFeatures(
  events: MouseEventRecord[],
  targets: Record<number, [number, number, number]> = TARGETS,
  spiralRef: [number, number][] = SPIRAL_REF
): Record<string, number> {
  if (!events || events.length === 0) return {};
  const rawPollHz = estimatePollHz(events);
  const out: Record<string, number> = {
    ...targetFeatures(events, targets, rawPollHz),
    ...spiralFeatures(events, spiralRef, rawPollHz),
    ...asymmetry(events),
  };
  for (const k of Object.keys(out)) {
    const num = Number(out[k]);
    if (Number.isFinite(num)) {
      out[k] = num;
    } else {
      delete out[k];
    }
  }
  return out;
}