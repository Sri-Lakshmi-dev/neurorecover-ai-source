import { cvPop, mean, stdPop } from "./math";

export interface KeyEvent {
  key: string;
  t_down: number;
  t_up: number;
}

export interface KeystrokeSessionInput {
  user_id?: string;
  session_id?: string;
  keys: KeyEvent[];
  mouse?: unknown[];
}

export interface KeystrokeRow {
  hand: "L" | "R";
  hold_ms: number;
  latency_ms: number;
  flight_ms: number;
}

const LEFT_KEYS = new Set("qwertasdfgzxcvb".split(""));
const RIGHT_KEYS = new Set("yuiophjklnm".split(""));

function entropy(arr: number[], bins = 20): number {
  if (arr.length < 10) return 0;
  let min = Infinity;
  let max = -Infinity;
  for (const v of arr) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (max === min) return 0;
  const hist = new Array<number>(bins).fill(0);
  const width = (max - min) / bins;
  for (const v of arr) {
    let idx = Math.floor((v - min) / width);
    if (idx >= bins) idx = bins - 1;
    if (idx < 0) idx = 0;
    hist[idx]++;
  }
  const total = hist.reduce((a, b) => a + b, 0);
  if (total === 0) return 0;
  let ent = 0;
  for (const count of hist) {
    if (count > 0) {
      const p = count / total;
      ent -= p * Math.log2(p);
    }
  }
  return ent;
}

function asym(a: number, b: number): number {
  return a + b > 0 ? (b - a) / (a + b) : 0;
}

/** Exact port of Motor_Monitor/src/keystrokes/live.py `keys_to_table`. */
export function keysToTable(keys: KeyEvent[]): KeystrokeRow[] {
  const sorted = [...keys].sort((a, b) => a.t_down - b.t_down);
  const rows: KeystrokeRow[] = [];
  let prev: KeyEvent | null = null;

  for (const k of sorted) {
    const hold = k.t_up - k.t_down;
    const latency = prev !== null ? k.t_down - prev.t_down : Number.NaN;
    const flight = prev !== null ? k.t_down - prev.t_up : Number.NaN;
    const ch = k.key;
    const hand: "L" | "R" | null = LEFT_KEYS.has(ch)
      ? "L"
      : RIGHT_KEYS.has(ch)
      ? "R"
      : null;
    if (hand !== null && hold > 0 && hold < 2000) {
      rows.push({ hand, hold_ms: hold, latency_ms: latency, flight_ms: flight });
    }
    prev = k;
  }
  return rows;
}

/** Exact port of Motor_Monitor/src/keystrokes/ks_features.py `keystroke_features`. */
export function keystrokeFeatures(rows: KeystrokeRow[]): Record<string, number> {
  const f: Record<string, number> = {};
  const hold = rows.map((r) => r.hold_ms);
  const left = rows.filter((r) => r.hand === "L").map((r) => r.hold_ms);
  const right = rows.filter((r) => r.hand === "R").map((r) => r.hold_ms);
  const flight = rows
    .map((r) => r.flight_ms)
    .filter((v) => Number.isFinite(v) && v > -500 && v < 3000);
  const lat = rows
    .map((r) => r.latency_ms)
    .filter((v) => Number.isFinite(v) && v > 0 && v < 3000);

  for (const [name, arr] of [
    ["L", left],
    ["R", right],
  ] as const) {
    f[`ks_dwell_mean_${name}`] = arr.length ? mean(arr) : 0;
    f[`ks_dwell_std_${name}`] = arr.length ? stdPop(arr) : 0;
    f[`ks_dwell_cv_${name}`] = arr.length ? cvPop(arr) : 0;
  }

  f["ks_dwell_mean_all"] = mean(hold);
  f["ks_dwell_cv_all"] = cvPop(hold);
  f["ks_dwell_entropy"] = entropy(hold);
  f["ks_asym_dwell"] = asym(f["ks_dwell_mean_L"], f["ks_dwell_mean_R"]);
  f["ks_asym_cv"] = asym(f["ks_dwell_cv_L"], f["ks_dwell_cv_R"]);

  f["ks_flight_mean"] = flight.length ? mean(flight) : 0;
  f["ks_flight_std"] = flight.length ? stdPop(flight) : 0;
  f["ks_flight_cv"] = flight.length ? cvPop(flight.map((v) => Math.abs(v))) : 0;
  f["ks_latency_mean"] = lat.length ? mean(lat) : 0;
  f["ks_latency_std"] = lat.length ? stdPop(lat) : 0;
  f["ks_latency_cv"] = lat.length ? cvPop(lat) : 0;

  const n = hold.length;
  const third = Math.max(Math.floor(n / 3), 1);
  const first = hold.slice(0, third);
  const last = hold.slice(n - third);
  f["ks_fatigue_dwell"] = (mean(last) - mean(first)) / mean(hold);
  f["ks_n_keys"] = n;

  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(f)) {
    out[k] = Number.isFinite(v) ? v : 0;
  }
  return out;
}

/** Exact port of Motor_Monitor/src/keystrokes/live.py `live_features`. */
export function liveFeatures(
  session: KeystrokeSessionInput
): { features?: Record<string, number>; error?: string } {
  const table = keysToTable(session.keys || []);
  if (table.length < 100) {
    return {
      error: `Only ${table.length} usable letters. Type at least 100.`,
    };
  }
  return { features: keystrokeFeatures(table) };
}
