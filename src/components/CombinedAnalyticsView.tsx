"use client";

import Chart from "chart.js/auto";
import { PredictiveAnalyticsPanel } from "./PredictiveAnalyticsPanel";
import { Download, FileText } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { CombinedSessionEntry } from "@/lib/api/clinicService";
import type { ProfileRow } from "@/lib/db/types";
import type { UserMouseReport } from "@/core";
import { downloadRehabPdfReport, type ReportPayload } from "@/lib/reports/pdfReport";

interface CombinedAnalyticsViewProps {
  data: ReportPayload;
  title?: string;
  subtitle?: string;
}

export function CombinedAnalyticsView({
  data,
  title = "Combined Progress & Analytics",
  subtitle = "Unified rehabilitation report combining Mouse (NeuroRecover) and Keyboard (Motor Monitor) outputs.",
}: CombinedAnalyticsViewProps) {
  const mouseChartRef = useRef<HTMLCanvasElement | null>(null);
  const kbdChartRef = useRef<HTMLCanvasElement | null>(null);
  const combinedChartRef = useRef<HTMLCanvasElement | null>(null);
  const chartsRef = useRef<Chart[]>([]);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  useEffect(() => {
    chartsRef.current.forEach((c) => c.destroy());
    chartsRef.current = [];

    // 1. Mouse Left & Right Chart
    if (mouseChartRef.current) {
      const leftHist = data.mouse.hands.left?.history ?? [];
      const rightHist = data.mouse.hands.right?.history ?? [];
      const maxLen = Math.max(leftHist.length, rightHist.length, 1);
      const labels = Array.from({ length: maxLen }, (_, i) => `Session ${i + 1}`);

      const datasets = [];
      if (rightHist.length) {
        datasets.push({
          label: "Right Hand MRI",
          data: rightHist.map((h) => h.mri),
          borderColor: "#0f766e",
          backgroundColor: "rgba(15, 118, 110, 0.10)",
          tension: 0.3,
        });
      }
      if (leftHist.length) {
        datasets.push({
          label: "Left Hand MRI",
          data: leftHist.map((h) => h.mri),
          borderColor: "#0f172a",
          backgroundColor: "rgba(15, 23, 42, 0.08)",
          tension: 0.3,
        });
      }
      chartsRef.current.push(
        new Chart(mouseChartRef.current, {
          type: "line",
          data: { labels, datasets },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: { y: { min: 0, max: 100 } },
          },
        })
      );
    }

    // 2. Keyboard Overall Trajectory
    if (kbdChartRef.current) {
      const pts = data.keyboard.overall.points;
      chartsRef.current.push(
        new Chart(kbdChartRef.current, {
          type: "line",
          data: {
            labels: pts.map((_, i) => `Test ${i + 1}`),
            datasets: [
              {
                label: "Keyboard Motor Index",
                data: pts.map((p) => p.index),
                borderColor: "#15803d",
                backgroundColor: "rgba(21, 128, 61, 0.1)",
                tension: 0.25,
              },
              {
                label: "Smoothed Trend",
                data: pts.map((p) => p.smooth ?? p.index),
                borderColor: "#334155",
                borderDash: [5, 5],
                pointRadius: 0,
                tension: 0.3,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: { y: { min: 0, max: 100 } },
          },
        })
      );
    }

    // 3. Combined Side-by-Side Chronological Chart
    if (combinedChartRef.current) {
      const scored = data.sessions.filter((s) => s.score !== null);
      chartsRef.current.push(
        new Chart(combinedChartRef.current, {
          type: "line",
          data: {
            labels: scored.map((s) =>
              s.recorded_at.slice(0, 10)
            ),
            datasets: [
              {
                label: "Mouse MRI (0–100)",
                data: scored.map((s) =>
                  s.rehab_type === "mouse" ? s.score : null
                ),
                borderColor: "#0f766e",
                spanGaps: true,
                tension: 0.25,
              },
              {
                label: "Keyboard Index (0–100)",
                data: scored.map((s) =>
                  s.rehab_type === "keyboard" ? s.score : null
                ),
                borderColor: "#15803d",
                spanGaps: true,
                tension: 0.25,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: { y: { min: 0, max: 100 } },
          },
        })
      );
    }

    return () => {
      chartsRef.current.forEach((c) => c.destroy());
      chartsRef.current = [];
    };
  }, [data]);

  async function handlePdfDownload() {
    setDownloadingPdf(true);
    try {
      await downloadRehabPdfReport(data);
    } finally {
      setDownloadingPdf(false);
    }
  }

  const csvUrl = data.patient?.id
    ? `/api/export/csv?patientId=${encodeURIComponent(data.patient.id)}`
    : "/api/export/csv";

  const mouseFeats = Object.entries(data.mouseLatestFeatures).slice(0, 8);
  const kbdFeats = Object.entries(data.keyboardLatestFeatures).slice(0, 8);

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>
        <div className="toolbar">
          <button
            type="button"
            className="btn btn-primary"
            onClick={handlePdfDownload}
            disabled={downloadingPdf}
          >
            <FileText size={16} />
            <span>
              {downloadingPdf ? "Generating PDF..." : "Download Report (PDF)"}
            </span>
          </button>
          <a className="btn btn-secondary" href={csvUrl}>
            <Download size={16} />
            <span>Export CSV</span>
          </a>
        </div>
      </div>

      {/* Combined Summary KPIs */}
      <section className="grid-4">
        <div className="card">
          <div className="kpi-label">Mouse Rehabilitation (MRI)</div>
          <div className="kpi-value">
            {data.combined.mouse_latest_mri ?? "--"}
          </div>
          <div className="kpi-sub">
            L: {data.mouse.left_mri ?? "--"} · R: {data.mouse.right_mri ?? "--"}
          </div>
        </div>

        <div className="card">
          <div className="kpi-label">Keyboard Rehabilitation</div>
          <div className="kpi-value">
            {data.combined.keyboard_overall_index ?? "--"}
          </div>
          <div className="kpi-sub">
            {Object.keys(data.keyboard.overall.latest).length} exercises scored
          </div>
        </div>

        <div className="card">
          <div className="kpi-label">Combined Progress Index</div>
          <div className="kpi-value" style={{ color: "var(--primary)" }}>
            {data.combined.combined_normalized_index ?? "--"}
          </div>
          <div className="kpi-sub">
            {data.combined.combined_normalized_index !== null
              ? "Normalized 0–100 unweighted mean"
              : "Requires both Mouse & Keyboard scores"}
          </div>
        </div>

        <div className="card">
          <div className="kpi-label">First vs. Latest Progress</div>
          <div className="kpi-sub" style={{ marginTop: "8px", color: "var(--text)" }}>
            Mouse:{" "}
            <strong>
              {data.combined.first_vs_latest.mouse_first ?? "--"} →{" "}
              {data.combined.first_vs_latest.mouse_latest ?? "--"}
            </strong>
          </div>
          <div className="kpi-sub" style={{ color: "var(--text)" }}>
            Keyboard:{" "}
            <strong>
              {data.combined.first_vs_latest.keyboard_first ?? "--"} →{" "}
              {data.combined.first_vs_latest.keyboard_latest ?? "--"}
            </strong>
          </div>
        </div>
      </section>

      <div className="alert alert-info">{data.combined.calculation_note}</div>

      <PredictiveAnalyticsPanel data={data} />

      {/* Combined Chart */}
      <div className="card">
        <h2>Combined Mouse &amp; Keyboard Progress Over Time</h2>
        <div className="chart-canvas-wrap" style={{ height: "250px" }}>
          <canvas ref={combinedChartRef} />
        </div>
      </div>

      {/* Side-by-Side Mouse & Keyboard Details */}
      <div className="grid-2">
        <div className="card stack">
          <div>
            <span className="pill pill-blue">NeuroRecover Output</span>
            <h2 style={{ marginTop: "6px" }}>Mouse Rehabilitation Results</h2>
          </div>
          <div className="chart-canvas-wrap">
            <canvas ref={mouseChartRef} />
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Hand</th>
                  <th>Latest MRI</th>
                  <th>Status</th>
                  <th>14-Day Slope</th>
                </tr>
              </thead>
              <tbody>
                {(["left", "right"] as const).map((h) => {
                  const rep = data.mouse.hands[h];
                  return (
                    <tr key={h}>
                      <td style={{ textTransform: "capitalize" }}>{h} Hand</td>
                      <td>
                        <strong>{rep?.mri ?? "--"}</strong>
                      </td>
                      <td>{rep?.day_status ?? "No data"}</td>
                      <td>
                        {rep
                          ? `${rep.slope_per_week > 0 ? "+" : ""}${
                              rep.slope_per_week
                            }/wk`
                          : "--"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {mouseFeats.length > 0 && (
            <div style={{ fontSize: "0.82rem", color: "var(--muted)" }}>
              <strong>Latest Measurements:</strong>{" "}
              {mouseFeats
                .map(([k, v]) => `${k}: ${Number(v).toFixed(2)}`)
                .join(" · ")}
            </div>
          )}
        </div>

        <div className="card stack">
          <div>
            <span className="pill pill-good">Motor Monitor Output</span>
            <h2 style={{ marginTop: "6px" }}>
              Keyboard Rehabilitation Results
            </h2>
          </div>
          <div className="chart-canvas-wrap">
            <canvas ref={kbdChartRef} />
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Exercise</th>
                  <th>Sessions</th>
                  <th>Latest Index</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(data.keyboard.byExercise).map(([exId, h]) => {
                  const latest = h.points[h.points.length - 1];
                  return (
                    <tr key={exId}>
                      <td style={{ textTransform: "capitalize" }}>{exId}</td>
                      <td>{h.count}</td>
                      <td>
                        <strong>{latest?.index ?? "--"}</strong>
                      </td>
                      <td>{latest?.status ?? "No data"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {kbdFeats.length > 0 && (
            <div style={{ fontSize: "0.82rem", color: "var(--muted)" }}>
              <strong>Latest Measurements:</strong>{" "}
              {kbdFeats
                .map(([k, v]) => `${k}: ${Number(v).toFixed(2)}`)
                .join(" · ")}
            </div>
          )}
        </div>
      </div>

      {/* Session History */}
      <div className="card">
        <h2>Rehabilitation Session History ({data.sessions.length})</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date &amp; Time</th>
                <th>Type</th>
                <th>Activity / Hand</th>
                <th>Score</th>
                <th>Status</th>
                <th>Completion</th>
                <th>Summary</th>
              </tr>
            </thead>
            <tbody>
              {[...data.sessions].reverse().map((s) => (
                <tr key={s.id}>
                  <td>{new Date(s.recorded_at).toLocaleString()}</td>
                  <td>
                    <span
                      className={`pill ${
                        s.rehab_type === "mouse" ? "pill-blue" : "pill-good"
                      }`}
                    >
                      {s.rehab_type}
                    </span>
                  </td>
                  <td>{s.sub_type}</td>
                  <td>
                    <strong>{s.score ?? "--"}</strong>
                  </td>
                  <td>{s.status}</td>
                  <td>{s.completion_status}</td>
                  <td>{s.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
