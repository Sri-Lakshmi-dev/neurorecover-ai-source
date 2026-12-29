"use client";

import Link from "next/link";
import { FileText } from "lucide-react";
import { useState } from "react";
import type { ClinicPatientListItem } from "@/components/DoctorPatientsTable";
import type { RehabReportRow } from "@/lib/db/types";
import { downloadRehabPdfReport } from "@/lib/reports/pdfReport";

export function DoctorReportsClient({
  patients,
  initialReports,
}: {
  patients: ClinicPatientListItem[];
  initialReports: RehabReportRow[];
}) {
  const [reports, setReports] = useState(initialReports);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function handleGenerate(patientId: string) {
    setBusyId(patientId);
    try {
      const res = await fetch(
        `/api/analytics/combined?patientId=${encodeURIComponent(patientId)}`
      );
      const data = await res.json();
      if (res.ok && data.ok) {
        await downloadRehabPdfReport(data);
        const repRes = await fetch("/api/reports");
        const repJson = await repRes.json();
        if (repRes.ok && repJson.ok) {
          setReports(repJson.reports);
        }
      }
    } finally {
      setBusyId(null);
    }
  }

  const nameMap = new Map(
    patients.map((p) => [
      p.profile.id,
      p.profile.full_name || p.profile.patient_code || p.profile.email,
    ])
  );

  return (
    <div className="stack">
      <div className="card">
        <h2>Generate Rehabilitation PDF Report</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Patient ID</th>
                <th>Name</th>
                <th>Mouse MRI</th>
                <th>Keyboard Index</th>
                <th>Combined</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {patients.map((p) => (
                <tr key={p.profile.id}>
                  <td>{p.profile.patient_code || p.profile.id.slice(0, 8)}</td>
                  <td>
                    <strong>{p.profile.full_name || p.profile.email}</strong>
                  </td>
                  <td>{p.mouse_latest ?? "--"}</td>
                  <td>{p.keyboard_overall ?? "--"}</td>
                  <td>{p.combined_index ?? "--"}</td>
                  <td>
                    <div className="toolbar">
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ padding: "5px 12px", fontSize: "0.82rem" }}
                        disabled={busyId === p.profile.id}
                        onClick={() => handleGenerate(p.profile.id)}
                      >
                        <FileText size={14} />
                        <span>
                          {busyId === p.profile.id
                            ? "Generating..."
                            : "Download PDF"}
                        </span>
                      </button>
                      <Link
                        href={`/doctor/patients/${p.profile.id}`}
                        className="btn btn-secondary"
                        style={{ padding: "5px 10px", fontSize: "0.82rem" }}
                      >
                        Record
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h2>Generated Report History ({reports.length})</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Generated At</th>
                <th>Patient</th>
                <th>Mouse MRI</th>
                <th>Keyboard Index</th>
                <th>Combined Index</th>
              </tr>
            </thead>
            <tbody>
              {reports.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ color: "var(--muted)" }}>
                    No PDF reports generated yet in this session.
                  </td>
                </tr>
              ) : (
                reports.map((r) => (
                  <tr key={r.id}>
                    <td>{new Date(r.created_at).toLocaleString()}</td>
                    <td>{nameMap.get(r.patient_id) ?? r.patient_id}</td>
                    <td>{String(r.summary_json?.mouse_latest_mri ?? "--")}</td>
                    <td>
                      {String(r.summary_json?.keyboard_overall_index ?? "--")}
                    </td>
                    <td>
                      {String(
                        r.summary_json?.combined_normalized_index ?? "--"
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
