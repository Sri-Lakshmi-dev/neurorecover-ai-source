"use client";

import Chart from "chart.js/auto";
import { useEffect, useMemo, useRef, useState } from "react";
import { loadCalibration, type CalibrationResult } from "@/core/calibration";
import { analyzeModalitySeries, type ModalityAnalytics } from "@/core/predictiveAnalytics";
import type { ReportPayload } from "@/lib/reports/pdfReport";

interface PredictiveAnalyticsPanelProps {
  data: ReportPayload;
}

function statusPillClass(status: string): string {
  if (status === "recovering") return "pill-good";
  if (status === "declining" || status === "high_volatility") return "pill-bad";
  return "pill-warn";
}

function ModalityForecastCard({ report }: { report: ModalityAnalytics }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const hist = report.history;
    const lastPt = hist[hist.length - 1];
    if (!canvas || !lastPt) return;
    chartRef.current?.destroy();

    const fc = report.forecast.points;
    const labels = [...hist.map((h) => h.label), ...fc.map((p) => `+${p.horizonDays}d`)];
    const histData: (number | null)[] = [...hist.map((h) => h.score), ...fc.map(() => null)];
    const bridge = hist.slice(0, -1).map(() => null);
    const fcData: (number | null)[] = fc.length ? [...bridge, lastPt.score, ...fc.map((p) => p.predicted)] : [];
    const hiData: (number | null)[] = fc.length ? [...bridge, lastPt.score, ...fc.map((p) => p.ciHigh)] : [];
    const loData: (number | null)[] = fc.length ? [...bridge, lastPt.score, ...fc.map((p) => p.ciLow)] : [];

    chartRef.current = new Chart(canvas, {
      type: "line",
      data: {
        labels,
        datasets: [
          { label: `${report.modality} Actual`, data: histData, borderColor: report.modality === "Mouse" ? "#0f766e" : "#15803d", tension: 0.3, pointRadius: 3.5 },
          ...(fc.length
            ? [
                { label: "Forecast", data: fcData, borderColor: "#2563eb", borderDash: [6, 6], tension: 0.2, pointRadius: 4 },
                { label: "95% CI Upper", data: hiData, borderColor: "rgba(37, 99, 235, 0.25)", backgroundColor: "rgba(37, 99, 235, 0.10)", borderWidth: 1, pointRadius: 0, fill: "+1" },
                { label: "95% CI Lower", data: loData, borderColor: "rgba(37, 99, 235, 0.25)", borderWidth: 1, pointRadius: 0 },
              ]
            : []),
        ],
      },
      options: { responsive: true, maintainAspectRatio: false, scales: { y: { min: 0, max: 100 } } },
    });

    return () => {
      chartRef.current?.destroy();
    };
  }, [report]);

  return (
    <div className="card stack">
      <div className="toolbar" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
        <div>
          <span className={`pill ${statusPillClass(report.forecast.status)}`}>
            {report.forecast.status.replace("_", " ")}
          </span>
          <h3 style={{ marginTop: "6px", marginBottom: 0 }}>
            {report.modality} Forecast &amp; Anomaly Detection
          </h3>
        </div>
        <div className="kpi-sub" style={{ margin: 0 }}>
          {report.nSessions} sessions | {report.forecast.confidence} confidence
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
        {report.alerts.map((a, i) => (
          <div
            key={i}
            style={{
              fontSize: "0.84rem",
              padding: "6px 10px",
              borderRadius: "8px",
              background: a.severity === "high" ? "rgba(220, 38, 38, 0.10)" : "rgba(245, 158, 11, 0.12)",
            }}
          >
            <strong>{a.label}</strong> (z = {a.zScore}, current {a.current} vs prior median {a.priorMedian})
          </div>
        ))}
        <div className="kpi-sub" style={{ margin: 0 }}>
          <strong>Isolation Forest:</strong>{" "}
          {report.isolationForest.enabled
            ? report.isolationForest.isAnomaly
              ? `Flagged anomalous (score ${report.isolationForest.anomalyScore} >= 0.60)`
              : `Normal pattern (score ${report.isolationForest.anomalyScore} < 0.60)`
            : report.isolationForest.reason}
        </div>
      </div>

      {report.forecast.message ? (
        <div className="kpi-sub" style={{ margin: 0 }}>{report.forecast.message}</div>
      ) : (
        <>
          <div className="chart-canvas-wrap" style={{ height: "200px" }}>
            <canvas ref={canvasRef} />
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Horizon</th>
                  <th>Date</th>
                  <th>Predicted</th>
                  <th>95% Range</th>
                </tr>
              </thead>
              <tbody>
                {report.forecast.points.map((p) => (
                  <tr key={p.horizonDays}>
                    <td>+{p.horizonDays} days</td>
                    <td>{p.date}</td>
                    <td><strong>{p.predicted}</strong></td>
                    <td>{p.ciLow} - {p.ciHigh}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="kpi-sub" style={{ margin: 0 }}>
            Trend slope:{" "}
            <strong>{report.forecast.slopePerWeek > 0 ? "+" : ""}{report.forecast.slopePerWeek} pts/week</strong>
            {report.forecast.slopeCi95Wk ? ` (95% CI: ${report.forecast.slopeCi95Wk[0]} to ${report.forecast.slopeCi95Wk[1]})` : ""}
          </div>
        </>
      )}
    </div>
  );
}

export function PredictiveAnalyticsPanel({ data }: PredictiveAnalyticsPanelProps) {
  const [calib, setCalib] = useState<CalibrationResult | null>(null);

  useEffect(() => {
    if (data.patient?.id) setCalib(loadCalibration(data.patient.id));
  }, [data.patient?.id]);

  const mouseReport = useMemo(
    () =>
      analyzeModalitySeries(
        "Mouse",
        data.sessions
          .filter((s) => s.rehab_type === "mouse" && s.score !== null)
          .map((s) => ({ recordedAt: s.recorded_at, score: Number(s.score) }))
      ),
    [data.sessions]
  );

  const kbdReport = useMemo(
    () =>
      analyzeModalitySeries(
        "Keyboard",
        data.sessions
          .filter((s) => s.rehab_type === "keyboard" && s.score !== null)
          .map((s) => ({ recordedAt: s.recorded_at, score: Number(s.score) }))
      ),
    [data.sessions]
  );

  return (
    <section className="stack">
      <div className="toolbar" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
        <h2 style={{ margin: 0 }}>Predictive Analytics &amp; Anomaly Detection</h2>
        {calib?.completed && (
          <span className="pill pill-blue">
            Calibrated: {calib.deviceType} | {calib.screenW}x{calib.screenH} | {calib.pollHzEst} Hz
          </span>
        )}
      </div>
      <div className="grid-2">
        <ModalityForecastCard report={mouseReport} />
        <ModalityForecastCard report={kbdReport} />
      </div>
    </section>
  );
}