/**
 * Runtime-agnostic model priors and z-score thresholds.
 * Mirrors models/ks_within_user_std.json and models/z_thresholds.json
 * without requiring filesystem access at runtime.
 */

export const DEFAULT_KS_POP_STD: Readonly<Record<string, number>> = {
  ks_dwell_mean_L: 7.0238183516392425,
  ks_dwell_std_L: 4.7114816898926986,
  ks_dwell_cv_L: 0.03635181086511813,
  ks_dwell_mean_R: 6.191865747920952,
  ks_dwell_std_R: 4.623741842755216,
  ks_dwell_cv_R: 0.03626481879612539,
  ks_dwell_mean_all: 6.20087191423397,
  ks_dwell_cv_all: 0.03260149004181283,
  ks_dwell_entropy: 0.23861790134112512,
  ks_asym_dwell: 0.01954959083307763,
  ks_asym_cv: 0.04703935648312336,
  ks_flight_mean: 12.753821838064226,
  ks_flight_std: 6.746577254727741,
  ks_flight_cv: 0.032023157979925776,
  ks_latency_mean: 19.085600160953287,
  ks_latency_std: 6.496106925109531,
  ks_latency_cv: 0.026899704712043497,
  ks_fatigue_dwell: 0.07651364036460878,
};

export const DEFAULT_Z_THRESHOLDS: Readonly<Record<number, number>> = {
  1: 1.298788574697299,
  2: 1.1060788543928766,
  3: 1.0109521573439026,
  5: 0.917066614457408,
  8: 0.9754149719358056,
};

/** Select the z-score threshold matching reference session count `n`. */
export function getThresholdForCount(
  n: number,
  thresholds: Readonly<Record<number, number>> = DEFAULT_Z_THRESHOLDS
): number {
  const keys = Object.keys(thresholds)
    .map(Number)
    .filter((k) => Number.isFinite(k))
    .sort((a, b) => a - b);
  if (keys.length === 0) return 2.0;
  const ok = keys.filter((k) => k <= n);
  return ok.length ? thresholds[ok[ok.length - 1]] : thresholds[keys[0]];
}
