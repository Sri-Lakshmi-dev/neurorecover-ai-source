"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Activity, Eye, EyeOff, Lock, ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";

interface RoleLoginFormProps {
  portal: "patient" | "doctor";
  supabaseConfigured: boolean;
  initialError?: string;
}

export function RoleLoginForm({
  portal,
  supabaseConfigured,
  initialError,
}: RoleLoginFormProps) {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);

  const isDoctor = portal === "doctor";

  function handleQuickDemoFill() {
    setError(null);
    setIdentifier(isDoctor ? "dr_clinic" : "u1");
    setPassword("demo123");
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!identifier.trim() || !password) {
      setError("Please enter both your username (or email) and password.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
          portal,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Invalid credentials.");
        return;
      }
      router.push(data.redirectTo);
      router.refresh();
    } catch {
      setError("Network error while signing in. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="split-login-shell">
      {/* Left 45% White Form Panel */}
      <div className="split-login-left">
        <div className="split-login-form-box stack">
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <div className="brand-icon">
              {isDoctor ? <ShieldCheck size={18} /> : <Activity size={18} />}
            </div>
            <div>
              <div
                style={{
                  fontWeight: 700,
                  fontSize: "0.98rem",
                  color: "var(--text-strong)",
                }}
              >
                NeuroRecover Clinic
              </div>
              <div style={{ fontSize: "0.78rem", color: "var(--muted)" }}>
                Integrated Rehabilitation Monitoring System
              </div>
            </div>
          </div>

          <div>
            <span className="pill pill-blue">
              {isDoctor
                ? "Clinician & Hospital Workspace"
                : "Patient Rehabilitation Portal"}
            </span>
            <h1 style={{ margin: "10px 0 4px", fontSize: "1.45rem" }}>
              {isDoctor ? "Clinician Sign In" : "Patient Sign In"}
            </h1>
            <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--body)" }}>
              {isDoctor
                ? "Access patient rosters, longitudinal analytics, and PDF reports."
                : "Sign in to complete your daily mouse and keyboard assessments."}
            </p>
          </div>

          {!supabaseConfigured && (
            <div className="alert alert-info">
              Local Preview Mode active (no <code>.env.local</code> detected).
              Use Quick Demo Fill below to test immediately.
            </div>
          )}

          {error && <div className="alert alert-error">{error}</div>}

          <form onSubmit={handleSubmit} className="stack">
            <label className="field">
              <span>Username or Email</span>
              <input
                className="input"
                type="text"
                required
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder={
                  isDoctor ? "dr_clinic or doctor@clinic.com" : "u1 or PAT-1001"
                }
              />
            </label>

            <label className="field">
              <span>Password</span>
              <div className="password-wrap">
                <input
                  className="input"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                />
                <button
                  type="button"
                  className="eye-btn"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </label>

            <div className="toolbar" style={{ justifyContent: "space-between" }}>
              <button
                type="submit"
                className="btn btn-primary"
                style={{ flex: 1 }}
                disabled={loading}
              >
                <Lock size={15} />
                <span>
                  {loading
                    ? "Signing in..."
                    : isDoctor
                    ? "Sign In to Clinic Portal"
                    : "Sign In to Patient Portal"}
                </span>
              </button>

              {!supabaseConfigured && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ fontSize: "0.8rem" }}
                  onClick={handleQuickDemoFill}
                >
                  Quick Demo Fill
                </button>
              )}
            </div>
          </form>

          <hr className="section-divider" />

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: "0.84rem",
              color: "var(--muted)",
            }}
          >
            <Link href="/">← Overview</Link>
            {isDoctor ? (
              <Link href="/login">Patient Portal Login →</Link>
            ) : (
              <Link href="/doctor/login">Doctor / Clinic Login →</Link>
            )}
          </div>
        </div>
      </div>

      {/* Right 55% Deep Slate/Teal Architectural Clinical Panel */}
      <div className="split-login-right">
        <div style={{ maxWidth: "520px" }}>
          <div
            style={{
              fontSize: "0.75rem",
              fontWeight: 700,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "#5eead4",
              marginBottom: "10px",
            }}
          >
            Objective Fine-Motor Digital Biomarkers
          </div>
          <h2
            style={{
              margin: "0 0 12px",
              fontSize: "1.75rem",
              color: "#ffffff",
              lineHeight: 1.25,
            }}
          >
            Precision rehabilitation tracking using everyday input hardware.
          </h2>
          <p style={{ margin: 0, color: "#cbd5e1", fontSize: "0.95rem" }}>
            Designed for longitudinal neuro-rehabilitation monitoring, isolating
            each patient&apos;s left and right motor baselines without altering
            validated clinical scoring equations.
          </p>

          <div className="clinical-feature-list">
            <div className="clinical-feature-item">
              <strong>100 Hz Kinematic Tracking</strong>
              <span>
                Resamples cursor trajectories to 100 Hz to quantify normalized
                jerk, path straightness, submovement peaks, and 4–12 Hz spiral
                tremor power.
              </span>
            </div>

            <div className="clinical-feature-item">
              <strong>Empirical-Bayes N-of-1 Baseline</strong>
              <span>
                Shrinks each patient&apos;s personal variance toward population
                priors during early calibration, normalizing scores onto a clear
                0–100 scale (50 = baseline).
              </span>
            </div>

            <div className="clinical-feature-item">
              <strong>Bilateral Hand Symmetry</strong>
              <span>
                Maintains independent left-hand and right-hand baselines across
                both mouse target/spiral exercises and keystroke dwell/fatigue
                assessments.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
