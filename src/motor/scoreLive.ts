import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_KS_POP_STD,
  DEFAULT_Z_THRESHOLDS,
  MotorSessionRecord,
  buildHistoryPayload as coreBuildHistoryPayload,
  getThresholdForCount,
  scoreExercise as coreScoreExercise,
} from "../core/index";

export {
  EXERCISES,
  EX_BY_ID,
  FEATS,
  DOMAINS,
  WEIGHTS,
  K_PRIOR,
  MAXREF,
  LABEL,
  computeFeatures,
  computeMotorBaseline,
  type ExerciseDef,
  type HistoryPoint,
  type MotorBaselineStats,
  type MotorScoringOptions,
  type MotorSessionRecord,
} from "../core/motorScoring";

export function loadPopStd(modelsDir: string): Record<string, number> | null {
  const p = path.join(modelsDir, "ks_within_user_std.json");
  if (!fs.existsSync(p)) return { ...DEFAULT_KS_POP_STD };
  return JSON.parse(fs.readFileSync(p, "utf-8")) as Record<string, number>;
}

function loadThresholds(modelsDir: string): Record<number, number> {
  const p = path.join(modelsDir, "z_thresholds.json");
  if (!fs.existsSync(p)) return { ...DEFAULT_Z_THRESHOLDS };
  const raw = JSON.parse(fs.readFileSync(p, "utf-8")) as Record<string, number>;
  const th: Record<number, number> = {};
  for (const [k, v] of Object.entries(raw)) {
    th[Number(k)] = v;
  }
  return th;
}

export function getThreshold(n: number, modelsDir: string): number {
  return getThresholdForCount(n, loadThresholds(modelsDir));
}

export function scoreExercise(
  test: Record<string, number>,
  bases: Record<string, number>[],
  pop: Record<string, number> | null,
  modelsDir: string,
  exercise?: string
) {
  return coreScoreExercise(test, bases, {
    popStd: pop,
    thresholds: loadThresholds(modelsDir),
    exercise,
  });
}

export function buildHistoryPayload(
  sessions: MotorSessionRecord[],
  ex: string,
  modelsDir: string
) {
  return coreBuildHistoryPayload(sessions, ex, {
    popStd: loadPopStd(modelsDir),
    thresholds: loadThresholds(modelsDir),
  });
}
