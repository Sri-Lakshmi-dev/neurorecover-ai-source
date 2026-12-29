"use client";

import Link from "next/link";
import { Search } from "lucide-react";
import { useState } from "react";
import type { ProfileRow } from "@/lib/db/types";

export interface ClinicPatientListItem {
  profile: ProfileRow;
  total_sessions: number;
  last_session_at: string | null;
  mouse_left_mri: number | null;
  mouse_right_mri: number | null;
  mouse_latest: number | null;
  keyboard_overall: number | null;
  combined_index: number | null;
}

export function DoctorPatientsTable({
  patients,
}: {
  patients: ClinicPatientListItem[];
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">(
    "all"
  );

  const filtered = patients.filter((item) => {
    const matchesStatus =
      statusFilter === "all"
        ? true
        : statusFilter === "active"
        ? item.profile.is_active
        : !item.profile.is_active;

    const q = search.trim().toLowerCase();
    if (!q) return matchesStatus;

    const haystack = [
      item.profile.full_name,
      item.profile.patient_code ?? "",
      item.profile.username ?? "",
      item.profile.email,
    ]
      .join(" ")
      .toLowerCase();

    return matchesStatus && haystack.includes(q);
  });

  return (
    <div className="card stack">
      <div className="toolbar" style={{ justifyContent: "space-between" }}>
        <div className="toolbar" style={{ flex: 1, minWidth: "240px" }}>
          <div style={{ position: "relative", flex: 1, maxWidth: "360px" }}>
            <Search
              size={16}
              style={{
                position: "absolute",
                left: "12px",
                top: "12px",
                color: "var(--muted)",
              }}
            />
            <input
              type="search"
              className="input"
              style={{ paddingLeft: "36px" }}
              placeholder="Search by patient name or ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            aria-label="Filter patient status"
            className="select"
            style={{ width: "auto" }}
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as "all" | "active" | "inactive")
            }
          >
            <option value="all">All accounts ({patients.length})</option>
            <option value="active">Active only</option>
            <option value="inactive">Inactive only</option>
          </select>
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Patient ID</th>
              <th>Name &amp; Contact</th>
              <th>Last Session</th>
              <th>Mouse Status</th>
              <th>Keyboard Status</th>
              <th>Overall</th>
              <th>Account</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ color: "var(--muted)" }}>
                  No matching patients found.
                </td>
              </tr>
            ) : (
              filtered.map((item) => {
                const p = item.profile;
                return (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.patient_code || p.id.slice(0, 8)}</strong>
                    </td>
                    <td>
                      <div>
                        <strong>{p.full_name || p.username || "Patient"}</strong>
                      </div>
                      <div style={{ fontSize: "0.78rem", color: "var(--muted)" }}>
                        {p.email}
                      </div>
                    </td>
                    <td>
                      {item.last_session_at
                        ? new Date(item.last_session_at).toLocaleDateString()
                        : "No sessions"}
                    </td>
                    <td>
                      {item.mouse_latest !== null
                        ? `MRI ${item.mouse_latest} (L:${item.mouse_left_mri ?? "-"} / R:${item.mouse_right_mri ?? "-"})`
                        : "Not tested"}
                    </td>
                    <td>
                      {item.keyboard_overall !== null
                        ? `Index ${item.keyboard_overall}`
                        : "Not tested"}
                    </td>
                    <td>
                      <strong>{item.combined_index ?? "--"}</strong>
                    </td>
                    <td>
                      <span
                        className={`pill ${
                          p.is_active ? "pill-good" : "pill-bad"
                        }`}
                      >
                        {p.is_active ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td>
                      <Link
                        href={`/doctor/patients/${p.id}`}
                        className="btn btn-primary"
                        style={{ padding: "5px 12px", fontSize: "0.82rem" }}
                      >
                        View Details
                      </Link>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
