import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  getCombinedAnalytics,
  requireApiAuth,
  resolveAuthorizedPatientId,
  updateClinicPatientAccount,
} from "@/lib/api/clinicService";

const UpdatePatientSchema = z.object({
  full_name: z.string().min(1).max(120).optional(),
  age: z.number().int().min(1).max(120).nullable().optional(),
  contact: z.string().max(100).optional(),
  is_active: z.boolean().optional(),
  new_password: z.string().min(6).max(120).optional(),
});

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { id } = await context.params;
  const target = await resolveAuthorizedPatientId(auth.profile, id);
  if (!target.ok) {
    return NextResponse.json({ error: target.error }, { status: target.status });
  }
  const data = await getCombinedAnalytics(target.patientId);
  return NextResponse.json(data);
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = UpdatePatientSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid update payload." },
      { status: 400 }
    );
  }

  const res = await updateClinicPatientAccount(auth.profile, id, parsed.data);
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status });
  }
  return NextResponse.json(res);
}
