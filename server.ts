import fs from "node:fs";
import path from "node:path";
import express from "express";
import { KeyEvent } from "./src/motor/ksFeatures";
import {
  EXERCISES,
  EX_BY_ID,
  MotorSessionRecord,
  buildHistoryPayload,
  computeFeatures,
} from "./src/motor/scoreLive";
import {
  MouseEventRecord,
  SPIRAL_REF,
  TARGETS,
} from "./src/neuro/msFeatures";
import {
  NeuroSessionInput,
  NeuroSummary,
  extractNeuroSessionFeatures,
  runNeuroPipeline,
} from "./src/neuro/fusion";

const ROOT = process.cwd();
const MODELS_DIR = path.join(ROOT, "models");
const MOTOR_SEED_PATH = path.join(ROOT, "data", "motor_sessions_seed.json");
const NEURO_OWN_DIR = path.join(ROOT, "data", "neuro", "own_collection");
const NEURO_RAW_DIR = path.join(ROOT, "data", "neuro", "raw");
const PUBLIC_DIR = path.join(ROOT, "public");

// --- In-memory stores (seeded from repository data) ---
let motorSessions: MotorSessionRecord[] = [];
let nextMotorId = 1;

function loadMotorSeed() {
  if (!fs.existsSync(MOTOR_SEED_PATH)) return;
  const raw = JSON.parse(
    fs.readFileSync(MOTOR_SEED_PATH, "utf-8")
  ) as MotorSessionRecord[];
  motorSessions = raw;
  const maxId = raw.reduce((m, r) => (r.id > m ? r.id : m), 0);
  nextMotorId = maxId + 1;
}

const neuroSessions: NeuroSessionInput[] = [];
let neuroSummary: NeuroSummary = {
  ready: false,
  message: "No sessions recorded yet.",
};

function loadNeuroSeed() {
  for (const dir of [NEURO_OWN_DIR, NEURO_RAW_DIR]) {
    if (!fs.existsSync(dir)) continue;
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .sort();
    for (const file of files) {
      const fullPath = path.join(dir, file);
      const data = JSON.parse(
        fs.readFileSync(fullPath, "utf-8")
      ) as Partial<NeuroSessionInput>;
      const stat = fs.statSync(fullPath);
      const session: NeuroSessionInput = {
        user_id: data.user_id || "u1",
        session_id: data.session_id || path.basename(file, ".json"),
        received_at: data.received_at || stat.mtime.toISOString(),
        keys: data.keys ?? [],
        mouse: (data.mouse as MouseEventRecord[]) ?? [],
      };
      const { features } = extractNeuroSessionFeatures(session);
      session.mouse_features = features;
      neuroSessions.push(session);
    }
  }
  neuroSummary = runNeuroPipeline(neuroSessions);
}

loadMotorSeed();
loadNeuroSeed();

function formatMotorTimestamp(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function csvEscape(val: unknown): string {
  if (val === null || val === undefined) return "";
  const s = String(val);
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replaceAll('"', '""')}"`;
  }
  return s;
}

const app = express();
app.use(express.json({ limit: "25mb" }));

// --- Portal & App HTML Routes ---
app.get("/", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "portal", "index.html"));
});

app.get(["/motor", "/motor/"], (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "motor", "index.html"));
});

app.get(["/neuro", "/neuro/"], (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "neuro", "exercise.html"));
});

app.get(["/neuro/dashboard", "/neuro/dashboard/", "/dashboard"], (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "neuro", "dashboard.html"));
});

app.use("/static", express.static(path.join(PUBLIC_DIR, "neuro")));

// --- Motor Monitor API ---
app.get("/api/exercises", (_req, res) => {
  res.json(EXERCISES);
});

app.get("/api/history/:ex", (req, res) => {
  const ex = req.params.ex;
  if (!(ex in EX_BY_ID)) {
    res.status(404).json({ ok: false });
    return;
  }
  res.json(buildHistoryPayload(motorSessions, ex, MODELS_DIR));
});

app.post("/api/session", (req, res) => {
  const body = req.body as {
    exercise?: string;
    keys?: KeyEvent[];
    violations?: number;
  };
  const ex = body?.exercise;
  const keys = Array.isArray(body?.keys) ? body.keys : [];
  if (!ex || !(ex in EX_BY_ID)) {
    res.status(400).json({ ok: false, error: "Bad request." });
    return;
  }
  if (keys.length < 30) {
    res.status(400).json({ ok: false, error: "Too few keystrokes recorded." });
    return;
  }
  const { features, error } = computeFeatures(keys);
  if (!features) {
    res
      .status(400)
      .json({ ok: false, error: `Could not compute features: ${error}` });
    return;
  }

  const newId = nextMotorId++;
  const record: MotorSessionRecord = {
    id: newId,
    ts: formatMotorTimestamp(new Date()),
    exercise: ex,
    kind: "session",
    file: `in-memory/${ex}/session_${newId}.json`,
    n_keys: keys.length,
    violations: Number(body?.violations ?? 0),
    features,
  };
  motorSessions.push(record);
  res.json({
    ok: true,
    latest_id: newId,
    history: buildHistoryPayload(motorSessions, ex, MODELS_DIR),
  });
});

