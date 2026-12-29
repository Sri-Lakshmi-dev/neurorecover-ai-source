import { cvSample, mean, stdSample } from "./math";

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

const FS = 100.0;
const EPS = 1e-9;

interface WelchCacheEntry {
  win: number[];
  winSqSum: number;
  cosTable: Float64Array[];
  sinTable: Float64Array[];
}

const welchCache = new Map<number, WelchCacheEntry>();

function getWelchTables(nperseg: number): WelchCacheEntry {
  const cached = welchCache.get(nperseg);
  if (cached) return cached;

  // SciPy get_window('hann', nperseg) uses periodic Hann window (fftbins=True)
  const win = new Array<number>(nperseg);
  let winSqSum = 0;
  for (let i = 0; i < nperseg; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / nperseg));
    win[i] = w;
    winSqSum += w * w;
  }

  const nFreqs = Math.floor(nperseg / 2) + 1;
  const cosTable = new Array<Float64Array>(nFreqs);
  const sinTable = new Array<Float64Array>(nFreqs);
  for (let k = 0; k < nFreqs; k++) {
    const c = new Float64Array(nperseg);
    const s = new Float64Array(nperseg);
    const angleBase = (-2 * Math.PI * k) / nperseg;
    for (let n = 0; n < nperseg; n++) {
      const ang = angleBase * n;
      c[n] = Math.cos(ang);
      s[n] = Math.sin(ang);
    }
    cosTable[k] = c;
    sinTable[k] = s;
  }

  const entry = { win, winSqSum, cosTable, sinTable };
  welchCache.set(nperseg, entry);
  return entry;
}

function interp1d(xNew: number[], xp: number[], fp: number[]): number[] {
  const out = new Array<number>(xNew.length);
  let j = 0;
  for (let i = 0; i < xNew.length; i++) {
    const x = xNew[i];
    if (x <= xp[0]) {
      out[i] = fp[0];
      continue;
    }
    if (x >= xp[xp.length - 1]) {
      out[i] = fp[fp.length - 1];
      continue;
    }
    while (j < xp.length - 2 && xp[j + 1] < x) {
      j++;
    }
    const x0 = xp[j];
    const x1 = xp[j + 1];
    const dx = x1 - x0;
    const t = dx > 0 ? (x - x0) / dx : 0;
    out[i] = fp[j] + t * (fp[j + 1] - fp[j]);
  }
  return out;
}

function resample(
  points: [number, number, number][]
): { x: number[]; y: number[]; t: number[] } | null {
  if (points.length < 2) return null;
  const sorted = [...points].sort((a, b) => a[2] - b[2]);
  const tRaw = sorted.map((p) => p[2]);
  const xRaw = sorted.map((p) => p[0]);
  const yRaw = sorted.map((p) => p[1]);
  const t0 = tRaw[0];
  const tEnd = tRaw[tRaw.length - 1];
  if (tEnd - t0 <= 0) return null;

  const n = Math.max(2, Math.round(((tEnd - t0) / 1000.0) * FS) + 1);
  const tn = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    tn[i] = t0 + ((tEnd - t0) * i) / (n - 1);
  }
  const x = interp1d(tn, tRaw, xRaw);
  const y = interp1d(tn, tRaw, yRaw);
  const t = tn.map((val) => (val - t0) / 1000.0);
  return { x, y, t };
}

function gradient(arr: number[], dt: number): number[] {
  const n = arr.length;
  const out = new Array<number>(n);
  if (n < 2) return out.fill(0);
  out[0] = (arr[1] - arr[0]) / dt;
  out[n - 1] = (arr[n - 1] - arr[n - 2]) / dt;
  for (let i = 1; i < n - 1; i++) {
    out[i] = (arr[i + 1] - arr[i - 1]) / (2 * dt);
  }
  return out;
}

function trapezoidDx(y: number[], dx: number): number {
  if (y.length < 2) return 0;
  let sum = 0;
  for (let i = 0; i < y.length - 1; i++) {
    sum += 0.5 * (y[i] + y[i + 1]) * dx;
  }
  return sum;
}

function trapezoidXY(y: number[], x: number[]): number {
  if (y.length < 2) return 0;
  let sum = 0;
  for (let i = 0; i < y.length - 1; i++) {
    sum += 0.5 * (y[i] + y[i + 1]) * (x[i + 1] - x[i]);
  }
  return sum;
}

