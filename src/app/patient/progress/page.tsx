import { CombinedAnalyticsView } from "@/components/CombinedAnalyticsView";
import { getCombinedAnalytics } from "@/lib/api/clinicService";
import { requirePatientContext } from "@/lib/supabase/auth";

export default async function PatientProgressPage() {
  const ctx = await requirePatientContext("/patient/progress");
  const analytics = await getCombinedAnalytics(ctx.user!.id);

  return (
    <CombinedAnalyticsView
      data={analytics}
      title="My Rehabilitation Progress"
      subtitle="Combined progress report bringing together your Mouse (NeuroRecover) and Keyboard (Motor Monitor) sessions."
    />
  );
}
