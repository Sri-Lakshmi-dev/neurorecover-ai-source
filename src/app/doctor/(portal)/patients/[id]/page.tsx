import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { CombinedAnalyticsView } from "@/components/CombinedAnalyticsView";
import { PatientAdminControls } from "@/components/PatientAdminControls";
import { getCombinedAnalytics } from "@/lib/api/clinicService";
import { canAccessPatient, requireDoctorContext } from "@/lib/supabase/auth";

export default async function DoctorPatientDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await requireDoctorContext("/doctor/patients");
  const { id } = await params;

  const allowed = await canAccessPatient(ctx.user!.id, ctx.profile!.role, id);
  if (!allowed) notFound();

  const analytics = await getCombinedAnalytics(id);
  if (!analytics.patient) notFound();

  return (
    <div className="stack">
      <div>
        <Link href="/doctor/patients" className="btn btn-secondary">
          <ArrowLeft size={16} />
          <span>Back to All Patients</span>
        </Link>
      </div>

      <PatientAdminControls initialProfile={analytics.patient} />

      <CombinedAnalyticsView
        data={analytics}
        title={`Rehabilitation Record — ${
          analytics.patient.full_name || analytics.patient.email
        }`}
        subtitle={`Patient ID: ${
          analytics.patient.patient_code || analytics.patient.id
        } · Comparing first vs. latest performance across Mouse and Keyboard modules.`}
      />
    </div>
  );
}
