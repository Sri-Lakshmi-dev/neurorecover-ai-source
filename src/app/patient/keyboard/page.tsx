import { EXERCISES } from "@/core";
import { PreservedKeyboardModule } from "@/components/PreservedKeyboardModule";
import { getMotorData } from "@/lib/api/clinicService";
import { requirePatientContext } from "@/lib/supabase/auth";

export default async function PatientKeyboardPage() {
  const ctx = await requirePatientContext("/patient/keyboard");
  const data = await getMotorData(ctx.user!.id, EXERCISES[0].id);

  const initialHistory =
    data.ok && "history" in data && data.history
      ? data.history
      : { points: [], count: 0, band: 19.5, n_ref: 1 };

  const initialOverall =
    data.ok && "overall" in data && data.overall
      ? data.overall
      : { points: [], overall_now: null, latest: {} };

  return (
    <PreservedKeyboardModule
      exercises={EXERCISES}
      initialHistory={initialHistory}
      initialOverall={initialOverall}
    />
  );
}
