import { requireDoctorContext } from "@/lib/supabase/auth";
import { hasAdminKey } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/server";

export default async function DoctorSettingsPage() {
  const ctx = await requireDoctorContext("/doctor/settings");
  const p = ctx.profile;

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1>Clinic Settings</h1>
          <p>Clinician profile and database/authentication configuration status.</p>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h2>Clinician Account</h2>
          <table>
            <tbody>
              <tr>
                <th>Name</th>
                <td>{p?.full_name || "Doctor"}</td>
              </tr>
              <tr>
                <th>Role</th>
                <td style={{ textTransform: "capitalize" }}>{p?.role}</td>
              </tr>
              <tr>
                <th>Email</th>
                <td>{p?.email}</td>
              </tr>
              <tr>
                <th>Clinic ID</th>
                <td>{p?.clinic_id}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="card">
          <h2>Integration Status</h2>
          <table>
            <tbody>
              <tr>
                <th>Supabase Auth &amp; Postgres</th>
                <td>
                  <span
                    className={`pill ${
                      isSupabaseConfigured() ? "pill-good" : "pill-warn"
                    }`}
                  >
                    {isSupabaseConfigured()
                      ? "Connected"
                      : "Local Preview Mode"}
                  </span>
                </td>
              </tr>
              <tr>
                <th>Service Role Key (Account Provisioning)</th>
                <td>
                  <span
                    className={`pill ${hasAdminKey() ? "pill-good" : "pill-warn"}`}
                  >
                    {hasAdminKey() ? "Configured" : "Not set"}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
