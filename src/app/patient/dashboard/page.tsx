import Link from "next/link";
import { ArrowRight, BarChart3, Keyboard, Mouse } from "lucide-react";
import { getCombinedAnalytics } from "@/lib/api/clinicService";
import { requirePatientContext } from "@/lib/supabase/auth";

export default async function PatientDashboardPage() {
  const ctx = await requirePatientContext("/patient/dashboard");
  const patientId = ctx.user!.id;
  const analytics = await getCombinedAnalytics(patientId);
  const name = ctx.profile?.full_name || "Patient";

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <span className="pill pill-blue">
            Integrated Rehabilitation Monitoring System
          </span>
          <h1 style={{ marginTop: "8px" }}>Welcome back, {name}</h1>
          <p>
            Track your fine-motor recovery using standardized mouse pointer
            and keyboard typing exercises. Each session compares your movement
            patterns against your personal baseline to monitor progress over
            time.
          </p>
        </div>
        <Link href="/patient/progress" className="btn btn-secondary">
          <BarChart3 size={17} />
          <span>View Combined Progress</span>
        </Link>
      </div>

      <div
        className="card"
        style={{
          background: "var(--primary-soft)",
          borderColor: "var(--primary-border)",
        }}
      >
        <h3 style={{ marginBottom: "6px" }}>How These Modules Help Your Recovery</h3>
        <p style={{ margin: 0, color: "var(--text)", fontSize: "0.92rem" }}>
          <strong>Mouse Rehabilitation</strong> measures cursor smoothness,
          target accuracy, overshoot control, and spiral tremor independently
          for your left and right hands.{" "}
          <strong>Keyboard Rehabilitation</strong> measures key hold timing,
          inter-key rhythm, left-right balance, and endurance across guided
          typing tasks.
        </p>
      </div>

      <div className="grid-2">
        <div className="card stack">
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <div className="brand-icon" style={{ width: "44px", height: "44px" }}>
              <Mouse size={22} />
            </div>
            <div>
              <span className="pill pill-blue">Motor Control &amp; Precision</span>
              <h2 style={{ marginTop: "4px", marginBottom: 0 }}>
                Mouse Rehabilitation
              </h2>
            </div>
          </div>

          <p style={{ margin: 0, color: "var(--muted)" }}>
            Complete 12 sequential target clicks and a spiral tracing task for
            your left or right hand to evaluate cursor smoothness, precision, and
            tremor.
          </p>

          <div
            style={{
              display: "flex",
              gap: "16px",
              fontSize: "0.86rem",
              color: "var(--body)",
            }}
            className="tabular"
          >
            <span>
              Left MRI: <strong>{analytics.mouse.left_mri ?? "--"}</strong>
            </span>
            <span>
              Right MRI: <strong>{analytics.mouse.right_mri ?? "--"}</strong>
            </span>
          </div>

          <div>
            <Link href="/patient/mouse" className="btn btn-primary">
              <span>Start Mouse Rehabilitation</span>
              <ArrowRight size={16} />
            </Link>
          </div>
        </div>

        <div className="card stack">
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <div
              className="brand-icon"
              style={{ width: "44px", height: "44px", background: "#0f172a" }}
            >
              <Keyboard size={22} />
            </div>
            <div>
              <span className="pill pill-good">Rhythm, Symmetry &amp; Endurance</span>
              <h2 style={{ marginTop: "4px", marginBottom: 0 }}>
                Keyboard Rehabilitation
              </h2>
            </div>
          </div>

          <p style={{ margin: 0, color: "var(--muted)" }}>
            Practice both-hand, left-hand-only, right-hand-only, and endurance
            typing exercises to measure key hold stability, speed, and fatigue.
          </p>

          <div
            style={{
              display: "flex",
              gap: "16px",
              fontSize: "0.86rem",
              color: "var(--body)",
            }}
            className="tabular"
          >
            <span>
              Overall Index:{" "}
              <strong>{analytics.keyboard.overall.overall_now ?? "--"}</strong>
            </span>
            <span>
              Exercises tracked:{" "}
              <strong>
                {Object.keys(analytics.keyboard.overall.latest).length}/4
              </strong>
            </span>
          </div>

          <div>
            <Link href="/patient/keyboard" className="btn btn-primary">
              <span>Start Keyboard Rehabilitation</span>
              <ArrowRight size={16} />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
