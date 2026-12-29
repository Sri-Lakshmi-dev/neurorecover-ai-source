"use client";

import Chart from "chart.js/auto";
import { useEffect, useRef } from "react";

interface ClinicActivityChartProps {
  items: {
    name: string;
    mouse: number | null;
    keyboard: number | null;
  }[];
}

export function ClinicActivityChart({ items }: ClinicActivityChartProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    chartRef.current?.destroy();

    chartRef.current = new Chart(canvasRef.current, {
      type: "bar",
      data: {
        labels: items.map((i) => i.name),
        datasets: [
          {
            label: "Mouse MRI",
            data: items.map((i) => i.mouse ?? 0),
            backgroundColor: "rgba(15, 118, 110, 0.85)",
            borderRadius: 4,
          },
          {
            label: "Keyboard Index",
            data: items.map((i) => i.keyboard ?? 0),
            backgroundColor: "rgba(15, 23, 42, 0.78)",
            borderRadius: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: { min: 0, max: 100 },
        },
      },
    });

    return () => {
      chartRef.current?.destroy();
    };
  }, [items]);

  return (
    <div className="chart-canvas-wrap" style={{ height: "240px" }}>
      <canvas ref={canvasRef} />
    </div>
  );
}