app.delete("/api/session/:sid", (req, res) => {
  const sid = Number(req.params.sid);
  motorSessions = motorSessions.filter((s) => s.id !== sid);
  res.json({ ok: true });
});

app.post("/api/reset/:ex", (req, res) => {
  const ex = req.params.ex;
  motorSessions = motorSessions.filter((s) => s.exercise !== ex);
  res.json({ ok: true });
});

app.get("/api/overall", (_req, res) => {
  const pts: {
    id: number;
    ts: string;
    exercise: string;
    name: string;
    index: number;
    status: string | null;
    smooth?: number;
  }[] = [];
  const latest: Record<string, number> = {};

  for (const e of EXERCISES) {
    const h = buildHistoryPayload(motorSessions, e.id, MODELS_DIR);
    for (const p of h.points) {
      if (p.kind !== "baseline" && p.index !== null) {
        pts.push({
          id: p.id,
          ts: p.ts,
          exercise: e.id,
          name: e.name,
          index: p.index,
          status: p.status,
        });
        latest[e.id] = p.index;
      }
    }
  }
  pts.sort((a, b) => a.id - b.id);
  let s: number | null = null;
  for (const p of pts) {
    s = s === null ? p.index : 0.4 * p.index + 0.6 * s;
    p.smooth = Math.round(s * 10) / 10;
  }
  const latestVals = Object.values(latest);
  const overallNow = latestVals.length
    ? Math.round(
        (latestVals.reduce((a, b) => a + b, 0) / latestVals.length) * 10
      ) / 10
    : null;
  res.json({ points: pts, overall_now: overallNow, latest });
});

app.get("/api/export/:ex.csv", (req, res) => {
  const ex = req.params.ex;
  if (!(ex in EX_BY_ID)) {
    res.status(404).send("Not found");
    return;
  }
  const h = buildHistoryPayload(motorSessions, ex, MODELS_DIR);
  const lines = [
    [
      "session",
      "id",
      "time",
      "n_keys",
      "violations",
      "index",
      "status",
      "change_vs_previous",
      "main_reason",
    ].join(","),
  ];
  for (const p of h.points) {
    lines.push(
      [
        p.n,
        p.id,
        p.ts,
        p.n_keys,
        p.violations,
        p.index,
        p.status,
        p.delta_prev,
        p.reasons[0] ?? "",
      ]
        .map(csvEscape)
        .join(",")
    );
  }
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename=${ex}_history.csv`
  );
  res.send(lines.join("\n") + "\n");
});

// --- NeuroRecover API ---
app.get("/api/config", (_req, res) => {
  const targets = Object.entries(TARGETS)
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([tid, [cx, cy, r]]) => ({
      id: Number(tid),
      cx: Number(cx),
      cy: Number(cy),
      r: Number(r),
    }));
  const spiralRef = SPIRAL_REF.map(([x, y]) => ({
    x: Number(x),
    y: Number(y),
  }));
  res.json({ targets, spiral_ref: spiralRef });
});

app.post("/api/sessions", (req, res) => {
  const session = req.body as Partial<NeuroSessionInput>;
  const userId = String(session?.user_id ?? "").trim();
  const sessionId = String(session?.session_id ?? "").trim();
  if (!userId || !sessionId) {
    res.status(400).json({ detail: "user_id and session_id are required" });
    return;
  }
  const payload: NeuroSessionInput = {
    user_id: userId,
    session_id: sessionId,
    received_at: session?.received_at || new Date().toISOString(),
    keys: session?.keys ?? [],
    mouse: (session?.mouse as MouseEventRecord[]) ?? [],
  };
  const { features } = extractNeuroSessionFeatures(payload);
  payload.mouse_features = features;
  neuroSessions.push(payload);
  neuroSummary = runNeuroPipeline(neuroSessions, userId);
  res.json({ saved: `in-memory/${userId}__${sessionId}.json`, session_id: sessionId });
});

app.get("/api/summary", (req, res) => {
  const userId =
    typeof req.query.userId === "string" && req.query.userId.trim()
      ? req.query.userId.trim()
      : undefined;
  res.json(userId ? runNeuroPipeline(neuroSessions, userId) : neuroSummary);
});

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, "0.0.0.0", () => {
  console.log(`NeuroRecover Combined Prototype listening on http://0.0.0.0:${PORT}`);
});
