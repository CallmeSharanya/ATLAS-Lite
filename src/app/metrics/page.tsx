"use client";

import { useEffect, useState } from "react";
import { AtlasShell } from "@/components/AtlasShell";
import type { ViewerMetrics } from "@/components/SplatViewer";

const COLUMNS: (keyof ViewerMetrics)[] = [
  "at",
  "label",
  "mode",
  "budgetSec",
  "firstFrameMs",
  "fullQualityMs",
  "bandwidthMbps",
  "firstRung",
  "finalRung",
  "deviceGB",
];

/** The last 20 viewer runs saved on this device, with CSV export (for test T5). */
export default function MetricsPage() {
  const [rows, setRows] = useState<ViewerMetrics[]>([]);

  useEffect(() => {
    try {
      setRows(JSON.parse(localStorage.getItem("atlasMetrics") || "[]"));
    } catch {
      setRows([]);
    }
  }, []);

  function downloadCsv() {
    const escape = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const csv = [COLUMNS.join(","), ...rows.map((row) => COLUMNS.map((column) => escape(row[column])).join(","))].join("\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    link.download = `atlas-metrics-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  function clear() {
    if (!window.confirm("Clear the saved metrics on this device?")) return;
    localStorage.removeItem("atlasMetrics");
    setRows([]);
  }

  return (
    <AtlasShell eyebrow="Metrics">
      <main className="mx-auto max-w-5xl px-5 py-10 sm:px-8">
        <h1 className="text-4xl font-bold tracking-tight text-[#18382d]">Viewer metrics</h1>
        <p className="mt-3 text-[#5f7167]">
          The last 20 loads on this device. Compare <code>?mode=adaptive</code> with{" "}
          <code>?mode=r3only</code> on a throttled network.
        </p>
        <div className="mt-6 flex gap-3">
          <button
            onClick={downloadCsv}
            disabled={!rows.length}
            className="min-h-11 rounded-xl bg-[#1f5c4d] px-5 text-sm font-bold text-white disabled:opacity-50"
          >
            Download CSV
          </button>
          <button onClick={clear} disabled={!rows.length} className="min-h-11 rounded-xl border border-[#cbd8ce] px-5 text-sm font-bold disabled:opacity-50">
            Clear
          </button>
        </div>
        <div className="mt-6 overflow-x-auto rounded-3xl border border-[#dce4dc] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#f2f7f3] text-xs uppercase tracking-wider text-[#6d7f73]">
              <tr>{COLUMNS.map((column) => <th key={column} className="px-3 py-3">{column}</th>)}</tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr><td colSpan={COLUMNS.length} className="px-3 py-6 text-[#6d7f73]">No metrics yet. Open a place first.</td></tr>
              )}
              {[...rows].reverse().map((row, index) => (
                <tr key={index} className="border-t border-[#edf1ed]">
                  {COLUMNS.map((column) => (
                    <td key={column} className="whitespace-nowrap px-3 py-2">
                      {column === "at" ? new Date(row.at).toLocaleString() : String(row[column] ?? "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </main>
    </AtlasShell>
  );
}
