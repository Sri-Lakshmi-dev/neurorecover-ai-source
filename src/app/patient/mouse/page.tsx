import { SPIRAL_REF, TARGETS } from "@/core";
import { PreservedMouseModule } from "@/components/PreservedMouseModule";
import { getMouseSummary } from "@/lib/api/clinicService";
import { requirePatientContext } from "@/lib/supabase/auth";

export default async function PatientMousePage() {
  const ctx = await requirePatientContext("/patient/mouse");
  const patientId = ctx.user!.id;

  const targets = Object.entries(TARGETS)
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([tid, [cx, cy, r]]) => ({
      id: Number(tid),
      cx: Number(cx),
      cy: Number(cy),
      r: Number(r),
    }));

  const spiralRef = SPIRAL_REF.map(([x, y]) => ({
    x: Number(x),
    y: Number(y),
  }));

  const summary = await getMouseSummary(patientId);

  return (
    <PreservedMouseModule
      patientId={patientId}
      initialConfig={{ targets, spiral_ref: spiralRef }}
      initialSummary={summary}
    />
  );
}
