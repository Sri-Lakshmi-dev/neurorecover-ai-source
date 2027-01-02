"use client";

import Link from "next/link";
import Chart from "chart.js/auto";
import { ArrowLeft } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import type {
  HandSide,
  MouseEventRecord,
  NeuroSummary,
  SpiralPoint,
  TargetSpec,
} from "../core";
import {
  extractMouseTrialMetrics,
  loadMouseCalibration,
  summarizeMouseSession,
  type MouseCalibrationResult,
  type MouseTrialResult,
  type RawPointerSample,
  type SelectionMode,
} from "../modules/mouse-rehab";
import { CalibrationCard } from "./CalibrationCard";

interface PreservedMouseModuleProps {
  patientId: string;
  initialConfig: {
    targets: TargetSpec[];
    spiral_ref: SpiralPoint[];
  };
  initialSummary: NeuroSummary;
}

const CANVAS_W = 900;
const CANVAS_H = 600;

function computeSpiralFit(ref: SpiralPoint[]) {
  if (ref.length === 0) return { scale: 1, offsetX: 0, offsetY: 0 };
  const xs = ref.map((p) => p.x);
  const ys = ref.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const pad = 42;
  const scale = Math.min(
    (CANVAS_W - 2 * pad) / Math.max(maxX - minX, 1),
    (CANVAS_H - 2 * pad) / Math.max(maxY - minY, 1)
  );
  const offsetX = (CANVAS_W - (maxX - minX) * scale) / 2 - minX * scale;
  const offsetY = (CANVAS_H - (maxY - minY) * scale) / 2 - minY * scale;
  return { scale, offsetX, offsetY };
}

function snapBoost(px: number): number {
  if (px >= 18) return 20;
  if (px >= 12) return 14;
  if (px >= 6) return 8;
  return 0;
}

