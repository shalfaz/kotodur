"use client";

import React, { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  History,
  Play,
  Terminal,
} from "lucide-react";
import {
  AuditEvent,
  AuditEventType,
  ReplayFrame,
} from "@/lib/simulationEngine";

interface ObservabilityDrawerProps {
  events: AuditEvent[];
  replayBuffer: ReplayFrame[];
  replayIndex: number | null; // null = LIVE mode
  onScrubReplay: (index: number | null) => void;
  theme: "dark" | "light";
}

function formatTs(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export const ObservabilityDrawer: React.FC<ObservabilityDrawerProps> = ({
  events,
  replayBuffer,
  replayIndex,
  onScrubReplay,
  theme,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [filter, setFilter] = useState<"ALL" | AuditEventType>("ALL");
  const isDark = theme === "dark";

  const isReplaying = replayIndex !== null && replayBuffer[replayIndex] !== undefined;
  const maxIdx = Math.max(0, replayBuffer.length - 1);
  const sliderVal = isReplaying ? replayIndex : maxIdx;
  const activeFrame = isReplaying
    ? replayBuffer[replayIndex]
    : replayBuffer[maxIdx] ?? null;

  const filteredEvents =
    filter === "ALL" ? events : events.filter((e) => e.type === filter);

  const severityColor = (sev: AuditEvent["severity"]) => {
    switch (sev) {
      case "critical":
        return "text-rose-500";
      case "warn":
        return "text-[#F59E0B]";
      case "success":
        return "text-emerald-500";
      default:
        return "text-[#06B6D4]";
    }
  };

  return (
    <section className="mx-auto max-w-[1680px] px-3 pb-6 sm:px-5">
      <div
        className={`overflow-hidden rounded-2xl border shadow-sm ${
          isDark
            ? "border-slate-800 bg-[#0b1220]"
            : "border-slate-200 bg-white"
        }`}
      >
        {/* Collapsible Header Bar */}
        <button
          type="button"
          onClick={() => setIsOpen((o) => !o)}
          className={`flex min-h-[46px] w-full flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-left transition ${
            isDark ? "hover:bg-slate-900/70" : "hover:bg-slate-50"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <Terminal className="h-4 w-4 text-[#06B6D4]" />
            <span className="text-xs font-extrabold uppercase tracking-wider">
              System Telemetry &amp; Event Stream
            </span>
            <span className="rounded-full bg-[#06B6D4]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#0891b2] dark:text-[#06B6D4]">
              {events.length} events
            </span>
            {isReplaying && (
              <span className="animate-pulse rounded-full bg-[#F59E0B]/20 px-2 py-0.5 font-mono text-[10px] font-bold text-[#F59E0B]">
                REPLAYING T={formatTs(activeFrame?.simTime ?? 0)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span className="hidden font-mono text-[11px] sm:inline">
              60s Time-Travel Buffer ({replayBuffer.length} frames)
            </span>
            {isOpen ? (
              <ChevronDown className="h-4 w-4" />
            ) : (
              <ChevronUp className="h-4 w-4" />
            )}
          </div>
        </button>

        {/* Expandable Body */}
        {isOpen && (
          <div
            className={`space-y-4 border-t p-4 ${
              isDark ? "border-slate-800" : "border-slate-200"
            }`}
          >
            {/* 60-Second Time-Travel Replay Scrubber */}
            <div
              className={`rounded-xl border p-3.5 ${
                isDark
                  ? "border-slate-800 bg-[#0F172A]"
                  : "border-slate-200 bg-slate-50"
              }`}
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 text-[#F59E0B]" />
                  <span className="text-xs font-bold">
                    Time-Travel Replay Scrubber (Last 60s Ring Buffer)
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-slate-400">
                    Frame:{" "}
                    <strong className={isReplaying ? "text-[#F59E0B]" : "text-emerald-500"}>
                      {isReplaying
                        ? `T=${formatTs(activeFrame?.simTime ?? 0)}`
                        : "LIVE"}
                    </strong>
                  </span>
                  {isReplaying && (
                    <button
                      type="button"
                      onClick={() => onScrubReplay(null)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-emerald-500"
                    >
                      <Play className="h-3 w-3" />
                      Resume Live
                    </button>
                  )}
                </div>
              </div>

              <input
                type="range"
                min={0}
                max={maxIdx}
                step={1}
                disabled={replayBuffer.length < 2}
                value={sliderVal}
                onChange={(e) => {
                  const idx = parseInt(e.target.value, 10);
                  onScrubReplay(idx >= maxIdx ? null : idx);
                }}
                className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-slate-700/50 accent-[#F59E0B] disabled:opacity-40"
                aria-label="Time-travel replay scrubber"
              />

              <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-500">
                <span>
                  {replayBuffer[0]
                    ? `T=${formatTs(replayBuffer[0].simTime)}`
                    : "T=00:00"}
                </span>
                <span>Scrub backward to inspect bunching &amp; bottleneck waves</span>
                <span>LIVE</span>
              </div>
            </div>

            {/* Structured Engineering Audit Event Stream */}
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Live Structured Audit Stream
                </span>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      { id: "ALL", label: "All" },
                      { id: "BUNCHING_DETECTED", label: "Bunching" },
                      { id: "LEAPFROG_INNER_LANE", label: "Leapfrog" },
                      { id: "AI_HOLD_TRIGGERED", label: "AI Hold" },
                      { id: "RL_ACTION_SELECTED", label: "RL Action" },
                      { id: "TRANSFER_SYNC_HOLD", label: "Hub Sync" },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFilter(f.id)}
                      className={`rounded-md px-2 py-1 font-mono text-[10px] font-bold transition ${
                        filter === f.id
                          ? "bg-[#06B6D4] text-slate-950"
                          : isDark
                            ? "bg-slate-900 text-slate-400 hover:text-slate-200"
                            : "bg-slate-100 text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div
                className={`max-h-[210px] overflow-y-auto rounded-xl border p-3 font-mono text-[11px] leading-relaxed ${
                  isDark
                    ? "border-slate-800 bg-[#070d18] text-slate-300"
                    : "border-slate-200 bg-slate-950 text-slate-200"
                }`}
              >
                {filteredEvents.length === 0 ? (
                  <div className="py-4 text-center text-slate-500">
                    No events logged for this filter yet. Toggle modes or inject
                    a traffic jam to observe live telemetry.
                  </div>
                ) : (
                  filteredEvents.slice(0, 45).map((ev) => (
                    <div
                      key={ev.id}
                      className="flex flex-wrap gap-x-2 border-b border-slate-800/60 py-1 last:border-0"
                    >
                      <span className="text-slate-500">
                        [{formatTs(ev.simTime)}]
                      </span>
                      <span className={`font-bold ${severityColor(ev.severity)}`}>
                        {ev.type}
                      </span>
                      <span className="text-slate-300">| {ev.message}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
