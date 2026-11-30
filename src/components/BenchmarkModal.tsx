"use client";

import React, { useEffect } from "react";
import { BarChart3, Download, FileJson, Loader2, X } from "lucide-react";
import {
  BenchmarkReport,
  benchmarkReportToCsv,
} from "@/lib/benchmarkRunner";

interface BenchmarkModalProps {
  isOpen: boolean;
  onClose: () => void;
  isRunning: boolean;
  progress: number;
  report: BenchmarkReport | null;
  onRerun: () => void;
  theme: "dark" | "light";
}

function triggerFileDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const BenchmarkModal: React.FC<BenchmarkModalProps> = ({
  isOpen,
  onClose,
  isRunning,
  progress,
  report,
  onRerun,
  theme,
}) => {
  const isDark = theme === "dark";

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleExportCsv = () => {
    if (!report) return;
    triggerFileDownload(
      `kotodur-benchmark-${report.cycles}cycles.csv`,
      benchmarkReportToCsv(report),
      "text/csv;charset=utf-8;"
    );
  };

  const handleExportJson = () => {
    if (!report) return;
    triggerFileDownload(
      `kotodur-benchmark-${report.cycles}cycles.json`,
      JSON.stringify(report, null, 2),
      "application/json;charset=utf-8;"
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="benchmark-modal-title"
      onClick={onClose}
    >
      <div
        className={`relative max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border p-5 shadow-2xl sm:p-6 ${
          isDark
            ? "border-slate-800 bg-[#0F172A] text-slate-100"
            : "border-slate-200 bg-white text-slate-900"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-800/30 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#06B6D4]/15 text-[#06B6D4]">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <h2 id="benchmark-modal-title" className="text-base font-extrabold">
                1,000-Cycle Monte Carlo Benchmark
              </h2>
              <p
                className={`text-xs ${
                  isDark ? "text-slate-400" : "text-slate-500"
                }`}
              >
                Headless stochastic comparison: Uncontrolled vs. Heuristic vs.
                Tabular Q-Learning RL
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close benchmark modal"
            className={`rounded-lg p-1.5 transition ${
              isDark
                ? "text-slate-400 hover:bg-slate-800 hover:text-white"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Running Progress State */}
        {isRunning ? (
          <div className="py-12 text-center">
            <Loader2 className="mx-auto h-8 w-8 animate-spin text-[#06B6D4]" />
            <p className="mt-3 text-sm font-bold">
              Running 1,000 stochastic cycles across 3 controllers...
            </p>
            <div className="mx-auto mt-4 h-2.5 w-full max-w-sm overflow-hidden rounded-full bg-slate-800/60">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#06B6D4] to-violet-500 transition-all duration-150"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="mt-2 font-mono text-xs text-slate-400">
              {progress}% complete (non-blocking headless batch)
            </p>
          </div>
        ) : report ? (
          <div className="mt-5 space-y-4">
            {/* Summary Table */}
            <div className="overflow-x-auto rounded-xl border border-slate-800/30">
              <table className="w-full min-w-[560px] text-left text-xs">
                <thead
                  className={
                    isDark
                      ? "bg-[#0b1220] text-slate-400"
                      : "bg-slate-50 text-slate-600"
                  }
                >
                  <tr>
                    <th className="px-3.5 py-2.5 font-semibold">
                      Control Strategy
                    </th>
                    <th className="px-3 py-2.5 font-semibold">Mean Wait</th>
                    <th className="px-3 py-2.5 font-semibold">P95 Wait</th>
                    <th className="px-3 py-2.5 font-semibold">
                      Bunching Freq.
                    </th>
                    <th className="px-3 py-2.5 font-semibold">
                      Fleet Efficiency
                    </th>
                    <th className="px-3 py-2.5 font-semibold">Served</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/20 font-mono">
                  {report.results.map((r) => {
                    const accent =
                      r.mode === "rl"
                        ? "text-violet-500"
                        : r.mode === "heuristic"
                          ? "text-[#06B6D4]"
                          : "text-[#F59E0B]";
                    return (
                      <tr
                        key={r.mode}
                        className={
                          isDark
                            ? "hover:bg-slate-900/60"
                            : "hover:bg-slate-50"
                        }
                      >
                        <td className="px-3.5 py-3 font-sans font-bold">
                          <span className={accent}>{r.label}</span>
                        </td>
                        <td className="px-3 py-3 font-bold">
                          {r.meanWaitSeconds.toFixed(1)}s
                        </td>
                        <td className="px-3 py-3">
                          {r.p95WaitSeconds.toFixed(1)}s
                        </td>
                        <td className="px-3 py-3">
                          <span
                            className={
                              r.bunchingFrequencyPct > 60
                                ? "font-bold text-rose-500"
                                : "font-bold text-emerald-500"
                            }
                          >
                            {r.bunchingFrequencyPct.toFixed(1)}%
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <span className="font-extrabold text-[#06B6D4]">
                            {r.fleetEfficiencyPct}%
                          </span>
                        </td>
                        <td className="px-3 py-3">{r.totalServed}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Metadata & Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span
                className={`font-mono text-[11px] ${
                  isDark ? "text-slate-400" : "text-slate-500"
                }`}
              >
                Demand: {report.passengerDemand.toFixed(1)}x • Mid-run 8s jam at
                cycle 350 • {report.cycles} cycles
              </span>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onRerun}
                  className={`min-h-[40px] rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                    isDark
                      ? "border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
                      : "border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  Re-Run
                </button>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#06B6D4] px-3.5 py-2 text-xs font-extrabold text-slate-950 transition hover:bg-cyan-400"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-extrabold text-white transition hover:bg-violet-500"
                >
                  <FileJson className="h-3.5 w-3.5" />
                  Export JSON
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
