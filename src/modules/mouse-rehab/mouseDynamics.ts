// src/modules/mouse-rehab/mouseDynamics.ts
// Motor-impairment-first mouse kinematics extractor, baseline delta, and session summary.
// Decision-support indicators only; not a clinical diagnosis. Zero keyboard dynamics.

import type {
  AssistiveRecommendation,
  BaselineDelta,
  DirectionSector,
  DirectionSummary,
  FatigueReport,
  MouseDynamicsConfig,
  MouseSessionSummary,
  MouseTrialMetrics,
  MouseTrialResult,
  RawPointerSample,
  TremorBandMetrics,
  TrialGeometry,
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
  const a = s[mid - 1] ?? 0;
  const b = s[mid] ?? 0;
  return (a + b) / 2;
}

function iqr(values: number[]): number {
  if (values.length < 2) return 0;
  const s = values.slice().sort((a, b) => a - b);
  const q1 = s[Math.floor((s.length - 1) * 0.25)] ?? 0;
  const q3 = s[Math.floor((s.length - 1) * 0.75)] ?? 0;
  return q3 - q1;
}

function sanitizeSamples(raw: RawPointerSample[]): RawPointerSample[] {
  const finite = raw
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.t))
    .slice()
    .sort((a, b) => a.t - b.t);

  const deduped: RawPointerSample[] = [];
  for (const pt of finite) {
    const prev = deduped[deduped.length - 1];
    if (!prev || pt.t - prev.t >= 1) {
      deduped.push(pt);
    }
  }
  return deduped;
}

