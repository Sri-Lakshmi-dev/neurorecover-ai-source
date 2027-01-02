"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import {
  computeMouseCalibration,
  loadMouseCalibration,
  saveMouseCalibration,
  type MouseCalibrationResult,
  type PointerDeviceType,
  type RawPointerSample,
} from "../modules/mouse-rehab";

interface CalibrationCardProps {
  patientId: string;
  onCalibrated?: (cal: MouseCalibrationResult) => void;
}

const CANVAS_W = 600;
const CANVAS_H = 200;
const REST_MS = 2000;

const SWEEP_DEFS = [
  {
    start: { x: 75, y: 100 },
    end: { x: 525, y: 100 },
    idealDistancePx: 450,
    prompt: "Step 2/3: Click the blue dot, then move gently across to the green dot.",
  },
  {
    start: { x: 300, y: 34 },
    end: { x: 300, y: 166 },
    idealDistancePx: 132,
    prompt: "Step 3/3: Click the blue dot, then move gently down to the green dot.",
  },
];

export function CalibrationCard({ patientId, onCalibrated }: CalibrationCardProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onCalibratedRef = useRef(onCalibrated);
  onCalibratedRef.current = onCalibrated;

  const [deviceType, setDeviceType] = useState<PointerDeviceType>("mouse");
  const [stage, setStage] = useState<"closed" | "rest" | "sweep">("closed");
  const [sweepIdx, setSweepIdx] = useState(0);
  const [tracking, setTracking] = useState(false);
  const [currentCal, setCurrentCal] = useState<MouseCalibrationResult | null>(null);
  const [hwWarning, setHwWarning] = useState<string | null>(null);

  const restSamplesRef = useRef<RawPointerSample[]>([]);
  const lastRestPtRef = useRef<{ x: number; y: number }>({ x: CANVAS_W / 2, y: CANVAS_H / 2 });
  const sweepsRef = useRef<RawPointerSample[][]>([[], []]);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const saved = loadMouseCalibration(patientId);
    if (saved) {
      setCurrentCal(saved);
      setDeviceType(saved.deviceType);
      onCalibratedRef.current?.(saved);
    }
  }, [patientId]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  useEffect(() => {
    if (stage !== "sweep") return;
    const canvas = canvasRef.current;
    const sw = SWEEP_DEFS[sweepIdx];
    if (!canvas || !sw) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.beginPath();
    ctx.setLineDash([6, 6]);
    ctx.moveTo(sw.start.x, sw.start.y);
    ctx.lineTo(sw.end.x, sw.end.y);
    ctx.strokeStyle = "#94a3b8";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(sw.start.x, sw.start.y, 18, 0, Math.PI * 2);
    ctx.fillStyle = tracking ? "#64748b" : "#2563eb";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sw.end.x, sw.end.y, 20, 0, Math.PI * 2);
    ctx.fillStyle = tracking ? "#16a34a" : "#94a3b8";
    ctx.fill();
  }, [stage, sweepIdx, tracking]);

  function stopRaf() {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }

  function getPt(e: PointerEvent<HTMLCanvasElement>): RawPointerSample | null {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const r = canvas.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    return {
      x: (e.clientX - r.left) * (CANVAS_W / r.width),
      y: (e.clientY - r.top) * (CANVAS_H / r.height),
      t: performance.now(),
    };
  }

  function finalize(skipped = false) {
    stopRaf();
    const mainCanvas = document.querySelector<HTMLCanvasElement>("canvas.rehab-canvas");
    const rect = mainCanvas?.getBoundingClientRect();
    const result = computeMouseCalibration({
      deviceType,
      screenW: window.screen.width,
      screenH: window.screen.height,
      dpr: window.devicePixelRatio || 1,
      canvasW: Math.round(rect?.width ?? 900),
      canvasH: Math.round(rect?.height ?? 600),
      restingSamples: skipped ? [] : restSamplesRef.current,
      sweeps: skipped
        ? []
        : SWEEP_DEFS.map((sw, idx) => ({
            idealDistancePx: sw.idealDistancePx,
            moves: sweepsRef.current[idx] ?? [],
          })),
      skipped,
    });
    const { warning } = saveMouseCalibration(patientId, result);
    setCurrentCal(result);
    setHwWarning(warning);
    setStage("closed");
    setTracking(false);
    onCalibratedRef.current?.(result);
  }

  function startCalibration() {
    stopRaf();
    restSamplesRef.current = [];
    sweepsRef.current = [[], []];
    lastRestPtRef.current = { x: CANVAS_W / 2, y: CANVAS_H / 2 };
    setSweepIdx(0);
    setTracking(false);
    setStage("rest");

    const startMs = performance.now();
    const tick = () => {
      const elapsed = performance.now() - startMs;
      const pct = Math.min(1, elapsed / REST_MS);
      const last = lastRestPtRef.current;
      if (restSamplesRef.current.length < 4 || elapsed > restSamplesRef.current.length * 50) {
        restSamplesRef.current.push({ x: last.x, y: last.y, t: performance.now() });
      }
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (ctx) {
        ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
        ctx.beginPath();
        ctx.arc(CANVAS_W / 2, CANVAS_H / 2, 30, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(37, 99, 235, 0.12)";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(
          CANVAS_W / 2,
          CANVAS_H / 2,
          36,
          -Math.PI / 2,
          -Math.PI / 2 + pct * Math.PI * 2
        );
        ctx.strokeStyle = "#2563eb";
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(CANVAS_W / 2, CANVAS_H / 2, 6, 0, Math.PI * 2);
        ctx.fillStyle = "#2563eb";
        ctx.fill();
      }
      if (elapsed >= REST_MS) {
        stopRaf();
        setStage("sweep");
      } else {
        rafRef.current = requestAnimationFrame(tick);
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  }

  function handleCanvasDown(e: PointerEvent<HTMLCanvasElement>) {
    if (stage !== "sweep") return;
    const pt = getPt(e);
    const sw = SWEEP_DEFS[sweepIdx];
    const activeSweep = sweepsRef.current[sweepIdx];
    if (!pt || !sw || !activeSweep) return;
    if (!tracking && Math.hypot(pt.x - sw.start.x, pt.y - sw.start.y) <= 30) {
      setTracking(true);
      sweepsRef.current[sweepIdx] = [pt];
    } else if (tracking && Math.hypot(pt.x - sw.end.x, pt.y - sw.end.y) <= 34) {
      activeSweep.push(pt);
      setTracking(false);
      if (sweepIdx + 1 < SWEEP_DEFS.length) setSweepIdx(sweepIdx + 1);
      else finalize(false);
    }
  }

  function handleCanvasMove(e: PointerEvent<HTMLCanvasElement>) {
    const pt = getPt(e);
    if (!pt) return;
    if (stage === "rest") {
      lastRestPtRef.current = { x: pt.x, y: pt.y };
      restSamplesRef.current.push(pt);
    } else if (stage === "sweep" && tracking) {
      sweepsRef.current[sweepIdx]?.push(pt);
    }
  }

  return (
    <section className="card">
      <div className="toolbar" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <strong>Pre-Session Pointer Calibration (Mouse Only)</strong>
            {currentCal?.completed && <span className="pill pill-good">Calibrated</span>}
          </div>
          <div className="kpi-sub" style={{ marginTop: "4px" }}>
            {currentCal?.completed
              ? `${currentCal.deviceType} | jitter ${currentCal.restingJitterPx} px | ${currentCal.effectivePollHz} Hz | comfort ${currentCal.comfortSpeedPxS} px/s | rec. ${currentCal.adaptive.recommendedTargetRadiusPx}px targets & ${currentCal.adaptive.recommendedSelectionMode} mode`
              : "2-second hold-still baseline + 2 gentle sweeps to adapt target size, dwell mode, and movement onset."}
          </div>
        </div>
        <div className="toolbar" style={{ gap: "8px", flexWrap: "wrap" }}>
          <select
            value={deviceType}
            onChange={(e) => setDeviceType(e.target.value as PointerDeviceType)}
            style={{ padding: "6px 10px", borderRadius: "8px", border: "1px solid #cbd5e1" }}
          >
            <option value="mouse">Desktop Mouse</option>
            <option value="trackpad">Laptop Trackpad</option>
            <option value="touch">Touchscreen</option>
            <option value="stylus">Stylus / Pen</option>
            <option value="adaptive_pointer">Adaptive Pointer</option>
          </select>
          <button type="button" className="btn btn-primary" onClick={startCalibration}>
            {currentCal?.completed ? "Re-run Calibration" : "Start Pointer Calibration"}
          </button>
          {stage !== "closed" && (
            <button type="button" className="btn btn-secondary" onClick={() => finalize(true)}>
              Skip
            </button>
          )}
        </div>
      </div>

      {hwWarning && (
        <div
          className="alert"
          style={{
            marginTop: "10px",
            background: "rgba(245, 158, 11, 0.12)",
            border: "1px solid rgba(245, 158, 11, 0.4)",
            padding: "8px 12px",
            borderRadius: "8px",
            fontSize: "0.85rem",
          }}
        >
          Hardware shift detected: {hwWarning}
        </div>
      )}

      {stage !== "closed" && (
        <div style={{ marginTop: "14px" }}>
          <div style={{ fontWeight: 600, marginBottom: "8px", fontSize: "0.9rem" }}>
            {stage === "rest"
              ? "Step 1/3: Hover near the blue center dot and hold as still as you can for 2 seconds."
              : SWEEP_DEFS[sweepIdx]?.prompt}
          </div>
          <canvas
            ref={canvasRef}
            width={CANVAS_W}
            height={CANVAS_H}
            style={{
              width: "100%",
              maxWidth: "600px",
              border: "1px dashed #94a3b8",
              borderRadius: "8px",
              touchAction: "none",
              display: "block",
            }}
            onPointerDown={handleCanvasDown}
            onPointerMove={handleCanvasMove}
          />
        </div>
      )}
    </section>
  );
}