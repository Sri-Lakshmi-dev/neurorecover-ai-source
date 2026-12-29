import type { ReactNode } from "react";
import { PortalShell } from "@/components/PortalShell";
import { requirePatientContext } from "@/lib/supabase/auth";

export default async function PatientLayout({
  children,
}: {
  children: ReactNode;
}) {
  const ctx = await requirePatientContext("/patient/dashboard");
  const name = ctx.profile?.full_name || ctx.user?.email || "Patient";
  const code = ctx.profile?.patient_code ? `ID: ${ctx.profile.patient_code}` : "Patient";

  return (
    <PortalShell
      portal="patient"
      userName={name}
      userMeta={ctx.demoMode ? `${code} · Preview` : code}
      demoMode={ctx.demoMode}
    >
      {children}
    </PortalShell>
  );
}