function resampleUniform(samples: RawPointerSample[], targetHz: number): {
  points: RawPointerSample[];
  stepSec: number;
  effectiveHz: number;
} {
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (!first || !last) {
    return { points: [], stepSec: 1 / targetHz, effectiveHz: targetHz };
  }
  const durationMs = last.t - first.t;
  const maxSteps = 6000;
  const desiredStepMs = 1000 / targetHz;
  const stepMs = durationMs / desiredStepMs > maxSteps ? durationMs / maxSteps : desiredStepMs;
  const effectiveHz = 1000 / stepMs;

  const out: RawPointerSample[] = [];
  let j = 0;
  for (let t = first.t; t <= last.t + 1e-6; t += stepMs) {
    while (j + 1 < samples.length) {
      const next = samples[j + 1];
      if (next && next.t < t) j++;
      else break;
    }
    const p0 = samples[j];
    const p1 = samples[j + 1];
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
  return { points: out, stepSec: stepMs / 1000, effectiveHz };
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

/** Requires sustained departure (2 consecutive frames or 2x threshold) to guard against resting tremor. */
function findOnsetIndex(
  samples: RawPointerSample[],
  startX: number,
  startY: number,
  onsetPx: number
): number {
  let prevOutside = false;
  for (let i = 0; i < samples.length; i++) {
    const p = samples[i];
    if (!p) continue;
    const dist = Math.hypot(p.x - startX, p.y - startY);
    if (dist >= onsetPx * 2) return i;
    if (dist >= onsetPx) {
      if (prevOutside) return Math.max(0, i - 1);
      prevOutside = true;
    } else {
      prevOutside = false;
    }
  }
  return -1;
}

function getSector(dx: number, dy: number): DirectionSector {
  const angle = Math.atan2(dy, dx);
  if (angle >= -Math.PI / 4 && angle < Math.PI / 4) return "right";
  if (angle >= Math.PI / 4 && angle < (3 * Math.PI) / 4) return "down";
  if (angle >= (-3 * Math.PI) / 4 && angle < -Math.PI / 4) return "up";
  return "left";
}

function computeTremorProxy(
  crossVel: number[],
  stepSec: number,
  rawPollHz: number,
  mtSec: number,
  restingSpeedPxS: number
): TremorBandMetrics {
  const noiseGate = Math.max(8, restingSpeedPxS * 1.5);
  let zeroCrossings = 0;
  let lastSign = 0;
  for (const cv of crossVel) {
    if (Math.abs(cv) < noiseGate) continue;
    const sign = cv > 0 ? 1 : -1;
    if (lastSign !== 0 && sign !== lastSign) zeroCrossings++;
    lastSign = sign;
  }
  const oscillationProxyHz = mtSec > 0 ? roundTo(zeroCrossings / (2 * mtSec), 2) : 0;

  if (rawPollHz < 24) {
    return {
      reliable: false,
      note: "Input polling rate below 24 Hz - spectral tremor proxy disabled.",
      lowBandRatio3to7: 0,
      highBandRatio7to12: 0,
      combinedRatio3to12: 0,
      dominantHz: 0,
      oscillationProxyHz,
    };
  }
  if (mtSec < 1.0 || crossVel.length < 16) {
    return {
      reliable: false,
      note: "Trial shorter than 1.0 s - spectral band ratio not reliable.",
      lowBandRatio3to7: 0,
      highBandRatio7to12: 0,
      combinedRatio3to12: 0,
      dominantHz: 0,
      oscillationProxyHz,
    };
  }

  const n = crossVel.length;
  const mean = crossVel.reduce((s, v) => s + v, 0) / n;
  const windowed: number[] = [];
  for (let i = 0; i < n; i++) {
    const v = crossVel[i] ?? 0;
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / Math.max(1, n - 1)));
    windowed.push((v - mean) * w);
  }

  const nyquist = rawPollHz / 2 - 0.5;
  const maxFreq = Math.min(12.0, nyquist);
  let totalPower = 0;
  let p3to7 = 0;
  let p7to12 = 0;
  let peakPower = -1;
  let dominantHz = 0;

  for (let f = 0.5; f <= maxFreq + 1e-6; f += 0.5) {
    let re = 0;
    let im = 0;
    const omega = 2 * Math.PI * f * stepSec;
    for (let i = 0; i < n; i++) {
      const sample = windowed[i] ?? 0;
      const angle = omega * i;
      re += sample * Math.cos(angle);
      im -= sample * Math.sin(angle);
    }
    const power = re * re + im * im;
    totalPower += power;
    if (f >= 3.0 && f < 7.0) p3to7 += power;
    else if (f >= 7.0 && f <= 12.0) p7to12 += power;
    if (power > peakPower) {
      peakPower = power;
      dominantHz = f;
    }
  }

  if (totalPower < 1e-6) {
    return {
      reliable: true,
      note: null,
      lowBandRatio3to7: 0,
      highBandRatio7to12: 0,
      combinedRatio3to12: 0,
      dominantHz: 0,
      oscillationProxyHz,
    };
  }

  const lowBandRatio3to7 = roundTo(clamp(p3to7 / totalPower, 0, 1), 3);
  const highBandRatio7to12 = roundTo(clamp(p7to12 / totalPower, 0, 1), 3);
  return {
    reliable: true,
    note: null,
    lowBandRatio3to7,
    highBandRatio7to12,
    combinedRatio3to12: roundTo(clamp((p3to7 + p7to12) / totalPower, 0, 1), 3),
    dominantHz: roundTo(dominantHz, 1),
    oscillationProxyHz,
  };
}

