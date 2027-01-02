// src/modules/mouse-rehab/calibration.ts
// Motor-impairment-first pointer calibration (resting hold + wide sweeps).
// Zero keyboard dynamics. Does not claim OS DPI; stores comfort & noise baselines.

import type {
  AdaptiveThresholds,
  CalibrationSaveOutcome,
  MouseCalibrationInput,
  MouseCalibrationResult,
  PointerDeviceType,
  RawPointerSample,
} from "./types";

const CAL_STORAGE_PREFIX = "neurorecover.mouseRehab.calib.";

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const roundTo = (v: number, decimals = 2): number => {
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
};

function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const idx = clamp(Math.floor((sorted.length - 1) * q), 0, sorted.length - 1);
  return sorted[idx] ?? 0;
}

function cleanSamples(samples: RawPointerSample[]): RawPointerSample[] {
  return samples
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.t))
    .slice()
    .sort((a, b) => a.t - b.t);
}

export function computeAdaptiveThresholds(
  restingJitterPx: number,
  comfortSpeedPxS: number,
  deviceType: PointerDeviceType
): AdaptiveThresholds {
  const onsetThresholdPx = Math.round(clamp(Math.max(8, restingJitterPx * 3), 8, 28));

  let recommendedTargetRadiusPx = 30;
  if (restingJitterPx >= 10 || deviceType === "adaptive_pointer") {
    recommendedTargetRadiusPx = 42;
  } else if (restingJitterPx >= 5 || deviceType === "touch") {
    recommendedTargetRadiusPx = 36;
  }

  const recommendedSelectionMode = restingJitterPx >= 8 ? "dwell" : "click";
  const recommendedDwellMs = restingJitterPx >= 10 ? 900 : 650;
  const minStallMs = comfortSpeedPxS < 180 ? 350 : 250;
  const stallSpeedFloorPxS = Math.round(clamp(comfortSpeedPxS * 0.12, 10, 35));

  return {
    onsetThresholdPx,
    recommendedTargetRadiusPx,
    recommendedSelectionMode,
    recommendedDwellMs,
    minStallMs,
    stallSpeedFloorPxS,
  };
}

export function computeMouseCalibration(
  input: MouseCalibrationInput
): MouseCalibrationResult {
  const rest = cleanSamples(input.restingSamples);
  const validSweeps = input.sweeps
    .map((sw) => ({
      idealDistancePx: Math.max(0, sw.idealDistancePx),
      moves: cleanSamples(sw.moves),
    }))
    .filter((sw) => sw.idealDistancePx >= 20 && sw.moves.length >= 4);

  const dts: number[] = [];
  const restSpeeds: number[] = [];
  let restingJitterPx = 2;

  if (rest.length >= 4) {
    const medX = quantile(rest.map((p) => p.x), 0.5);
    const medY = quantile(rest.map((p) => p.y), 0.5);
    const radii = rest.map((p) => Math.hypot(p.x - medX, p.y - medY));
    restingJitterPx = quantile(radii, 0.95);

    for (let i = 1; i < rest.length; i++) {
      const p0 = rest[i - 1];
      const p1 = rest[i];
      if (!p0 || !p1) continue;
      const dt = p1.t - p0.t;
      if (dt >= 1 && dt <= 200) {
        dts.push(dt);
        restSpeeds.push((Math.hypot(p1.x - p0.x, p1.y - p0.y) / dt) * 1000);
      }
    }
  }

  const sweepSpeeds: number[] = [];
  let totalIdeal = 0;
  let totalPath = 0;

  for (const sw of validSweeps) {
    totalIdeal += sw.idealDistancePx;
    for (let i = 1; i < sw.moves.length; i++) {
      const p0 = sw.moves[i - 1];
      const p1 = sw.moves[i];
      if (!p0 || !p1) continue;
      const dt = p1.t - p0.t;
      const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      totalPath += dist;
      if (dt >= 1 && dt <= 200) {
        dts.push(dt);
        if (dist > 0) sweepSpeeds.push((dist / dt) * 1000);
      }
    }
  }

  const medDt = dts.length > 0 ? quantile(dts, 0.5) : 16.67;
  const effectivePollHz = Math.round(clamp(1000 / Math.max(2, medDt), 15, 500));
  const restingSpeedPxS = roundTo(restSpeeds.length > 0 ? quantile(restSpeeds, 0.5) : 5, 1);
  const comfortSpeedPxS = roundTo(sweepSpeeds.length > 0 ? quantile(sweepSpeeds, 0.5) : 220, 1);
  const sweepStraightness =
    totalIdeal > 0 && totalPath > 0
      ? roundTo(clamp(totalIdeal / Math.max(totalPath, totalIdeal), 0, 1), 3)
      : 1;

  const completed = !input.skipped && validSweeps.length >= 1;
  const roundedJitter = roundTo(restingJitterPx, 1);

  return {
    completed,
    skipped: Boolean(input.skipped),
    calibratedAtIso: new Date().toISOString(),
    deviceType: input.deviceType,
    screenW: Math.round(input.screenW),
    screenH: Math.round(input.screenH),
    dpr: roundTo(input.dpr || 1, 2),
    canvasW: Math.round(input.canvasW),
    canvasH: Math.round(input.canvasH),
    effectivePollHz,
    restingJitterPx: roundedJitter,
    restingSpeedPxS,
    comfortSpeedPxS,
    sweepStraightness,
    adaptive: computeAdaptiveThresholds(roundedJitter, comfortSpeedPxS, input.deviceType),
  };
}

export function checkHardwareShift(
  prev: MouseCalibrationResult | null,
  next: MouseCalibrationResult
): string | null {
  if (!prev || !prev.completed || !next.completed) return null;
  const reasons: string[] = [];
  if (prev.deviceType !== next.deviceType) {
    reasons.push(`pointer changed (${prev.deviceType} -> ${next.deviceType})`);
  }
  if (
    prev.screenW !== next.screenW ||
    prev.screenH !== next.screenH ||
    Math.abs(prev.dpr - next.dpr) > 0.15
  ) {
    reasons.push(
      `display changed (${prev.screenW}x${prev.screenH}@${prev.dpr} -> ${next.screenW}x${next.screenH}@${next.dpr})`
    );
  }
  if (prev.effectivePollHz > 0) {
    const pct = Math.abs(next.effectivePollHz - prev.effectivePollHz) / prev.effectivePollHz;
    if (pct > 0.35) {
      reasons.push(`effective poll rate shifted (${prev.effectivePollHz} Hz -> ${next.effectivePollHz} Hz)`);
    }
  }
  return reasons.length > 0 ? reasons.join("; ") : null;
}

export function loadMouseCalibration(patientId: string): MouseCalibrationResult | null {
  if (typeof window === "undefined" || !patientId) return null;
  try {
    const raw = window.localStorage.getItem(`${CAL_STORAGE_PREFIX}${patientId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MouseCalibrationResult;
    if (typeof parsed.effectivePollHz !== "number" || !parsed.adaptive) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveMouseCalibration(
  patientId: string,
  cal: MouseCalibrationResult
): CalibrationSaveOutcome {
  if (typeof window === "undefined" || !patientId) {
    return { saved: false, warning: null };
  }
  const prev = loadMouseCalibration(patientId);
  const warning = checkHardwareShift(prev, cal);
  try {
    window.localStorage.setItem(`${CAL_STORAGE_PREFIX}${patientId}`, JSON.stringify(cal));
    return { saved: true, warning };
  } catch {
    return { saved: false, warning };
  }
}