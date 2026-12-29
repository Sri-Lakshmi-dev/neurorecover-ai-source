import { AddPatientForm } from "@/components/AddPatientForm";
import { requireDoctorContext } from "@/lib/supabase/auth";

export default async function AddPatientPage() {
  await requireDoctorContext("/doctor/patients/new");

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1>Add Patient</h1>
          <p>
            Create a new patient profile, assign a unique Patient ID, and
            provision portal login credentials.
          </p>
        </div>
      </div>
      <AddPatientForm />
    </div>
  );
}