export function extractMouseTrialMetrics(
  rawSamples: RawPointerSample[],
  geometry: TrialGeometry,
  config: MouseDynamicsConfig = {}
): MouseTrialResult {
  const resampleHz = config.resampleHz ?? 60;
  const onsetThresholdPx = config.onsetThresholdPx ?? 10;
  const restingSpeedPxS = config.restingSpeedPxS ?? 5;
  const minStallMs = config.minStallMs ?? 250;
  const stallSpeedFloorPxS = config.stallSpeedFloorPxS ?? 12;
  const throughputFloorBps = config.throughputFloorBps ?? 0.15;
  const throughputCeilBps = config.throughputCeilBps ?? 2.2;
  const rawPollHz = config.rawPollHz ?? 60;

  const clean = sanitizeSamples(rawSamples);
  const firstSample = clean[0];
  if (!firstSample || clean.length < 4) {
    return { valid: false, reason: "Too few pointer samples (need at least 4)." };
  }

  const dxIdeal = geometry.targetX - geometry.startX;
  const dyIdeal = geometry.targetY - geometry.startY;
  const idealDistancePx = Math.hypot(dxIdeal, dyIdeal);
  if (idealDistancePx < 15 || geometry.targetRadiusPx <= 0) {
    return { valid: false, reason: "Invalid target geometry (distance < 15 px or radius <= 0)." };
  }

  const onsetIdx = findOnsetIndex(clean, geometry.startX, geometry.startY, onsetThresholdPx);
  if (onsetIdx === -1) {
    return { valid: false, reason: "Sustained cursor departure from start zone was not detected." };
  }

  const onsetSample = clean[onsetIdx];
  const activeRaw = clean.slice(Math.max(0, onsetIdx - 1));
  const activeStart = activeRaw[0];
  const activeEnd = activeRaw[activeRaw.length - 1];
  if (!onsetSample || !activeStart || !activeEnd || activeRaw.length < 4) {
    return { valid: false, reason: "Active reach segment too short." };
  }

  const movementTimeMs = activeEnd.t - activeStart.t;
  if (movementTimeMs < 80) {
    return { valid: false, reason: "Movement duration under 80 ms." };
  }

  const clockOrigin = geometry.shownAtMs !== undefined ? geometry.shownAtMs : firstSample.t;
  const reactionTimeMs = Math.max(0, onsetSample.t - clockOrigin);
  const confirmHoldMs =
    geometry.confirmedAtMs !== undefined ? Math.max(0, geometry.confirmedAtMs - activeEnd.t) : 0;

  const { points: resampled, stepSec, effectiveHz } = resampleUniform(activeRaw, resampleHz);
  // Two-pass [0.25, 0.5, 0.25] smoothing suppresses quantization spikes on slow impaired reaches
  const smoothed = smoothPass(smoothPass(resampled));
  if (smoothed.length < 5) {
    return { valid: false, reason: "Resampled trajectory too short for smoothness metrics." };
  }

  const ux = dxIdeal / idealDistancePx;
  const uy = dyIdeal / idealDistancePx;
  const nx = -uy;
  const ny = ux;

  const alongSeries: number[] = [];
  const crossSeries: number[] = [];
  let pathLengthPx = 0;
  let sumAbsCross = 0;
  let maxDeviationPx = 0;
  let maxAlong = -Infinity;
  let overshootCount = 0;
  let wasPastTarget = false;
  let enteredTargetOnce = false;
  let currentlyInside = false;
  let reentryCount = 0;

  const farEdgeAlong = idealDistancePx + geometry.targetRadiusPx;
  const homingThresholdAlong = Math.min(
    idealDistancePx * 0.9,
    Math.max(idealDistancePx * 0.75, idealDistancePx - geometry.targetRadiusPx * 2)
  );
  let homingStartIdx = smoothed.length - 1;

  for (let i = 0; i < smoothed.length; i++) {
    const p = smoothed[i];
    if (!p) continue;
    const relX = p.x - geometry.startX;
    const relY = p.y - geometry.startY;
    const along = relX * ux + relY * uy;
    const cross = relX * nx + relY * ny;
    alongSeries.push(along);
    crossSeries.push(cross);

    const absCross = Math.abs(cross);
    sumAbsCross += absCross;
    if (absCross > maxDeviationPx) maxDeviationPx = absCross;
    if (along > maxAlong) maxAlong = along;
    if (homingStartIdx === smoothed.length - 1 && along >= homingThresholdAlong) {
      homingStartIdx = i;
    }

    const pastNow = along > farEdgeAlong;
    if (pastNow && !wasPastTarget) overshootCount++;
    wasPastTarget = pastNow;

    const insideNow =
      Math.hypot(p.x - geometry.targetX, p.y - geometry.targetY) <= geometry.targetRadiusPx;
    if (insideNow) {
      if (enteredTargetOnce && !currentlyInside) reentryCount++;
      enteredTargetOnce = true;
    }
    currentlyInside = insideNow;

    if (i > 0) {
      const prev = smoothed[i - 1];
      if (prev) pathLengthPx += Math.hypot(p.x - prev.x, p.y - prev.y);
    }
  }

  const endPt = smoothed[smoothed.length - 1];
  const clickOffsetPx = endPt ? Math.hypot(endPt.x - geometry.targetX, endPt.y - geometry.targetY) : 0;
  const meanDeviationPx = sumAbsCross / smoothed.length;
  const overshootPx = Math.max(0, maxAlong - farEdgeAlong);
  const safePath = Math.max(pathLengthPx, idealDistancePx, 1);
  const pathEfficiency = clamp(idealDistancePx / safePath, 0, 1);
  const straightnessRatio = safePath / idealDistancePx;

  const vx: number[] = [];
  const vy: number[] = [];
  const speed: number[] = [];
  const crossVel: number[] = [];

  for (let i = 0; i < smoothed.length - 1; i++) {
    const p0 = smoothed[i];
    const p1 = smoothed[i + 1];
    const c0 = crossSeries[i];
    const c1 = crossSeries[i + 1];
    if (!p0 || !p1 || c0 === undefined || c1 === undefined) continue;
    const vxi = (p1.x - p0.x) / stepSec;
    const vyi = (p1.y - p0.y) / stepSec;
    vx.push(vxi);
    vy.push(vyi);
    speed.push(Math.hypot(vxi, vyi));
    crossVel.push((c1 - c0) / stepSec);
  }

  const ax: number[] = [];
  const ay: number[] = [];
  for (let i = 0; i < vx.length - 1; i++) {
    const vx0 = vx[i], vx1 = vx[i + 1];
    const vy0 = vy[i], vy1 = vy[i + 1];
    if (vx0 === undefined || vx1 === undefined || vy0 === undefined || vy1 === undefined) continue;
    ax.push((vx1 - vx0) / stepSec);
    ay.push((vy1 - vy0) / stepSec);
  }

  let jerkSqIntegral = 0;
  for (let i = 0; i < ax.length - 1; i++) {
    const ax0 = ax[i], ax1 = ax[i + 1];
    const ay0 = ay[i], ay1 = ay[i + 1];
    if (ax0 === undefined || ax1 === undefined || ay0 === undefined || ay1 === undefined) continue;
    const jxi = (ax1 - ax0) / stepSec;
    const jyi = (ay1 - ay0) / stepSec;
    jerkSqIntegral += (jxi * jxi + jyi * jyi) * stepSec;
  }

  const mtSec = movementTimeMs / 1000;
  const meanSpeedPxS = speed.length > 0 ? speed.reduce((s, v) => s + v, 0) / speed.length : 0;
  let peakSpeedPxS = 0;
  let transportPeakSpeedPxS = 0;
  for (let i = 0; i < speed.length; i++) {
    const v = speed[i] ?? 0;
    if (v > peakSpeedPxS) peakSpeedPxS = v;
    if (i <= homingStartIdx && v > transportPeakSpeedPxS) transportPeakSpeedPxS = v;
  }
  const variance = speed.length > 0
    ? speed.reduce((s, v) => s + (v - meanSpeedPxS) ** 2, 0) / speed.length
    : 0;
  const velocityCv = meanSpeedPxS > 0 ? Math.sqrt(variance) / meanSpeedPxS : 0;

  // Relative stall threshold avoids penalizing steady slow bradykinesia as repeated freezes
  const dynamicStallSpeed = clamp(peakSpeedPxS * 0.1, stallSpeedFloorPxS, 45);
  const stepMs = stepSec * 1000;
  let pauseCount = 0;
  let totalPauseMs = 0;
  let undershootStops = 0;
  let curPauseMs = 0;
  let pauseStartedAlong = 0;

  for (let i = 0; i < speed.length; i++) {
    const v = speed[i] ?? 0;
    if (v < dynamicStallSpeed) {
      if (curPauseMs === 0) pauseStartedAlong = alongSeries[i] ?? 0;
      curPauseMs += stepMs;
    } else if (curPauseMs > 0) {
      if (curPauseMs >= minStallMs) {
        pauseCount++;
        totalPauseMs += curPauseMs;
        if (pauseStartedAlong < idealDistancePx - geometry.targetRadiusPx) undershootStops++;
      }
      curPauseMs = 0;
    }
  }
  if (curPauseMs >= minStallMs) {
    pauseCount++;
    totalPauseMs += curPauseMs;
    if (pauseStartedAlong < idealDistancePx - geometry.targetRadiusPx) undershootStops++;
  }

  const peakThreshold = Math.max(20, peakSpeedPxS * 0.15);
  const minPeakSpacing = Math.max(1, Math.round(0.08 / stepSec)); // ~80 ms separation
  let submovementCount = 0;
  let lastPeakIdx = -minPeakSpacing;
  for (let i = 1; i < speed.length - 1; i++) {
    const prev = speed[i - 1], cur = speed[i], next = speed[i + 1];
    if (prev === undefined || cur === undefined || next === undefined) continue;
    if (cur > prev && cur >= next && cur >= peakThreshold && i - lastPeakIdx >= minPeakSpacing) {
      submovementCount++;
      lastPeakIdx = i;
    }
  }
  if (submovementCount === 0 && peakSpeedPxS > 0) submovementCount = 1;

  // Teulings/Flash-Hogan Dimensionless Jerk & Log Dimensionless Jerk (ideal minimum-jerk ≈ -6.58)
  const dimensionlessJerk = (mtSec ** 5 / (idealDistancePx * idealDistancePx)) * jerkSqIntegral;
  const ldlj = -Math.log(Math.max(dimensionlessJerk, 1e-6));

  const transportStartPt = smoothed[0];
  const homingStartPt = smoothed[homingStartIdx];
  const transportTimeMs =
    transportStartPt && homingStartPt ? Math.max(0, homingStartPt.t - transportStartPt.t) : movementTimeMs;
  const homingTimeMs = Math.max(0, movementTimeMs - transportTimeMs);
  const homingRatio = movementTimeMs > 0 ? clamp(homingTimeMs / movementTimeMs, 0, 1) : 0;

  const tremorProxy = computeTremorProxy(crossVel, stepSec, rawPollHz, mtSec, restingSpeedPxS);

  const targetWidthPx = geometry.targetRadiusPx * 2;
  const fittsIdBits = Math.log2(idealDistancePx / targetWidthPx + 1);
  const throughputBps = mtSec > 0 ? fittsIdBits / mtSec : 0;

  // Accessible motor-impaired scoring (speed = 15% only; smoothness/accuracy/control dominate)
  const efficiency = Math.round(clamp(pathEfficiency * 100, 0, 100));
  const rawSmoothness = ((ldlj + 20) / 13.5) * 100; // -20 -> 0, -6.5 -> 100
  const submovPenalty = Math.min(20, Math.max(0, submovementCount - 2) * 4);
  const smoothness = Math.round(clamp(rawSmoothness - submovPenalty, 0, 100));
  const accuracy = Math.round(
    clamp(
      100 -
        Math.min(36, overshootCount * 12) -
        Math.min(36, reentryCount * 12) -
        Math.min(28, (maxDeviationPx / idealDistancePx) * 80) -
        Math.min(20, (clickOffsetPx / geometry.targetRadiusPx) * 20),
      0,
      100
    )
  );
  const steadiness = tremorProxy.reliable
    ? Math.round(clamp(100 - tremorProxy.combinedRatio3to12 * 65 - Math.min(25, pauseCount * 8), 0, 100))
    : Math.round(
        clamp(100 - Math.min(35, pauseCount * 10) - Math.min(25, tremorProxy.oscillationProxyHz * 4), 0, 100)
      );
  const speedAccuracy = Math.round(
    clamp(
      ((throughputBps - throughputFloorBps) / Math.max(0.2, throughputCeilBps - throughputFloorBps)) * 100,
      0,
      100
    )
  );
  const overall = Math.round(
    clamp(
      0.2 * efficiency +
        0.25 * smoothness +
        0.25 * accuracy +
        0.15 * steadiness +
        0.15 * speedAccuracy,
      0,
      100
    )
  );

  return {
    valid: true,
    sector: getSector(dxIdeal, dyIdeal),
    selectionMode: geometry.selectionMode ?? "click",
    sampleCountRaw: rawSamples.length,
    sampleCountResampled: smoothed.length,
    resampleHz: roundTo(effectiveHz, 1),
    idealDistancePx: roundTo(idealDistancePx, 1),
    pathLengthPx: roundTo(pathLengthPx, 1),
    pathEfficiency: roundTo(pathEfficiency, 3),
    straightnessRatio: roundTo(straightnessRatio, 3),
    meanDeviationPx: roundTo(meanDeviationPx, 1),
    maxDeviationPx: roundTo(maxDeviationPx, 1),
    overshootCount,
    overshootPx: roundTo(overshootPx, 1),
    undershootStops,
    reentryCount,
    clickOffsetPx: roundTo(clickOffsetPx, 1),
    reactionTimeMs: roundTo(reactionTimeMs, 1),
    movementTimeMs: roundTo(movementTimeMs, 1),
    confirmHoldMs: roundTo(confirmHoldMs, 1),
    fittsIdBits: roundTo(fittsIdBits, 2),
    throughputBps: roundTo(throughputBps, 2),
    pauseCount,
    totalPauseMs: roundTo(totalPauseMs, 0),
    meanSpeedPxS: roundTo(meanSpeedPxS, 1),
    peakSpeedPxS: roundTo(peakSpeedPxS, 1),
    velocityCv: roundTo(velocityCv, 2),
    submovementCount,
    dimensionlessJerk: roundTo(dimensionlessJerk, 1),
    ldlj: roundTo(ldlj, 2),
    phases: {
      transportTimeMs: roundTo(transportTimeMs, 1),
      homingTimeMs: roundTo(homingTimeMs, 1),
      homingRatio: roundTo(homingRatio, 3),
      transportPeakSpeedPxS: roundTo(transportPeakSpeedPxS, 1),
    },
    tremorProxy,
    scores: { efficiency, smoothness, accuracy, steadiness, speedAccuracy, overall },
  };
}

