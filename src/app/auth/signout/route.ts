import { NextResponse, type NextRequest } from "next/server";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    await supabase.auth.signOut();
  }
  const { origin } = new URL(request.url);
  const res = NextResponse.redirect(`${origin}/`, { status: 303 });
  res.cookies.delete("nr_demo_role");
  return res;
}
