import { DoctorReportsClient } from "@/components/DoctorReportsClient";
import {
  listClinicPatientsSummary,
  listClinicReports,
} from "@/lib/api/clinicService";
import { requireDoctorContext } from "@/lib/supabase/auth";

export default async function DoctorReportsPage() {
  const ctx = await requireDoctorContext("/doctor/reports");
  const [patientsRes, reportsRes] = await Promise.all([
    listClinicPatientsSummary(ctx.profile!),
    listClinicReports(ctx.profile!),
  ]);

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1>Rehabilitation Reports</h1>
          <p>
            Download formatted PDF progress reports for any registered patient.
          </p>
        </div>
      </div>

      <DoctorReportsClient
        patients={patientsRes.ok ? patientsRes.patients : []}
        initialReports={reportsRes.ok ? reportsRes.reports : []}
      />
    </div>
  );
}
