import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { SPIRAL_REF, TARGETS } from "@/core";
import {
  getMouseSummary,
  requireApiAuth,
  resolveAuthorizedPatientId,
  submitMouseSession,
} from "@/lib/api/clinicService";
import { checkRateLimit } from "@/lib/api/rateLimit";

const MouseEventSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  t: z.number().finite(),
  type: z.enum(["move", "down", "up"]),
  task: z.enum(["target_click", "spiral"]).optional(),
  target_id: z.number().int().min(0).max(11).optional(),
});

const KeyEventSchema = z.object({
  key: z.string().min(1).max(32),
  t_down: z.number().finite(),
  t_up: z.number().finite(),
});

const NeuroPostSchema = z.object({
  hand: z.enum(["left", "right"]).default("right"),
  mouse: z.array(MouseEventSchema).min(2).max(100_000),
  keys: z.array(KeyEventSchema).max(20_000).default([]),
});

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const target = await resolveAuthorizedPatientId(
    auth.profile,
    request.nextUrl.searchParams.get("patientId")
  );
  if (!target.ok) {
    return NextResponse.json({ error: target.error }, { status: target.status });
  }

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

  const summary = await getMouseSummary(target.patientId);
  return NextResponse.json({
    ok: true,
    patientId: target.patientId,
    config: { targets, spiral_ref: spiralRef },
    summary,
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const rl = checkRateLimit(`neuro:${auth.user.id}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = NeuroPostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid mouse session payload." },
      { status: 400 }
    );
  }

  const res = await submitMouseSession({
    patientId: auth.user.id,
    hand: parsed.data.hand,
    mouse: parsed.data.mouse,
    keys: parsed.data.keys,
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status });
  }
  return NextResponse.json(res, { status: 201 });
}
