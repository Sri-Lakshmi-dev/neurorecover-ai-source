import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  deleteMotorSession,
  getMotorData,
  requireApiAuth,
  resetMotorExercise,
  resolveAuthorizedPatientId,
  submitMotorSession,
} from "@/lib/api/clinicService";
import { checkRateLimit } from "@/lib/api/rateLimit";

const KeyEventSchema = z.object({
  key: z.string().min(1).max(32),
  t_down: z.number().finite(),
  t_up: z.number().finite(),
});

const MotorPostSchema = z.object({
  exercise: z.enum(["both", "left", "right", "fatigue"]),
  keys: z.array(KeyEventSchema).min(30).max(20_000),
  violations: z.number().int().min(0).max(10_000).default(0),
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

  const ex = request.nextUrl.searchParams.get("exercise");
  const res = await getMotorData(target.patientId, ex);
  if (!res.ok) {
    return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
  }
  return NextResponse.json(res);
}

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const rl = checkRateLimit(`motor:${auth.user.id}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Rate limit exceeded." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const body = await request.json().catch(() => null);
  if (body && body.action === "reset" && typeof body.exercise === "string") {
    const res = await resetMotorExercise(auth.user.id, body.exercise);
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
    }
    return NextResponse.json({ ok: true });
  }

  const parsed = MotorPostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "Too few keystrokes or invalid exercise." },
      { status: 400 }
    );
  }

  const result = await submitMotorSession({
    patientId: auth.user.id,
    exercise: parsed.data.exercise,
    keys: parsed.data.keys,
    violations: parsed.data.violations,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: result.status }
    );
  }

  return NextResponse.json(result, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  const auth = await requireApiAuth();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const id = request.nextUrl.searchParams.get("id");
  if (!id || !z.string().uuid().safeParse(id).success) {
    return NextResponse.json(
      { error: "Valid session UUID is required." },
      { status: 400 }
    );
  }

  const res = await deleteMotorSession(auth.user.id, id);
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status });
  }
  return NextResponse.json({ ok: true });
}
