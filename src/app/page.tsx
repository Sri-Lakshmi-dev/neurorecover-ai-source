import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldCheck, UserCheck } from "lucide-react";
import { getAuthContext, isClinicStaff } from "@/lib/supabase/auth";

export default async function HomePage() {
  const ctx = await getAuthContext();

  if (ctx.configured && ctx.user && ctx.profile) {
    redirect(
      isClinicStaff(ctx.profile.role)
        ? "/doctor/dashboard"
        : "/patient/dashboard"
    );
  }

  return (
    <div className="landing-page stack">
      <div className="card">
        <span className="pill pill-blue">
          Integrated Clinic-Based Rehabilitation Monitoring System
        </span>
        <h1 style={{ margin: "12px 0 8px", fontSize: "1.8rem" }}>
          Unified Fine-Motor Rehabilitation Platform
        </h1>
        <p style={{ margin: 0, color: "var(--muted)", maxWidth: "740px" }}>
          Connects patients and clinicians in one workspace, combining the
          original NeuroRecover Mouse Rehabilitation module (Left &amp; Right
          hand tracking) and Motor Monitor Keyboard Rehabilitation module with
          longitudinal progress analytics and downloadable PDF clinical reports.
        </p>
      </div>

      <div className="grid-2">
        <div className="card stack">
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <div className="brand-icon">
              <UserCheck size={18} />
            </div>
            <div>
              <h2 style={{ margin: 0 }}>Patient Portal</h2>
              <span style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
                Perform exercises &amp; monitor your recovery
              </span>
            </div>
          </div>
          <p style={{ margin: 0, color: "var(--muted)" }}>
            Access Mouse Rehabilitation, Keyboard Rehabilitation, combined
            progress charts, session history, and downloadable PDF reports.
          </p>
          <div className="toolbar">
            <Link href="/login" className="btn btn-primary">
              Patient Login
            </Link>
            {ctx.demoMode && (
              <Link href="/patient/dashboard" className="btn btn-secondary">
                Preview Patient Portal
              </Link>
            )}
          </div>
        </div>

        <div className="card stack">
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <div className="brand-icon" style={{ background: "#0f172a" }}>
              <ShieldCheck size={18} />
            </div>
            <div>
              <h2 style={{ margin: 0 }}>Clinic / Doctor Portal</h2>
              <span style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
                Manage patients &amp; review rehabilitation records
              </span>
            </div>
          </div>
          <p style={{ margin: 0, color: "var(--muted)" }}>
            Register patients, manage account access, compare first vs. latest
            performance across modalities, and download patient reports.
          </p>
          <div className="toolbar">
            <Link href="/doctor/login" className="btn btn-primary">
              Doctor / Clinic Login
            </Link>
            {ctx.demoMode && (
              <Link href="/doctor/dashboard" className="btn btn-secondary">
                Preview Doctor Portal
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
