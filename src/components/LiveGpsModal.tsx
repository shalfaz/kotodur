"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Radio, Smartphone, X } from "lucide-react";
import type { LiveGpsUnit } from "@/app/api/telemetry/route";

interface LiveGpsModalProps {
  isOpen: boolean;
  onClose: () => void;
  liveUnits: LiveGpsUnit[];
  theme: "dark" | "light";
}

export const LiveGpsModal: React.FC<LiveGpsModalProps> = ({
  isOpen,
  onClose,
  liveUnits,
  theme,
}) => {
  const isDark = theme === "dark";
  const [driverUrl, setDriverUrl] = useState("/driver");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setDriverUrl(`${window.location.origin}/driver`);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(driverUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard blocked
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="live-gps-modal-title"
      onClick={onClose}
    >
      <div
        className={`relative w-full max-w-lg rounded-2xl border p-5 shadow-2xl sm:p-6 ${
          isDark
            ? "border-slate-800 bg-[#0F172A] text-slate-100"
            : "border-slate-200 bg-white text-slate-900"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-800/30 pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/15 text-violet-500">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h2 id="live-gps-modal-title" className="text-base font-extrabold">
                Live Mobile GPS Driver Link
              </h2>
              <p
                className={`text-xs ${
                  isDark ? "text-slate-400" : "text-slate-500"
                }`}
              >
                Turn any smartphone or browser tab into a live GPS bus on the
                map
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Live GPS modal"
            className={`rounded-lg p-1.5 transition ${
              isDark
                ? "text-slate-400 hover:bg-slate-800 hover:text-white"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {/* Copyable /driver URL */}
          <div>
            <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Driver Cab Endpoint
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={driverUrl}
                className={`min-h-[42px] flex-1 rounded-xl border px-3 font-mono text-xs ${
                  isDark
                    ? "border-slate-700 bg-[#0b1220] text-cyan-300"
                    : "border-slate-200 bg-slate-50 text-slate-800"
                }`}
              />
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#06B6D4] px-3.5 text-xs font-extrabold text-slate-950 transition hover:bg-cyan-400"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" /> Copy
                  </>
                )}
              </button>
            </div>
          </div>

          <a
            href="/driver"
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-extrabold text-white transition hover:bg-violet-500"
          >
            <ExternalLink className="h-4 w-4" />
            Launch Driver Cab App (/driver) in New Tab
          </a>

          <ol
            className={`list-decimal space-y-1.5 pl-4 text-xs leading-relaxed ${
              isDark ? "text-slate-300" : "text-slate-600"
            }`}
          >
            <li>
              Open <code className="font-mono font-bold">/driver</code> on your
              smartphone (same Wi-Fi) or in a second browser tab.
            </li>
            <li>
              Select <code className="font-mono font-bold">Live-GPS-01</code>{" "}
              and tap <strong>Start Live Smartphone GPS</strong> (or{" "}
              <strong>Simulate Walk / Drive GPS</strong> for indoor testing).
            </li>
            <li>
              Your unit immediately appears on the canvas with a pulsing purple{" "}
              <strong className="text-violet-500">LIVE GPS</strong> badge and
              receives live <strong>PROCEED / HOLD / LEAPFROG</strong> commands.
            </li>
          </ol>

          {/* Active Connected Units */}
          <div
            className={`rounded-xl border p-3 ${
              isDark
                ? "border-slate-800 bg-[#0b1220]"
                : "border-slate-200 bg-slate-50"
            }`}
          >
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
              <span className="flex items-center gap-1.5">
                <Radio className="h-3.5 w-3.5 text-violet-500" />
                Connected Live Units ({liveUnits.length})
              </span>
            </div>
            {liveUnits.length === 0 ? (
              <p className="text-xs text-slate-500">
                No active mobile units streaming yet.
              </p>
            ) : (
              <div className="space-y-1.5">
                {liveUnits.map((u) => (
                  <div
                    key={u.busId}
                    className="flex items-center justify-between font-mono text-xs"
                  >
                    <span className="font-bold text-violet-500">{u.busId}</span>
                    <span>
                      Pos {Math.round(u.trackPosition)} • {u.speedKmh.toFixed(0)}{" "}
                      km/h
                    </span>
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-500">
                      {u.command}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