export function PreservedMouseModule({
  patientId,
  initialConfig,
  initialSummary,
}: PreservedMouseModuleProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartInstanceRef = useRef<Chart | null>(null);

  const [selectedHand, setSelectedHand] = useState<HandSide>("right");
  const [summaryCache, setSummaryCache] = useState<NeuroSummary>(initialSummary);
  const [activeCal, setActiveCal] = useState<MouseCalibrationResult | null>(null);
  const [selectionMode, setSelectionMode] = useState<SelectionMode>("click");
  const [targetBoostPx, setTargetBoostPx] = useState<number>(0);

  const [task, setTask] = useState<"idle" | "target_click" | "spiral">("idle");
  const [targetCount, setTargetCount] = useState(0);
  const [spiralPct, setSpiralPct] = useState(0);
  const [spiralDone, setSpiralDone] = useState(false);
  const [trialResults, setTrialResults] = useState<MouseTrialResult[]>([]);
  const [status, setStatus] = useState("Ready");
  const [saving, setSaving] = useState(false);

  const targetIdxRef = useRef(0);
  const tracingRef = useRef(false);
  const progressIdxRef = useRef(0);
  const userTraceRef = useRef<{ x: number; y: number }[]>([]);
  const mouseEventsRef = useRef<MouseEventRecord[]>([]);
  const rawTrialRef = useRef<RawPointerSample[]>([]);
  const trialStartPtRef = useRef<RawPointerSample>({
    x: CANVAS_W / 2,
    y: CANVAS_H / 2,
    t: 0,
  });
  const shownAtRef = useRef<number>(0);
  const lastPtRef = useRef<RawPointerSample>({
    x: CANVAS_W / 2,
    y: CANVAS_H / 2,
    t: 0,
  });
  const dwellStartRef = useRef<number | null>(null);
  const dwellRafRef = useRef<number | null>(null);

  const taskRef = useRef(task);
  const activeCalRef = useRef(activeCal);
  const selectionModeRef = useRef(selectionMode);
  const targetBoostRef = useRef(targetBoostPx);
  taskRef.current = task;
  activeCalRef.current = activeCal;
  selectionModeRef.current = selectionMode;
  targetBoostRef.current = targetBoostPx;

  const spiralFit = useMemo(
    () => computeSpiralFit(initialConfig.spiral_ref),
    [initialConfig.spiral_ref]
  );

  const handLabel = (h: HandSide) => (h === "left" ? "Left Hand" : "Right Hand");

  const applyCalibration = useCallback(
    (cal: MouseCalibrationResult) => {
      setActiveCal(cal);
      if (cal.completed) {
        setSelectionMode(cal.adaptive.recommendedSelectionMode);
        const baseR = initialConfig.targets[0]?.r ?? 24;
        setTargetBoostPx(snapBoost(cal.adaptive.recommendedTargetRadiusPx - baseR));
      }
    },
    [initialConfig.targets]
  );

  useEffect(() => {
    const saved = loadMouseCalibration(patientId);
    if (saved) applyCalibration(saved);
  }, [patientId, applyCalibration]);

  const stopDwellLoop = useCallback(() => {
    if (dwellRafRef.current !== null) {
      cancelAnimationFrame(dwellRafRef.current);
      dwellRafRef.current = null;
    }
    dwellStartRef.current = null;
  }, []);

  useEffect(() => {
    return () => stopDwellLoop();
  }, [stopDwellLoop]);

  const toCanvas = useCallback(
    (pt: SpiralPoint) => ({
      x: pt.x * spiralFit.scale + spiralFit.offsetX,
      y: pt.y * spiralFit.scale + spiralFit.offsetY,
    }),
    [spiralFit]
  );

  const toSpiralRef = useCallback(
    (pt: { x: number; y: number }) => ({
      x: Number(((pt.x - spiralFit.offsetX) / spiralFit.scale).toFixed(2)),
      y: Number(((pt.y - spiralFit.offsetY) / spiralFit.scale).toFixed(2)),
    }),
    [spiralFit]
  );

  const drawTargets = useCallback(
    (dwellPct = 0) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
      const t = initialConfig.targets[targetIdxRef.current];
      if (!t) return;

      const effectiveR = t.r + targetBoostRef.current;
      const startPt = trialStartPtRef.current;

      // Subtle dashed reach line + active cursor trail
      ctx.beginPath();
      ctx.setLineDash([6, 6]);
      ctx.moveTo(startPt.x, startPt.y);
      ctx.lineTo(t.cx, t.cy);
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);

      const trail = rawTrialRef.current;
      if (trail.length > 1) {
        const p0 = trail[0];
        if (p0) {
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          for (let i = 1; i < trail.length; i++) {
            const pi = trail[i];
            if (pi) ctx.lineTo(pi.x, pi.y);
          }
          ctx.strokeStyle = "rgba(37, 99, 235, 0.45)";
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }
      }

      ctx.beginPath();
      ctx.arc(t.cx, t.cy, effectiveR, 0, Math.PI * 2);
      ctx.fillStyle = "#fde68a";
      ctx.fill();
      ctx.strokeStyle = "#d97706";
      ctx.lineWidth = 3;
      ctx.stroke();

      if (dwellPct > 0) {
        ctx.beginPath();
        ctx.arc(
          t.cx,
          t.cy,
          effectiveR + 7,
          -Math.PI / 2,
          -Math.PI / 2 + dwellPct * Math.PI * 2
        );
        ctx.strokeStyle = "#16a34a";
        ctx.lineWidth = 6;
        ctx.stroke();
      }

      ctx.fillStyle = "#0f172a";
      ctx.font = "bold 15px system-ui";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(t.id), t.cx, t.cy);
    },
    [initialConfig.targets]
  );

  const drawSpiral = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    const ref = initialConfig.spiral_ref;
    if (ref.length === 0) return;

    ctx.beginPath();
    ref.forEach((pt, i) => {
      const c = toCanvas(pt);
      if (i === 0) ctx.moveTo(c.x, c.y);
      else ctx.lineTo(c.x, c.y);
    });
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 14;
    ctx.lineCap = "round";
    ctx.stroke();

    const progressIdx = progressIdxRef.current;
    if (progressIdx > 0) {
      ctx.beginPath();
      for (let i = 0; i <= progressIdx; i++) {
        const pt = ref[i];
        if (!pt) continue;
        const c = toCanvas(pt);
        if (i === 0) ctx.moveTo(c.x, c.y);
        else ctx.lineTo(c.x, c.y);
      }
      ctx.strokeStyle = "#16a34a";
      ctx.lineWidth = 14;
      ctx.lineCap = "round";
      ctx.stroke();
    }

    const userTrace = userTraceRef.current;
    if (userTrace.length > 1 && userTrace[0]) {
      ctx.beginPath();
      userTrace.forEach((p, i) => {
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.strokeStyle = "#0f766e";
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    const curRef = ref[progressIdx];
    const lastRef = ref[ref.length - 1];
    if (lastRef) {
      const last = toCanvas(lastRef);
      ctx.fillStyle = "#b91c1c";
      ctx.beginPath();
      ctx.arc(last.x, last.y, 9, 0, Math.PI * 2);
      ctx.fill();
    }
    if (curRef) {
      const cur = toCanvas(curRef);
      ctx.fillStyle = "#15803d";
      ctx.beginPath();
      ctx.arc(cur.x, cur.y, 9, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [initialConfig.spiral_ref, toCanvas]);

  const userObj = summaryCache.users?.[patientId];
  const d = userObj?.hands?.[selectedHand];

  const liveSummary = useMemo(
    () => (trialResults.length > 0 ? summarizeMouseSession(trialResults) : null),
    [trialResults]
  );

  useEffect(() => {
    const canvas = chartCanvasRef.current;
    if (!canvas) return;
    if (chartInstanceRef.current) {
      chartInstanceRef.current.destroy();
      chartInstanceRef.current = null;
    }
    const labels = d?.history.map((h) => h.session_id) ?? [];
    const values = d?.history.map((h) => h.mri) ?? [];

    chartInstanceRef.current = new Chart(canvas, {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            label: "MRI Score",
            data: values,
            borderColor: "#0f766e",
            backgroundColor: "rgba(15, 118, 110, 0.10)",
            fill: true,
            tension: 0.35,
            pointRadius: 4,
            pointHoverRadius: 6,
          },
          {
            label: "Baseline (50)",
            data: labels.map(() => 50),
            borderColor: "#94a3b8",
            borderDash: [6, 6],
            borderWidth: 1.5,
            pointRadius: 0,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: "#64748b" } } },
        scales: {
          y: { min: 0, max: 100, grid: { color: "#e2e8f0" }, ticks: { color: "#64748b" } },
          x: { grid: { display: false }, ticks: { color: "#64748b", maxRotation: 35 } },
        },
      },
    });

    return () => {
      chartInstanceRef.current?.destroy();
      chartInstanceRef.current = null;
    };
  }, [d]);

  const completeCurrentTarget = useCallback(
    (confirmPt: RawPointerSample) => {
      const t = initialConfig.targets[targetIdxRef.current];
      if (!t) return;
      const effectiveR = t.r + targetBoostRef.current;
      const cal = activeCalRef.current;

      mouseEventsRef.current.push({
        x: Number(confirmPt.x.toFixed(2)),
        y: Number(confirmPt.y.toFixed(2)),
        t: confirmPt.t,
        type: "up",
        task: "target_click",
        target_id: t.id,
      });

      const samplesForTrial = [...rawTrialRef.current, confirmPt];
      const trialMetrics = extractMouseTrialMetrics(
        samplesForTrial,
        {
          startX: trialStartPtRef.current.x,
          startY: trialStartPtRef.current.y,
          targetX: t.cx,
          targetY: t.cy,
          targetRadiusPx: effectiveR,
          shownAtMs: shownAtRef.current,
          selectionMode: selectionModeRef.current,
          confirmedAtMs: confirmPt.t,
        },
        {
          onsetThresholdPx: cal?.adaptive.onsetThresholdPx ?? 10,
          restingSpeedPxS: cal?.restingSpeedPxS ?? 5,
          minStallMs: cal?.adaptive.minStallMs ?? 250,
          stallSpeedFloorPxS: cal?.adaptive.stallSpeedFloorPxS ?? 12,
          rawPollHz: cal?.effectivePollHz ?? 60,
        }
      );
      setTrialResults((prev) => [...prev, trialMetrics]);

      const nextIdx = targetIdxRef.current + 1;
      targetIdxRef.current = nextIdx;
      setTargetCount(nextIdx);
      trialStartPtRef.current = confirmPt;
      rawTrialRef.current = [confirmPt];
      shownAtRef.current = performance.now();
      dwellStartRef.current = null;

      if (nextIdx >= initialConfig.targets.length) {
        stopDwellLoop();
        setTask("spiral");
        progressIdxRef.current = 0;
        userTraceRef.current = [];
        setStatus("Click the green dot once to start tracing");
        setTimeout(() => drawSpiral(), 0);
      } else {
        setStatus(
          selectionModeRef.current === "dwell"
            ? `Target ${nextIdx + 1}/${initialConfig.targets.length} — hold steady inside the circle`
            : `Target ${nextIdx + 1}/${initialConfig.targets.length} — reach & click inside the circle`
        );
        drawTargets(0);
      }
    },
    [drawSpiral, drawTargets, initialConfig.targets, stopDwellLoop]
  );

  const startDwellLoop = useCallback(() => {
    stopDwellLoop();
    const tick = () => {
      if (taskRef.current !== "target_click" || selectionModeRef.current !== "dwell") {
        dwellRafRef.current = null;
        return;
      }
      const t = initialConfig.targets[targetIdxRef.current];
      if (!t) {
        dwellRafRef.current = null;
        return;
      }
      const now = performance.now();
      const pt = lastPtRef.current;
      const effectiveR = t.r + targetBoostRef.current;
      const dwellTargetMs = activeCalRef.current?.adaptive.recommendedDwellMs ?? 700;
      const inside = Math.hypot(pt.x - t.cx, pt.y - t.cy) <= effectiveR;
      if (inside) {
        if (dwellStartRef.current === null) dwellStartRef.current = now;
        const pct = Math.min(1, (now - dwellStartRef.current) / dwellTargetMs);
        drawTargets(pct);
        if (pct >= 1) {
          completeCurrentTarget({ x: pt.x, y: pt.y, t: now });
          if (taskRef.current === "target_click") {
            dwellRafRef.current = requestAnimationFrame(tick);
          }
          return;
        }
      } else {
        dwellStartRef.current = null;
        drawTargets(0);
      }
      dwellRafRef.current = requestAnimationFrame(tick);
    };
    dwellRafRef.current = requestAnimationFrame(tick);
  }, [completeCurrentTarget, drawTargets, initialConfig.targets, stopDwellLoop]);

  useEffect(() => {
    if (task === "target_click") {
      if (selectionMode === "dwell") startDwellLoop();
      else stopDwellLoop();
      drawTargets(0);
    }
  }, [task, selectionMode, targetBoostPx, startDwellLoop, stopDwellLoop, drawTargets]);

  function getCanvasPos(e: PointerEvent<HTMLCanvasElement>): RawPointerSample | null {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: (e.clientX - rect.left) * (CANVAS_W / rect.width),
      y: (e.clientY - rect.top) * (CANVAS_H / rect.height),
      t: performance.now(),
    };
  }

  function handleStart() {
    stopDwellLoop();
    const now = performance.now();
    mouseEventsRef.current = [];
    targetIdxRef.current = 0;
    tracingRef.current = false;
    progressIdxRef.current = 0;
    userTraceRef.current = [];
    const startPt: RawPointerSample = { x: CANVAS_W / 2, y: CANVAS_H / 2, t: now };
    trialStartPtRef.current = startPt;
    lastPtRef.current = startPt;
    rawTrialRef.current = [startPt];
    shownAtRef.current = now;

    setTrialResults([]);
    setTargetCount(0);
    setSpiralPct(0);
    setSpiralDone(false);
    setTask("target_click");
    setStatus(
      selectionMode === "dwell"
        ? `Hover inside each target (${handLabel(selectedHand)})`
        : `Reach & click inside each target (${handLabel(selectedHand)})`
    );
    setTimeout(() => drawTargets(0), 0);
  }

  function handlePointerMove(e: PointerEvent<HTMLCanvasElement>) {
    if (task === "idle") return;
    const p = getCanvasPos(e);
    if (!p) return;
    lastPtRef.current = p;

    if (task === "target_click") {
      const target = initialConfig.targets[targetIdxRef.current];
      if (!target) return;
      mouseEventsRef.current.push({
        x: Number(p.x.toFixed(2)),
        y: Number(p.y.toFixed(2)),
        t: p.t,
        type: "move",
        task: "target_click",
        target_id: target.id,
      });
      rawTrialRef.current.push(p);
      if (selectionMode !== "dwell") drawTargets(0);
    } else if (task === "spiral" && tracingRef.current) {
      const refPt = toSpiralRef(p);
      mouseEventsRef.current.push({
        x: refPt.x,
        y: refPt.y,
        t: p.t,
        type: "move",
        task: "spiral",
      });
      userTraceRef.current.push({ x: p.x, y: p.y });

      const ref = initialConfig.spiral_ref;
      const maxLook = Math.min(progressIdxRef.current + 25, ref.length - 1);
      let bestIdx = progressIdxRef.current;
      let bestDist = 60;
      for (let i = progressIdxRef.current; i <= maxLook; i++) {
        const pt = ref[i];
        if (!pt) continue;
        const c = toCanvas(pt);
        const dist = Math.hypot(p.x - c.x, p.y - c.y);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
      progressIdxRef.current = bestIdx;
      const pct = ref.length > 1 ? Math.round((bestIdx / (ref.length - 1)) * 100) : 100;
      setSpiralPct(pct);
      drawSpiral();

      if (bestIdx >= ref.length - 3) {
        tracingRef.current = false;
        setSpiralDone(true);
        mouseEventsRef.current.push({
          x: refPt.x,
          y: refPt.y,
          t: performance.now(),
          type: "up",
          task: "spiral",
        });
        setStatus("Spiral 100% complete! Click Finish & Save.");
      } else {
        setStatus(`Tracing spiral (${pct}%) — click again to pause`);
      }
    }
  }

  function handlePointerDown(e: PointerEvent<HTMLCanvasElement>) {
    if (task === "idle") return;
    const p = getCanvasPos(e);
    if (!p) return;
    lastPtRef.current = p;

    if (task === "target_click") {
      const t = initialConfig.targets[targetIdxRef.current];
      if (!t) return;
      mouseEventsRef.current.push({
        x: Number(p.x.toFixed(2)),
        y: Number(p.y.toFixed(2)),
        t: p.t,
        type: "down",
        task: "target_click",
        target_id: t.id,
      });
      rawTrialRef.current.push(p);
    } else if (task === "spiral") {
      const refPt = toSpiralRef(p);
      if (!tracingRef.current) {
        tracingRef.current = true;
        mouseEventsRef.current.push({
          x: refPt.x,
          y: refPt.y,
          t: p.t,
          type: "down",
          task: "spiral",
        });
        setStatus("Tracing... follow the spiral to the red dot");
      } else {
        tracingRef.current = false;
        mouseEventsRef.current.push({
          x: refPt.x,
          y: refPt.y,
          t: p.t,
          type: "up",
          task: "spiral",
        });
        setStatus("Paused — click to resume or Finish & Save");
      }
    }
  }

  function handlePointerUp(e: PointerEvent<HTMLCanvasElement>) {
    if (task !== "target_click") return;
    const p = getCanvasPos(e);
    const t = initialConfig.targets[targetIdxRef.current];
    if (!p || !t) return;

    const effectiveR = t.r + targetBoostRef.current;
    const dist = Math.hypot(p.x - t.cx, p.y - t.cy);
    if (dist <= effectiveR) {
      completeCurrentTarget(p);
    } else if (selectionMode === "click") {
      setStatus("Close! Move inside the yellow circle and click (or switch to Dwell Hover).");
    }
  }

  async function handleFinish() {
    stopDwellLoop();
    setSaving(true);
    setStatus("Saving & computing MRI...");
    try {
      const res = await fetch("/api/neuro", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          hand: selectedHand,
          keys: [],
          mouse: mouseEventsRef.current,
        }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        setSummaryCache(json.summary);
        setStatus(`Saved (${handLabel(selectedHand)})!`);
        setTask("idle");
        tracingRef.current = false;
      } else {
        setStatus(json.error || "Save failed.");
      }
    } catch {
      setStatus("Save failed.");
    } finally {
      setSaving(false);
    }
  }

  const progressBarPct =
    task === "target_click"
      ? (targetCount / Math.max(1, initialConfig.targets.length)) * 50
      : task === "spiral"
      ? 50 + spiralPct * 0.5
      : spiralDone
      ? 100
      : 0;

  const baseDiff = d ? Number((d.mri - 50).toFixed(1)) : 0;
  const prevDiff = d ? Number((d.delta_prev ?? 0).toFixed(1)) : 0;
  const lVal =
    userObj?.left_mri !== null && userObj?.left_mri !== undefined ? userObj.left_mri : "--";
  const rVal =
    userObj?.right_mri !== null && userObj?.right_mri !== undefined ? userObj.right_mri : "--";

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1>Mouse Rehabilitation — NeuroRecover</h1>
          <p>
            Adaptive motor-impairment target reach &amp; spiral tracing studio (mouse only).
          </p>
        </div>
        <div className="toolbar">
          <div className="seg-group" role="group" aria-label="Select hand">
            <button
              type="button"
              disabled={task !== "idle"}
              className={selectedHand === "left" ? "seg-btn active" : "seg-btn"}
              onClick={() => setSelectedHand("left")}
            >
              Left Hand
            </button>
            <button
              type="button"
              disabled={task !== "idle"}
              className={selectedHand === "right" ? "seg-btn active" : "seg-btn"}
              onClick={() => setSelectedHand("right")}
            >
              Right Hand
            </button>
          </div>
          <Link href="/patient/dashboard" className="btn btn-secondary">
            <ArrowLeft size={16} />
            <span>Back to Dashboard</span>
          </Link>
        </div>
      </div>

      <section className="grid-4">
        <div className="card">
          <div className="kpi-label">Motor Recovery Index ({handLabel(selectedHand)})</div>
          <div className="kpi-value">{d?.ready ? d.mri : "--"}</div>
          <div className="kpi-sub">
            {d?.ready
              ? `${prevDiff > 0 ? "+" : ""}${prevDiff} vs prev · ${baseDiff > 0 ? "+" : ""}${baseDiff} vs base`
              : "Session 1 sets baseline (50)"}
          </div>
        </div>

        <div className="card">
          <div className="kpi-label">Daily Status</div>
          <div style={{ marginTop: "10px" }}>
            <span
              className={`pill ${
                d?.day_status === "improved"
                  ? "pill-good"
                  : d?.day_status === "declined"
                  ? "pill-bad"
                  : "pill-warn"
              }`}
            >
              {d?.ready ? d.day_status : "New Profile"}
            </span>
          </div>
          <div className="kpi-sub">
            {d?.ready
              ? `${handLabel(selectedHand)} · ${d.baseline_ready ? "5-session baseline" : `base ${d.calib_count}/5`}`
              : `${handLabel(selectedHand)} (0 sessions)`}
          </div>
        </div>

        <div className="card">
          <div className="kpi-label">14-Day Trend</div>
          <div className="kpi-value" style={{ fontSize: "1.6rem" }}>
            {d?.ready ? `${d.slope_per_week > 0 ? "+" : ""}${d.slope_per_week}/wk` : "--"}
          </div>
          <div className="kpi-sub">
            {d?.ready ? `Trend: ${d.trend_label}` : "Complete 2+ sessions"}
          </div>
        </div>

        <div className="card">
          <div className="kpi-label">Bilateral Hand Comparison</div>
          <div className="kpi-value" style={{ fontSize: "1.35rem", marginTop: "10px" }}>
            L: {lVal} · R: {rVal}
          </div>
          <div className="kpi-sub">
            {userObj?.hand_gap !== null && userObj?.hand_gap !== undefined
              ? `Left–Right gap: ${userObj.hand_gap} pts`
              : "Test both hands to compare"}
          </div>
        </div>
      </section>

      <CalibrationCard patientId={patientId} onCalibrated={applyCalibration} />

      <section className="studio-grid">
        <div className="card">
          <div
            className="toolbar"
            style={{ justifyContent: "space-between", flexWrap: "wrap", gap: "8px", marginBottom: "12px" }}
          >
            <h2 style={{ margin: 0 }}>Daily Motor Exercise — {handLabel(selectedHand)}</h2>
            <div className="toolbar" style={{ flexWrap: "wrap", gap: "8px" }}>
              <select
                value={selectionMode}
                onChange={(e) => setSelectionMode(e.target.value as SelectionMode)}
                style={{ padding: "6px 8px", borderRadius: "8px", border: "1px solid #cbd5e1", fontSize: "0.84rem" }}
              >
                <option value="click">Click to Confirm</option>
                <option value="dwell">Dwell Hover (no click)</option>
              </select>
              <select
                value={targetBoostPx}
                onChange={(e) => setTargetBoostPx(Number(e.target.value))}
                style={{ padding: "6px 8px", borderRadius: "8px", border: "1px solid #cbd5e1", fontSize: "0.84rem" }}
              >
                <option value={0}>Target: Default</option>
                <option value={8}>Target: +8 px</option>
                <option value={14}>Target: +14 px</option>
                <option value={20}>Target: +20 px</option>
              </select>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleStart}
                disabled={task !== "idle" || saving}
              >
                Start Exercise
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleFinish}
                disabled={task !== "spiral" || saving}
              >
                Finish &amp; Save
              </button>
            </div>
          </div>

          <div className="step-badges">
            <span
              className={`step-chip ${
                task === "target_click"
                  ? "active"
                  : targetCount >= initialConfig.targets.length
                  ? "done"
                  : ""
              }`}
            >
              1. Target Reach ({targetCount}/{initialConfig.targets.length})
            </span>
            <span className={`step-chip ${spiralDone ? "done" : task === "spiral" ? "active" : ""}`}>
              2. Spiral Trace ({spiralPct}%)
            </span>
            <span
              style={{
                marginLeft: "auto",
                fontSize: "0.84rem",
                fontWeight: 600,
                color: "var(--primary)",
                alignSelf: "center",
              }}
            >
              {status}
            </span>
          </div>

          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${progressBarPct}%` }} />
          </div>

          <canvas
            ref={canvasRef}
            width={CANVAS_W}
            height={CANVAS_H}
            className="rehab-canvas"
            onPointerMove={handlePointerMove}
            onPointerDown={handlePointerDown}
            onPointerUp={handlePointerUp}
          />

          {activeCal?.completed && (
            <div className="kpi-sub" style={{ marginTop: "8px" }}>
              Active calibration: {activeCal.deviceType} · jitter {activeCal.restingJitterPx} px ·{" "}
              {activeCal.effectivePollHz} Hz · onset {activeCal.adaptive.onsetThresholdPx} px
            </div>
          )}

          {liveSummary && (
            <div className="card" style={{ marginTop: "14px", background: "#f8fafc" }}>
              <div className="toolbar" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
                <strong>Motor Rehab Session Breakdown (Live)</strong>
                <span className="pill pill-blue">
                  {liveSummary.validTrials} valid / {liveSummary.totalTrials} targets
                </span>
              </div>

              <div className="grid-4" style={{ marginTop: "10px" }}>
                <div>
                  <div className="kpi-sub" style={{ margin: 0 }}>Median Score</div>
                  <strong style={{ fontSize: "1.15rem" }}>{liveSummary.medianOverall}</strong>
                  <div className="kpi-sub" style={{ margin: 0 }}>IQR ±{liveSummary.iqrOverall}</div>
                </div>
                <div>
                  <div className="kpi-sub" style={{ margin: 0 }}>Throughput</div>
                  <strong style={{ fontSize: "1.15rem" }}>{liveSummary.medianThroughputBps} bits/s</strong>
                  <div className="kpi-sub" style={{ margin: 0 }}>Homing {Math.round(liveSummary.medianHomingRatio * 100)}%</div>
                </div>
                <div>
                  <div className="kpi-sub" style={{ margin: 0 }}>Overshoots / Re-entries</div>
                  <strong style={{ fontSize: "1.15rem" }}>
                    {liveSummary.avgOvershootCount} / {liveSummary.avgReentryCount}
                  </strong>
                  <div className="kpi-sub" style={{ margin: 0 }}>Submov {liveSummary.avgSubmovements}</div>
                </div>
                <div>
                  <div className="kpi-sub" style={{ margin: 0 }}>Within-Session Fatigue</div>
                  <span
                    className={`pill ${
                      liveSummary.fatigue.fatigueLevel === "moderate"
                        ? "pill-bad"
                        : liveSummary.fatigue.fatigueLevel === "mild"
                        ? "pill-warn"
                        : "pill-good"
                    }`}
                  >
                    {liveSummary.fatigue.evaluated ? liveSummary.fatigue.fatigueLevel : "collecting"}
                  </span>
                </div>
              </div>

              <div className="table-wrap" style={{ marginTop: "10px" }}>
                <table>
                  <thead>
                    <tr>
                      <th>Direction</th>
                      <th>Trials</th>
                      <th>Score</th>
                      <th>Smoothness</th>
                      <th>Overshoots</th>
                      <th>Move Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {liveSummary.byDirection.map((dir) => (
                      <tr key={dir.sector}>
                        <td style={{ textTransform: "capitalize" }}>{dir.sector}</td>
                        <td>{dir.trialCount}</td>
                        <td><strong>{dir.trialCount ? dir.medianOverall : "--"}</strong></td>
                        <td>{dir.trialCount ? dir.medianSmoothness : "--"}</td>
                        <td>{dir.trialCount ? dir.medianOvershootCount : "--"}</td>
                        <td>{dir.trialCount ? `${Math.round(dir.medianMovementTimeMs)} ms` : "--"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div style={{ marginTop: "10px", fontSize: "0.84rem" }}>
                {liveSummary.recommendations.map((rec) => (
                  <div key={rec.code} style={{ marginTop: "4px" }}>
                    • {rec.message}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="stack">
          <div className="card">
            <div className="toolbar" style={{ justifyContent: "space-between", marginBottom: "10px" }}>
              <h3 style={{ margin: 0 }}>MRI Trajectory ({handLabel(selectedHand)})</h3>
              <span className="kpi-sub" style={{ margin: 0 }}>{d?.history.length ?? 0} sessions</span>
            </div>
            <div className="chart-canvas-wrap">
              <canvas ref={chartCanvasRef} />
            </div>
          </div>

          <div className="card">
            <h3>Top 3 Contributing Factors</h3>
            <ul className="factor-list">
              {!d?.ready || d.top_factors.length === 0 ? (
                <li className="factor-item">
                  Complete at least 2 sessions for {handLabel(selectedHand)} to compare feature changes against your baseline.
                </li>
              ) : (
                d.top_factors.map((f, idx) => {
                  const pct = Math.min(100, Math.round((Math.abs(f.z) / 4) * 100));
                  const color = f.z > 0 ? "var(--bad)" : "var(--good)";
                  return (
                    <li key={idx} className="factor-item">
                      <div className="factor-top">
                        <span>{f.text}</span>
                        <span style={{ color }}>z = {f.z}</span>
                      </div>
                      <div className="z-track">
                        <div className="z-fill" style={{ width: `${pct}%`, background: color }} />
                      </div>
                    </li>
                  );
                })
              )}
            </ul>
          </div>

          <div className="card">
            <h3>Session History ({handLabel(selectedHand)})</h3>
            <div className="table-wrap" style={{ maxHeight: "240px" }}>
              <table>
                <thead>
                  <tr>
                    <th>Session</th>
                    <th>Hand</th>
                    <th>MRI</th>
                    <th>vs Prev</th>
                    <th>vs Base</th>
                  </tr>
                </thead>
                <tbody>
                  {!d?.ready || d.history.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ color: "var(--muted)" }}>
                        No sessions recorded yet.
                      </td>
                    </tr>
                  ) : (
                    [...d.history].reverse().map((h, i) => {
                      const bDiff = Number((h.mri - 50).toFixed(1));
                      const pDiff = Number((h.delta_prev ?? 0).toFixed(1));
                      const bCls = h.mri > 50 ? "pill-good" : h.mri < 50 ? "pill-bad" : "pill-warn";
                      const pCls = pDiff > 0 ? "pill-good" : pDiff < 0 ? "pill-bad" : "pill-warn";
                      return (
                        <tr key={`${h.session_id}-${i}`}>
                          <td>{h.session_id}</td>
                          <td><span className="pill pill-blue">{h.hand}</span></td>
                          <td><strong>{h.mri}</strong></td>
                          <td>
                            <span className={`pill ${pCls}`}>{pDiff > 0 ? "+" : ""}{pDiff}</span>
                          </td>
                          <td>
                            <span className={`pill ${bCls}`}>{bDiff > 0 ? "+" : ""}{bDiff}</span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}