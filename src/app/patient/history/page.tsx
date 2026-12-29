import Link from "next/link";
import { Download } from "lucide-react";
import { getCombinedAnalytics } from "@/lib/api/clinicService";
import { requirePatientContext } from "@/lib/supabase/auth";

export default async function PatientHistoryPage() {
  const ctx = await requirePatientContext("/patient/history");
  const analytics = await getCombinedAnalytics(ctx.user!.id);

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1>Session History</h1>
          <p>
            Complete log of your mouse and keyboard rehabilitation sessions.
          </p>
        </div>
        <div className="toolbar">
          <a href="/api/export/csv" className="btn btn-secondary">
            <Download size={16} />
            <span>Export CSV</span>
          </a>
          <Link href="/patient/progress" className="btn btn-primary">
            View Progress Charts
          </Link>
        </div>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date &amp; Time</th>
                <th>Type</th>
                <th>Exercise / Hand</th>
                <th>Score</th>
                <th>Status</th>
                <th>Completion</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {analytics.sessions.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ color: "var(--muted)" }}>
                    No rehabilitation sessions recorded yet.
                  </td>
                </tr>
              ) : (
                [...analytics.sessions].reverse().map((s) => (
                  <tr key={s.id}>
                    <td>{new Date(s.recorded_at).toLocaleString()}</td>
                    <td>
                      <span
                        className={`pill ${
                          s.rehab_type === "mouse" ? "pill-blue" : "pill-good"
                        }`}
                      >
                        {s.rehab_type}
                      </span>
                    </td>
                    <td>{s.sub_type}</td>
                    <td>
                      <strong>{s.score ?? "--"}</strong>
                    </td>
                    <td>{s.status}</td>
                    <td>{s.completion_status}</td>
                    <td>{s.summary}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
