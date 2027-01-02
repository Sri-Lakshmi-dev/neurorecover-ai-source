// src/modules/mouse-rehab/types.ts
// Pure mouse/pointer rehabilitation types. Zero keyboard dynamics.

export type PointerDeviceType =
  | "mouse"
  | "trackpad"
  | "touch"
  | "stylus"
  | "adaptive_pointer";

export type SelectionMode = "click" | "dwell";

export type DirectionSector = "right" | "down" | "left" | "up";

export interface RawPointerSample {
  /** CSS pixels relative to exercise canvas origin */
  x: number;
  y: number;
  /** Monotonic timestamp in milliseconds (e.g., performance.now()) */
  t: number;
}

export interface TrialGeometry {
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  targetRadiusPx: number;
  /** Timestamp (same clock as samples) when target became visible */
  shownAtMs?: number;
  selectionMode?: SelectionMode;
  /** Optional timestamp when click/dwell confirmation completed */
  confirmedAtMs?: number;
}

export interface MouseCalibrationInput {
  deviceType: PointerDeviceType;
  screenW: number;
  screenH: number;
  dpr: number;
  canvasW: number;
  canvasH: number;
  /** ~2 second resting hold samples (measures tremor/jitter floor) */
  restingSamples: RawPointerSample[];
  /** Wide-target gentle pointer sweeps (e.g., horizontal + vertical) */
  sweeps: Array<{
    idealDistancePx: number;
    moves: RawPointerSample[];
  }>;
  skipped?: boolean;
}

export interface AdaptiveThresholds {
  /** Displacement required to detect intentional movement onset (tremor-safe) */
  onsetThresholdPx: number;
  /** Recommended minimum target radius in CSS px */
  recommendedTargetRadiusPx: number;
  /** Recommended target confirmation mode */
  recommendedSelectionMode: SelectionMode;
  /** Hover dwell duration if dwell-to-select is used (pointer only) */
  recommendedDwellMs: number;
  /** Minimum contiguous low-speed stall duration to count as hesitation/freeze */
  minStallMs: number;
  /** Minimum speed floor (px/s) for stall detection */
  stallSpeedFloorPxS: number;
}

export interface MouseCalibrationResult {
  completed: boolean;
  skipped: boolean;
  calibratedAtIso: string;
  deviceType: PointerDeviceType;
  screenW: number;
  screenH: number;
  dpr: number;
  canvasW: number;
  canvasH: number;
  effectivePollHz: number;
  /** 95th-percentile radial cursor noise while attempting to hold still (px) */
  restingJitterPx: number;
  /** Median cursor speed during resting hold (px/s) */
  restingSpeedPxS: number;
  /** Median active speed across gentle sweeps (px/s) */
  comfortSpeedPxS: number;
  /** Ratio idealDistance / pathLength (0-1); NOT OS mouse DPI */
  sweepStraightness: number;
  adaptive: AdaptiveThresholds;
}

export interface CalibrationSaveOutcome {
  saved: boolean;
  warning: string | null;
}

export interface MouseDynamicsConfig {
  /** Uniform resampling rate in Hz (reduces 60 Hz vs 1000 Hz device bias) */
  resampleHz?: number;
  /** Override onset threshold from calibration */
  onsetThresholdPx?: number;
  /** Resting noise speed (px/s) from calibration to gate oscillation proxy */
  restingSpeedPxS?: number;
  /** Minimum stall duration (ms) */
  minStallMs?: number;
  /** Floor speed for stall detection (px/s) */
  stallSpeedFloorPxS?: number;
  /** Accessible Fitts's Law throughput floor (bits/s); default 0.15 */
  throughputFloorBps?: number;
  /** Accessible Fitts's Law throughput ceiling (bits/s); default 2.2 */
  throughputCeilBps?: number;
  /** Raw pointer poll rate from calibration for Nyquist reliability checks */
  rawPollHz?: number;
}

export interface PhaseBreakdown {
  /** Gross reach phase duration up to homing-zone entry (ms) */
  transportTimeMs: number;
  /** Fine corrective phase duration inside homing zone until finish (ms) */
  homingTimeMs: number;
  /** Homing share of active movement time (0-1; elevated in dysmetria/tremor) */
  homingRatio: number;
  transportPeakSpeedPxS: number;
}

export interface TremorBandMetrics {
  /** True only when poll rate >= 24 Hz and movement duration >= 1.0 s */
  reliable: boolean;
  /** Reason if spectral estimate is unreliable */
  note: string | null;
  /** Fraction of cross-track velocity power in 3-7 Hz band (0-1) */
  lowBandRatio3to7: number;
  /** Fraction of cross-track velocity power in 7-12 Hz band (0-1) */
  highBandRatio7to12: number;
  /** Combined 3-12 Hz cursor oscillation ratio (proxy only, not clinical tremor) */
  combinedRatio3to12: number;
  /** Dominant frequency bin within reliable spectral window (Hz) */
  dominantHz: number;
  /** Noise-gated cross-track velocity zero-crossing rate (Hz) */
  oscillationProxyHz: number;
}

