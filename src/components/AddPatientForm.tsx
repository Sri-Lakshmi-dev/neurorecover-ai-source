"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

export function AddPatientForm() {
  const [fullName, setFullName] = useState("");
  const [patientCode, setPatientCode] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [age, setAge] = useState("");
  const [contact, setContact] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{
    id: string;
    patient_code: string;
    username: string;
    email: string;
  } | null>(null);

  function generateCode() {
    setPatientCode(`PAT-${Math.floor(100000 + Math.random() * 900000)}`);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setCreated(null);
    setLoading(true);

    try {
      const res = await fetch("/api/doctor/patients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName.trim(),
          patient_code: patientCode.trim() || undefined,
          username: username.trim(),
          email: email.trim(),
          password,
          age: age ? Number(age) : null,
          contact: contact.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error || "Could not create patient.");
        return;
      }
      setCreated({
        id: json.patient.id,
        patient_code: json.patient.patient_code,
        username: json.patient.username,
        email: json.patient.email,
      });
      setFullName("");
      setPatientCode("");
      setUsername("");
      setEmail("");
      setPassword("");
      setAge("");
      setContact("");
    } catch {
      setError("Network error while creating patient.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="card stack" style={{ maxWidth: "660px" }}>
      <h2>Register New Patient &amp; Login Credentials</h2>
      {error && <div className="alert alert-error">{error}</div>}
      {created && (
        <div className="alert alert-success">
          <strong>Patient registered!</strong> Patient ID:{" "}
          <code>{created.patient_code}</code> · Username:{" "}
          <code>{created.username}</code> · Email: <code>{created.email}</code>
          <div style={{ marginTop: "8px" }}>
            <Link
              href={`/doctor/patients/${created.id}`}
              className="btn btn-primary"
              style={{ padding: "6px 12px", fontSize: "0.85rem" }}
            >
              Open Patient Profile
            </Link>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="stack">
        <div className="grid-2">
          <label className="field">
            <span>Full Name *</span>
            <input
              className="input"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Patient full name"
            />
          </label>

          <label className="field">
            <span>Unique Patient ID</span>
            <div className="toolbar">
              <input
                className="input"
                style={{ flex: 1 }}
                value={patientCode}
                onChange={(e) => setPatientCode(e.target.value)}
                placeholder="Auto-generated if blank"
              />
              <button
                type="button"
                className="btn btn-secondary"
                onClick={generateCode}
              >
                Generate
              </button>
            </div>
          </label>
        </div>

        <div className="grid-2">
          <label className="field">
            <span>Login Username *</span>
            <input
              className="input"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. pat_rahul"
            />
          </label>

          <label className="field">
            <span>Email Address *</span>
            <input
              className="input"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="patient@example.com"
            />
          </label>
        </div>

        <div className="grid-3">
          <label className="field">
            <span>Initial Password *</span>
            <input
              className="input"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Min 6 chars"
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
              placeholder="Optional"
            />
          </label>

          <label className="field">
            <span>Contact Phone</span>
            <input
              className="input"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="Optional"
            />
          </label>
        </div>

        <div className="toolbar">
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? "Creating Patient..." : "Create Patient Account"}
          </button>
          <Link href="/doctor/patients" className="btn btn-secondary">
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}
