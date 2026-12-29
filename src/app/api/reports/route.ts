import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  listClinicReports,
  recordRehabReport,
  requireApiAuth,
} from "@/lib/api/clinicService";

const ReportPostSchema = z.object({
  patientId: z.string().uuid(),
  summary: z.record(z.string(), z.unknown()).default({}),
});

export async function GET() {
  const auth = await requireApiAuth();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const res = await listClinicReports(auth.profile);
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
  const parsed = ReportPostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid report payload." }, { status: 400 });
  }
  const res = await recordRehabReport(
    auth.profile,
    parsed.data.patientId,
    parsed.data.summary
  );
  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status });
  }
  return NextResponse.json(res, { status: 201 });
}
