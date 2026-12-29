import { requirePatientContext } from "@/lib/supabase/auth";

export default async function PatientProfilePage() {
  const ctx = await requirePatientContext("/patient/profile");
  const p = ctx.profile;

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1>My Profile</h1>
          <p>Your patient account information and rehabilitation access status.</p>
        </div>
      </div>

      <div className="card" style={{ maxWidth: "620px" }}>
        <div className="table-wrap">
          <table>
            <tbody>
              <tr>
                <th>Patient ID</th>
                <td>
                  <strong>{p?.patient_code || p?.id || "N/A"}</strong>
                </td>
              </tr>
              <tr>
                <th>Full Name</th>
                <td>{p?.full_name || "N/A"}</td>
              </tr>
              <tr>
                <th>Username</th>
                <td>{p?.username || "N/A"}</td>
              </tr>
              <tr>
                <th>Email</th>
                <td>{p?.email || "N/A"}</td>
              </tr>
              <tr>
                <th>Age</th>
                <td>{p?.age ?? "Not specified"}</td>
              </tr>
              <tr>
                <th>Contact</th>
                <td>{p?.contact || "Not specified"}</td>
              </tr>
              <tr>
                <th>Account Status</th>
                <td>
                  <span className={`pill ${p?.is_active ? "pill-good" : "pill-bad"}`}>
                    {p?.is_active ? "Active" : "Deactivated"}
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
