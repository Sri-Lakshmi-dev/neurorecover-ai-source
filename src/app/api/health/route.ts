import { NextResponse } from "next/server";
import { EXERCISES, NEURO_DOMAINS } from "@/core";
import { isSupabaseConfigured } from "@/lib/supabase/server";

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "neurorecover-web",
    core_ready: EXERCISES.length > 0 && Object.keys(NEURO_DOMAINS).length > 0,
    exercises: EXERCISES.map((e) => e.id),
    neuro_domains: Object.keys(NEURO_DOMAINS),
    supabase_configured: isSupabaseConfigured(),
  });
}
