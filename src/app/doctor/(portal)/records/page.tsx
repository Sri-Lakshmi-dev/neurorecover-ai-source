import { DoctorPatientsTable } from "@/components/DoctorPatientsTable";
import { listClinicPatientsSummary } from "@/lib/api/clinicService";
import { requireDoctorContext } from "@/lib/supabase/auth";

export default async function DoctorRecordsPage() {
  const ctx = await requireDoctorContext("/doctor/records");
  const res = await listClinicPatientsSummary(ctx.profile!);
  const patients = res.ok ? res.patients : [];

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1>Patient Records</h1>
          <p>
            Select any patient to inspect complete Mouse, Keyboard, and Combined
            rehabilitation records.
          </p>
        </div>
      </div>

      <DoctorPatientsTable patients={patients} />
    </div>
  );
}