export interface MouseTrialScores {
  efficiency: number;
  smoothness: number;
  accuracy: number;
  steadiness: number;
  speedAccuracy: number;
  overall: number;
}

export interface MouseTrialMetrics {
  valid: true;
  sector: DirectionSector;
  selectionMode: SelectionMode;
  sampleCountRaw: number;
  sampleCountResampled: number;
  resampleHz: number;
  idealDistancePx: number;
  pathLengthPx: number;
  pathEfficiency: number;
  straightnessRatio: number;
  meanDeviationPx: number;
  maxDeviationPx: number;
  /** Hypermetria proxy: crossings past target far edge */
  overshootCount: number;
  overshootPx: number;
  /** Hypometria/bradykinesia proxy: low-speed stops prior to target entry */
  undershootStops: number;
  /** Number of times cursor drifted back out after entering target before confirming */
  reentryCount: number;
  /** Distance from target center to final confirmed cursor position (px) */
  clickOffsetPx: number;
  reactionTimeMs: number;
  movementTimeMs: number;
  /** Pointer confirmation hold duration (click or hover dwell, ms) */
  confirmHoldMs: number;
  fittsIdBits: number;
  throughputBps: number;
  pauseCount: number;
  totalPauseMs: number;
  meanSpeedPxS: number;
  peakSpeedPxS: number;
  velocityCv: number;
  submovementCount: number;
  dimensionlessJerk: number;
  ldlj: number;
  phases: PhaseBreakdown;
  tremorProxy: TremorBandMetrics;
  scores: MouseTrialScores;
}

export interface InvalidMouseTrial {
  valid: false;
  reason: string;
}

export type MouseTrialResult = MouseTrialMetrics | InvalidMouseTrial;

export interface BaselineDelta {
  overallDelta: number;
  smoothnessDelta: number;
  accuracyDelta: number;
  steadinessDelta: number;
  throughputDeltaBps: number;
  reentryDelta: number;
  improvedCount: number;
}

export interface DirectionSummary {
  sector: DirectionSector;
  trialCount: number;
  medianOverall: number;
  medianSmoothness: number;
  medianOvershootCount: number;
  medianMovementTimeMs: number;
}

export interface FatigueReport {
  evaluated: boolean;
  fatigueLevel: "none" | "mild" | "moderate";
  earlyOverallMedian: number;
  lateOverallMedian: number;
  overallDropPts: number;
  movementTimeChangePct: number;
  summary: string;
}

export interface AssistiveRecommendation {
  code:
    | "enlarge_targets"
    | "enable_dwell_select"
    | "take_rest_break"
    | "shorten_session"
    | "keep_current_setup";
  message: string;
}

export interface MouseSessionSummary {
  totalTrials: number;
  validTrials: number;
  droppedTrials: number;
  medianOverall: number;
  iqrOverall: number;
  medianEfficiency: number;
  medianSmoothness: number;
  medianAccuracy: number;
  medianSteadiness: number;
  medianThroughputBps: number;
  medianReactionTimeMs: number;
  medianMovementTimeMs: number;
  medianHomingRatio: number;
  avgOvershootCount: number;
  avgReentryCount: number;
  avgSubmovements: number;
  byDirection: DirectionSummary[];
  fatigue: FatigueReport;
  baselineDelta: BaselineDelta | null;
  recommendations: AssistiveRecommendation[];
}

export interface MouseSessionPoint {
  recordedAtIso: string;
  overall: number;
  smoothness: number;
  accuracy: number;
  throughputBps: number;
  reentryAvg: number;
}

export interface MouseForecastPoint {
  horizonDays: number;
  dateLabel: string;
  predicted: number;
  ciLow: number;
  ciHigh: number;
}

export interface MouseAlert {
  severity: "moderate" | "high";
  label: string;
  modifiedZ: number;
  current: number;
  priorMedian: number;
}

export interface MouseAnomalyResult {
  enabled: boolean;
  isAnomaly: boolean;
  anomalyScore: number;
  reason: string | null;
}

export interface MouseAnalyticsReport {
  status: "calibrating" | "recovering" | "plateau" | "declining" | "high_volatility";
  confidence: "low" | "moderate";
  nSessions: number;
  slopePerWeek: number;
  slopeCi95Wk: [number, number] | null;
  history: Array<{ label: string; overall: number }>;
  forecast: MouseForecastPoint[];
  alerts: MouseAlert[];
  isolationForest: MouseAnomalyResult;
  message: string | null;
}