export function compareToBaseline(
  current: Pick<
    MouseSessionSummary,
    | "medianOverall"
    | "medianSmoothness"
    | "medianAccuracy"
    | "medianSteadiness"
    | "medianThroughputBps"
    | "avgReentryCount"
  >,
  baseline: Pick<
    MouseSessionSummary,
    | "medianOverall"
    | "medianSmoothness"
    | "medianAccuracy"
    | "medianSteadiness"
    | "medianThroughputBps"
    | "avgReentryCount"
  >
): BaselineDelta {
  const overallDelta = roundTo(current.medianOverall - baseline.medianOverall, 1);
  const smoothnessDelta = roundTo(current.medianSmoothness - baseline.medianSmoothness, 1);
  const accuracyDelta = roundTo(current.medianAccuracy - baseline.medianAccuracy, 1);
  const steadinessDelta = roundTo(current.medianSteadiness - baseline.medianSteadiness, 1);
  const throughputDeltaBps = roundTo(current.medianThroughputBps - baseline.medianThroughputBps, 2);
  const reentryDelta = roundTo(current.avgReentryCount - baseline.avgReentryCount, 2);

  let improvedCount = 0;
  if (overallDelta > 0) improvedCount++;
  if (smoothnessDelta > 0) improvedCount++;
  if (accuracyDelta > 0) improvedCount++;
  if (steadinessDelta > 0) improvedCount++;
  if (throughputDeltaBps > 0) improvedCount++;
  if (reentryDelta < 0) improvedCount++;

  return {
    overallDelta,
    smoothnessDelta,
    accuracyDelta,
    steadinessDelta,
    throughputDeltaBps,
    reentryDelta,
    improvedCount,
  };
}