function kinematics(x: number[], y: number[]) {
  const dt = 1.0 / FS;
  const vx = gradient(x, dt);
  const vy = gradient(y, dt);
  const ax = gradient(vx, dt);
  const ay = gradient(vy, dt);
  const jx = gradient(ax, dt);
  const jy = gradient(ay, dt);
  const speed = vx.map((v, i) => Math.hypot(v, vy[i]));
  return { vx, vy, speed, jx, jy };
}

function normalisedJerk(x: number[], y: number[], t: number[]): number {
  if (x.length < 4) return 0.0;
  const { speed, jx, jy } = kinematics(x, y);
  const T = Math.max(t[t.length - 1] - t[0], EPS);
  let vmax = 0;
  for (const s of speed) if (s > vmax) vmax = s;
  if (vmax <= EPS) return 0.0;
  const j2 = jx.map((v, i) => v * v + jy[i] * jy[i]);
  const integ = trapezoidDx(j2, 1.0 / FS);
  return ((T ** 3) / (vmax ** 2 + EPS)) * integ;
}

function findPeaksWithProminence(arr: number[], minProminence: number): number[] {
  const n = arr.length;
  if (n < 3) return [];
  const candidates: number[] = [];
  let i = 1;
  while (i < n - 1) {
    if (arr[i - 1] < arr[i]) {
      let iAhead = i + 1;
      while (iAhead < n && arr[iAhead] === arr[i]) {
        iAhead++;
      }
      if (iAhead < n && arr[iAhead] < arr[i]) {
        candidates.push(Math.floor((i + iAhead - 1) / 2));
      }
      i = iAhead;
    } else {
      i++;
    }
  }
  const peaks: number[] = [];
  for (const p of candidates) {
    const val = arr[p];
    let leftMin = val;
    for (let k = p - 1; k >= 0; k--) {
      if (arr[k] > val) break;
      if (arr[k] < leftMin) leftMin = arr[k];
    }
    let rightMin = val;
    for (let k = p + 1; k < n; k++) {
      if (arr[k] > val) break;
      if (arr[k] < rightMin) rightMin = arr[k];
    }
    const prom = val - Math.max(leftMin, rightMin);
    if (prom >= minProminence) {
      peaks.push(p);
    }
  }
  return peaks;
}

interface MovementRow {
  time: number;
  path_eff: number;
  nj: number;
  overshoot: number;
  submove: number;
  dwell: number | null;
  pause: number;
  speeds: number[];
  endpoint: number;
}

function movementFeatures(
  points: [number, number, number][],
  target: [number, number, number]
): MovementRow | null {
  const [cx, cy, r] = target;
  const res = resample(points);
  if (!res) return null;
  const { x, y, t } = res;
  const { speed } = kinematics(x, y);
  const dt = 1.0 / FS;

  let pathLen = 0;
  for (let i = 0; i < x.length - 1; i++) {
    pathLen += Math.hypot(x[i + 1] - x[i], y[i + 1] - y[i]);
  }
  const straight = Math.hypot(x[x.length - 1] - x[0], y[y.length - 1] - y[0]);
  const T = Math.max(t[t.length - 1] - t[0], EPS);
  let vmax = 0;
  for (const s of speed) if (s > vmax) vmax = s;

  const peaks = findPeaksWithProminence(speed, Math.max(0.1 * vmax, EPS));
  const dist = x.map((xi, idx) => Math.hypot(xi - cx, y[idx] - cy));
  const inside = dist.map((d) => d <= r);

  let overshoot = 0;
  let wasInside = false;
  let leftAfterInside = false;
  for (const flag of inside) {
    if (flag && !wasInside) {
      if (leftAfterInside) overshoot += 1;
      wasInside = true;
      leftAfterInside = false;
    } else if (!flag && wasInside) {
      wasInside = false;
      leftAfterInside = true;
    }
  }

  const pauses: number[] = [];
  if (vmax > EPS) {
    const slow = speed.map((s) => s < 0.05 * vmax);
    let start: number | null = null;
    for (let idx = 0; idx < slow.length; idx++) {
      if (slow[idx] && start === null) {
        start = idx;
      } else if (!slow[idx] && start !== null) {
        const dur = (idx - start) * dt;
        if (dur > 0.1) pauses.push(dur);
        start = null;
      }
    }
    if (start !== null) {
      const dur = (slow.length - start) * dt;
      if (dur > 0.1) pauses.push(dur);
    }
  }

  return {
    time: T * 1000.0,
    path_eff: straight / (pathLen + EPS),
    nj: normalisedJerk(x, y, t),
    overshoot,
    submove: peaks.length,
    dwell: null,
    pause: pauses.length ? mean(pauses) : 0.0,
    speeds: speed,
    endpoint: dist[dist.length - 1] / (r + EPS),
  };
}

