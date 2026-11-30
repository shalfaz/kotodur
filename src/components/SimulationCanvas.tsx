"use client";

import React, { useEffect, useRef, useState } from "react";
import { Maximize2, Minus, Plus } from "lucide-react";
import type { LiveGpsUnit } from "@/app/api/telemetry/route";

const DEFAULT_ZOOM = 0.86;
const MIN_ZOOM = 0.55;
const MAX_ZOOM = 2.0;
const ZOOM_STEP = 0.1;
import {
  Bus,
  BusSimulationEngine,
  BusStop,
  CrossCorridorBus,
  ReplayFrame,
  SimulationSnapshot,
  TRACK_LENGTH,
  TrackGeometry,
  computeTrackGeometry,
  getTrackPoint,
} from "@/lib/simulationEngine";

export interface SimulationCanvasProps {
  engineRef: React.MutableRefObject<BusSimulationEngine>;
  isPaused: boolean;
  theme: "dark" | "light";
  selectedBusId: string | null;
  showHeadwayLinks?: boolean;
  liveGpsUnits?: LiveGpsUnit[];
  replayFrame?: ReplayFrame | null;
  onSelectBus?: (busId: string | null) => void;
  onSnapshot: (snapshot: SimulationSnapshot) => void;
}

interface Palette {
  bg: string;
  grid: string;
  trackOuter: string;
  trackRoad: string;
  trackCenterDash: string;
  trackEdge: string;
  stopFill: string;
  stopStroke: string;
  stopLabelBg: string;
  stopLabelBorder: string;
  stopLabelText: string;
  stopSubText: string;
  centerTitle: string;
  centerSub: string;
  passengerNormal: string;
  passengerBusy: string;
  passengerCrowded: string;
  busBody: string;
  busStroke: string;
  busWindshield: string;
  busIdBg: string;
  busIdText: string;
  bottleneckGlow: string;
  bottleneckStroke: string;
  bottleneckBadgeBg: string;
  bottleneckBadgeText: string;
}

const DARK_PALETTE: Palette = {
  bg: "#0b1220",
  grid: "rgba(6, 182, 212, 0.055)",
  trackOuter: "rgba(15, 23, 42, 0.95)",
  trackRoad: "#172338",
  trackCenterDash: "rgba(148, 163, 184, 0.28)",
  trackEdge: "rgba(71, 85, 105, 0.58)",
  stopFill: "#0f172a",
  stopStroke: "#94a3b8",
  stopLabelBg: "rgba(15, 23, 42, 0.92)",
  stopLabelBorder: "rgba(51, 65, 85, 0.85)",
  stopLabelText: "#f1f5f9",
  stopSubText: "#94a3b8",
  centerTitle: "#f8fafc",
  centerSub: "#94a3b8",
  passengerNormal: "#06b6d4",
  passengerBusy: "#f59e0b",
  passengerCrowded: "#fb7185",
  busBody: "#f8fafc",
  busStroke: "#0f172a",
  busWindshield: "#06b6d4",
  busIdBg: "rgba(15, 23, 42, 0.94)",
  busIdText: "#f8fafc",
  bottleneckGlow: "rgba(239, 68, 68, 0.24)",
  bottleneckStroke: "#ef4444",
  bottleneckBadgeBg: "rgba(127, 29, 29, 0.92)",
  bottleneckBadgeText: "#fecaca",
};

const LIGHT_PALETTE: Palette = {
  bg: "#f8fafc",
  grid: "rgba(15, 23, 42, 0.055)",
  trackOuter: "rgba(226, 232, 240, 0.95)",
  trackRoad: "#334155",
  trackCenterDash: "rgba(241, 245, 249, 0.45)",
  trackEdge: "rgba(100, 116, 139, 0.6)",
  stopFill: "#ffffff",
  stopStroke: "#334155",
  stopLabelBg: "rgba(255, 255, 255, 0.94)",
  stopLabelBorder: "rgba(203, 213, 225, 0.95)",
  stopLabelText: "#0f172a",
  stopSubText: "#64748b",
  centerTitle: "#0f172a",
  centerSub: "#475569",
  passengerNormal: "#0284c7",
  passengerBusy: "#d97706",
  passengerCrowded: "#e11d48",
  busBody: "#ffffff",
  busStroke: "#0f172a",
  busWindshield: "#0284c7",
  busIdBg: "rgba(15, 23, 42, 0.9)",
  busIdText: "#ffffff",
  bottleneckGlow: "rgba(239, 68, 68, 0.22)",
  bottleneckStroke: "#dc2626",
  bottleneckBadgeBg: "rgba(220, 38, 38, 0.94)",
  bottleneckBadgeText: "#ffffff",
};

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function traceTrackPath(ctx: CanvasRenderingContext2D, geo: TrackGeometry) {
  const halfS = geo.straightLength / 2;
  const { centerX: cx, centerY: cy, radius: r } = geo;
  ctx.beginPath();
  // Vertical capsule/stadium: top semicircle -> right straightaway -> bottom semicircle -> left straightaway
  ctx.arc(cx, cy - halfS, r, Math.PI, 0, false);
  ctx.lineTo(cx + r, cy + halfS);
  ctx.arc(cx, cy + halfS, r, 0, Math.PI, false);
  ctx.lineTo(cx - r, cy - halfS);
  ctx.closePath();
}

function traceTrackSegment(
  ctx: CanvasRenderingContext2D,
  geo: TrackGeometry,
  startPos: number,
  endPos: number,
  steps = 48
) {
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const pos = startPos + ((endPos - startPos) * i) / steps;
    const pt = getTrackPoint(pos, geo);
    if (i === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  }
}

