import Link from "next/link";
import { UserPlus } from "lucide-react";
import { DoctorPatientsTable } from "@/components/DoctorPatientsTable";
import { listClinicPatientsSummary } from "@/lib/api/clinicService";
import { requireDoctorContext } from "@/lib/supabase/auth";

export default async function DoctorPatientsPage() {
  const ctx = await requireDoctorContext("/doctor/patients");
  const res = await listClinicPatientsSummary(ctx.profile!);
  const patients = res.ok ? res.patients : [];

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1>All Patients</h1>
          <p>
            Search, filter, and open individual patient rehabilitation profiles.
          </p>
        </div>
        <Link href="/doctor/patients/new" className="btn btn-primary">
          <UserPlus size={16} />
          <span>Add New Patient</span>
        </Link>
      </div>

      <DoctorPatientsTable patients={patients} />
    </div>
  );
}
