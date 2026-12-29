import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isSupabaseConfigured } from "@/lib/supabase/server";

const RoleSchema = z.object({
  role: z.enum(["patient", "doctor"]),
});

export async function POST(request: NextRequest) {
  if (isSupabaseConfigured()) {
    return NextResponse.json(
      { error: "Demo role switching is disabled when Supabase is configured." },
      { status: 403 }
    );
  }
  const body = await request.json().catch(() => null);
  const parsed = RoleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid role." }, { status: 400 });
  }
  const res = NextResponse.json({ ok: true, role: parsed.data.role });
  res.cookies.set("nr_demo_role", parsed.data.role, {
    path: "/",
    sameSite: "lax",
  });
  return res;
}
