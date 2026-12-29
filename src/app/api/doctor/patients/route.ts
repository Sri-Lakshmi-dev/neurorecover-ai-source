import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  createClinicPatientAccount,
  listClinicPatientsSummary,
  requireApiAuth,
} from "@/lib/api/clinicService";

const CreatePatientSchema = z.object({
  full_name: z.string().min(1).max(120),
  username: z
    .string()
    .min(2)
    .max(50)
    .regex(/^[A-Za-z0-9_.-]+$/, "Username may only contain letters, numbers, _, ., -"),
  email: z.string().email(),
  password: z.string().min(6).max(120),
  patient_code: z.string().max(32).optional(),
  age: z.number().int().min(1).max(120).nullable().optional(),
  contact: z.string().max(100).optional(),
});

export async function GET() {
  const auth = await requireApiAuth();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const res = await listClinicPatientsSummary(auth.profile);
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status });
  }
  return NextResponse.json(res);
}

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const body = await request.json().catch(() => null);
  const parsed = CreatePatientSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid patient fields." },
      { status: 400 }
    );
  }

  const res = await createClinicPatientAccount(auth.profile, parsed.data);
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status });
  }
  return NextResponse.json(res, { status: 201 });
}
