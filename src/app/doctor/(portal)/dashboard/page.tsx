import Link from "next/link";
import { UserPlus, Users } from "lucide-react";
import { ClinicActivityChart } from "@/components/ClinicActivityChart";
import { listClinicPatientsSummary } from "@/lib/api/clinicService";
import { requireDoctorContext } from "@/lib/supabase/auth";

export default async function DoctorDashboardPage() {
  const ctx = await requireDoctorContext("/doctor/dashboard");
  const res = await listClinicPatientsSummary(ctx.profile!);
  const patients = res.ok ? res.patients : [];

  const totalPatients = patients.length;
  const activePatients = patients.filter((p) => p.profile.is_active).length;
  const completedCount = patients.filter((p) => p.total_sessions > 0).length;
  const totalSessions = patients.reduce((acc, p) => acc + p.total_sessions, 0);

  const recentPatients = [...patients]
    .filter((p) => p.last_session_at !== null)
    .sort(
      (a, b) =>
        Date.parse(b.last_session_at!) - Date.parse(a.last_session_at!)
    )
    .slice(0, 6);

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <span className="pill pill-blue">Clinic Management Portal</span>
          <h1 style={{ marginTop: "8px" }}>Doctor &amp; Clinic Dashboard</h1>
          <p>
            Overview of registered patients, recent rehabilitation activity, and
            cross-modality recovery progress.
          </p>
        </div>
        <div className="toolbar">
          <Link href="/doctor/patients/new" className="btn btn-primary">
            <UserPlus size={16} />
            <span>Add Patient</span>
          </Link>
          <Link href="/doctor/patients" className="btn btn-secondary">
            <Users size={16} />
            <span>All Patients</span>
          </Link>
        </div>
      </div>

      <section className="grid-4">
        <div className="card">
          <div className="kpi-label">Total Registered Patients</div>
          <div className="kpi-value">{totalPatients}</div>
          <div className="kpi-sub">In your clinic roster</div>
        </div>
        <div className="card">
          <div className="kpi-label">Active Accounts</div>
          <div className="kpi-value" style={{ color: "var(--good)" }}>
            {activePatients}
          </div>
          <div className="kpi-sub">Enabled for self-rehabilitation</div>
        </div>
        <div className="card">
          <div className="kpi-label">Patients With Sessions</div>
          <div className="kpi-value">{completedCount}</div>
          <div className="kpi-sub">Recorded rehab activity</div>
        </div>
        <div className="card">
          <div className="kpi-label">Total Rehab Sessions</div>
          <div className="kpi-value">{totalSessions}</div>
          <div className="kpi-sub">Mouse + Keyboard combined</div>
        </div>
      </section>

      <div className="grid-2">
        <div className="card">
          <h2>Patient Progress Overview</h2>
          <p style={{ margin: "0 0 12px", color: "var(--muted)", fontSize: "0.88rem" }}>
            Latest Mouse MRI vs. Keyboard Overall Index per patient (0–100 scale)
          </p>
          {patients.length === 0 ? (
            <p style={{ color: "var(--muted)" }}>No patients registered yet.</p>
          ) : (
            <ClinicActivityChart
              items={patients.slice(0, 8).map((p) => ({
                name: p.profile.patient_code || p.profile.full_name || "Patient",
                mouse: p.mouse_latest,
                keyboard: p.keyboard_overall,
              }))}
            />
          )}
        </div>

        <div className="card">
          <h2>Recent Rehabilitation Activity</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Last Session</th>
                  <th>Mouse</th>
                  <th>Keyboard</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {recentPatients.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ color: "var(--muted)" }}>
                      No patient sessions recorded yet.
                    </td>
                  </tr>
                ) : (
                  recentPatients.map((p) => (
                    <tr key={p.profile.id}>
                      <td>
                        <strong>{p.profile.full_name || p.profile.email}</strong>
                        <div style={{ fontSize: "0.78rem", color: "var(--muted)" }}>
                          {p.profile.patient_code || p.profile.id.slice(0, 8)}
                        </div>
                      </td>
                      <td>
                        {p.last_session_at
                          ? new Date(p.last_session_at).toLocaleDateString()
                          : "--"}
                      </td>
                      <td>{p.mouse_latest ?? "--"}</td>
                      <td>{p.keyboard_overall ?? "--"}</td>
                      <td>
                        <Link
                          href={`/doctor/patients/${p.profile.id}`}
                          className="btn btn-secondary"
                          style={{ padding: "4px 10px", fontSize: "0.8rem" }}
                        >
                          Open
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
