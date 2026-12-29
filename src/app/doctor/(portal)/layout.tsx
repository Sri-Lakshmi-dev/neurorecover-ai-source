import type { ReactNode } from "react";
import { PortalShell } from "@/components/PortalShell";
import { requireDoctorContext } from "@/lib/supabase/auth";

export default async function DoctorPortalLayout({
  children,
}: {
  children: ReactNode;
}) {
  const ctx = await requireDoctorContext("/doctor/dashboard");
  const name = ctx.profile?.full_name || ctx.user?.email || "Doctor";
  const roleLabel =
    ctx.profile?.role === "admin" ? "Clinic Admin" : "Clinic Doctor";

  return (
    <PortalShell
      portal="doctor"
      userName={name}
      userMeta={ctx.demoMode ? `${roleLabel} · Preview` : roleLabel}
      demoMode={ctx.demoMode}
    >
      {children}
    </PortalShell>
  );
}
