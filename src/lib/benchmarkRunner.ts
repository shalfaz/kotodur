import {
  BusSimulationEngine,
  ControlMode,
  SimulationConfig,
} from "@/lib/simulationEngine";

export interface BenchmarkModeResult {
  mode: ControlMode;
  label: string;
  meanWaitSeconds: number;
  p95WaitSeconds: number;
  bunchingFrequencyPct: number;
  fleetEfficiencyPct: number;
  avgHeadwayCvPct: number;
  totalServed: number;
  transfersSynced: number;
}

export interface BenchmarkReport {
  cycles: number;
  generatedAt: string;
  passengerDemand: number;
  multiCorridorEnabled: boolean;
  results: BenchmarkModeResult[];
}

function computePercentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)
  );
  return sorted[idx];
}

/**
 * Executes a non-blocking 1,000-cycle headless Monte Carlo benchmark comparing
 * Uncontrolled, Heuristic Control, and Q-Learning RL across identical demand/jam conditions.
 */
export async function runMonteCarloBenchmark(
  baseConfig: Partial<SimulationConfig>,
  cycles = 1000,
  onProgress?: (pct: number) => void
): Promise<BenchmarkReport> {
  const modes: Array<{ mode: ControlMode; label: string }> = [
    { mode: "uncontrolled", label: "Uncontrolled (Chaos)" },
    { mode: "heuristic", label: "Heuristic Control (Formula)" },
    { mode: "rl", label: "Q-Learning RL (Adaptive)" },
  ];

  const engines = modes.map(
    (m) =>
      new BusSimulationEngine({
        ...baseConfig,
        controlMode: m.mode,
        isAiControlEnabled: m.mode !== "uncontrolled",
        speedMultiplier: 1,
      })
  );

  const waitSamples: number[][] = modes.map(() => []);
  const cvSamples: number[][] = modes.map(() => []);
  const bunchedSteps: number[] = modes.map(() => 0);

  const chunkSize = 100;
  const dtPerCycle = 0.25; // 1,000 cycles = 250 simulated seconds per mode

  for (let start = 0; start < cycles; start += chunkSize) {
    const end = Math.min(cycles, start + chunkSize);
    for (let step = start; step < end; step++) {
      // Inject a mid-run traffic jam at cycle 350 to test shockwave recovery
      if (step === 350) {
        for (const eng of engines) {
          eng.injectTrafficJam(8);
        }
      }

      for (let i = 0; i < engines.length; i++) {
        engines[i].step(dtPerCycle);
        const m = engines[i].getMetrics();
        waitSamples[i].push(m.avgWaitTime);
        cvSamples[i].push(m.headwayCv);
        if (m.bunchedPairs >= 1) {
          bunchedSteps[i] += 1;
        }
      }
    }

    onProgress?.(Math.round((end / cycles) * 100));
    // Yield to browser event loop so 60fps canvas & UI remain completely smooth
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  const results: BenchmarkModeResult[] = modes.map((m, i) => {
    const waits = waitSamples[i];
    const sortedWaits = [...waits].sort((a, b) => a - b);
    const meanWait =
      waits.reduce((s, v) => s + v, 0) / Math.max(1, waits.length);
    const p95Wait = computePercentile(sortedWaits, 95);
    const bunchingFreq = (bunchedSteps[i] / Math.max(1, cycles)) * 100;
    const avgCv =
      cvSamples[i].reduce((s, v) => s + v, 0) / Math.max(1, cvSamples[i].length);
    const finalMetrics = engines[i].getMetrics();
    const hub = engines[i].getHubTelemetry();

    // Composite Fleet Efficiency % combining headway uniformity & low bunching
    const stabilityPart = Math.max(0, 100 - avgCv * 0.75);
    const bunchingPart = Math.max(0, 100 - bunchingFreq);
    const fleetEfficiencyPct = Math.round(
      Math.min(100, Math.max(0, stabilityPart * 0.6 + bunchingPart * 0.4))
    );

    return {
      mode: m.mode,
      label: m.label,
      meanWaitSeconds: Number(meanWait.toFixed(2)),
      p95WaitSeconds: Number(p95Wait.toFixed(2)),
      bunchingFrequencyPct: Number(bunchingFreq.toFixed(1)),
      fleetEfficiencyPct,
      avgHeadwayCvPct: Number(avgCv.toFixed(1)),
      totalServed: finalMetrics.totalServed,
      transfersSynced: hub.transfersSynced,
    };
  });

  return {
    cycles,
    generatedAt: new Date().toISOString(),
    passengerDemand: baseConfig.passengerDemand ?? 1.0,
    multiCorridorEnabled: baseConfig.multiCorridorEnabled ?? true,
    results,
  };
}

export function benchmarkReportToCsv(report: BenchmarkReport): string {
  const headers = [
    "Control Mode",
    "Mean Wait Time (s)",
    "P95 Wait Time (s)",
    "Bunching Frequency (%)",
    "Fleet Efficiency (%)",
    "Avg Headway CV (%)",
    "Total Passengers Served",
    "Farmgate Transfers Synced",
  ];
  const rows = report.results.map((r) => [
    `"${r.label}"`,
    r.meanWaitSeconds,
    r.p95WaitSeconds,
    r.bunchingFrequencyPct,
    r.fleetEfficiencyPct,
    r.avgHeadwayCvPct,
    r.totalServed,
    r.transfersSynced,
  ]);
  return [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
}
