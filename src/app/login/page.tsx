import { redirect } from "next/navigation";
import { RoleLoginForm } from "@/components/RoleLoginForm";
import { getAuthContext, isClinicStaff } from "@/lib/supabase/auth";

export default async function PatientLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await getAuthContext();
  if (ctx.configured && ctx.user && ctx.profile) {
    redirect(
      isClinicStaff(ctx.profile.role)
        ? "/doctor/dashboard"
        : "/patient/dashboard"
    );
  }

  const sp = await searchParams;
  const initialError =
    sp.error === "inactive"
      ? "Your patient account has been deactivated. Contact your clinic."
      : undefined;

  return (
    <RoleLoginForm
      portal="patient"
      supabaseConfigured={ctx.configured}
      initialError={initialError}
    />
  );
}
