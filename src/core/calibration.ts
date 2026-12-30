export type InputDeviceType = "mouse" | "trackpad" | "touch" | "stylus";

export interface CalibrationSweepPoint {
  x: number;
  y: number;
  t: number;
}

export interface CalibrationSweep {
  moves: CalibrationSweepPoint[];
}

export interface CalibrationKeySample {
  dwellMs: number;
  flightMs: number | null;
}

export interface CalibrationResult {
  completed: boolean;
  skipped: boolean;
  deviceType: InputDeviceType;
  screenW: number;
  screenH: number;
  dpr: number;
  canvasW: number;
  canvasH: number;
  pollHzEst: number;
  lowPollWarning: boolean;
  sweepSpeedPxPerSec: number;
  gainRatio: number;
  diagRatio: number;
  calibDwellMs: number | null;
  calibFlightMs: number | null;
  completedAt: string;
}

const REF_SWEEP_PX_S = 550;
const REF_CANVAS_DIAG = Math.hypot(900, 600);
const STORAGE_PREFIX = "neurorecover_calib_v1_";

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function mean(arr: number[]): number {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}

export function computeCalibration(params: {
  deviceType: InputDeviceType;
  screenW: number;
  screenH: number;
  dpr: number;
  canvasW: number;
  canvasH: number;
  sweeps: CalibrationSweep[];
  keys: CalibrationKeySample[];
  skipped?: boolean;
}): CalibrationResult {
  const speeds: number[] = [];
  const pollDts: number[] = [];

  for (const sw of params.sweeps) {
    const pts = sw.moves;
    if (pts.length < 2) continue;
    const durS = (pts[pts.length - 1].t - pts[0].t) / 1000;
    if (durS > 0.05) {
      const dist = Math.hypot(
        pts[pts.length - 1].x - pts[0].x,
        pts[pts.length - 1].y - pts[0].y
      );
      speeds.push(dist / durS);
    }
    for (let i = 1; i < pts.length; i++) {
      const dt = pts[i].t - pts[i - 1].t;
      if (dt >= 1 && dt <= 250) pollDts.push(dt);
    }
  }

  const sweepSpeed = speeds.length ? mean(speeds) : REF_SWEEP_PX_S;
  const gainRatio = Number(clamp(sweepSpeed / REF_SWEEP_PX_S, 0.35, 3.0).toFixed(3));
  const diagRatio = Number(
    clamp(Math.hypot(params.canvasW || 900, params.canvasH || 600) / REF_CANVAS_DIAG, 0.5, 2.0).toFixed(3)
  );
  const pollHzEst = pollDts.length ? Number((1000 / mean(pollDts)).toFixed(1)) : 0;

  const dwells = params.keys
    .map((k) => k.dwellMs)
    .filter((v) => v >= 10 && v <= 1200);
  const flights = params.keys
    .map((k) => k.flightMs)
    .filter((v): v is number => v !== null && v >= 0 && v <= 2000);

  return {
    completed: !params.skipped && (speeds.length > 0 || dwells.length > 0),
    skipped: Boolean(params.skipped),
    deviceType: params.deviceType,
    screenW: params.screenW,
    screenH: params.screenH,
    dpr: params.dpr,
    canvasW: params.canvasW || 900,
    canvasH: params.canvasH || 600,
    pollHzEst,
    lowPollWarning: pollHzEst > 0 && pollHzEst < 40,
    sweepSpeedPxPerSec: Number(sweepSpeed.toFixed(1)),
    gainRatio,
    diagRatio,
    calibDwellMs: dwells.length ? Number(mean(dwells).toFixed(1)) : null,
    calibFlightMs: flights.length ? Number(mean(flights).toFixed(1)) : null,
    completedAt: new Date().toISOString(),
  };
}

export function saveCalibration(patientId: string, cal: CalibrationResult): {
  previous: CalibrationResult | null;
  warning: string | null;
} {
  if (typeof window === "undefined" || !patientId) {
    return { previous: null, warning: null };
  }
  const previous = loadCalibration(patientId);
  const warning = detectHardwareChange(previous, cal);
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${patientId}`, JSON.stringify(cal));
  } catch {
    // Ignore storage quota errors
  }
  return { previous, warning };
}

export function loadCalibration(patientId: string): CalibrationResult | null {
  if (typeof window === "undefined" || !patientId) return null;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${patientId}`);
    return raw ? (JSON.parse(raw) as CalibrationResult) : null;
  } catch {
    return null;
  }
}

export function detectHardwareChange(
  prev: CalibrationResult | null,
  curr: CalibrationResult | null
): string | null {
  if (!curr) return null;
  const notes: string[] = [];
  if (prev && prev.deviceType !== curr.deviceType) {
    notes.push(`Input switched (${prev.deviceType} → ${curr.deviceType})`);
  }
  if (prev && (Math.abs(prev.screenW - curr.screenW) > 100 || Math.abs(prev.screenH - curr.screenH) > 100)) {
    notes.push(`Screen changed (${prev.screenW}x${prev.screenH} → ${curr.screenW}x${curr.screenH})`);
  }
  if (prev && Math.abs(prev.dpr - curr.dpr) > 0.2) {
    notes.push(`Display zoom/DPR changed (${prev.dpr} → ${curr.dpr})`);
  }
  if (curr.lowPollWarning) {
    notes.push(`Low pointer rate (${curr.pollHzEst} Hz)`);
  }
  return notes.length ? notes.join(" · ") : null;
}

export function applyCalibrationFactors(
  metrics: Record<string, number>,
  cal: CalibrationResult | null
): Record<string, number> {
  if (!cal || !cal.completed) return metrics;
  const out = { ...metrics };
  if (typeof out.ms_vel_mean === "number") {
    out.ms_vel_mean = Number((out.ms_vel_mean / cal.gainRatio).toFixed(4));
  }
  if (typeof out.ms_spiral_dev_mean === "number") {
    out.ms_spiral_dev_mean = Number((out.ms_spiral_dev_mean / cal.diagRatio).toFixed(4));
  }
  return out;
}