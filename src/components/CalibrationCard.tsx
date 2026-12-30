"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  computeCalibration,
  loadCalibration,
  saveCalibration,
  type CalibrationKeySample,
  type CalibrationResult,
  type CalibrationSweep,
  type InputDeviceType,
} from "@/core/calibration";

interface CalibrationCardProps {
  patientId: string;
  onCalibrated?: (cal: CalibrationResult) => void;
}

const CANVAS_W = 600;
const CANVAS_H = 200;
const PHRASE = "tap steady keys now";

const SWEEP_DEFS = [
  { start: { x: 65, y: 100 }, end: { x: 535, y: 100 }, prompt: "Step 1/2: Click the blue dot, then move smoothly to the green dot." },
  { start: { x: 300, y: 32 }, end: { x: 300, y: 168 }, prompt: "Step 1/2: Nice! Now click blue and move vertically to green." },
];

export function CalibrationCard({ patientId, onCalibrated }: CalibrationCardProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [deviceType, setDeviceType] = useState<InputDeviceType>("mouse");
  const [stage, setStage] = useState<"closed" | "sweep" | "keys">("closed");
  const [sweepIdx, setSweepIdx] = useState(0);
  const [tracking, setTracking] = useState(false);
  const [typed, setTyped] = useState("");
  const [currentCal, setCurrentCal] = useState<CalibrationResult | null>(null);
  const [hwWarning, setHwWarning] = useState<string | null>(null);

  const sweepsRef = useRef<CalibrationSweep[]>([{ moves: [] }, { moves: [] }]);
  const keysRef = useRef<CalibrationKeySample[]>([]);
  const downTimesRef = useRef<Record<string, number>>({});
  const lastUpRef = useRef<number | null>(null);

  useEffect(() => {
    const saved = loadCalibration(patientId);
    if (saved) {
      setCurrentCal(saved);
      setDeviceType(saved.deviceType);
    }
  }, [patientId]);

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
    ctx.arc(sw.start.x, sw.start.y, 16, 0, Math.PI * 2);
    ctx.fillStyle = tracking ? "#64748b" : "#2563eb";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sw.end.x, sw.end.y, 16, 0, Math.PI * 2);
    ctx.fillStyle = tracking ? "#16a34a" : "#94a3b8";
    ctx.fill();
  }, [stage, sweepIdx, tracking]);

  function getPt(e: PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const r = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (CANVAS_W / r.width),
      y: (e.clientY - r.top) * (CANVAS_H / r.height),
      t: performance.now(),
    };
  }

  function startCalibration() {
    sweepsRef.current = [{ moves: [] }, { moves: [] }];
    keysRef.current = [];
    downTimesRef.current = {};
    lastUpRef.current = null;
    setSweepIdx(0);
    setTracking(false);
    setTyped("");
    setStage("sweep");
  }

  function finalize(skipped = false) {
    const mainCanvas = document.querySelector<HTMLCanvasElement>("canvas.rehab-canvas");
    const rect = mainCanvas?.getBoundingClientRect();
    const result = computeCalibration({
      deviceType,
      screenW: window.screen.width,
      screenH: window.screen.height,
      dpr: window.devicePixelRatio || 1,
      canvasW: Math.round(rect?.width ?? 900),
      canvasH: Math.round(rect?.height ?? 600),
      sweeps: skipped ? [] : sweepsRef.current,
      keys: skipped ? [] : keysRef.current,
      skipped,
    });
    const { warning } = saveCalibration(patientId, result);
    setCurrentCal(result);
    setHwWarning(warning);
    setStage("closed");
    onCalibrated?.(result);
  }

  function handleCanvasDown(e: PointerEvent<HTMLCanvasElement>) {
    const pt = getPt(e);
    const sw = SWEEP_DEFS[sweepIdx];
    const activeSweep = sweepsRef.current[sweepIdx];
    if (!pt || !sw || !activeSweep) return;
    if (!tracking && Math.hypot(pt.x - sw.start.x, pt.y - sw.start.y) <= 28) {
      setTracking(true);
      activeSweep.moves = [pt];
    } else if (tracking && Math.hypot(pt.x - sw.end.x, pt.y - sw.end.y) <= 32) {
      activeSweep.moves.push(pt);
      setTracking(false);
      if (sweepIdx + 1 < SWEEP_DEFS.length) setSweepIdx(sweepIdx + 1);
      else setStage("keys");
    }
  }

  function handleCanvasMove(e: PointerEvent<HTMLCanvasElement>) {
    if (!tracking) return;
    const pt = getPt(e);
    const activeSweep = sweepsRef.current[sweepIdx];
    if (!pt || !activeSweep) return;
    activeSweep.moves.push(pt);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.repeat || e.key.length !== 1) return;
    downTimesRef.current[e.code] = performance.now();
  }

  function handleKeyUp(e: KeyboardEvent<HTMLInputElement>) {
    const downT = downTimesRef.current[e.code];
    delete downTimesRef.current[e.code];
    if (downT === undefined) return;
    const now = performance.now();
    const dwellMs = now - downT;
    const flightMs = lastUpRef.current !== null ? Math.max(0, downT - lastUpRef.current) : null;
    lastUpRef.current = now;
    keysRef.current.push({ dwellMs, flightMs });
  }

  return (
    <section className="card">
      <div className="toolbar" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <strong>Pre-Session Hardware Calibration (15s)</strong>
            {currentCal?.completed && <span className="pill pill-good">Calibrated</span>}
          </div>
          <div className="kpi-sub" style={{ marginTop: "4px" }}>
            {currentCal?.completed
              ? `${currentCal.deviceType} | ${currentCal.screenW}x${currentCal.screenH} (DPR ${currentCal.dpr}) | ${currentCal.pollHzEst} Hz | gain ${currentCal.gainRatio}x`
              : "Normalizes screen resolution, mouse sensitivity, and keyboard timing before each session."}
          </div>
        </div>
        <div className="toolbar" style={{ gap: "8px" }}>
          <select
            value={deviceType}
            onChange={(e) => setDeviceType(e.target.value as InputDeviceType)}
            style={{ padding: "6px 10px", borderRadius: "8px", border: "1px solid #cbd5e1" }}
          >
            <option value="mouse">Desktop Mouse</option>
            <option value="trackpad">Laptop Trackpad</option>
            <option value="touch">Touchscreen</option>
            <option value="stylus">Stylus / Pen</option>
          </select>
          <button type="button" className="btn btn-primary" onClick={startCalibration}>
            {currentCal?.completed ? "Re-run Calibration" : "Run 15s Calibration"}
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

      {stage === "sweep" && (
        <div style={{ marginTop: "14px" }}>
          <div style={{ fontWeight: 600, marginBottom: "8px", fontSize: "0.9rem" }}>
            {SWEEP_DEFS[sweepIdx]?.prompt}
          </div>
          <canvas
            ref={canvasRef}
            width={CANVAS_W}
            height={CANVAS_H}
            style={{ width: "100%", maxWidth: "600px", border: "1px dashed #94a3b8", borderRadius: "8px", touchAction: "none", display: "block" }}
            onPointerDown={handleCanvasDown}
            onPointerMove={handleCanvasMove}
          />
        </div>
      )}

      {stage === "keys" && (
        <div style={{ marginTop: "14px" }}>
          <div style={{ fontWeight: 600, marginBottom: "6px", fontSize: "0.9rem" }}>
            Step 2/2 (7s): Type comfortably: <code>{PHRASE}</code>
          </div>
          <input
            type="text"
            value={typed}
            autoFocus
            autoComplete="off"
            placeholder="Type the phrase above..."
            onKeyDown={handleKeyDown}
            onKeyUp={handleKeyUp}
            onChange={(e) => {
              const val = e.target.value;
              setTyped(val);
              if (val.length >= PHRASE.length) finalize(false);
            }}
            style={{ width: "100%", maxWidth: "400px", padding: "8px 12px", borderRadius: "8px", border: "1px solid #cbd5e1" }}
          />
          <div className="kpi-sub" style={{ marginTop: "4px" }}>
            {typed.length} / {PHRASE.length} characters
          </div>
        </div>
      )}
    </section>
  );
}