function targetFeatures(
  events: MouseEventRecord[],
  targets: Record<number, [number, number, number]>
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

  const rows: MovementRow[] = [];
  for (const [tid, evsRaw] of byTarget.entries()) {
    const evs = [...evsRaw].sort((a, b) => a.t - b.t);
    const moves = evs.filter((e) => e.type === "move");
    const downs = evs.filter((e) => e.type === "down");
    const ups = evs.filter((e) => e.type === "up");
    if (moves.length < 2) continue;

    const clickT = downs.length ? downs[0].t : moves[moves.length - 1].t;
    const pts: [number, number, number][] = moves
      .filter((e) => e.t <= clickT)
      .map((e) => [e.x, e.y, e.t]);
    if (downs.length) {
      pts.push([downs[0].x, downs[0].y, downs[0].t]);
    }
    if (pts.length < 2) continue;

    const row = movementFeatures(pts, targets[tid]);
    if (!row) continue;
    if (downs.length && ups.length) {
      row.dwell = (ups[0].t - downs[0].t) / 1000.0;
    }
    rows.push(row);
  }

  if (rows.length === 0) return {};

  const out: Record<string, number> = {};
  const timeVals = rows.map((r) => r.time);
  out["ms_time_to_target_mean"] = mean(timeVals);
  out["ms_time_to_target_cv"] = cvSample(timeVals, EPS);

  const njVals = rows.map((r) => r.nj);
  out["ms_nj_mean"] = mean(njVals);
  out["ms_nj_cv"] = cvSample(njVals, EPS);

  const dwellVals = rows
    .map((r) => r.dwell)
    .filter((d): d is number => d !== null);
  if (dwellVals.length) {
    out["ms_click_dwell_mean"] = mean(dwellVals);
    out["ms_click_dwell_cv"] = cvSample(dwellVals, EPS);
  }

  out["ms_path_eff_mean"] = mean(rows.map((r) => r.path_eff));
  out["ms_overshoot_mean"] = mean(rows.map((r) => r.overshoot));
  out["ms_submove_mean"] = mean(rows.map((r) => r.submove));
  out["ms_endpoint_err_mean"] = mean(rows.map((r) => r.endpoint));
  out["ms_pause_mean"] = mean(rows.map((r) => r.pause));

  const allSpeeds: number[] = [];
  for (const r of rows) {
    for (const s of r.speeds) allSpeeds.push(s);
  }
  const mSpeed = mean(allSpeeds);
  out["ms_vel_mean"] = mSpeed;
  out["ms_vel_cv"] =
    allSpeeds.length > 1 ? stdSample(allSpeeds) / (mSpeed + EPS) : 0.0;
  return out;
}

