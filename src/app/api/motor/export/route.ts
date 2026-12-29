import { NextResponse, type NextRequest } from "next/server";
import { getMotorData, requireApiAuth, resolveAuthorizedPatientId } from "@/lib/api/clinicService";

function csvEscape(val: unknown): string {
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

  const ex = request.nextUrl.searchParams.get("ex") ?? "both";
  const res = await getMotorData(target.patientId, ex);
  if (!res.ok || !("history" in res) || !res.history || !res.overall) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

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

  for (const p of res.history.points) {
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

  return new NextResponse(lines.join("\n") + "\n", {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename=${ex}_history.csv`,
    },
  });
}
