// The benchmark's numbers (?bench, Bench.tsx): frame times summed up per stop and overall, and a
// Markdown row for docs/perf-report.md. Pure, so tested.

export interface FrameSummary {
  frames: number;
  avgFps: number;
  medianFps: number;
  /** The fps of the slowest 1% of frames (frame time at the 99th percentile). */
  low1Fps: number;
  p95Ms: number;
  p99Ms: number;
  /** Share of frames slower than 33 ms (under 30 fps) and 50 ms (a visible hitch). */
  over33: number;
  over50: number;
}

const pct = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
const r1 = (n: number) => Math.round(n * 10) / 10;

export function summarize(frameMs: number[]): FrameSummary {
  if (!frameMs.length) return { frames: 0, avgFps: 0, medianFps: 0, low1Fps: 0, p95Ms: 0, p99Ms: 0, over33: 0, over50: 0 };
  const s = [...frameMs].sort((a, b) => a - b);
  const total = s.reduce((a, b) => a + b, 0);
  return {
    frames: s.length,
    avgFps: r1((1000 * s.length) / total),
    medianFps: r1(1000 / pct(s, 50)),
    low1Fps: r1(1000 / pct(s, 99)),
    p95Ms: r1(pct(s, 95)),
    p99Ms: r1(pct(s, 99)),
    over33: r1((100 * s.filter((m) => m > 33.4).length) / s.length),
    over50: r1((100 * s.filter((m) => m > 50).length) / s.length),
  };
}

export interface BenchReport {
  date: string;
  device: { ua: string; gpu?: string; cores?: number; memoryGB?: number; screen: string; touch: boolean };
  quality: string;
  area: string;
  /** Seconds from opening the page to the city round the start being ready. */
  loadS?: number;
  stops: (FrameSummary & { name: string; calls: number; triangles: number })[];
  overall: FrameSummary & { calls: number; triangles: number; heapMB?: number };
}

/** One row for the device table in docs/perf-report.md. */
export function markdownRow(r: BenchReport, deviceName = "?") {
  const o = r.overall;
  return `| ${deviceName} | ${r.device.gpu ?? "?"} | ${r.quality} | ${o.avgFps} | ${o.medianFps} | ${o.low1Fps} | ${o.p95Ms} | ${o.over50}% | ${o.calls} | ${Math.round(o.triangles / 1000)}k | ${r.loadS ?? "?"} s |`;
}
