"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Compass,
  Navigation,
  Radio,
  Satellite,
  Square,
  Zap,
} from "lucide-react";
import type { DriverCommand } from "@/app/api/telemetry/route";

const DRIVER_BUS_IDS = ["Live-GPS-01", "Live-GPS-02", "Live-GPS-03"] as const;

// Maps Mirpur-10 (23.8069 N) -> Motijheel (23.7330 N) onto [0..1000]
function mapDhakaCoordsToTrack(lat: number, lng: number, fallbackPos: number): number {
  const inDhakaBounds = lat >= 23.68 && lat <= 23.88 && lng >= 90.32 && lng <= 90.46;
  if (inDhakaBounds) {
    const norm = Math.min(1, Math.max(0, (23.8069 - lat) / (23.8069 - 23.733)));
    return Math.round(norm * 500);
  }
  // Outside Dhaka: smoothly advance based on live movement delta
  return (fallbackPos + 6) % 1000;
}

export default function DriverMobilePage() {
  const [busId, setBusId] = useState<string>("Live-GPS-01");
  const [streamMode, setStreamMode] = useState<"idle" | "real_gps" | "simulated_gps">("idle");
  const [lat, setLat] = useState<number>(23.7784);
  const [lng, setLng] = useState<number>(90.3765);
  const [speedKmh, setSpeedKmh] = useState<number>(0);
  const [trackPos, setTrackPos] = useState<number>(165);
  const [command, setCommand] = useState<DriverCommand>("PROCEED");
  const [holdSeconds, setHoldSeconds] = useState<number>(0);
  const [reason, setReason] = useState<string>("Ready to connect to KotoDur HQ");
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [pingCount, setPingCount] = useState<number>(0);

  const watchIdRef = useRef<number | null>(null);
  const simTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const trackPosRef = useRef<number>(trackPos);
  trackPosRef.current = trackPos;

  const sendPing = useCallback(
    async (
      id: string,
      nextLat: number,
      nextLng: number,
      nextSpeed: number,
      nextTrackPos: number,
      source: "real_gps" | "simulated_gps"
    ) => {
      try {
        const res = await fetch("/api/telemetry", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "gps_ping",
            busId: id,
            lat: nextLat,
            lng: nextLng,
            speedKmh: nextSpeed,
            trackPosition: nextTrackPos,
            source,
          }),
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.unit) {
          setCommand(data.unit.command);
          setHoldSeconds(data.unit.holdSeconds ?? 0);
          setReason(data.unit.reason ?? "Connected to KotoDur Control Server");
          setPingCount((c) => c + 1);
        }
      } catch {
        setReason("Reconnecting to control server...");
      }
    },
    []
  );

  const stopStreaming = useCallback(async () => {
    if (watchIdRef.current !== null && typeof navigator !== "undefined") {
      navigator.geolocation?.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (simTimerRef.current) {
      clearInterval(simTimerRef.current);
      simTimerRef.current = null;
    }
    setStreamMode("idle");
    setSpeedKmh(0);
    setReason("Disconnected from corridor");
    try {
      await fetch("/api/telemetry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "disconnect", busId }),
      });
    } catch {
      // ignore disconnect network errors
    }
  }, [busId]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && typeof navigator !== "undefined") {
        navigator.geolocation?.clearWatch(watchIdRef.current);
      }
      if (simTimerRef.current) clearInterval(simTimerRef.current);
    };
  }, []);

  const startRealGps = () => {
    setGpsError(null);
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsError(
        "Geolocation unavailable in this browser. Use 'Simulate Walk/Drive GPS' for indoor testing."
      );
      return;
    }

    if (simTimerRef.current) {
      clearInterval(simTimerRef.current);
      simTimerRef.current = null;
    }

    setStreamMode("real_gps");
    setReason("Acquiring live GPS fix...");

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const nextLat = pos.coords.latitude;
        const nextLng = pos.coords.longitude;
        const nextSpeed = Math.max(0, (pos.coords.speed ?? 0) * 3.6);
        const nextTrack = mapDhakaCoordsToTrack(
          nextLat,
          nextLng,
          trackPosRef.current
        );

        setLat(nextLat);
        setLng(nextLng);
        setSpeedKmh(Number(nextSpeed.toFixed(1)));
        setTrackPos(nextTrack);
        void sendPing(busId, nextLat, nextLng, nextSpeed, nextTrack, "real_gps");
      },
      (err) => {
        setGpsError(
          `GPS error (${err.message}). Tap 'Simulate Walk/Drive GPS' for indoor testing.`
        );
        setStreamMode("idle");
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 }
    );
  };

  const startSimulatedGps = () => {
    setGpsError(null);
    if (watchIdRef.current !== null && typeof navigator !== "undefined") {
      navigator.geolocation?.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (simTimerRef.current) clearInterval(simTimerRef.current);

    setStreamMode("simulated_gps");
    setReason("Streaming indoor simulated GPS telemetry...");

    const tick = () => {
      const nextPos = (trackPosRef.current + 14) % 1000;
      const frac = nextPos <= 500 ? nextPos / 500 : (1000 - nextPos) / 500;
      const nextLat = Number((23.8069 - frac * 0.0739).toFixed(5));
      const nextLng = Number((90.3687 + frac * 0.0485).toFixed(5));
      const nextSpeed = Number((18 + Math.sin(nextPos / 40) * 6).toFixed(1));

      setTrackPos(nextPos);
      setLat(nextLat);
      setLng(nextLng);
      setSpeedKmh(nextSpeed);
      void sendPing(
        busId,
        nextLat,
        nextLng,
        nextSpeed,
        nextPos,
        "simulated_gps"
      );
    };

    tick();
    simTimerRef.current = setInterval(tick, 900);
  };

  return (
    <div className="min-h-screen bg-[#0F172A] px-4 py-5 text-slate-100">
      <div className="mx-auto max-w-md space-y-4">
        {/* Top Mobile Cab Bar */}
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-800 bg-[#0b1220] px-3 text-xs font-semibold text-slate-300 transition hover:border-[#06B6D4] hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Control Room
          </Link>
          <span className="flex items-center gap-1.5 rounded-full border border-violet-500/40 bg-violet-500/15 px-3 py-1 font-mono text-[11px] font-bold text-violet-300">
            <Radio
              className={`h-3.5 w-3.5 ${
                streamMode !== "idle" ? "animate-pulse text-emerald-400" : ""
              }`}
            />
            {streamMode === "idle" ? "OFFLINE" : "LIVE STREAM"}
          </span>
        </div>

        {/* Title */}
        <div className="rounded-2xl border border-slate-800 bg-[#0b1220] p-4">
          <h1 className="text-lg font-extrabold tracking-tight text-white">
            KotoDur <span className="text-[#06B6D4]">Driver Cab</span>
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Distributed GPS Telemetry Unit • Mirpur-10 ⇄ Motijheel Corridor
          </p>

          {/* Bus ID Selector */}
          <div className="mt-4">
            <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Select Active Bus ID
            </label>
            <div className="grid grid-cols-3 gap-2">
              {DRIVER_BUS_IDS.map((id) => (
                <button
                  key={id}
                  type="button"
                  disabled={streamMode !== "idle"}
                  onClick={() => setBusId(id)}
                  className={`min-h-[42px] rounded-xl border font-mono text-xs font-bold transition ${
                    busId === id
                      ? "border-[#06B6D4] bg-[#06B6D4] text-slate-950"
                      : "border-slate-800 bg-[#0F172A] text-slate-300 hover:border-slate-700 disabled:opacity-50"
                  }`}
                >
                  {id}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Live Dispatch Directive Card (Received from Main Dashboard) */}
        <div
          className={`rounded-2xl border-2 p-5 text-center transition ${
            command === "HOLD"
              ? "border-[#F59E0B] bg-[#F59E0B]/15"
              : command === "LEAPFROG"
                ? "border-[#06B6D4] bg-[#06B6D4]/15"
                : "border-emerald-500/70 bg-emerald-500/12"
          }`}
        >
          <div className="text-[11px] font-bold uppercase tracking-widest text-slate-300">
            Live HQ Dispatch Command
          </div>
          <div
            className={`mt-1.5 font-mono text-3xl font-black tracking-tight ${
              command === "HOLD"
                ? "text-[#F59E0B]"
                : command === "LEAPFROG"
                  ? "text-[#06B6D4]"
                  : "text-emerald-400"
            }`}
          >
            {command === "HOLD"
              ? `HOLD ${Math.ceil(holdSeconds || 5)}s`
              : command === "LEAPFROG"
                ? "LEAPFROG"
                : "PROCEED"}
          </div>
          <p className="mt-1.5 text-xs text-slate-300">{reason}</p>
        </div>

        {/* Live Telemetry Readouts */}
        <div className="grid grid-cols-3 gap-2.5 font-mono">
          <div className="rounded-xl border border-slate-800 bg-[#0b1220] p-3">
            <div className="text-[10px] text-slate-400">SPEED</div>
            <div className="mt-1 text-base font-extrabold text-white">
              {speedKmh.toFixed(1)}{" "}
              <span className="text-[10px] font-normal text-slate-400">
                km/h
              </span>
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#0b1220] p-3">
            <div className="text-[10px] text-slate-400">LOOP POS</div>
            <div className="mt-1 text-base font-extrabold text-[#06B6D4]">
              {Math.round(trackPos)}
              <span className="text-[10px] font-normal text-slate-400">
                /1000
              </span>
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#0b1220] p-3">
            <div className="text-[10px] text-slate-400">PINGS</div>
            <div className="mt-1 text-base font-extrabold text-violet-400">
              {pingCount}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-[#0b1220] px-3.5 py-2.5 font-mono text-[11px] text-slate-400">
          <span className="flex items-center gap-1.5">
            <Compass className="h-3.5 w-3.5 text-[#06B6D4]" />
            GPS: {lat.toFixed(5)}, {lng.toFixed(5)}
          </span>
          <span className="text-slate-500">{busId}</span>
        </div>

        {gpsError && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
            {gpsError}
          </div>
        )}

        {/* Action Controls */}
        <div className="space-y-2.5">
          {streamMode === "idle" ? (
            <>
              <button
                type="button"
                onClick={startRealGps}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#06B6D4] px-4 py-3 text-sm font-extrabold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:bg-cyan-400"
              >
                <Satellite className="h-4 w-4" />
                Start Live Smartphone GPS
              </button>

              <button
                type="button"
                onClick={startSimulatedGps}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-violet-500/50 bg-violet-600/20 px-4 py-3 text-sm font-bold text-violet-200 transition hover:bg-violet-600/30"
              >
                <Zap className="h-4 w-4 text-violet-400" />
                Simulate Walk / Drive GPS (Indoor Test)
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={stopStreaming}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-sm font-extrabold text-white transition hover:bg-rose-500"
            >
              <Square className="h-4 w-4 fill-white" />
              Stop GPS Telemetry Stream
            </button>
          )}
        </div>

        <p className="flex items-center justify-center gap-1.5 pt-1 text-center text-[11px] text-slate-500">
          <Navigation className="h-3 w-3" />
          Open the main KotoDur dashboard to see {busId} pulsing live on the
          track.
        </p>
      </div>
    </div>
  );
}
