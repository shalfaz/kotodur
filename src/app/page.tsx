"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertOctagon,
  BarChart3,
  BookOpen,
  Brain,
  Clock,
  CloudRain,
  Cpu,
  Gauge,
  GitMerge,
  Maximize2,
  Minus,
  Moon,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sliders,
  Smartphone,
  Sparkles,
  Sun,
  Sunrise,
  TrendingDown,
  Zap,
} from "lucide-react";
import type { LiveGpsUnit } from "@/app/api/telemetry/route";
import {
  DEFAULT_ZOOM,
  MAX_ZOOM,
  MIN_ZOOM,
  SimulationCanvas,
  ZOOM_STEP,
} from "@/components/SimulationCanvas";
import { HeadwayVarianceChart } from "@/components/HeadwayVarianceChart";
import { TimeSpaceDiagram } from "@/components/TimeSpaceDiagram";
import { DriverHudWidget } from "@/components/DriverHudWidget";
import { AlgorithmModal } from "@/components/AlgorithmModal";
import { BenchmarkModal } from "@/components/BenchmarkModal";
import { LiveGpsModal } from "@/components/LiveGpsModal";
import { ObservabilityDrawer } from "@/components/ObservabilityDrawer";
import {
  BenchmarkReport,
  runMonteCarloBenchmark,
} from "@/lib/benchmarkRunner";
import {
  BusSimulationEngine,
  ControlMode,
  DEFAULT_CONFIG,
  ReplayFrame,
  SCENARIO_PRESETS,
  ScenarioPresetId,
  SimulationConfig,
  SimulationSnapshot,
  forwardDistance,
} from "@/lib/simulationEngine";

