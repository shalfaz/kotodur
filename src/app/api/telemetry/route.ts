import { NextRequest, NextResponse } from "next/server";

export type DriverCommand = "PROCEED" | "HOLD" | "LEAPFROG";

export interface LiveGpsUnit {
  busId: string;
  lat: number;
  lng: number;
  speedKmh: number;
  trackPosition: number; // 0..1000 along Mirpur-10 <-> Motijheel loop
  command: DriverCommand;
  holdSeconds: number;
  reason: string;
  source: "real_gps" | "simulated_gps";
  lastSeen: number;
}

const STALE_TTL_MS = 25_000;

// Persist in-memory telemetry store across Next.js dev HMR reloads
const globalForTelemetry = globalThis as unknown as {
  __kotodurLiveUnits?: Map<string, LiveGpsUnit>;
};

function getStore(): Map<string, LiveGpsUnit> {
  if (!globalForTelemetry.__kotodurLiveUnits) {
    globalForTelemetry.__kotodurLiveUnits = new Map<string, LiveGpsUnit>();
  }
  return globalForTelemetry.__kotodurLiveUnits;
}

function pruneStaleUnits(store: Map<string, LiveGpsUnit>): LiveGpsUnit[] {
  const now = Date.now();
  for (const [id, unit] of store.entries()) {
    if (now - unit.lastSeen > STALE_TTL_MS) {
      store.delete(id);
    }
  }
  return Array.from(store.values());
}

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const store = getStore();
  const isStream = req.nextUrl.searchParams.get("stream") === "1";

  if (isStream) {
    const encoder = new TextEncoder();
    let timer: ReturnType<typeof setInterval> | null = null;

    const stream = new ReadableStream({
      start(controller) {
        const push = () => {
          try {
            const units = pruneStaleUnits(store);
            const payload = JSON.stringify({
              units,
              serverTime: Date.now(),
            });
            controller.enqueue(encoder.encode(`data: ${payload}\n\n`));
          } catch {
            if (timer) clearInterval(timer);
          }
        };

        push();
        timer = setInterval(push, 700);
      },
      cancel() {
        if (timer) clearInterval(timer);
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  }

  const units = pruneStaleUnits(store);
  return NextResponse.json({
    units,
    serverTime: Date.now(),
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const store = getStore();
    const type = body?.type as string | undefined;

    if (type === "disconnect" && typeof body.busId === "string") {
      store.delete(body.busId);
      return NextResponse.json({ ok: true });
    }

    if (type === "command" && typeof body.busId === "string") {
      const existing = store.get(body.busId);
      if (existing) {
        existing.command =
          body.command === "HOLD" || body.command === "LEAPFROG"
            ? body.command
            : "PROCEED";
        existing.holdSeconds =
          typeof body.holdSeconds === "number" ? body.holdSeconds : 0;
        existing.reason =
          typeof body.reason === "string" ? body.reason : "Corridor clear";
        store.set(body.busId, existing);
      }
      return NextResponse.json({ ok: true, unit: existing ?? null });
    }

    // Default: "gps_ping" from /driver smartphone or indoor simulator
    const busId =
      typeof body.busId === "string" && body.busId.trim()
        ? body.busId.trim().slice(0, 24)
        : "Live-GPS-01";
    const prev = store.get(busId);
    const lat = typeof body.lat === "number" ? body.lat : 23.7772;
    const lng = typeof body.lng === "number" ? body.lng : 90.3821;
    const speedKmh = typeof body.speedKmh === "number" ? body.speedKmh : 18;
    const trackPosition =
      typeof body.trackPosition === "number"
        ? ((body.trackPosition % 1000) + 1000) % 1000
        : prev?.trackPosition ?? 120;
    const source =
      body.source === "real_gps" ? "real_gps" : "simulated_gps";

    const updated: LiveGpsUnit = {
      busId,
      lat,
      lng,
      speedKmh,
      trackPosition,
      command: prev?.command ?? "PROCEED",
      holdSeconds: prev?.holdSeconds ?? 0,
      reason: prev?.reason ?? "Synced with KotoDur Control Server",
      source,
      lastSeen: Date.now(),
    };

    store.set(busId, updated);
    return NextResponse.json({ ok: true, unit: updated });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid telemetry payload" },
      { status: 400 }
    );
  }
}