export function summarizeMouseSession(
  results: MouseTrialResult[],
  baseline?: Pick<
    MouseSessionSummary,
    | "medianOverall"
    | "medianSmoothness"
    | "medianAccuracy"
    | "medianSteadiness"
    | "medianThroughputBps"
    | "avgReentryCount"
  >
): MouseSessionSummary {
  const valid = results.filter((r): r is MouseTrialMetrics => r.valid);
  const totalTrials = results.length;
  const droppedTrials = totalTrials - valid.length;

  const overalls = valid.map((v) => v.scores.overall);
  const efficiencies = valid.map((v) => v.scores.efficiency);
  const smoothnesses = valid.map((v) => v.scores.smoothness);
  const accuracies = valid.map((v) => v.scores.accuracy);
  const steadinesses = valid.map((v) => v.scores.steadiness);
  const throughputs = valid.map((v) => v.throughputBps);
  const reactions = valid.map((v) => v.reactionTimeMs);
  const moves = valid.map((v) => v.movementTimeMs);
  const homings = valid.map((v) => v.phases.homingRatio);

  const avgOvershootCount =
    valid.length > 0 ? roundTo(valid.reduce((s, v) => s + v.overshootCount, 0) / valid.length, 2) : 0;
  const avgReentryCount =
    valid.length > 0 ? roundTo(valid.reduce((s, v) => s + v.reentryCount, 0) / valid.length, 2) : 0;
  const avgSubmovements =
    valid.length > 0 ? roundTo(valid.reduce((s, v) => s + v.submovementCount, 0) / valid.length, 2) : 0;

  // Directional breakdown (useful for hemiparesis / asymmetric recovery)
  const sectors: DirectionSector[] = ["right", "down", "left", "up"];
  const byDirection: DirectionSummary[] = sectors.map((sector) => {
    const group = valid.filter((v) => v.sector === sector);
    return {
      sector,
      trialCount: group.length,
      medianOverall: roundTo(median(group.map((g) => g.scores.overall)), 1),
      medianSmoothness: roundTo(median(group.map((g) => g.scores.smoothness)), 1),
      medianOvershootCount: roundTo(median(group.map((g) => g.overshootCount)), 1),
      medianMovementTimeMs: roundTo(median(group.map((g) => g.movementTimeMs)), 1),
    };
  });

  // Intra-session fatigue check (first third vs final third)
  let fatigue: FatigueReport = {
    evaluated: false,
    fatigueLevel: "none",
    earlyOverallMedian: 0,
    lateOverallMedian: 0,
    overallDropPts: 0,
    movementTimeChangePct: 0,
    summary: "Complete at least 6 valid trials to evaluate within-session fatigue.",
  };

  if (valid.length >= 6) {
    const k = Math.max(2, Math.floor(valid.length / 3));
    const early = valid.slice(0, k);
    const late = valid.slice(valid.length - k);
    const earlyOverall = median(early.map((v) => v.scores.overall));
    const lateOverall = median(late.map((v) => v.scores.overall));
    const earlyMt = median(early.map((v) => v.movementTimeMs));
    const lateMt = median(late.map((v) => v.movementTimeMs));
    const drop = roundTo(earlyOverall - lateOverall, 1);
    const mtPct = earlyMt > 0 ? roundTo(((lateMt - earlyMt) / earlyMt) * 100, 1) : 0;

    let fatigueLevel: FatigueReport["fatigueLevel"] = "none";
    let summary = "Control stayed steady across the session.";
    if (drop >= 12 || mtPct >= 30) {
      fatigueLevel = "moderate";
      summary = "Noticeable late-session fatigue detected - pause for a brief rest before another block.";
    } else if (drop >= 6 || mtPct >= 18) {
      fatigueLevel = "mild";
      summary = "Mild late-session slowing observed - shorter sets with short breaks may help.";
    }

    fatigue = {
      evaluated: true,
      fatigueLevel,
      earlyOverallMedian: roundTo(earlyOverall, 1),
      lateOverallMedian: roundTo(lateOverall, 1),
      overallDropPts: drop,
      movementTimeChangePct: mtPct,
      summary,
    };
  }

  const recommendations: AssistiveRecommendation[] = [];
  if (avgReentryCount >= 0.7) {
    recommendations.push({
      code: "enable_dwell_select",
      message: "Repeated target exits before confirming - enable dwell-to-select (hover lock) for steadier selection.",
    });
  }
  if (avgOvershootCount >= 0.8 || median(accuracies) < 60) {
    recommendations.push({
      code: "enlarge_targets",
      message: "Target overshoots are frequent - increase target radius by 6-12 px until control stabilizes.",
    });
  }
  if (fatigue.fatigueLevel === "moderate") {
    recommendations.push({
      code: "take_rest_break",
      message: "Take a 2-3 minute rest before starting the next exercise set.",
    });
  } else if (fatigue.fatigueLevel === "mild") {
    recommendations.push({
      code: "shorten_session",
      message: "Consider splitting exercises into shorter 5-6 trial blocks.",
    });
  }
  if (recommendations.length === 0) {
    recommendations.push({
      code: "keep_current_setup",
      message: "Current target size and selection mode fit well - continue tracking against your personal baseline.",
    });
  }

  const summaryBase = {
    totalTrials,
    validTrials: valid.length,
    droppedTrials,
    medianOverall: roundTo(median(overalls), 1),
    iqrOverall: roundTo(iqr(overalls), 1),
    medianEfficiency: roundTo(median(efficiencies), 1),
    medianSmoothness: roundTo(median(smoothnesses), 1),
    medianAccuracy: roundTo(median(accuracies), 1),
    medianSteadiness: roundTo(median(steadinesses), 1),
    medianThroughputBps: roundTo(median(throughputs), 2),
    medianReactionTimeMs: roundTo(median(reactions), 1),
    medianMovementTimeMs: roundTo(median(moves), 1),
    medianHomingRatio: roundTo(median(homings), 3),
    avgOvershootCount,
    avgReentryCount,
    avgSubmovements,
    byDirection,
    fatigue,
    recommendations,
  };

  return {
    ...summaryBase,
    baselineDelta: baseline ? compareToBaseline(summaryBase, baseline) : null,
  };
}