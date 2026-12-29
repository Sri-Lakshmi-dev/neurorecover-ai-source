import { NextResponse, type NextRequest } from "next/server";
import {
  getCombinedAnalytics,
  requireApiAuth,
  resolveAuthorizedPatientId,
} from "@/lib/api/clinicService";

function csvCell(val: unknown): string {
  if (val === null || val === undefined) return "";
  let s = String(val);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replaceAll('"', '""')}"`;
  }
  return s;
}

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

  const data = await getCombinedAnalytics(target.patientId);
  const typeFilter = request.nextUrl.searchParams.get("type");
  const rows = typeFilter
    ? data.sessions.filter((s) => s.rehab_type === typeFilter)
    : data.sessions;

  const lines = [
    [
      "session_id",
      "patient_id",
      "recorded_at",
      "rehab_type",
      "sub_type",
      "completion_status",
      "score",
      "status",
      "summary",
    ].join(","),
  ];

  for (const r of rows) {
    lines.push(
      [
        r.id,
        r.patient_id,
        r.recorded_at,
        r.rehab_type,
        r.sub_type,
        r.completion_status,
        r.score,
        r.status,
        r.summary,
      ]
        .map(csvCell)
        .join(",")
    );
  }

  return new NextResponse(lines.join("\n") + "\n", {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="rehabilitation_sessions.csv"',
    },
  });
}