function welchPsd(
  signal: number[],
  fs: number,
  nperseg: number
): { freqs: number[]; pxx: number[] } {
  const noverlap = Math.floor(nperseg / 2);
  const step = Math.max(1, nperseg - noverlap);
  const { win, winSqSum, cosTable, sinTable } = getWelchTables(nperseg);

  const nFreqs = Math.floor(nperseg / 2) + 1;
  const pxx = new Array<number>(nFreqs).fill(0);
  const xw = new Float64Array(nperseg);
  let nSegs = 0;

  for (let start = 0; start + nperseg <= signal.length; start += step) {
    let segSum = 0;
    for (let i = 0; i < nperseg; i++) segSum += signal[start + i];
    const segMean = segSum / nperseg;
    for (let i = 0; i < nperseg; i++) {
      xw[i] = (signal[start + i] - segMean) * win[i];
    }

    for (let k = 0; k < nFreqs; k++) {
      let re = 0;
      let im = 0;
      const cosK = cosTable[k];
      const sinK = sinTable[k];
      for (let n = 0; n < nperseg; n++) {
        re += xw[n] * cosK[n];
        im += xw[n] * sinK[n];
      }
      let mag2 = (re * re + im * im) / (fs * winSqSum);
      if (k > 0 && !(nperseg % 2 === 0 && k === nFreqs - 1)) {
        mag2 *= 2;
      }
      pxx[k] += mag2;
    }
    nSegs++;
  }

  if (nSegs > 0) {
    for (let k = 0; k < nFreqs; k++) pxx[k] /= nSegs;
  }

  const freqs = new Array<number>(nFreqs);
  for (let k = 0; k < nFreqs; k++) {
    freqs[k] = (k * fs) / nperseg;
  }
  return { freqs, pxx };
}

function spiralFeatures(
  events: MouseEventRecord[],
  spiralRef: [number, number][]
): Record<string, number> {
  const evs = events
    .filter((e) => e.task === "spiral")
    .sort((a, b) => a.t - b.t);
  const moves = evs.filter((e) => e.type === "move");
  if (moves.length < 2) return {};

  const res = resample(moves.map((e) => [e.x, e.y, e.t]));
  if (!res) return {};
  const { x, y, t } = res;

  const dist = new Array<number>(x.length);
  for (let i = 0; i < x.length; i++) {
    let minD2 = Infinity;
    for (let j = 0; j < spiralRef.length; j++) {
      const dx = x[i] - spiralRef[j][0];
      const dy = y[i] - spiralRef[j][1];
      const d2 = dx * dx + dy * dy;
      if (d2 < minD2) minD2 = d2;
    }
    dist[i] = Math.sqrt(minD2);
  }

  const meanDist = mean(dist);
  const out: Record<string, number> = {
    ms_spiral_dev_mean: meanDist,
    ms_spiral_dev_cv:
      dist.length > 1 ? stdSample(dist) / (meanDist + EPS) : 0.0,
    ms_spiral_nj: normalisedJerk(x, y, t),
  };

  const { speed } = kinematics(x, y);
  if (speed.length >= 16) {
    const nperseg = Math.min(256, speed.length);
    const { freqs, pxx } = welchPsd(speed, FS, nperseg);
    const total = trapezoidXY(pxx, freqs);
    const bandPxx: number[] = [];
    const bandFreqs: number[] = [];
    for (let i = 0; i < freqs.length; i++) {
      if (freqs[i] >= 4.0 && freqs[i] <= 12.0) {
        bandFreqs.push(freqs[i]);
        bandPxx.push(pxx[i]);
      }
    }
    const tremor =
      bandFreqs.length >= 2 ? trapezoidXY(bandPxx, bandFreqs) : 0.0;
    if (total > EPS) {
      out["ms_spiral_tremor"] = tremor / total;
    }
  }
  return out;
}

function asymmetry(events: MouseEventRecord[]): Record<string, number> {
  const evs = events
    .filter((e) => e.type === "move")
    .sort((a, b) => a.t - b.t);
  if (evs.length < 2) return {};
  const right: number[] = [];
  const left: number[] = [];
  for (let i = 0; i < evs.length - 1; i++) {
    const a = evs[i];
    const b = evs[i + 1];
    const dt = (b.t - a.t) / 1000.0;
    if (dt <= 0) continue;
    const dx = b.x - a.x;
    const v = Math.hypot(dx, b.y - a.y) / dt;
    if (dx > 0) right.push(v);
    else if (dx < 0) left.push(v);
  }
  if (!right.length || !left.length) return {};
  const vr = mean(right);
  const vl = mean(left);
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

/** Extract all 18 mouse kinematics, accuracy, and spiral tremor features. */
export function mouseFeatures(
  events: MouseEventRecord[],
  targets: Record<number, [number, number, number]> = TARGETS,
  spiralRef: [number, number][] = SPIRAL_REF
): Record<string, number> {
  if (!events || events.length === 0) return {};
  const out: Record<string, number> = {
    ...targetFeatures(events, targets),
    ...spiralFeatures(events, spiralRef),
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