function formatSimClock(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function getDemandLabel(demand: number): string {
  if (demand <= 0.7) return "Off-Peak";
  if (demand <= 1.35) return "Normal";
  if (demand <= 2.0) return "Peak";
  return "Rush Hour";
}

export default function KotoDurDashboard() {
  const engineRef = useRef<BusSimulationEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new BusSimulationEngine(DEFAULT_CONFIG);
  }

  const [config, setConfig] = useState<SimulationConfig>(DEFAULT_CONFIG);
  const [isPaused, setIsPaused] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">("light");
  const [selectedBusId, setSelectedBusId] = useState<string>("Shikhor-02");
  const [showHeadwayLinks, setShowHeadwayLinks] = useState<boolean>(true);
  const [chartTab, setChartTab] = useState<"variance" | "timespace">(
    "variance"
  );
  const [activePreset, setActivePreset] = useState<ScenarioPresetId | null>(
    null
  );
  const [isAlgoModalOpen, setIsAlgoModalOpen] = useState(false);
  const [isLiveGpsModalOpen, setIsLiveGpsModalOpen] = useState(false);
  const [liveGpsUnits, setLiveGpsUnits] = useState<LiveGpsUnit[]>([]);
  const [replayBuffer, setReplayBuffer] = useState<ReplayFrame[]>([]);
  const [replayIndex, setReplayIndex] = useState<number | null>(null);
  const lastReplayCaptureRef = useRef<number>(-1);
  const [canvasZoom, setCanvasZoom] = useState<number>(DEFAULT_ZOOM);
  const [canvasPan, setCanvasPan] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const [isBenchmarkOpen, setIsBenchmarkOpen] = useState(false);
  const [isBenchmarkRunning, setIsBenchmarkRunning] = useState(false);
  const [benchmarkProgress, setBenchmarkProgress] = useState(0);
  const [benchmarkReport, setBenchmarkReport] =
    useState<BenchmarkReport | null>(null);
  const [lastJamNotice, setLastJamNotice] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<SimulationSnapshot>(() =>
    engineRef.current!.getSnapshot()
  );

  const updateEngineConfig = useCallback(
    (partial: Partial<SimulationConfig>, clearPreset = false) => {
      if (clearPreset) setActivePreset(null);
      setConfig((prev) => {
        const next = { ...prev, ...partial };
        engineRef.current?.updateConfig(next);
        return next;
      });
    },
    []
  );

  const handleApplyPreset = useCallback((presetId: ScenarioPresetId) => {
    const preset = SCENARIO_PRESETS[presetId];
    setActivePreset(presetId);
    setConfig((prev) => {
      const next = { ...prev, ...preset.patch };
      engineRef.current?.updateConfig(next);
      return next;
    });
  }, []);

  // Subscribe to distributed /api/telemetry SSE stream for live mobile GPS buses
  useEffect(() => {
    if (typeof window === "undefined") return;
    const es = new EventSource("/api/telemetry?stream=1");
    es.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(ev.data);
        if (Array.isArray(parsed?.units)) {
          setLiveGpsUnits(parsed.units);
        }
      } catch {
        // ignore malformed frame
      }
    };
    return () => {
      es.close();
    };
  }, []);

  // Push live PROCEED / HOLD / LEAPFROG dispatch commands back to connected /driver smartphones
  useEffect(() => {
    if (liveGpsUnits.length === 0) return;
    const timer = setInterval(() => {
      const engine = engineRef.current;
      if (!engine) return;
      const mode = engine.config.controlMode;

      for (const unit of liveGpsUnits) {
        let nearestAhead = Infinity;
        let leadBusStopped = false;
        for (const b of engine.buses) {
          const d = forwardDistance(unit.trackPosition, b.position);
          if (d < nearestAhead) {
            nearestAhead = d;
            leadBusStopped = b.state === "BOARDING" || b.state === "HOLDING";
          }
        }

        let command: "PROCEED" | "HOLD" | "LEAPFROG" = "PROCEED";
        let holdSeconds = 0;
        let reason = "Corridor headway balanced";

        if (mode !== "uncontrolled" && nearestAhead < 70 && leadBusStopped) {
          command = "LEAPFROG";
          reason = "Lead bus stopped ahead — shift to Inner Express Lane";
        } else if (mode !== "uncontrolled" && nearestAhead < 95) {
          command = "HOLD";
          holdSeconds = 6;
          reason = "Closing gap to lead bus — hold briefly at next stop";
        }

        if (command !== unit.command) {
          void fetch("/api/telemetry", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              type: "command",
              busId: unit.busId,
              command,
              holdSeconds,
              reason,
            }),
          }).catch(() => {});
        }
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [liveGpsUnits]);

  const handleSnapshot = useCallback((nextSnap: SimulationSnapshot) => {
    setSnapshot(nextSnap);
    // Capture 1 frame per simulated second into 60-second Time-Travel Replay ring buffer
    if (nextSnap.metrics.simTime - lastReplayCaptureRef.current >= 1.0) {
      lastReplayCaptureRef.current = nextSnap.metrics.simTime;
      const frame: ReplayFrame = {
        simTime: nextSnap.metrics.simTime,
        stops: nextSnap.stops,
        buses: nextSnap.buses,
        crossBuses: nextSnap.crossBuses,
        metrics: nextSnap.metrics,
      };
      setReplayBuffer((prev) => {
        const next = [...prev, frame];
        return next.length > 60 ? next.slice(next.length - 60) : next;
      });
    }
  }, []);

  const handleReset = useCallback(() => {
    engineRef.current?.reset();
    setLastJamNotice(null);
    setReplayIndex(null);
    setReplayBuffer([]);
    lastReplayCaptureRef.current = -1;
    if (engineRef.current) {
      setSnapshot(engineRef.current.getSnapshot());
    }
  }, []);

  const handleInjectTrafficJam = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const busId = engine.injectTrafficJam(8);
    if (busId) {
      setSelectedBusId(busId);
      setLastJamNotice(`${busId} stalled for 8s`);
      setSnapshot(engine.getSnapshot());
    }
  }, []);

  const handleCanvasSelectBus = useCallback((busId: string | null) => {
    if (busId) setSelectedBusId(busId);
  }, []);

  const handleSetControlMode = useCallback(
    (mode: ControlMode) => {
      updateEngineConfig({
        controlMode: mode,
        isAiControlEnabled: mode !== "uncontrolled",
      });
    },
    [updateEngineConfig]
  );

  const handleRunBenchmark = useCallback(async () => {
    setIsBenchmarkOpen(true);
    setIsBenchmarkRunning(true);
    setBenchmarkProgress(0);
    const report = await runMonteCarloBenchmark(
      {
        passengerDemand: config.passengerDemand,
        alpha: config.alpha,
        multiCorridorEnabled: config.multiCorridorEnabled,
        bottleneckEnabled: config.bottleneckEnabled,
        bottleneckSpeedFactor: config.bottleneckSpeedFactor,
        baseSpeedMultiplier: config.baseSpeedMultiplier,
      },
      1000,
      setBenchmarkProgress
    );
    setBenchmarkReport(report);
    setIsBenchmarkRunning(false);
  }, [config]);

  const clampCanvasZoom = (z: number) =>
    Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(z.toFixed(2))));

  const handleZoomOut = () => setCanvasZoom((z) => clampCanvasZoom(z - ZOOM_STEP));
  const handleZoomIn = () => setCanvasZoom((z) => clampCanvasZoom(z + ZOOM_STEP));
  const handleResetZoom = () => {
    setCanvasZoom(DEFAULT_ZOOM);
    setCanvasPan({ x: 0, y: 0 });
  };

  const isDark = theme === "dark";
  const {
    metrics,
    buses,
    stops,
    history,
    trajectories,
    aiImpact,
    rlTelemetry,
    hubTelemetry,
  } = snapshot;
  const avgWaitMins = metrics.avgWaitTime / 60;
  const controlMode = config.controlMode;
  const isAi = controlMode !== "uncontrolled";

  const cardSurface = isDark
    ? "border-slate-800 bg-[#0b1220]"
    : "border-slate-200 bg-white shadow-sm";

  return (
    <div
      className={`min-h-screen overflow-x-clip transition-colors duration-200 ${
        isDark
          ? "bg-[#0F172A] text-slate-100 selection:bg-[#06B6D4]/30 selection:text-cyan-100"
          : "bg-[#F8FAFC] text-[#0F172A] selection:bg-cyan-500/20"
      }`}
    >
      {/* Responsive Engineering Header */}
      <header
        className={`sticky top-0 z-30 border-b backdrop-blur-md ${
          isDark
            ? "border-slate-800/90 bg-[#0F172A]/95"
            : "border-slate-200 bg-white/95"
        }`}
      >
        <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-6 md:flex-nowrap">
          {/* Minimal Top-Left Brand Logo Only */}
          <div className="order-1 flex shrink-0 items-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo/kotodur_logo.png"
              alt="KotoDur"
              className="h-9 w-auto object-contain"
            />
          </div>

          {/* Utility Buttons: Top-Right on Mobile, Right on Desktop */}
          <div className="order-2 flex shrink-0 items-center gap-1.5 sm:gap-2 md:order-3">
            <button
              type="button"
              onClick={() => setIsLiveGpsModalOpen(true)}
              aria-label="Open Live GPS Driver Link"
              className={`inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition sm:px-3 ${
                liveGpsUnits.length > 0
                  ? "border-violet-500/60 bg-violet-600/15 text-violet-600 dark:text-violet-300"
                  : isDark
                    ? "border-slate-700 bg-slate-900 text-slate-200 hover:border-violet-500/60 hover:text-violet-300"
                    : "border-slate-200 bg-white text-slate-700 hover:border-violet-400 hover:text-violet-700"
              }`}
            >
              <Smartphone className="h-4 w-4 shrink-0 text-violet-500" />
              <span className="hidden lg:inline">Live GPS Link</span>
              {liveGpsUnits.length > 0 && (
                <span className="rounded-full bg-violet-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                  {liveGpsUnits.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setIsAlgoModalOpen(true)}
              aria-label="Open Algorithm and Math guide"
              className={`inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition sm:px-3 ${
                isDark
                  ? "border-slate-700 bg-slate-900 text-slate-200 hover:border-[#06B6D4]/60 hover:text-[#06B6D4]"
                  : "border-slate-200 bg-white text-slate-700 hover:border-cyan-400 hover:text-cyan-700"
              }`}
            >
              <BookOpen className="h-4 w-4 shrink-0 text-[#06B6D4]" />
              <span className="hidden sm:inline">Algorithm &amp; Math</span>
            </button>

            <button
              type="button"
              onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
              aria-label="Toggle Light or Dark mode"
              title="Toggle Light / Dark theme"
              className={`inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border transition ${
                isDark
                  ? "border-slate-700 bg-slate-900 text-[#F59E0B] hover:bg-slate-800"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
              }`}
            >
              {isDark ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
          </div>

          {/* 3-Way Segmented Control: Uncontrolled vs Heuristic Control vs Q-Learning RL */}
          <div
            className={`order-3 grid w-full grid-cols-3 gap-1 rounded-xl border p-1 shadow-sm md:order-2 md:flex md:w-auto md:shrink-0 md:items-center ${
              isDark
                ? "border-slate-800 bg-[#0b1220]"
                : "border-slate-200 bg-slate-100"
            }`}
            role="radiogroup"
            aria-label="Bus Headway Control Mode"
          >
            <button
              type="button"
              role="radio"
              aria-checked={controlMode === "uncontrolled"}
              onClick={() => handleSetControlMode("uncontrolled")}
              className={`flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-[10.5px] font-bold transition md:min-h-[32px] md:px-3 md:text-xs ${
                controlMode === "uncontrolled"
                  ? "bg-[#F59E0B] text-slate-950 shadow-sm shadow-amber-500/20"
                  : isDark
                    ? "text-slate-400 hover:text-slate-200"
                    : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <AlertOctagon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                <span className="sm:hidden">Chaos</span>
                <span className="hidden sm:inline">Uncontrolled</span>
              </span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={controlMode === "heuristic"}
              onClick={() => handleSetControlMode("heuristic")}
              className={`flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-[10.5px] font-bold transition md:min-h-[32px] md:px-3 md:text-xs ${
                controlMode === "heuristic"
                  ? "bg-[#06B6D4] text-slate-950 shadow-sm shadow-cyan-500/25"
                  : isDark
                    ? "text-slate-400 hover:text-slate-200"
                    : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Cpu className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                <span className="sm:hidden">Heuristic</span>
                <span className="hidden sm:inline">Heuristic Control</span>
              </span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={controlMode === "rl"}
              onClick={() => handleSetControlMode("rl")}
              className={`flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-[10.5px] font-bold transition md:min-h-[32px] md:px-3 md:text-xs ${
                controlMode === "rl"
                  ? "bg-violet-600 text-white shadow-sm shadow-violet-500/30"
                  : isDark
                    ? "text-slate-400 hover:text-slate-200"
                    : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Brain className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                <span className="sm:hidden">Q-RL</span>
                <span className="hidden sm:inline">Q-Learning RL</span>
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Responsive Grid: Mobile 1-col (Canvas -> Controls -> Telemetry) | Tablet 2-col (Canvas top, Controls+Telemetry below) | Desktop 3-col (3-6-3) */}
      <main className="mx-auto grid max-w-[1680px] grid-cols-1 gap-4 p-3 sm:p-5 md:grid-cols-2 lg:grid-cols-12">
        {/* LEFT CONTROL PANEL (Mobile: 2nd | Tablet: Bottom-Left | Desktop: Left 3 cols) */}
        <aside className="order-2 flex flex-col gap-4 md:col-span-1 lg:order-1 lg:col-span-3">
          {/* Playback & Speed Controls */}
          <div className={`rounded-2xl border p-4 ${cardSurface}`}>
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-[#06B6D4]" />
                <h2
                  className={`text-xs font-bold uppercase tracking-wider ${
                    isDark ? "text-slate-300" : "text-slate-700"
                  }`}
                >
                  Simulation Controls
                </h2>
              </div>
              <span className="flex items-center gap-1 font-mono text-xs text-slate-400">
                <Clock className="h-3 w-3 text-[#06B6D4]" />
                {formatSimClock(metrics.simTime)}
              </span>
            </div>

            <div className="mb-3">
              <label
                className={`mb-1.5 block text-[11px] font-medium ${
                  isDark ? "text-slate-400" : "text-slate-500"
                }`}
              >
                Simulation Speed
              </label>
              <div
                className={`grid grid-cols-3 gap-1.5 rounded-xl border p-1 ${
                  isDark
                    ? "border-slate-800 bg-[#0F172A]"
                    : "border-slate-200 bg-slate-100"
                }`}
                role="group"
                aria-label="Simulation speed multiplier"
              >
                {([1, 2, 5] as const).map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => updateEngineConfig({ speedMultiplier: spd })}
                    className={`min-h-[40px] rounded-lg py-1.5 font-mono text-xs font-bold transition md:min-h-[34px] ${
                      config.speedMultiplier === spd
                        ? "bg-[#06B6D4] text-slate-950 shadow-sm shadow-cyan-500/20"
                        : isDark
                          ? "text-slate-400 hover:bg-slate-800/70 hover:text-slate-200"
                          : "text-slate-600 hover:bg-white hover:text-slate-900"
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIsPaused((p) => !p)}
                className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-bold transition ${
                  isPaused
                    ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-500 hover:bg-emerald-500/25"
                    : isDark
                      ? "border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-600 hover:bg-slate-800"
                      : "border-slate-200 bg-slate-900 text-white hover:bg-slate-800"
                }`}
              >
                {isPaused ? (
                  <>
                    <Play className="h-3.5 w-3.5" /> Resume
                  </>
                ) : (
                  <>
                    <Pause className="h-3.5 w-3.5" /> Pause
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleReset}
                className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-bold transition ${
                  isDark
                    ? "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600 hover:bg-slate-800 hover:text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                }`}
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset
              </button>
            </div>
          </div>

          {/* Dhaka Scenario Presets + Corridor Sliders */}
          <div className={`rounded-2xl border p-4 ${cardSurface}`}>
            <h2
              className={`mb-2.5 text-xs font-bold uppercase tracking-wider ${
                isDark ? "text-slate-300" : "text-slate-700"
              }`}
            >
              Dhaka Scenario Presets
            </h2>

            {/* 1-Click Scenario Preset Buttons */}
            <div className="mb-4 grid grid-cols-1 gap-1.5">
              {(
                [
                  {
                    id: "office_rush" as ScenarioPresetId,
                    icon: Sunrise,
                    accent: "text-[#F59E0B]",
                  },
                  {
                    id: "rainy_dhaka" as ScenarioPresetId,
                    icon: CloudRain,
                    accent: "text-[#06B6D4]",
                  },
                  {
                    id: "midnight_free" as ScenarioPresetId,
                    icon: Moon,
                    accent: "text-emerald-400",
                  },
                ] as const
              ).map(({ id, icon: Icon, accent }) => {
                const preset = SCENARIO_PRESETS[id];
                const isSelected = activePreset === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleApplyPreset(id)}
                    className={`flex min-h-[44px] items-center justify-between rounded-xl border px-3 py-2 text-left transition ${
                      isSelected
                        ? "border-[#06B6D4] bg-[#06B6D4]/12"
                        : isDark
                          ? "border-slate-800 bg-[#0F172A]/80 hover:border-slate-700"
                          : "border-slate-200 bg-slate-50 hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Icon className={`h-3.5 w-3.5 shrink-0 ${accent}`} />
                      <div>
                        <div className="text-xs font-bold">{preset.label}</div>
                        <div
                          className={`text-[10px] ${
                            isDark ? "text-slate-400" : "text-slate-500"
                          }`}
                        >
                          {preset.shortDesc}
                        </div>
                      </div>
                    </div>
                    {isSelected && (
                      <span className="rounded bg-[#06B6D4]/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#06B6D4]">
                        ACTIVE
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Sliders */}
            <div
              className={`space-y-4 border-t pt-3.5 ${
                isDark ? "border-slate-800/80" : "border-slate-200"
              }`}
            >
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span
                    className={`font-medium ${
                      isDark ? "text-slate-300" : "text-slate-700"
                    }`}
                  >
                    Passenger Demand
                  </span>
                  <span className="font-mono text-xs font-bold text-[#06B6D4]">
                    {config.passengerDemand.toFixed(1)}x{" "}
                    <span className="text-[10px] font-normal text-slate-400">
                      ({getDemandLabel(config.passengerDemand)})
                    </span>
                  </span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={3.0}
                  step={0.1}
                  value={config.passengerDemand}
                  onChange={(e) =>
                    updateEngineConfig(
                      { passengerDemand: parseFloat(e.target.value) },
                      true
                    )
                  }
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-700/60 accent-[#06B6D4]"
                />
                <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-500">
                  <span>Off-Peak</span>
                  <span>Normal</span>
                  <span>Rush Hour</span>
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span
                    className={`font-medium ${
                      isDark ? "text-slate-300" : "text-slate-700"
                    }`}
                  >
                    Control Aggressiveness (α)
                  </span>
                  <span className="font-mono text-xs font-bold text-[#F59E0B]">
                    {config.alpha.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0.3}
                  max={1.0}
                  step={0.05}
                  value={config.alpha}
                  onChange={(e) =>
                    updateEngineConfig(
                      { alpha: parseFloat(e.target.value) },
                      true
                    )
                  }
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-700/60 accent-[#F59E0B]"
                />
                <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-500">
                  <span>Gentle (0.30)</span>
                  <span>Balanced</span>
                  <span>Strict (1.00)</span>
                </div>
              </div>
            </div>
          </div>

          {/* Multi-Corridor Transfer Hub Control (Uttara <-> Sadarghat) */}
          <div className={`rounded-2xl border p-4 ${cardSurface}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <GitMerge className="h-4 w-4 text-violet-500" />
                <div>
                  <h2
                    className={`text-xs font-bold uppercase tracking-wider ${
                      isDark ? "text-slate-300" : "text-slate-700"
                    }`}
                  >
                    Multi-Corridor Hub
                  </h2>
                  <p className="text-[10px] text-slate-400">
                    Uttara ⇄ Sadarghat @ Farmgate
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={config.multiCorridorEnabled}
                onClick={() =>
                  updateEngineConfig({
                    multiCorridorEnabled: !config.multiCorridorEnabled,
                  })
                }
                className={`min-h-[34px] rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold transition ${
                  config.multiCorridorEnabled
                    ? "bg-violet-600 text-white"
                    : isDark
                      ? "bg-slate-800 text-slate-400"
                      : "bg-slate-200 text-slate-600"
                }`}
              >
                {config.multiCorridorEnabled ? "ON" : "OFF"}
              </button>
            </div>

            {config.multiCorridorEnabled && (
              <div
                className={`mt-3 grid grid-cols-2 gap-2 rounded-xl border p-2.5 font-mono text-[10.5px] ${
                  isDark
                    ? "border-slate-800 bg-[#0F172A]/80"
                    : "border-slate-200 bg-slate-50"
                }`}
              >
                <div>
                  <div className="text-[9.5px] text-slate-400">
                    Transfers Synced
                  </div>
                  <div className="font-bold text-emerald-500">
                    {hubTelemetry.transfersSynced}
                  </div>
                </div>
                <div>
                  <div className="text-[9.5px] text-slate-400">Hub Status</div>
                  <div
                    className={`font-bold ${
                      hubTelemetry.cascadingJamActive
                        ? "text-rose-500"
                        : hubTelemetry.activeSyncHold
                          ? "text-emerald-500"
                          : "text-violet-500"
                    }`}
                  >
                    {hubTelemetry.cascadingJamActive
                      ? "CASCADE JAM"
                      : hubTelemetry.activeSyncHold
                        ? "SYNC HOLD"
                        : "4 BUSES LIVE"}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* High-Impact Disruption Injector */}
          <div
            className={`rounded-2xl border p-4 ${
              isDark
                ? "border-[#F59E0B]/35 bg-gradient-to-b from-[#F59E0B]/10 to-[#0b1220]"
                : "border-amber-300 bg-amber-50/70"
            }`}
          >
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#F59E0B]">
                Disruption Test
              </span>
              {metrics.jammedBusId && (
                <span className="animate-pulse rounded bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-500">
                  {metrics.jammedBusId} JAMMED
                </span>
              )}
            </div>
            <p
              className={`mb-3 text-[11px] leading-relaxed ${
                isDark ? "text-slate-400" : "text-slate-600"
              }`}
            >
              Stalls a random moving bus for{" "}
              <span className="font-mono font-semibold">8s</span> to trigger a
              bunching chain-reaction, then toggle AI Control to watch it
              self-heal.
            </p>
            <button
              type="button"
              onClick={handleInjectTrafficJam}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#F59E0B] px-4 py-2.5 text-xs font-extrabold tracking-wide text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-400 active:scale-[0.99]"
            >
              <Zap className="h-4 w-4 fill-slate-950" />
              Inject Traffic Jam (8s Stall)
            </button>
            {lastJamNotice && (
              <div className="mt-2 text-center font-mono text-[10px] text-amber-500">
                Last event: {lastJamNotice}
              </div>
            )}
          </div>
        </aside>

        {/* CENTER SIMULATION STAGE (Mobile: 1st/Top | Tablet: Top Full-Width | Desktop: Sticky Pinned Center 6 cols) */}
        <section className="order-1 flex flex-col gap-3 md:col-span-2 lg:sticky lg:top-20 lg:order-2 lg:col-span-6 lg:self-start">
          <div
            className={`flex flex-col overflow-hidden rounded-2xl border shadow-sm lg:h-[calc(100vh-6rem)] ${cardSurface}`}
          >
            {/* Top Canvas Telemetry Strip with Inline Centered Zoom Controls (- 100% + Reset) */}
            <div
              className={`flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px] sm:px-4 ${
                isDark
                  ? "border-slate-800/90 bg-[#0F172A]/80"
                  : "border-slate-200 bg-slate-50"
              }`}
            >
              <div className="flex items-center gap-2">
                <span
                  className={`h-2 w-2 rounded-full ${
                    isPaused
                      ? "bg-slate-500"
                      : isAi
                        ? "animate-pulse bg-[#06B6D4]"
                        : "animate-pulse bg-[#F59E0B]"
                  }`}
                />
                <span
                  className={`font-mono font-semibold ${
                    isDark ? "text-slate-300" : "text-slate-700"
                  }`}
                >
                  MIRPUR-10 ⇄ MOTIJHEEL LOOP
                </span>
              </div>

              {/* Compact Inline Zoom Control Pill */}
              <div
                className={`flex items-center gap-0.5 rounded-lg border px-1 py-0.5 ${
                  isDark
                    ? "border-slate-700/90 bg-[#0b1220] text-slate-200"
                    : "border-slate-200 bg-white text-slate-700 shadow-xs"
                }`}
                role="group"
                aria-label="Map zoom controls"
              >
                <button
                  type="button"
                  onClick={handleZoomOut}
                  disabled={canvasZoom <= MIN_ZOOM}
                  title="Zoom Out"
                  aria-label="Zoom out"
                  className={`inline-flex h-6 w-6 items-center justify-center rounded transition disabled:opacity-35 ${
                    isDark ? "hover:bg-slate-800" : "hover:bg-slate-100"
                  }`}
                >
                  <Minus className="h-3 w-3" />
                </button>
                <span className="min-w-[38px] text-center font-mono text-[10.5px] font-bold tabular-nums">
                  {Math.round(canvasZoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={handleZoomIn}
                  disabled={canvasZoom >= MAX_ZOOM}
                  title="Zoom In"
                  aria-label="Zoom in"
                  className={`inline-flex h-6 w-6 items-center justify-center rounded transition disabled:opacity-35 ${
                    isDark ? "hover:bg-slate-800" : "hover:bg-slate-100"
                  }`}
                >
                  <Plus className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={handleResetZoom}
                  title="Reset Zoom to 100% & Center"
                  aria-label="Reset zoom"
                  className={`ml-0.5 inline-flex h-6 w-6 items-center justify-center rounded transition ${
                    isDark
                      ? "text-[#06B6D4] hover:bg-slate-800"
                      : "text-cyan-700 hover:bg-slate-100"
                  }`}
                >
                  <Maximize2 className="h-3 w-3" />
                </button>
              </div>

              <div className="flex items-center gap-3 font-mono text-[11px] text-slate-400">
                <span>
                  Waiting:{" "}
                  <strong className={isDark ? "text-slate-100" : "text-slate-900"}>
                    {metrics.totalWaiting}
                  </strong>
                </span>
                <span>
                  Served:{" "}
                  <strong className="text-[#06B6D4]">
                    {metrics.totalServed}
                  </strong>
                </span>
                <span>
                  Holds:{" "}
                  <strong className="text-[#F59E0B]">
                    {metrics.activeHolds}
                  </strong>
                </span>
              </div>
            </div>

            {/* 60fps HTML5 Canvas */}
            <div className="relative h-[460px] w-full sm:h-[540px] lg:h-auto lg:min-h-0 lg:flex-1">
              <SimulationCanvas
                engineRef={
                  engineRef as React.MutableRefObject<BusSimulationEngine>
                }
                isPaused={isPaused}
                theme={theme}
                selectedBusId={selectedBusId}
                showHeadwayLinks={showHeadwayLinks}
                liveGpsUnits={liveGpsUnits}
                replayFrame={
                  replayIndex !== null ? replayBuffer[replayIndex] ?? null : null
                }
                zoom={canvasZoom}
                panOffset={canvasPan}
                onZoomChange={setCanvasZoom}
                onPanChange={setCanvasPan}
                onSelectBus={handleCanvasSelectBus}
                onSnapshot={handleSnapshot}
              />
            </div>

            {/* Bottom Legend Bar with "Show Headway Links" Toggle Checkbox */}
            <div
              className={`flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-[11px] ${
                isDark
                  ? "border-slate-800/90 bg-[#0F172A]/90 text-slate-400"
                  : "border-slate-200 bg-slate-50 text-slate-600"
              }`}
            >
              <div className="flex flex-wrap items-center gap-3.5">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-emerald-500/30" />
                  Moving
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-sky-400 ring-2 ring-sky-400/30" />
                  Boarding
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#F59E0B] ring-2 ring-red-500/40" />
                  Holding
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#06B6D4] ring-2 ring-cyan-500/30" />
                  Leapfrogging
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-3.5 rounded-sm bg-red-500/80" />
                  Bottleneck
                </span>
              </div>

              <label className="inline-flex cursor-pointer select-none items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={showHeadwayLinks}
                  onChange={(e) => setShowHeadwayLinks(e.target.checked)}
                  className="h-3.5 w-3.5 cursor-pointer rounded accent-[#06B6D4]"
                />
                <span className={isDark ? "text-slate-200" : "text-slate-700"}>
                  Show Headway Links
                </span>
              </label>
            </div>
          </div>
        </section>

        {/* RIGHT TELEMETRY, ANALYTICS & DRIVER HUD PANEL (Mobile: 3rd | Tablet: Bottom-Right | Desktop: Right 3 cols) */}
        <aside className="order-3 flex flex-col gap-4 md:col-span-1 lg:order-3 lg:col-span-3">
          {/* Live Q-Learning RL Agent Telemetry Card (visible when RL mode is active) */}
          {controlMode === "rl" && (
            <div
              className={`rounded-xl border p-3 ${
                isDark
                  ? "border-violet-500/40 bg-violet-500/10"
                  : "border-violet-300 bg-violet-50"
              }`}
            >
              <div className="mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-violet-500">
                  <Brain className="h-3.5 w-3.5" />
                  Q-Learning RL Telemetry
                </span>
                <span className="rounded bg-violet-600 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-white">
                  {rlTelemetry.lastAction}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 font-mono text-[10.5px]">
                <div>
                  <div className="text-[9px] text-slate-400">Epsilon (ε)</div>
                  <div className="font-bold text-violet-500">
                    {rlTelemetry.epsilon.toFixed(3)}
                  </div>
                </div>
                <div>
                  <div className="text-[9px] text-slate-400">Avg Reward</div>
                  <div
                    className={`font-bold ${
                      rlTelemetry.avgReward >= 0
                        ? "text-emerald-500"
                        : "text-rose-500"
                    }`}
                  >
                    {rlTelemetry.avgReward >= 0 ? "+" : ""}
                    {rlTelemetry.avgReward.toFixed(2)}
                  </div>
                </div>
                <div>
                  <div className="text-[9px] text-slate-400">States / Upd</div>
                  <div className="font-bold">
                    {rlTelemetry.exploredStates}/{rlTelemetry.totalStates} (
                    {rlTelemetry.totalUpdates})
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 1,000-Cycle Monte Carlo Benchmark Runner Button */}
          <button
            type="button"
            onClick={handleRunBenchmark}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#06B6D4]/50 bg-[#06B6D4]/12 px-4 py-2.5 text-xs font-extrabold tracking-wide text-[#0891b2] transition hover:bg-[#06B6D4]/20 dark:text-[#06B6D4]"
          >
            <BarChart3 className="h-4 w-4" />
            Run 1,000-Cycle Benchmark
          </button>

          {/* Live "AI Impact Summary" Badge */}
          <div
            className={`rounded-xl border px-3.5 py-2.5 ${
              aiImpact.isReady
                ? isDark
                  ? "border-emerald-500/40 bg-emerald-500/10"
                  : "border-emerald-300 bg-emerald-50"
                : isDark
                  ? "border-slate-800 bg-[#0b1220]"
                  : "border-slate-200 bg-white"
            }`}
          >
            {aiImpact.isReady ? (
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-500">
                    <Sparkles className="h-3.5 w-3.5" />
                    AI Impact Summary
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">
                    vs Uncontrolled
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 font-mono text-xs">
                  <span
                    className={`flex items-center gap-1 font-bold ${
                      isDark ? "text-emerald-400" : "text-emerald-700"
                    }`}
                  >
                    <TrendingDown className="h-3.5 w-3.5" />
                    Wait:{" "}
                    {aiImpact.waitReductionPct >= 0
                      ? `-${aiImpact.waitReductionPct.toFixed(0)}%`
                      : `+${Math.abs(aiImpact.waitReductionPct).toFixed(0)}%`}
                  </span>
                  <span
                    className={`flex items-center gap-1 font-bold ${
                      isDark ? "text-[#06B6D4]" : "text-cyan-700"
                    }`}
                  >
                    <TrendingDown className="h-3.5 w-3.5" />
                    Bunching:{" "}
                    {aiImpact.bunchedReductionPct >= 0
                      ? `-${aiImpact.bunchedReductionPct.toFixed(0)}%`
                      : `+${Math.abs(aiImpact.bunchedReductionPct).toFixed(0)}%`}
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="flex items-center gap-1.5 font-semibold text-slate-400">
                  <Sparkles className="h-3.5 w-3.5 text-[#06B6D4]" />
                  AI Impact Benchmark
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  Unc {Math.min(15, Math.floor(aiImpact.uncontrolledSeconds))}s
                  /15s • AI {Math.min(15, Math.floor(aiImpact.aiSeconds))}s/15s
                </span>
              </div>
            )}
          </div>

          {/* Real-Time KPI Cards */}
          <div className="grid grid-cols-3 gap-2">
            <div className={`rounded-xl border p-2.5 ${cardSurface}`}>
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <span>Avg Wait</span>
                <Clock className="h-3 w-3 text-[#06B6D4]" />
              </div>
              <div className="mt-1 font-mono text-lg font-extrabold">
                {avgWaitMins.toFixed(2)}
                <span className="ml-0.5 text-[10px] font-medium text-slate-400">
                  m
                </span>
              </div>
              <div className="font-mono text-[10px] text-slate-500">
                {metrics.avgWaitTime.toFixed(1)}s
              </div>
            </div>

            <div className={`rounded-xl border p-2.5 ${cardSurface}`}>
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <span>Bunched</span>
                <Activity className="h-3 w-3 text-[#F59E0B]" />
              </div>
              <div
                className={`mt-1 font-mono text-lg font-extrabold ${
                  metrics.bunchedPairs === 0
                    ? "text-emerald-500"
                    : metrics.bunchedPairs <= 2
                      ? "text-[#F59E0B]"
                      : "text-rose-500"
                }`}
              >
                {metrics.bunchedPairs}
                <span className="ml-0.5 text-[10px] font-medium text-slate-400">
                  prs
                </span>
              </div>
              <div className="font-mono text-[10px] text-slate-500">
                H&lt;{(metrics.idealHeadway * 0.45).toFixed(0)}s
              </div>
            </div>

            <div className={`rounded-xl border p-2.5 ${cardSurface}`}>
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <span>Stability</span>
                <Gauge className="h-3 w-3 text-[#06B6D4]" />
              </div>
              <div
                className={`mt-1 font-mono text-lg font-extrabold ${
                  metrics.stabilityScore >= 75
                    ? "text-[#06B6D4]"
                    : metrics.stabilityScore >= 45
                      ? "text-[#F59E0B]"
                      : "text-rose-500"
                }`}
              >
                {metrics.stabilityScore}%
              </div>
              <div className="font-mono text-[10px] text-slate-500">
                CV {metrics.headwayCv.toFixed(0)}%
              </div>
            </div>
          </div>

          {/* Tabbed Analytics Chart: Headway Variance | Time-Space Diagram */}
          <div className={`rounded-xl border p-3.5 ${cardSurface}`}>
            <div
              className={`mb-3 grid grid-cols-2 gap-1 rounded-lg border p-0.5 ${
                isDark
                  ? "border-slate-800 bg-[#0F172A]"
                  : "border-slate-200 bg-slate-100"
              }`}
              role="tablist"
              aria-label="Telemetry chart view"
            >
              <button
                type="button"
                role="tab"
                aria-selected={chartTab === "variance"}
                onClick={() => setChartTab("variance")}
                className={`min-h-[40px] rounded-md py-1.5 text-[11px] font-bold transition md:min-h-[32px] ${
                  chartTab === "variance"
                    ? "bg-[#06B6D4] text-slate-950 shadow-sm"
                    : isDark
                      ? "text-slate-400 hover:text-slate-200"
                      : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Headway Variance
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={chartTab === "timespace"}
                onClick={() => setChartTab("timespace")}
                className={`min-h-[40px] rounded-md py-1.5 text-[11px] font-bold transition md:min-h-[32px] ${
                  chartTab === "timespace"
                    ? "bg-[#06B6D4] text-slate-950 shadow-sm"
                    : isDark
                      ? "text-slate-400 hover:text-slate-200"
                      : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Time-Space Diagram
              </button>
            </div>

            {chartTab === "variance" ? (
              <HeadwayVarianceChart
                history={history}
                simTime={metrics.simTime}
                currentVariance={metrics.headwayVariance}
                isAiControlEnabled={isAi}
                theme={theme}
              />
            ) : (
              <TimeSpaceDiagram
                trajectories={trajectories}
                simTime={metrics.simTime}
                selectedBusId={selectedBusId}
                theme={theme}
              />
            )}
          </div>

          {/* Live Mobile-Frame Driver HUD Widget */}
          <DriverHudWidget
            buses={buses}
            stops={stops}
            selectedBusId={selectedBusId}
            onSelectBus={setSelectedBusId}
            idealHeadway={metrics.idealHeadway}
            theme={theme}
          />
        </aside>
      </main>

      {/* Collapsible System Telemetry, Audit Event Stream & 60s Time-Travel Replay Drawer */}
      <ObservabilityDrawer
        events={snapshot.events}
        replayBuffer={replayBuffer}
        replayIndex={replayIndex}
        onScrubReplay={setReplayIndex}
        theme={theme}
      />

      {/* Algorithm & Math Explanation Modal */}
      <AlgorithmModal
        isOpen={isAlgoModalOpen}
        onClose={() => setIsAlgoModalOpen(false)}
        theme={theme}
      />

      {/* Live Mobile GPS Driver Link Modal */}
      <LiveGpsModal
        isOpen={isLiveGpsModalOpen}
        onClose={() => setIsLiveGpsModalOpen(false)}
        liveUnits={liveGpsUnits}
        theme={theme}
      />

      {/* 1,000-Cycle Headless Monte Carlo Benchmark Modal */}
      <BenchmarkModal
        isOpen={isBenchmarkOpen}
        onClose={() => setIsBenchmarkOpen(false)}
        isRunning={isBenchmarkRunning}
        progress={benchmarkProgress}
        report={benchmarkReport}
        onRerun={handleRunBenchmark}
        theme={theme}
      />
    </div>
  );
}