export const SimulationCanvas: React.FC<SimulationCanvasProps> = ({
  engineRef,
  isPaused,
  theme,
  selectedBusId,
  showHeadwayLinks = true,
  liveGpsUnits = [],
  replayFrame = null,
  onSelectBus,
  onSnapshot,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 900, height: 540 });
  const isPausedRef = useRef(isPaused);
  const themeRef = useRef(theme);
  const selectedBusIdRef = useRef(selectedBusId);
  const showHeadwayLinksRef = useRef(showHeadwayLinks);
  const liveGpsUnitsRef = useRef<LiveGpsUnit[]>(liveGpsUnits);
  const replayFrameRef = useRef<ReplayFrame | null>(replayFrame);
  const onSnapshotRef = useRef(onSnapshot);

  // Interactive Zoom & Pan state + refs for zero-lag 60fps Canvas reads
  const [zoom, setZoom] = useState<number>(DEFAULT_ZOOM);
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const zoomRef = useRef<number>(DEFAULT_ZOOM);
  const panRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    moved: false,
  });

  zoomRef.current = zoom;
  panRef.current = panOffset;

  const clampZoom = (z: number) =>
    Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(z.toFixed(2))));

  const handleZoomIn = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = clampZoom(zoomRef.current + ZOOM_STEP);
    zoomRef.current = next;
    setZoom(next);
  };
  const handleZoomOut = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = clampZoom(zoomRef.current - ZOOM_STEP);
    zoomRef.current = next;
    setZoom(next);
  };
  const handleResetView = (e: React.MouseEvent) => {
    e.stopPropagation();
    zoomRef.current = DEFAULT_ZOOM;
    panRef.current = { x: 0, y: 0 };
    setZoom(DEFAULT_ZOOM);
    setPanOffset({ x: 0, y: 0 });
  };

  isPausedRef.current = isPaused;
  themeRef.current = theme;
  selectedBusIdRef.current = selectedBusId;
  showHeadwayLinksRef.current = showHeadwayLinks;
  liveGpsUnitsRef.current = liveGpsUnits;
  replayFrameRef.current = replayFrame;
  onSnapshotRef.current = onSnapshot;

  // Ctrl / Alt + scroll wheel zooming without hijacking normal page scroll
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.altKey) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP;
      setZoom((z) => clampZoom(z + delta));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, []);

  // Observe container resize for crisp HiDPI canvas rendering
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(320, Math.floor(rect.width));
      const height = Math.max(360, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      sizeRef.current = { width, height };
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // Main 60fps requestAnimationFrame loop
  useEffect(() => {
    let rafId = 0;
    let lastTimestamp = performance.now();
    let lastSnapshotEmit = 0;

    const renderFrame = (now: number) => {
      const dt = Math.max(0, (now - lastTimestamp) / 1000);
      lastTimestamp = now;

      const engine = engineRef.current;
      if (!isPausedRef.current && !replayFrameRef.current) {
        engine.step(dt);
      }

      // Emit React UI snapshot at ~7 Hz so dashboard stays fluid without 60fps re-renders
      if (!replayFrameRef.current && now - lastSnapshotEmit >= 140) {
        lastSnapshotEmit = now;
        onSnapshotRef.current(engine.getSnapshot());
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const { width, height } = sizeRef.current;
          const dpr = canvas.width / Math.max(1, width);
          ctx.save();
          ctx.scale(dpr, dpr);
          drawScene(
            ctx,
            width,
            height,
            engine,
            now / 1000,
            themeRef.current === "dark" ? DARK_PALETTE : LIGHT_PALETTE,
            themeRef.current,
            selectedBusIdRef.current,
            showHeadwayLinksRef.current,
            liveGpsUnitsRef.current,
            replayFrameRef.current,
            zoomRef.current,
            panRef.current
          );
          ctx.restore();
        }
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [engineRef]);

  // Drag-to-pan (mouse & touch) + accurate zoom/pan-aware bus hit-detection
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: panRef.current.x,
      originY: panRef.current.y,
      moved: false,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > 4) {
      drag.moved = true;
    }
    if (drag.moved) {
      const { width, height } = sizeRef.current;
      const limitX = width * 0.6;
      const limitY = height * 0.6;
      const nextX = Math.max(-limitX, Math.min(limitX, drag.originX + dx));
      const nextY = Math.max(-limitY, Math.min(limitY, drag.originY + dy));
      setPanOffset({ x: nextX, y: nextY });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;
    const wasDrag = drag.moved;
    drag.active = false;
    drag.pointerId = null;
    setIsDragging(false);

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    // If user tapped/clicked without dragging, select bus accounting for active zoom & panOffset
    if (!wasDrag && onSelectBus && canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect();
      const screenX = e.clientX - rect.left;
      const screenY = e.clientY - rect.top;
      const { width, height } = sizeRef.current;
      const cx = width / 2;
      const cy = height / 2;
      const z = zoomRef.current;
      const pan = panRef.current;

      // Invert canvas center-anchored zoom + pan transform
      const worldX = (screenX - cx - pan.x) / z + cx;
      const worldY = (screenY - cy - pan.y) / z + cy;

      const geo = computeTrackGeometry(width, height);
      const laneScale = width < 500 ? 6.5 : 9;
      const activeBuses = replayFrameRef.current
        ? replayFrameRef.current.buses
        : engineRef.current.buses;

      let closestId: string | null = null;
      let minDist = (width < 500 ? 36 : 32) / Math.max(0.7, z);
      for (const bus of activeBuses) {
        const pt = getTrackPoint(bus.position, geo);
        const laneShift = bus.laneOffset * laneScale;
        const bx = pt.x + pt.normalX * laneShift;
        const by = pt.y + pt.normalY * laneShift;
        const dist = Math.hypot(worldX - bx, worldY - by);
        if (dist < minDist) {
          minDist = dist;
          closestId = bus.id;
        }
      }
      onSelectBus(closestId === selectedBusIdRef.current ? null : closestId);
    }
  };

  const isDark = theme === "dark";

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full min-h-0 select-none overflow-hidden"
    >
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`block h-full w-full touch-pan-y ${
          isDragging ? "cursor-grabbing" : "cursor-grab"
        }`}
        aria-label="KotoDur 2D Bus Bunching and Dynamic Headway Control Simulation Canvas"
      />

      {/* Visible Floating Bottom-Right Zoom & Fit Control Pill (z-20) */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className={`absolute bottom-3 right-3 z-20 flex items-center gap-0.5 rounded-xl border p-1 backdrop-blur-md transition ${
          isDark
            ? "border-slate-700 bg-[#0b1220]/95 text-slate-100 shadow-lg shadow-black/50"
            : "border-slate-300 bg-white/95 text-slate-800 shadow-md shadow-slate-400/40"
        }`}
        role="group"
        aria-label="Map zoom and pan controls"
      >
        <button
          type="button"
          onClick={handleZoomOut}
          disabled={zoom <= MIN_ZOOM}
          title="Zoom Out (Ctrl + Scroll)"
          aria-label="Zoom out"
          className={`inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg transition disabled:opacity-35 ${
            isDark
              ? "hover:bg-slate-800 text-slate-200"
              : "hover:bg-slate-100 text-slate-700"
          }`}
        >
          <Minus className="h-3.5 w-3.5" />
        </button>

        <span className="min-w-[44px] px-1 text-center font-mono text-[11px] font-bold tabular-nums">
          {Math.round(zoom * 100)}%
        </span>

        <button
          type="button"
          onClick={handleZoomIn}
          disabled={zoom >= MAX_ZOOM}
          title="Zoom In (Ctrl + Scroll)"
          aria-label="Zoom in"
          className={`inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg transition disabled:opacity-35 ${
            isDark
              ? "hover:bg-slate-800 text-slate-200"
              : "hover:bg-slate-100 text-slate-700"
          }`}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>

        <div
          className={`mx-0.5 h-5 w-px ${
            isDark ? "bg-slate-700" : "bg-slate-200"
          }`}
        />

        <button
          type="button"
          onClick={handleResetView}
          title="Reset Zoom & Center Map"
          aria-label="Fit and reset map view"
          className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-[11px] font-bold transition ${
            isDark
              ? "text-[#06B6D4] hover:bg-slate-800"
              : "text-cyan-700 hover:bg-slate-100"
          }`}
        >
          <Maximize2 className="h-3.5 w-3.5" />
          <span>Fit</span>
        </button>
      </div>
    </div>
  );
};

function drawScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  engine: BusSimulationEngine,
  animTime: number,
  palette: Palette,
  theme: "dark" | "light",
  selectedBusId: string | null,
  showHeadwayLinks: boolean,
  liveGpsUnits: LiveGpsUnit[],
  replayFrame: ReplayFrame | null,
  zoom: number,
  panOffset: { x: number; y: number }
) {
  // 1. Background & subtle engineering grid (fills full viewport seamlessly regardless of zoom/pan)
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  const gridSize = 32;
  ctx.strokeStyle = palette.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = gridSize; x < width; x += gridSize) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, height);
  }
  for (let y = gridSize; y < height; y += gridSize) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(width, y + 0.5);
  }
  ctx.stroke();

  const geo = computeTrackGeometry(width, height);
  const isCompact = width < 500;

  // Apply center-anchored Zoom & Pan transform for the world geometry
  const cx = width / 2;
  const cy = height / 2;
  ctx.save();
  ctx.translate(cx + panOffset.x, cy + panOffset.y);
  ctx.scale(zoom, zoom);
  ctx.translate(-cx, -cy);

  // 2. 2-Lane Oval Track Roadbed (Outer Stopping/Bus-Bay Lane + Inner Passing/Express Lane)
  ctx.save();
  traceTrackPath(ctx, geo);
  ctx.strokeStyle = palette.trackOuter;
  ctx.lineWidth = isCompact ? 34 : 46;
  ctx.stroke();

  // Outer & inner road curb borders
  traceTrackPath(ctx, geo);
  ctx.strokeStyle = palette.trackEdge;
  ctx.lineWidth = isCompact ? 30 : 40;
  ctx.stroke();

  // Main 2-lane asphalt roadbed
  traceTrackPath(ctx, geo);
  ctx.strokeStyle = palette.trackRoad;
  ctx.lineWidth = isCompact ? 27 : 37;
  ctx.stroke();

  // Crisp dashed center lane divider separating Outer Stopping Lane and Inner Passing Lane
  traceTrackPath(ctx, geo);
  ctx.strokeStyle = palette.trackCenterDash;
  ctx.lineWidth = isCompact ? 1.4 : 1.75;
  ctx.setLineDash(isCompact ? [6, 6] : [8, 8]);
  ctx.lineDashOffset = -animTime * 18;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // 3. Red Traffic Bottleneck Zone (Farmgate lower-right section)
  if (engine.bottleneck.enabled) {
    drawBottleneckZone(ctx, geo, engine, animTime, palette, isCompact);
  }

  const activeStops = replayFrame ? replayFrame.stops : engine.stops;
  const activeBuses = replayFrame ? replayFrame.buses : engine.buses;
  const activeCrossBuses: CrossCorridorBus[] = replayFrame
    ? replayFrame.crossBuses
    : engine.crossBuses;

  // 3b. Multi-Corridor Intersecting Route (Uttara <-> Sadarghat via Farmgate Transfer Hub)
  if (engine.config.multiCorridorEnabled) {
    drawCrossCorridorAndHub(
      ctx,
      geo,
      width,
      engine,
      activeCrossBuses,
      animTime,
      theme,
      isCompact
    );
  }

  // 4. Directional flow chevrons on the track
  drawTrackDirectionChevrons(ctx, geo, palette);

  // 5. Center HUD Emblem inside the oval
  drawCenterStatus(ctx, geo, engine, palette, isCompact);

  // 6. Stops & Waiting Passenger Dots
  for (const stop of activeStops) {
    drawStopAndPassengers(ctx, geo, stop, palette, width, height, isCompact);
  }

  // 7. Visual Headway Link Lines connecting each bus to the bus ahead
  if (showHeadwayLinks) {
    drawAllHeadwayLinks(
      ctx,
      geo,
      engine,
      activeBuses,
      theme,
      selectedBusId,
      isCompact
    );
  } else if (selectedBusId) {
    const selected = activeBuses.find((b) => b.id === selectedBusId);
    if (selected) {
      drawSelectedBusHeadwayIndicator(ctx, geo, selected, engine);
    }
  }

  // 8. Buses with status rings & hold countdown badges
  for (const bus of activeBuses) {
    drawBus(ctx, geo, bus, animTime, palette, bus.id === selectedBusId, isCompact);
  }

  // 9. Distributed Live Mobile GPS Units (pulsing purple LIVE GPS badge)
  if (!replayFrame && liveGpsUnits.length > 0) {
    for (const unit of liveGpsUnits) {
      drawLiveGpsUnit(ctx, geo, unit, animTime, isCompact);
    }
  }

  // Restore world zoom/pan transform before drawing screen-space overlays
  ctx.restore();

  // 10. Time-Travel Replay Watermark Banner (screen-space, always centered at top)
  if (replayFrame) {
    const mins = Math.floor(replayFrame.simTime / 60);
    const secs = Math.floor(replayFrame.simTime % 60);
    const label = `TIME-TRAVEL REPLAY • T=${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    ctx.save();
    ctx.font = "800 10px ui-monospace, SFMono-Regular, Menlo, monospace";
    const rw = ctx.measureText(label).width + 20;
    drawRoundedRect(ctx, width / 2 - rw / 2, 10, rw, 22, 11);
    ctx.fillStyle = "rgba(180, 83, 9, 0.94)";
    ctx.fill();
    ctx.strokeStyle = "#F59E0B";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = "#FEF3C7";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, width / 2, 21.5);
    ctx.restore();
  }
}

