import { NextResponse, type NextRequest } from "next/server";
import {
  getCombinedAnalytics,
  requireApiAuth,
  resolveAuthorizedPatientId,
} from "@/lib/api/clinicService";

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

  const analytics = await getCombinedAnalytics(target.patientId);
  return NextResponse.json(analytics);
}
