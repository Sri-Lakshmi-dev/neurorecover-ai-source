"use client";

import { useState, type FormEvent } from "react";
import type { ProfileRow } from "@/lib/db/types";

export function PatientAdminControls({
  initialProfile,
}: {
  initialProfile: ProfileRow;
}) {
  const [profile, setProfile] = useState(initialProfile);
  const [fullName, setFullName] = useState(initialProfile.full_name);
  const [age, setAge] = useState(
    initialProfile.age !== null ? String(initialProfile.age) : ""
  );
  const [contact, setContact] = useState(initialProfile.contact);
  const [newPassword, setNewPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function savePatch(payload: Record<string, unknown>, successText: string) {
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch(`/api/doctor/patients/${profile.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setErr(json.error || "Update failed.");
        return;
      }
      if (json.patient) setProfile(json.patient);
      setMsg(successText);
    } catch {
      setErr("Network error updating patient.");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveDetails(e: FormEvent) {
    e.preventDefault();
    await savePatch(
      {
        full_name: fullName.trim(),
        age: age ? Number(age) : null,
        contact: contact.trim(),
      },
      "Patient profile updated."
    );
  }

  async function handleToggleActive() {
    await savePatch(
      { is_active: !profile.is_active },
      profile.is_active
        ? "Patient account deactivated."
        : "Patient account activated."
    );
  }

  async function handleResetPassword(e: FormEvent) {
    e.preventDefault();
    if (newPassword.length < 6) {
      setErr("Password must be at least 6 characters.");
      return;
    }
    await savePatch(
      { new_password: newPassword },
      "Patient password updated."
    );
    setNewPassword("");
  }

  return (
    <div className="card stack">
      <div className="toolbar" style={{ justifyContent: "space-between" }}>
        <div>
          <h2 style={{ margin: 0 }}>
            Patient Profile &amp; Access Controls
          </h2>
          <span style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
            Patient ID: <strong>{profile.patient_code || profile.id}</strong> ·
            Username: <strong>{profile.username || "N/A"}</strong> · Registered:{" "}
            {new Date(profile.created_at).toLocaleDateString()}
          </span>
        </div>

        <div className="toolbar">
          <span
            className={`pill ${profile.is_active ? "pill-good" : "pill-bad"}`}
          >
            {profile.is_active ? "Account Active" : "Account Deactivated"}
          </span>
          <button
            type="button"
            className={profile.is_active ? "btn btn-danger" : "btn btn-success"}
            onClick={handleToggleActive}
            disabled={saving}
          >
            {profile.is_active ? "Deactivate Access" : "Activate Access"}
          </button>
        </div>
      </div>

      {msg && <div className="alert alert-success">{msg}</div>}
      {err && <div className="alert alert-error">{err}</div>}

      <div className="grid-2">
        <form onSubmit={handleSaveDetails} className="stack">
          <div className="grid-3">
            <label className="field">
              <span>Full Name</span>
              <input
                className="input"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            </label>
            <label className="field">
              <span>Age</span>
              <input
                className="input"
                type="number"
                min={1}
                max={120}
                value={age}
                onChange={(e) => setAge(e.target.value)}
              />
            </label>
            <label className="field">
              <span>Contact</span>
              <input
                className="input"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
              />
            </label>
          </div>
          <div>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              Save Patient Details
            </button>
          </div>
        </form>

        <form onSubmit={handleResetPassword} className="stack">
          <label className="field">
            <span>Reset Patient Password (min 6 chars)</span>
            <div className="toolbar">
              <input
                className="input"
                type="password"
                minLength={6}
                style={{ flex: 1 }}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Enter new password"
              />
              <button
                type="submit"
                className="btn btn-secondary"
                disabled={saving || newPassword.length < 6}
              >
                Reset Password
              </button>
            </div>
          </label>
        </form>
      </div>
    </div>
  );
}