function drawBottleneckZone(
  ctx: CanvasRenderingContext2D,
  geo: TrackGeometry,
  engine: BusSimulationEngine,
  animTime: number,
  palette: Palette,
  isCompact: boolean
) {
  const { startPosition, endPosition } = engine.bottleneck;
  const pulse = 0.5 + 0.5 * Math.sin(animTime * 3.2);

  ctx.save();
  // Outer red congestion glow
  traceTrackSegment(ctx, geo, startPosition, endPosition, 56);
  ctx.strokeStyle = palette.bottleneckGlow;
  ctx.lineWidth = (isCompact ? 36 : 48) + pulse * 5;
  ctx.lineCap = "round";
  ctx.stroke();

  // Red tinted asphalt overlay across both lanes
  traceTrackSegment(ctx, geo, startPosition, endPosition, 56);
  ctx.strokeStyle = "rgba(220, 38, 38, 0.30)";
  ctx.lineWidth = isCompact ? 27 : 37;
  ctx.lineCap = "butt";
  ctx.stroke();

  // Animated hazard dashed stripes
  traceTrackSegment(ctx, geo, startPosition, endPosition, 56);
  ctx.strokeStyle = palette.bottleneckStroke;
  ctx.lineWidth = isCompact ? 2.4 : 3;
  ctx.setLineDash([10, 8]);
  ctx.lineDashOffset = -animTime * 12;
  ctx.stroke();
  ctx.setLineDash([]);

  // Bottleneck callout badge centered cleanly inside the lower inner loop (never touching track lines or center HUD)
  const badgeX = geo.centerX;
  const badgeY = geo.centerY + Math.min(geo.straightLength / 2 + 12, isCompact ? 58 : 76);

  const dropPct = Math.round((1 - engine.bottleneck.speedFactor) * 100);
  const label = isCompact
    ? `BOTTLENECK -${dropPct}%`
    : `BOTTLENECK (-${dropPct}% SPEED)`;
  ctx.font = isCompact
    ? "700 8px ui-sans-serif, system-ui, -apple-system, sans-serif"
    : "700 9.5px ui-sans-serif, system-ui, -apple-system, sans-serif";
  const textW = ctx.measureText(label).width;
  const bw = textW + (isCompact ? 10 : 16);
  const bh = isCompact ? 16 : 19;

  drawRoundedRect(ctx, badgeX - bw / 2, badgeY - bh / 2, bw, bh, bh / 2);
  ctx.fillStyle = palette.bottleneckBadgeBg;
  ctx.fill();
  ctx.strokeStyle = "rgba(248, 113, 113, 0.7)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = palette.bottleneckBadgeText;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, badgeX, badgeY + 0.5);
  ctx.restore();
}

