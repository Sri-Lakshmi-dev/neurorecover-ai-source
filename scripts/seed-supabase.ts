/**
 * Seed genuine Motor_Monitor and NeuroRecover repository datasets into
 * a Supabase patient account using the unified rehab_sessions / mouse_results / keyboard_results schema.
 *
 * Usage:
 *   SEED_USER_ID=<patient-auth-uuid> npm run seed:supabase
 */

import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  buildHistoryPayload,
  extractNeuroSessionFeatures,
  normalizeHand,
  runNeuroPipeline,
  type MotorSessionRecord,
  type MouseEventRecord,
  type NeuroSessionInput,
} from "../src/core";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SEED_USER_ID = process.env.SEED_USER_ID;

if (!SUPABASE_URL || !SERVICE_KEY || !SEED_USER_ID) {
  console.error(
    "Missing NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, or SEED_USER_ID."
  );
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SERVICE_KEY);
const ROOT = process.cwd();

async function seedKeyboard() {
  const seedPath = path.join(ROOT, "data", "motor_sessions_seed.json");
  if (!fs.existsSync(seedPath)) return;
  const raw = JSON.parse(
    fs.readFileSync(seedPath, "utf-8")
  ) as MotorSessionRecord[];

  const byEx = new Map<string, MotorSessionRecord[]>();
  for (const r of raw) {
    const arr = byEx.get(r.exercise) ?? [];
    arr.push(r);
    byEx.set(r.exercise, arr);
  }

  for (const [exercise, group] of byEx.entries()) {
    const hist = buildHistoryPayload(group, exercise);
    for (let i = 0; i < group.length; i++) {
      const r = group[i];
      const pt = hist.points[i];
      const isoTs = new Date(r.ts.replace(" ", "T") + ":00Z").toISOString();

      const { data: sess, error: sessErr } = await supabase
        .from("rehab_sessions")
        .insert({
          patient_id: SEED_USER_ID,
          rehab_type: "keyboard",
          exercise_or_hand: exercise,
          completion_status: "completed",
          recorded_at: isoTs,
        })
        .select("id")
        .single();
      if (sessErr || !sess) throw sessErr;

      const { error: kErr } = await supabase.from("keyboard_results").insert({
        session_id: sess.id,
        patient_id: SEED_USER_ID,
        exercise,
        n_keys: r.n_keys,
        violations: r.violations,
        motor_index: pt?.index ?? 50,
        status: pt?.status ?? "baseline",
        provisional: pt?.provisional ?? false,
        delta_prev: pt?.delta_prev ?? null,
        features_json: r.features,
        reasons_json: pt?.reasons ?? [],
        recorded_at: isoTs,
      });
      if (kErr) throw kErr;
    }
  }
  console.log(`Seeded ${raw.length} Motor_Monitor keyboard sessions.`);
}

async function seedMouse() {
  const dir = path.join(ROOT, "data", "neuro", "own_collection");
  if (!fs.existsSync(dir)) return;
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort();

  const inputs: NeuroSessionInput[] = files.map((file) => {
    const raw = JSON.parse(
      fs.readFileSync(path.join(dir, file), "utf-8")
    ) as NeuroSessionInput;
    const { features } = extractNeuroSessionFeatures({
      ...raw,
      mouse: (raw.mouse as MouseEventRecord[]) ?? [],
    });
    return {
      user_id: SEED_USER_ID!,
      session_id: raw.session_id,
      received_at: raw.received_at,
      hand: normalizeHand(raw.hand),
      mouse_features: features,
    };
  });

  const summary = runNeuroPipeline(inputs, SEED_USER_ID!);
  for (const inp of inputs) {
    const hand = normalizeHand(inp.hand);
    const handRep = summary.users?.[SEED_USER_ID!]?.hands?.[hand];
    const histItem = handRep?.history.find(
      (h) => h.session_id === inp.session_id
    );

    const { data: sess, error: sessErr } = await supabase
      .from("rehab_sessions")
      .insert({
        patient_id: SEED_USER_ID,
        rehab_type: "mouse",
        exercise_or_hand: hand,
        completion_status: "completed",
        recorded_at: inp.received_at,
      })
      .select("id")
      .single();
    if (sessErr || !sess) throw sessErr;

    const { error: mErr } = await supabase.from("mouse_results").insert({
      session_id: sess.id,
      patient_id: SEED_USER_ID,
      hand,
      mri_score: histItem?.mri ?? 50,
      delta_prev: histItem?.delta_prev ?? 0,
      day_status: handRep?.day_status ?? "baseline",
      trend_label: handRep?.trend_label ?? "calibrating",
      slope_per_week: handRep?.slope_per_week ?? 0,
      features_json: inp.mouse_features ?? {},
      domain_scores_json: handRep?.domain_scores ?? {},
      top_factors_json: handRep?.top_factors ?? [],
      recorded_at: inp.received_at,
    });
    if (mErr) throw mErr;
  }
  console.log(`Seeded ${inputs.length} NeuroRecover mouse sessions.`);
}

async function main() {
  await seedKeyboard();
  await seedMouse();
  console.log("Seeding complete.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
