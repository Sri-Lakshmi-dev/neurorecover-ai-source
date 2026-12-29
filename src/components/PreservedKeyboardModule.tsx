"use client";

import Link from "next/link";
import { ArrowLeft, Download, RotateCcw } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import type { ExerciseDef, HistoryPoint, KeyEvent, OverallPoint } from "@/core";

interface HistoryPayload {
  points: HistoryPoint[];
  count: number;
  band: number;
  n_ref: number;
}

interface OverallPayload {
  points: OverallPoint[];
  overall_now: number | null;
  latest: Record<string, number>;
}

interface PreservedKeyboardModuleProps {
  exercises: ExerciseDef[];
  initialHistory: HistoryPayload;
  initialOverall: OverallPayload;
}

const LEFT_KEYS = new Set("qwertasdfgzxcvb".split(""));
const RIGHT_KEYS = new Set("yuiophjklnm".split(""));

const STATUS_COL: Record<string, string> = {
  baseline: "#0f766e",
  normal: "#475569",
  declined: "#b91c1c",
  improved: "#15803d",
};

const EX_COL: Record<string, string> = {
  both: "#0f766e",
  left: "#b45309",
  right: "#15803d",
  fatigue: "#334155",
};

export function PreservedKeyboardModule({
  exercises,
  initialHistory,
  initialOverall,
}: PreservedKeyboardModuleProps) {
  const [selectedExId, setSelectedExId] = useState(exercises[0].id);
  const [running, setRunning] = useState(false);
  const [rep, setRep] = useState(0);
  const [textVal, setTextVal] = useState("");
  const [warn, setWarn] = useState("");
  const [prog, setProg] = useState("");
  const [sentenceDisplay, setSentenceDisplay] = useState("Press Start");

  const [history, setHistory] = useState<HistoryPayload>(initialHistory);
  const [overall, setOverall] = useState<OverallPayload>(initialOverall);
  const [latestResultId, setLatestResultId] = useState<number | null>(null);

  const keysRef = useRef<KeyEvent[]>([]);
  const downRef = useRef<Map<string, { k: string; t: number }>>(new Map());
  const violRef = useRef(0);
  const shiftTotalRef = useRef(0);
  const newRepRef = useRef(true);
  const boxRef = useRef<HTMLTextAreaElement | null>(null);
  const graph1Ref = useRef<HTMLCanvasElement | null>(null);
  const graph2Ref = useRef<HTMLCanvasElement | null>(null);

  const curEx = exercises.find((e) => e.id === selectedExId) ?? exercises[0];

  const drawCanvasPlot = useCallback(
    (
      canvas: HTMLCanvasElement | null,
      pts: {
        id: number;
        n?: number;
        index: number;
        status: string | null;
        provisional?: boolean;
        exercise?: string;
        smooth?: number;
      }[],
      band: number | null,
      mode: "ex" | "all",
      lineKey: "index" | "smooth"
    ) => {
      if (!canvas) return;
      const g = canvas.getContext("2d");
      if (!g) return;
      const W = canvas.width;
      const H = canvas.height;
      const L = 56;
      const B = 40;
      const T = 20;
      const R = 20;
      g.clearRect(0, 0, W, H);

      const y = (v: number) => T + (H - T - B) * (1 - v / 100);
      const x = (i: number) =>
        L + (W - L - R) * (pts.length <= 1 ? 0.5 : i / (pts.length - 1));

      if (band !== null) {
        const hi = Math.min(100, 50 + band);
        const lo = Math.max(0, 50 - band);
        g.fillStyle = "rgba(15, 118, 110, 0.08)";
        g.fillRect(L, y(hi), W - L - R, y(lo) - y(hi));
        g.fillStyle = "#0f766e";
        g.font = "13px system-ui";
        g.fillText(`normal variation (50 +/- ${band})`, L + 8, y(hi) + 16);
      }

      g.font = "13px system-ui";
      g.lineWidth = 1;
      for (const v of [0, 25, 50, 75, 100]) {
        g.strokeStyle = v === 50 ? "#94a3b8" : "#e2e8f0";
        g.beginPath();
        g.setLineDash(v === 50 ? [6, 4] : [2, 4]);
        g.moveTo(L, y(v));
        g.lineTo(W - R, y(v));
        g.stroke();
        g.fillStyle = "#64748b";
        g.fillText(String(v), 20, y(v) + 4);
      }

      g.setLineDash([]);
      g.fillStyle = "#64748b";
      g.fillText("Motor index (higher = better)", L, 14);
      g.fillText(
        mode === "ex" ? "Session number" : "Scored test number (all exercises)",
        W / 2 - 70,
        H - 8
      );

      if (!pts.length) {
        g.fillText("No scored sessions yet", L + 30, H / 2);
        return;
      }

      g.strokeStyle = "#334155";
      g.lineWidth = 2.5;
      g.beginPath();
      pts.forEach((p, i) => {
        const v = (lineKey === "smooth" ? p.smooth : p.index) ?? p.index;
        if (i) g.lineTo(x(i), y(v));
        else g.moveTo(x(i), y(v));
      });
      g.stroke();

      pts.forEach((p, i) => {
        const col =
          mode === "ex"
            ? STATUS_COL[p.status ?? "normal"] ?? "#64748b"
            : EX_COL[p.exercise ?? ""] ?? "#64748b";
        g.beginPath();
        g.arc(x(i), y(p.index), 9, 0, Math.PI * 2);
        if (mode === "ex" && p.provisional) {
          g.lineWidth = 3;
          g.strokeStyle = col;
          g.fillStyle = "#ffffff";
          g.fill();
          g.stroke();
        } else {
          g.fillStyle = col;
          g.fill();
        }
        if (mode === "all" && p.status === "declined") {
          g.lineWidth = 3;
          g.strokeStyle = "#b91c1c";
          g.stroke();
        }
        g.fillStyle = "#0f172a";
        g.fillText(String(p.index), x(i) - 10, y(p.index) - 14);
        g.fillStyle = "#64748b";
        g.fillText(mode === "ex" ? String(p.n ?? i + 1) : String(i + 1), x(i) - 4, H - 24);
      });
    },
    []
  );

  useEffect(() => {
    const scoredPts = history.points
      .filter((p) => p.index !== null)
      .map((p) => ({
        id: p.id,
        n: p.n,
        index: p.index as number,
        status: p.status,
        provisional: p.provisional,
      }));
    drawCanvasPlot(graph1Ref.current, scoredPts, history.band, "ex", "index");
    drawCanvasPlot(graph2Ref.current, overall.points, null, "all", "smooth");
  }, [history, overall, drawCanvasPlot]);

  const loadHistory = useCallback(async (exId: string) => {
    const res = await fetch(`/api/motor?exercise=${encodeURIComponent(exId)}`);
    const json = await res.json();
    if (res.ok && json.ok) {
      setHistory(json.history);
      setOverall(json.overall);
    }
  }, []);

  function resetRun() {
    setRunning(false);
    setRep(0);
    keysRef.current = [];
    downRef.current.clear();
    violRef.current = 0;
    shiftTotalRef.current = 0;
    newRepRef.current = true;
    setTextVal("");
    setProg("");
    setWarn("");
  }

  function pickExercise(id: string) {
    if (running && !window.confirm("Abandon the current session?")) return;
    resetRun();
    setSelectedExId(id);
    setSentenceDisplay("Press Start");
    setLatestResultId(null);
    void loadHistory(id);
  }

  function handleStart() {
    resetRun();
    setRunning(true);
    setLatestResultId(null);
    setSentenceDisplay(curEx.sentences[0]);
    setProg(`Sentence 1 of ${curEx.reps} - press Enter after each sentence`);
    setTimeout(() => boxRef.current?.focus(), 0);
  }

  async function finishSession() {
    setRunning(false);
    setProg("Saving and scoring...");
    const res = await fetch("/api/motor", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        exercise: curEx.id,
        keys: keysRef.current,
        violations: violRef.current,
      }),
    });
    const j = await res.json();
    if (!res.ok || !j.ok) {
      setProg("");
      setWarn(j.error || "Could not save session.");
      return;
    }
    setProg("Saved.");
    setSentenceDisplay("Done. Press Start for another session.");
    setHistory(j.history);
    setLatestResultId(j.latest_id);
    await loadHistory(curEx.id);
  }

  function submitRep() {
    const target = curEx.sentences[rep % curEx.sentences.length];
    if (textVal.trim().length < 0.6 * target.length) {
      setWarn("Type the whole sentence first, then press Enter.");
      return;
    }
    const nextRep = rep + 1;
    setTextVal("");
    newRepRef.current = true;
    if (nextRep >= curEx.reps) {
      void finishSession();
    } else {
      setRep(nextRep);
      setSentenceDisplay(curEx.sentences[nextRep % curEx.sentences.length]);
      setProg(
        `Sentence ${nextRep + 1} of ${curEx.reps} - press Enter after each sentence`
      );
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (!running) return;
    if (e.key === "Enter") {
      e.preventDefault();
      submitRep();
      return;
    }
    if (
      ["Backspace", "Delete", "Tab"].includes(e.key) ||
      e.key.startsWith("Arrow") ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey
    ) {
      e.preventDefault();
      return;
    }
    let k: string | null = null;
    if (e.key === "Shift") k = "shift";
    else if (e.key.length === 1) k = e.key.toLowerCase();
    if (!k) return;

    if (k !== "shift") {
      const bad =
        (curEx.rule === "left" && RIGHT_KEYS.has(k)) ||
        (curEx.rule === "right" && LEFT_KEYS.has(k));
      if (bad) {
        e.preventDefault();
        violRef.current += 1;
        setWarn(`Wrong hand! Use only your ${curEx.rule} hand.`);
        return;
      }
    }

    if (e.repeat) return;
    let t = performance.now() - shiftTotalRef.current;
    if (newRepRef.current && keysRef.current.length) {
      const gap = t - keysRef.current[keysRef.current.length - 1].t_up;
      if (gap > 300) {
        shiftTotalRef.current += gap - 300;
        t = performance.now() - shiftTotalRef.current;
      }
    }
    newRepRef.current = false;
    setWarn("");
    downRef.current.set(e.code, { k, t });
  }

  function handleKeyUp(e: KeyboardEvent<HTMLTextAreaElement>) {
    const d = downRef.current.get(e.code);
    if (!d) return;
    downRef.current.delete(e.code);
    keysRef.current.push({
      key: d.k,
      t_down: Number(d.t.toFixed(1)),
      t_up: Number((performance.now() - shiftTotalRef.current).toFixed(1)),
    });
  }

  async function handleDelete(dbId?: string) {
    if (!dbId || !window.confirm("Delete this session?")) return;
    await fetch(`/api/motor?id=${encodeURIComponent(dbId)}`, {
      method: "DELETE",
    });
    await loadHistory(curEx.id);
  }

  async function handleResetEx() {
    if (
      !window.confirm("Delete ALL sessions of this exercise and start again?")
    )
      return;
    await fetch("/api/motor", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reset", exercise: curEx.id }),
    });
    setLatestResultId(null);
    await loadHistory(curEx.id);
  }

  const latestPoint =
    latestResultId !== null
      ? history.points.find((x) => x.id === latestResultId) ?? null
      : null;

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1>Keyboard Rehabilitation — Motor Monitor</h1>
          <p>
            Exact keystroke timing, hand-specific typing exercises, and baseline
            recovery tracking.
          </p>
        </div>
        <Link href="/patient/dashboard" className="btn btn-secondary">
          <ArrowLeft size={16} />
          <span>Back to Dashboard</span>
        </Link>
      </div>

      {/* 1. Choose an exercise */}
      <div className="card">
        <h2>1. Choose an exercise</h2>
        <div className="exercise-cards">
          {exercises.map((e) => (
            <button
              key={e.id}
              type="button"
              className={
                e.id === curEx.id
                  ? "exercise-card-btn sel"
                  : "exercise-card-btn"
              }
              onClick={() => pickExercise(e.id)}
            >
              <strong>{e.name}</strong>
              <small>{e.desc}</small>
            </button>
          ))}
        </div>
      </div>

      {/* 2. Record a session */}
      <div className="card">
        <h2>2. Record a session</h2>
        <p style={{ margin: "0 0 12px", color: "var(--muted)" }}>
          {curEx.desc} ({curEx.reps} sentences per session)
        </p>

        <button type="button" className="btn btn-success" onClick={handleStart}>
          Start
        </button>

        <div className="sentence-display">{sentenceDisplay}</div>

        <textarea
          ref={boxRef}
          className="typing-box-lg"
          disabled={!running}
          value={textVal}
          onChange={(e) => setTextVal(e.target.value)}
          onKeyDown={handleKeyDown}
          onKeyUp={handleKeyUp}
          placeholder="Type here, press Enter after each sentence. Do not correct mistakes, keep going."
        />

        {warn && (
          <div
            className="alert alert-warn"
            style={{ marginTop: "8px", marginBottom: 0 }}
          >
            {warn}
          </div>
        )}
        {prog && (
          <div
            style={{
              marginTop: "8px",
              color: "var(--muted)",
              fontSize: "0.9rem",
            }}
          >
            {prog}
          </div>
        )}
      </div>

      {/* Result Card */}
      {latestPoint && (
        <div className="card">
          {latestPoint.kind === "baseline" ? (
            <>
              <h2>Starting reference saved</h2>
              <p style={{ margin: 0, color: "var(--muted)" }}>
                This first session is your reference (50). Record your next
                session later, at a different time, and you will see your
                progress against it.
              </p>
            </>
          ) : latestPoint.index === null ? (
            <>
              <h2>Saved</h2>
              <p style={{ margin: 0, color: "var(--muted)" }}>
                The session was saved but could not be scored.
              </p>
            </>
          ) : (
            <>
              <h2>Result</h2>
              <div className="toolbar" style={{ marginBottom: "8px" }}>
                <span style={{ fontSize: "2.8rem", fontWeight: 800 }}>
                  {latestPoint.index}
                </span>
                <span
                  className={`pill ${
                    latestPoint.status === "improved"
                      ? "pill-good"
                      : latestPoint.status === "declined"
                      ? "pill-bad"
                      : "pill-neutral"
                  }`}
                >
                  {(latestPoint.status ?? "normal").toUpperCase()}
                </span>
              </div>
              <p style={{ margin: "0 0 6px", color: "var(--muted)" }}>
                50 = your starting reference, higher = better. Normal range: 50
                ± {history.band}
              </p>
              {latestPoint.delta_prev !== null && (
                <p style={{ margin: "0 0 6px" }}>
                  Change since previous session:{" "}
                  <strong>
                    {latestPoint.delta_prev > 0 ? "+" : ""}
                    {latestPoint.delta_prev}
                  </strong>{" "}
                  points
                </p>
              )}
              {latestPoint.provisional && (
                <p style={{ margin: "0 0 8px", color: "var(--muted)" }}>
                  Provisional: fewer than 3 earlier sessions, so treat this as a
                  rough estimate.
                </p>
              )}
              <ul style={{ margin: "8px 0 0", paddingLeft: "18px" }}>
                {latestPoint.reasons.map((r, idx) => (
                  <li key={idx}>{r}</li>
                ))}
              </ul>
              {latestPoint.violations > 0 && (
                <p style={{ marginTop: "8px", color: "var(--muted)" }}>
                  Wrong-hand key presses blocked: {latestPoint.violations}
                </p>
              )}
            </>
          )}
        </div>
      )}

      {/* 3. Progress - Exercise */}
      <div className="card">
        <h2>3. Progress — {curEx.name}</h2>
        <p style={{ margin: "0 0 12px", color: "var(--muted)", fontSize: "0.9rem" }}>
          Sessions recorded: {history.count}. Session 1 is your starting
          reference (50). Each new session is compared with the earlier ones
          (the first 5 form the reference).
        </p>

        <canvas
          ref={graph1Ref}
          width={1000}
          height={340}
          className="rehab-canvas"
        />

        <div className="legend-row">
          <span>
            <span className="dot" style={{ background: "#0f766e" }} />
            start (reference)
          </span>
          <span>
            <span className="dot" style={{ background: "#475569" }} />
            normal
          </span>
          <span>
            <span className="dot" style={{ background: "#b91c1c" }} />
            declined
          </span>
          <span>
            <span className="dot" style={{ background: "#15803d" }} />
            improved
          </span>
          <span>Hollow dot = provisional (fewer than 3 earlier sessions)</span>
        </div>

        <div className="table-wrap" style={{ marginTop: "14px" }}>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Time</th>
                <th>Index</th>
                <th>Status</th>
                <th>Change</th>
                <th>Main reason</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {[...history.points].reverse().map((p) => (
                <tr key={`${p.id}-${p.n}`}>
                  <td>{p.n}</td>
                  <td>{p.ts}</td>
                  <td>{p.index === null ? "-" : p.index}</td>
                  <td>
                    {p.status || "-"}
                    {p.provisional ? " (provisional)" : ""}
                  </td>
                  <td>
                    {p.delta_prev === null
                      ? "-"
                      : `${p.delta_prev > 0 ? "+" : ""}${p.delta_prev}`}
                  </td>
                  <td>{p.reasons[0] || ""}</td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: "2px 8px", fontSize: "0.78rem" }}
                      onClick={() => handleDelete(p.db_id)}
                      disabled={!p.db_id}
                    >
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="toolbar" style={{ marginTop: "14px" }}>
          <a
            className="btn btn-secondary"
            href={`/api/motor/export?ex=${encodeURIComponent(curEx.id)}`}
          >
            <Download size={15} />
            <span>Download CSV</span>
          </a>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleResetEx}
          >
            <RotateCcw size={15} />
            <span>Reset this exercise</span>
          </button>
        </div>
      </div>

      {/* 4. Overall progress (all exercises combined) */}
      <div className="card">
        <h2>4. Overall progress (all exercises combined)</h2>
        <p style={{ margin: "0 0 12px", color: "var(--muted)", fontSize: "0.9rem" }}>
          {overall.overall_now === null
            ? "No scored sessions yet (record at least 2 sessions of an exercise)."
            : `Overall now (average of the latest score of each exercise): ${overall.overall_now}`}
        </p>

        <canvas
          ref={graph2Ref}
          width={1000}
          height={340}
          className="rehab-canvas"
        />

        <div className="legend-row">
          <span>
            <span className="dot" style={{ background: "#0f766e" }} />
            both hands
          </span>
          <span>
            <span className="dot" style={{ background: "#b45309" }} />
            left
          </span>
          <span>
            <span className="dot" style={{ background: "#15803d" }} />
            right
          </span>
          <span>
            <span className="dot" style={{ background: "#334155" }} />
            endurance
          </span>
          <span>Red ring = declined. Dark line = smoothed overall trend.</span>
        </div>
      </div>
    </div>
  );
}