function drawCrossCorridorAndHub(
  ctx: CanvasRenderingContext2D,
  geo: TrackGeometry,
  width: number,
  engine: BusSimulationEngine,
  crossBuses: CrossCorridorBus[],
  animTime: number,
  theme: "dark" | "light",
  isCompact: boolean
) {
  const farmgatePt = getTrackPoint(415, geo);
  const hubX = farmgatePt.x;
  const hubY = farmgatePt.y;
  const xStart = isCompact ? 12 : 20; // Sadarghat terminal (left)
  const xEnd = width - (isCompact ? 12 : 20); // Uttara terminal (right)
  const isDark = theme === "dark";
  const hub = engine.getHubTelemetry();

  ctx.save();
  // Crossing roadbed (Uttara <-> Sadarghat perpendicular corridor)
  ctx.beginPath();
  ctx.moveTo(xStart, hubY);
  ctx.lineTo(xEnd, hubY);
  ctx.strokeStyle = isDark
    ? "rgba(139, 92, 246, 0.18)"
    : "rgba(124, 58, 237, 0.14)";
  ctx.lineWidth = isCompact ? 14 : 18;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(xStart, hubY);
  ctx.lineTo(xEnd, hubY);
  ctx.strokeStyle = isDark
    ? "rgba(167, 139, 250, 0.45)"
    : "rgba(124, 58, 237, 0.45)";
  ctx.lineWidth = 1.4;
  ctx.setLineDash([6, 6]);
  ctx.lineDashOffset = animTime * 14;
  ctx.stroke();
  ctx.setLineDash([]);

  // Terminal labels: Sadarghat (left) & Uttara (right)
  ctx.font = isCompact
    ? "700 8px ui-sans-serif, system-ui, -apple-system, sans-serif"
    : "700 9px ui-sans-serif, system-ui, -apple-system, sans-serif";
  const drawTermTag = (label: string, x: number, alignLeft: boolean) => {
    const tw = ctx.measureText(label).width + 10;
    const tx = alignLeft ? x : x - tw;
    const ty = hubY - (isCompact ? 20 : 23);
    drawRoundedRect(ctx, tx, ty, tw, 15, 5);
    ctx.fillStyle = isDark
      ? "rgba(76, 29, 149, 0.88)"
      : "rgba(124, 58, 237, 0.92)";
    ctx.fill();
    ctx.fillStyle = "#f5f3ff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, tx + tw / 2, ty + 7.8);
  };
  drawTermTag("Sadarghat", xStart, true);
  drawTermTag("Uttara", xEnd, false);

  // Farmgate Transfer Hub glowing ring
  const pulse = 0.5 + 0.5 * Math.sin(animTime * 4.2);
  ctx.beginPath();
  ctx.arc(hubX, hubY, (isCompact ? 15 : 21) + pulse * 4, 0, Math.PI * 2);
  ctx.strokeStyle = hub.cascadingJamActive
    ? "rgba(239, 68, 68, 0.75)"
    : hub.activeSyncHold
      ? "rgba(16, 185, 129, 0.85)"
      : "rgba(139, 92, 246, 0.6)";
  ctx.lineWidth = 2;
  ctx.stroke();

  if (hub.activeSyncHold || hub.cascadingJamActive) {
    const badge = hub.cascadingJamActive ? "HUB CASCADE JAM" : "TRANSFER SYNC";
    ctx.font = "800 8px ui-monospace, SFMono-Regular, Menlo, monospace";
    const bw = ctx.measureText(badge).width + 10;
    const by = hubY + (isCompact ? 16 : 20);
    drawRoundedRect(ctx, hubX - bw / 2, by, bw, 14, 7);
    ctx.fillStyle = hub.cascadingJamActive ? "#b91c1c" : "#047857";
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(badge, hubX, by + 7.5);
  }

  // Render the 4 Uttara-01..Uttara-04 intersecting buses
  for (const cb of crossBuses) {
    // Map crossPos [0..500] = Uttara (xEnd) -> Farmgate Hub (hubX), [500..1000] = Hub -> Sadarghat (xStart)
    const x =
      cb.position <= 500
        ? xEnd - (cb.position / 500) * (xEnd - hubX)
        : hubX - ((cb.position - 500) / 500) * (hubX - xStart);
    const laneY = hubY + (cb.direction === 1 ? -4.5 : 4.5);

    ctx.save();
    ctx.translate(x, laneY);

    // Status ring for transfer hold or cascading jam
    if (cb.state === "TRANSFER_HOLD") {
      ctx.beginPath();
      ctx.arc(0, 0, isCompact ? 10 : 12, 0, Math.PI * 2);
      ctx.strokeStyle = "#F59E0B";
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (cb.state === "JAMMED") {
      ctx.beginPath();
      ctx.arc(0, 0, isCompact ? 10 : 12, 0, Math.PI * 2);
      ctx.strokeStyle = "#EF4444";
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Violet vector shuttle bus
    const bl = isCompact ? 14 : 17;
    const bw = isCompact ? 7 : 8.5;
    drawRoundedRect(ctx, -bl / 2, -bw / 2, bl, bw, 2.5);
    ctx.fillStyle = "#8B5CF6";
    ctx.fill();
    ctx.strokeStyle = isDark ? "#0f172a" : "#ffffff";
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Windshield facing travel direction
    const wx = cb.direction === 1 ? -bl / 2 + 1.5 : bl / 2 - 4;
    ctx.fillStyle = "#e0f2fe";
    ctx.fillRect(wx, -bw / 2 + 1.5, 2.5, bw - 3);

    // Compact bus label
    const lbl = isCompact ? cb.id.replace("Uttara-", "U") : cb.id;
    ctx.font = "700 7.5px ui-monospace, SFMono-Regular, Menlo, monospace";
    const lw = ctx.measureText(lbl).width + 6;
    const ly = cb.direction === 1 ? -13 : 13;
    drawRoundedRect(ctx, -lw / 2, ly - 5.5, lw, 11, 3);
    ctx.fillStyle = isDark ? "rgba(15, 23, 42, 0.9)" : "rgba(76, 29, 149, 0.9)";
    ctx.fill();
    ctx.fillStyle = "#f5f3ff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(lbl, 0, ly + 0.3);

    ctx.restore();
  }

  ctx.restore();
}

function drawTrackDirectionChevrons(
  ctx: CanvasRenderingContext2D,
  geo: TrackGeometry,
  palette: Palette
) {
  const positions = [50, 150, 250, 350, 450, 750, 850, 950];
  ctx.save();
  ctx.strokeStyle = palette.trackCenterDash;
  ctx.lineWidth = 1.5;
  for (const pos of positions) {
    const pt = getTrackPoint(pos, geo);
    ctx.save();
    ctx.translate(pt.x, pt.y);
    ctx.rotate(pt.angle);
    ctx.beginPath();
    ctx.moveTo(-4, -4);
    ctx.lineTo(2, 0);
    ctx.lineTo(-4, 4);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function drawCenterStatus(
  ctx: CanvasRenderingContext2D,
  geo: TrackGeometry,
  engine: BusSimulationEngine,
  palette: Palette,
  isCompact: boolean
) {
  const { centerX: cx } = geo;
  const cy = geo.centerY - (isCompact ? 10 : 14);
  const metrics = engine.getMetrics();
  const isAi = engine.config.isAiControlEnabled;

  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // Brand Title
  ctx.fillStyle = palette.centerTitle;
  ctx.font = isCompact
    ? "800 12.5px ui-sans-serif, system-ui, -apple-system, sans-serif"
    : "800 17px ui-sans-serif, system-ui, -apple-system, sans-serif";
  ctx.fillText("KotoDur কতদূর", cx, cy - (isCompact ? 20 : 26));

  // Mode Pill (3-way: Uncontrolled / Heuristic / Q-Learning RL)
  const mode = engine.config.controlMode;
  const modeText =
    mode === "rl"
      ? isCompact
        ? "Q-LEARNING RL"
        : "Q-LEARNING RL AGENT"
      : mode === "heuristic"
        ? isCompact
          ? "HEURISTIC AI"
          : "HEURISTIC CONTROL"
        : isCompact
          ? "UNCONTROLLED"
          : "UNCONTROLLED MODE";
  ctx.font = isCompact
    ? "700 8px ui-sans-serif, system-ui, -apple-system, sans-serif"
    : "700 9.5px ui-sans-serif, system-ui, -apple-system, sans-serif";
  const mw = ctx.measureText(modeText).width + (isCompact ? 12 : 18);
  const mh = isCompact ? 16 : 20;
  drawRoundedRect(ctx, cx - mw / 2, cy - mh / 2, mw, mh, mh / 2);
  ctx.fillStyle =
    mode === "rl"
      ? "rgba(139, 92, 246, 0.16)"
      : mode === "heuristic"
        ? "rgba(6, 182, 212, 0.16)"
        : "rgba(245, 158, 11, 0.16)";
  ctx.fill();
  ctx.strokeStyle =
    mode === "rl"
      ? "rgba(139, 92, 246, 0.65)"
      : mode === "heuristic"
        ? "rgba(6, 182, 212, 0.6)"
        : "rgba(245, 158, 11, 0.6)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle =
    mode === "rl" ? "#7c3aed" : mode === "heuristic" ? "#0891b2" : "#d97706";
  ctx.fillText(modeText, cx, cy + 0.5);

  // Compact two-line live summary
  ctx.fillStyle = palette.centerSub;
  ctx.font = isCompact
    ? "600 8.5px ui-monospace, SFMono-Regular, Menlo, monospace"
    : "600 10.5px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(
    `H*:${metrics.idealHeadway.toFixed(1)}s • CV:${metrics.headwayCv.toFixed(0)}%`,
    cx,
    cy + (isCompact ? 18 : 25)
  );
  ctx.fillText(
    `Waiting: ${metrics.totalWaiting} pax`,
    cx,
    cy + (isCompact ? 30 : 41)
  );

  ctx.restore();
}

function drawStopAndPassengers(
  ctx: CanvasRenderingContext2D,
  geo: TrackGeometry,
  stop: BusStop,
  palette: Palette,
  canvasWidth: number,
  canvasHeight: number,
  isCompact: boolean
) {
  const pt = getTrackPoint(stop.position, geo);
  const tangentX = Math.cos(pt.angle);
  const tangentY = Math.sin(pt.angle);
  const waitCount = stop.waitingPassengers.length;

  // 1. Waiting passenger dots clustered beside the outer bus-bay stop
  const dotColor =
    waitCount >= 18
      ? palette.passengerCrowded
      : waitCount >= 9
        ? palette.passengerBusy
        : palette.passengerNormal;

  const stopBayOffset = isCompact ? 13.5 : 18;
  const dotScale = isCompact ? 0.68 : 1;
  const dotRadius = isCompact ? 1.8 : 2.4;
  ctx.save();
  ctx.fillStyle = dotColor;
  for (const p of stop.waitingPassengers) {
    const px =
      pt.x +
      tangentX * (p.tangentOffset * dotScale) +
      pt.normalX * (p.normalOffset * dotScale + (isCompact ? 6 : 9));
    const py =
      pt.y +
      tangentY * (p.tangentOffset * dotScale) +
      pt.normalY * (p.normalOffset * dotScale + (isCompact ? 6 : 9));
    ctx.beginPath();
    ctx.arc(px, py, dotRadius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 2. Stop marker node anchored on the Outer Bus-Bay curb
  const sx = pt.x + pt.normalX * stopBayOffset;
  const sy = pt.y + pt.normalY * stopBayOffset;
  ctx.save();
  ctx.beginPath();
  ctx.arc(sx, sy, isCompact ? 4.5 : 5.8, 0, Math.PI * 2);
  ctx.fillStyle = palette.stopFill;
  ctx.fill();
  ctx.lineWidth = isCompact ? 2 : 2.4;
  ctx.strokeStyle =
    waitCount >= 18
      ? palette.passengerCrowded
      : waitCount >= 9
        ? palette.passengerBusy
        : palette.stopStroke;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(sx, sy, isCompact ? 1.4 : 1.8, 0, Math.PI * 2);
  ctx.fillStyle = palette.stopStroke;
  ctx.fill();

  // 3. Stop name label aligned cleanly outside the 2-lane vertical stadium
  ctx.font = isCompact
    ? "600 8.5px ui-sans-serif, system-ui, -apple-system, sans-serif"
    : "600 10.5px ui-sans-serif, system-ui, -apple-system, sans-serif";
  const countSuffix = waitCount > 0 ? ` (${waitCount})` : "";
  const text = `${stop.name}${countSuffix}`;
  const tw = ctx.measureText(text).width;
  const padX = isCompact ? 4.5 : 7;
  const boxW = tw + padX * 2;
  const boxH = isCompact ? 16 : 20;

  let lx: number;
  let ly: number;

  if (Math.abs(pt.normalX) > 0.35) {
    const sideDir = pt.normalX > 0 ? 1 : -1;
    const edgeGap = isCompact ? 24 : 46;
    lx = pt.x + sideDir * (edgeGap + boxW / 2);
    ly = pt.y + pt.normalY * (isCompact ? 10 : 14);
  } else {
    lx = pt.x;
    ly = pt.y + pt.normalY * (isCompact ? 34 : 49);
  }

  // Clamp neatly inside canvas bounds
  lx = Math.max(boxW / 2 + 8, Math.min(canvasWidth - boxW / 2 - 8, lx));
  ly = Math.max(boxH / 2 + 8, Math.min(canvasHeight - boxH / 2 - 8, ly));

  drawRoundedRect(ctx, lx - boxW / 2, ly - boxH / 2, boxW, boxH, 6);
  ctx.fillStyle = palette.stopLabelBg;
  ctx.fill();
  ctx.strokeStyle =
    waitCount >= 18 ? "rgba(244, 63, 94, 0.65)" : palette.stopLabelBorder;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = palette.stopLabelText;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, lx, ly + 0.5);
  ctx.restore();
}

function drawAllHeadwayLinks(
  ctx: CanvasRenderingContext2D,
  geo: TrackGeometry,
  engine: BusSimulationEngine,
  buses: Bus[],
  theme: "dark" | "light",
  selectedBusId: string | null,
  isCompact: boolean
) {
  if (buses.length < 2) return;
  const ordered = [...buses].sort((a, b) => a.position - b.position);
  const ideal = engine.getIdealHeadwaySeconds();
  const innerOffset = isCompact ? 20 : 28; // cleanly inside the widened 2-lane inner curb

  for (let i = 0; i < ordered.length; i++) {
    const bus = ordered[i];
    const front = ordered[(i + 1) % ordered.length];

    const start = bus.position;
    let end = front.position;
    if (end <= start) end += TRACK_LENGTH;
    const span = end - start;
    if (span < 12) continue;

    // Trim slightly near bus centers so the link starts/ends cleanly beside the rings
    const trim = Math.min(14, span * 0.22);
    const segStart = start + trim;
    const segEnd = end - trim;
    if (segEnd <= segStart) continue;

    // Dynamic color coding: Red = bunching risk, Cyan = balanced, Amber = wide gap
    const isBunching = bus.headwayFront < ideal * 0.55;
    const isWide = bus.headwayFront > ideal * 1.45;
    const strokeColor = isBunching
      ? theme === "dark"
        ? "#EF4444"
        : "#DC2626"
      : isWide
        ? theme === "dark"
          ? "#F59E0B"
          : "#D97706"
        : theme === "dark"
          ? "#06B6D4"
          : "#0891B2";
    const isHighlighted = bus.id === selectedBusId;

    ctx.save();
    ctx.beginPath();
    const steps = Math.max(12, Math.round((segEnd - segStart) / 6));
    for (let s = 0; s <= steps; s++) {
      const pos = segStart + ((segEnd - segStart) * s) / steps;
      const pt = getTrackPoint(pos, geo);
      const x = pt.x - pt.normalX * innerOffset;
      const y = pt.y - pt.normalY * innerOffset;
      if (s === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = strokeColor;
    ctx.globalAlpha = isHighlighted ? 0.95 : 0.62;
    ctx.lineWidth = isHighlighted ? 2.6 : 1.75;
    ctx.setLineDash([5, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    // Midpoint pill badge showing live headway in seconds
    if (span >= 42) {
      const midPos = (start + end) / 2;
      const midPt = getTrackPoint(midPos, geo);
      const mx = midPt.x - midPt.normalX * (innerOffset + 4);
      const my = midPt.y - midPt.normalY * (innerOffset + 4);

      const label = `${bus.headwayFront.toFixed(1)}s`;
      ctx.font = "700 9.5px ui-monospace, SFMono-Regular, Menlo, monospace";
      const pw = ctx.measureText(label).width + 10;
      const ph = 16;

      drawRoundedRect(ctx, mx - pw / 2, my - ph / 2, pw, ph, 8);
      ctx.fillStyle =
        theme === "dark" ? "rgba(11, 18, 32, 0.92)" : "rgba(255, 255, 255, 0.94)";
      ctx.fill();
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = isHighlighted ? 1.5 : 1;
      ctx.stroke();

      ctx.fillStyle = strokeColor;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, mx, my + 0.5);
    }

    ctx.restore();
  }
}

function drawSelectedBusHeadwayIndicator(
  ctx: CanvasRenderingContext2D,
  geo: TrackGeometry,
  selected: Bus,
  engine: BusSimulationEngine
) {
  const ordered = [...engine.buses].sort((a, b) => a.position - b.position);
  const idx = ordered.findIndex((b) => b.id === selected.id);
  if (idx === -1) return;
  const front = ordered[(idx + 1) % ordered.length];

  const start = selected.position;
  let end = front.position;
  if (end <= start) end += TRACK_LENGTH;

  ctx.save();
  traceTrackSegment(ctx, geo, start, end, 40);
  ctx.strokeStyle = "rgba(56, 189, 248, 0.55)";
  ctx.lineWidth = 5;
  ctx.setLineDash([5, 5]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

function drawBus(
  ctx: CanvasRenderingContext2D,
  geo: TrackGeometry,
  bus: Bus,
  animTime: number,
  palette: Palette,
  isSelected: boolean,
  isCompact: boolean
) {
  const pt = getTrackPoint(bus.position, geo);
  // Lateral shift across the 2-lane corridor (+9px = Outer Bus-Bay Lane, -9px = Inner Passing Lane)
  const laneShift = bus.laneOffset * (isCompact ? 6.5 : 9);
  const bx = pt.x + pt.normalX * laneShift;
  const by = pt.y + pt.normalY * laneShift;

  ctx.save();
  ctx.translate(bx, by);

  // 1. Status Ring (Jam = Red Hazard, Overtaking = Cyan Express, Moving = Emerald, Boarding = Sky Blue, Holding = Amber/Red pulse)
  if (bus.jamTimer > 0) {
    const pulsePhase = (animTime * 3.0) % 1;
    const pulseRadius = 15 + pulsePhase * 15;
    const pulseAlpha = (1 - pulsePhase) * 0.85;

    ctx.beginPath();
    ctx.arc(0, 0, pulseRadius, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(239, 68, 68, ${pulseAlpha.toFixed(3)})`;
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(239, 68, 68, 0.28)";
    ctx.fill();
    ctx.strokeStyle = "#ef4444";
    ctx.lineWidth = 2.8;
    ctx.stroke();
  } else if (bus.isOvertaking && bus.state === "MOVING") {
    ctx.beginPath();
    ctx.arc(0, 0, isSelected ? 18 : 15.5, 0, Math.PI * 2);
    ctx.strokeStyle = "#06B6D4";
    ctx.lineWidth = isSelected ? 3 : 2.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, 15.5, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(6, 182, 212, 0.20)";
    ctx.fill();
  } else if (bus.state === "MOVING") {
    ctx.beginPath();
    ctx.arc(0, 0, isSelected ? 18 : 15, 0, Math.PI * 2);
    ctx.strokeStyle = "#10b981";
    ctx.lineWidth = isSelected ? 3 : 2.25;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(16, 185, 129, 0.14)";
    ctx.fill();
  } else if (bus.state === "BOARDING") {
    // Base Sky Blue ring
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(56, 189, 248, 0.3)";
    ctx.lineWidth = 3;
    ctx.stroke();

    // Progress arc
    const progress =
      bus.stateTotalDuration > 0
        ? 1 - Math.max(0, bus.stateTimer) / bus.stateTotalDuration
        : 1;
    ctx.beginPath();
    ctx.arc(
      0,
      0,
      17,
      -Math.PI / 2,
      -Math.PI / 2 + Math.PI * 2 * Math.min(1, Math.max(0.05, progress))
    );
    ctx.strokeStyle = "#0ea5e9";
    ctx.lineWidth = 3.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(14, 165, 233, 0.16)";
    ctx.fill();
  } else {
    // HOLDING: Amber/Red pulsing ring
    const pulsePhase = (animTime * 2.2) % 1;
    const pulseRadius = 16 + pulsePhase * 13;
    const pulseAlpha = (1 - pulsePhase) * 0.75;

    // Expanding outer radar pulse
    ctx.beginPath();
    ctx.arc(0, 0, pulseRadius, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(239, 68, 68, ${pulseAlpha.toFixed(3)})`;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Inner bright amber/red ring
    const osc = 0.5 + 0.5 * Math.sin(animTime * 7);
    ctx.beginPath();
    ctx.arc(0, 0, 17.5, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(245, 158, 11, 0.22)";
    ctx.fill();
    ctx.strokeStyle = osc > 0.5 ? "#f59e0b" : "#ef4444";
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  // 2. Directional Vector Bus Icon
  ctx.save();
  ctx.rotate(pt.angle);

  const busLen = isCompact ? 17 : 20.5;
  const busWid = isCompact ? 8.8 : 10.5;

  // Chassis
  drawRoundedRect(ctx, -busLen / 2, -busWid / 2, busLen, busWid, 3.2);
  ctx.fillStyle = palette.busBody;
  ctx.fill();
  ctx.strokeStyle = palette.busStroke;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Status-tinted roof stripe
  const stripeColor =
    bus.isOvertaking && bus.state === "MOVING"
      ? "#06B6D4"
      : bus.state === "MOVING"
        ? "#10b981"
        : bus.state === "BOARDING"
          ? "#0ea5e9"
          : "#f59e0b";
  drawRoundedRect(ctx, -busLen / 2 + 3, -busWid / 2 + 2.5, 10, busWid - 5, 1.5);
  ctx.fillStyle = stripeColor;
  ctx.fill();

  // Front windshield (right side = direction of travel)
  drawRoundedRect(ctx, busLen / 2 - 5.2, -busWid / 2 + 1.8, 3.6, busWid - 3.6, 1.2);
  ctx.fillStyle = palette.busWindshield;
  ctx.fill();

  // Tiny directional headlight beams when moving
  if (bus.state === "MOVING") {
    ctx.fillStyle = "rgba(253, 224, 71, 0.85)";
    ctx.fillRect(busLen / 2 - 0.8, -busWid / 2 + 1.5, 1.6, 2);
    ctx.fillRect(busLen / 2 - 0.8, busWid / 2 - 3.5, 1.6, 2);
  }
  ctx.restore();

  // 3. Bus Short Label Tag on the INNER side of the track loop (facing inward, zero overlap with outer stop labels)
  ctx.font = isCompact
    ? "700 7.5px ui-monospace, SFMono-Regular, Menlo, monospace"
    : "700 8.5px ui-monospace, SFMono-Regular, Menlo, monospace";
  const badgeText = isCompact ? bus.fleetNumber : bus.id;
  const idW = ctx.measureText(badgeText).width + (isCompact ? 7 : 9);
  const idH = isCompact ? 12.5 : 14.5;

  let tagOffsetX: number;
  let tagOffsetY: number;
  if (Math.abs(pt.normalX) > 0.35) {
    const inwardDir = pt.normalX > 0 ? -1 : 1;
    tagOffsetX = inwardDir * ((isCompact ? 16 : 21) + idW / 2);
    tagOffsetY = -pt.normalY * 10;
  } else {
    tagOffsetX = 0;
    tagOffsetY = -pt.normalY * (isCompact ? 20 : 26);
  }

  drawRoundedRect(
    ctx,
    tagOffsetX - idW / 2,
    tagOffsetY - idH / 2,
    idW,
    idH,
    4
  );
  ctx.fillStyle = isSelected ? "#06B6D4" : palette.busIdBg;
  ctx.fill();
  ctx.fillStyle = isSelected ? "#0f172a" : palette.busIdText;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(badgeText, tagOffsetX, tagOffsetY + 0.5);

  // 4. Jammed or Holding Countdown Badge (stacked neatly beside the inner bus label)
  if (bus.jamTimer > 0) {
    const jamText = `JAM ${bus.jamTimer.toFixed(1)}s`;
    ctx.font = "800 9.5px ui-monospace, SFMono-Regular, Menlo, monospace";
    const cw = ctx.measureText(jamText).width + 11;
    const bx = tagOffsetX;
    const by = tagOffsetY - 17;

    drawRoundedRect(ctx, bx - cw / 2, by - 8.5, cw, 17, 8.5);
    ctx.fillStyle = "#991b1b";
    ctx.fill();
    ctx.strokeStyle = "#f87171";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = "#fee2e2";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(jamText, bx, by + 0.5);
  } else if (bus.state === "HOLDING") {
    const countdownText = `HOLD ${Math.max(0, bus.stateTimer).toFixed(1)}s`;
    ctx.font = "800 9.5px ui-monospace, SFMono-Regular, Menlo, monospace";
    const cw = ctx.measureText(countdownText).width + 11;
    const bx = tagOffsetX;
    const by = tagOffsetY - 17;

    drawRoundedRect(ctx, bx - cw / 2, by - 8.5, cw, 17, 8.5);
    ctx.fillStyle = "#b45309";
    ctx.fill();
    ctx.strokeStyle = "#fbbf24";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = "#fef3c7";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(countdownText, bx, by + 0.5);
  }

  ctx.restore();
}

function drawLiveGpsUnit(
  ctx: CanvasRenderingContext2D,
  geo: TrackGeometry,
  unit: LiveGpsUnit,
  animTime: number,
  isCompact: boolean
) {
  const pt = getTrackPoint(unit.trackPosition, geo);
  const pulse = (animTime * 2.4) % 1;

  ctx.save();
  ctx.translate(pt.x, pt.y);

  // Pulsing purple radar ring
  ctx.beginPath();
  ctx.arc(0, 0, 14 + pulse * 16, 0, Math.PI * 2);
  ctx.strokeStyle = `rgba(168, 85, 247, ${(1 - pulse) * 0.85})`;
  ctx.lineWidth = 2.6;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, 13, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(147, 51, 234, 0.28)";
  ctx.fill();
  ctx.strokeStyle = "#9333EA";
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Inner satellite marker dot
  ctx.beginPath();
  ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
  ctx.fillStyle = "#A855F7";
  ctx.fill();
  ctx.strokeStyle = "#FFFFFF";
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Pulsing purple "LIVE GPS" pill badge
  const label = isCompact ? "LIVE GPS" : `LIVE GPS • ${unit.busId}`;
  ctx.font = "800 8.5px ui-monospace, SFMono-Regular, Menlo, monospace";
  const bw = ctx.measureText(label).width + 12;
  const by = -24;

  drawRoundedRect(ctx, -bw / 2, by - 8, bw, 16, 8);
  ctx.fillStyle = "#7E22CE";
  ctx.fill();
  ctx.strokeStyle = "#D8B4FE";
  ctx.lineWidth = 1.1;
  ctx.stroke();

  ctx.fillStyle = "#FAF5FF";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, 0, by + 0.5);
  ctx.restore();
}
