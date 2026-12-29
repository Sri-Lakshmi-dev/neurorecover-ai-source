import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isClinicStaff } from "@/lib/supabase/auth";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";

const LoginSchema = z.object({
  identifier: z.string().min(1).max(160),
  password: z.string().min(1).max(200),
  portal: z.enum(["patient", "doctor"]),
});

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Username/email and password are required." },
      { status: 400 }
    );
  }

  const { identifier, password, portal } = parsed.data;

  // Local preview mode (when Supabase is not configured)
  if (!isSupabaseConfigured()) {
    const res = NextResponse.json({
      ok: true,
      redirectTo: portal === "doctor" ? "/doctor/dashboard" : "/patient/dashboard",
    });
    res.cookies.set("nr_demo_role", portal, { path: "/", sameSite: "lax" });
    return res;
  }

  const supabase = await createClient();
  let emailToUse = identifier.trim();

  if (!emailToUse.includes("@")) {
    const { data: resolvedEmail } = await supabase.rpc("resolve_login_email", {
      login_identifier: emailToUse,
    });
    if (!resolvedEmail) {
      return NextResponse.json(
        { error: "Invalid username or password." },
        { status: 401 }
      );
    }
    emailToUse = String(resolvedEmail);
  }

  const { data: authData, error: signErr } =
    await supabase.auth.signInWithPassword({
      email: emailToUse,
      password,
    });

  if (signErr || !authData.user) {
    return NextResponse.json(
      { error: "Invalid username or password." },
      { status: 401 }
    );
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role, is_active")
    .eq("id", authData.user.id)
    .maybeSingle();

  if (profile && !profile.is_active) {
    await supabase.auth.signOut();
    return NextResponse.json(
      { error: "This account has been deactivated by your clinic." },
      { status: 403 }
    );
  }

  const role = profile?.role ?? authData.user.user_metadata?.role ?? "patient";
  const staff = isClinicStaff(role);

  if (portal === "doctor" && !staff) {
    await supabase.auth.signOut();
    return NextResponse.json(
      { error: "Access denied. This portal is restricted to clinic staff." },
      { status: 403 }
    );
  }

  if (portal === "patient" && staff) {
    await supabase.auth.signOut();
    return NextResponse.json(
      { error: "Please sign in through the Clinic / Doctor Portal." },
      { status: 403 }
    );
  }

  return NextResponse.json({
    ok: true,
    redirectTo: portal === "doctor" ? "/doctor/dashboard" : "/patient/dashboard",
  });
}
