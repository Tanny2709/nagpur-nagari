// The benchmark's progress and, at the end, its report with a button to copy it (?bench).

import { useState } from "react";
import { markdownRow } from "../game/bench";
import { useBench } from "../game/BenchRunner";

export function BenchReportView() {
  const { status, report } = useBench();
  const [copied, setCopied] = useState(false);
  if (!report)
    return (
      <div className="bench-status" data-testid="bench-status">
        Benchmark · {status}
      </div>
    );
  const o = report.overall;
  const text = `${markdownRow(report, "DEVICE NAME")}\n\n${JSON.stringify(report, null, 1)}`;
  return (
    <div className="bench-report" data-testid="bench-report" role="dialog" aria-label="Benchmark report">
      <h2>Benchmark report</h2>
      <p>
        {report.quality} quality · {report.area} · {report.device.gpu ?? "GPU unknown"} · {report.device.screen}
      </p>
      <table>
        <thead>
          <tr>
            <th>Stop</th>
            <th>avg fps</th>
            <th>1% low</th>
            <th>p95 ms</th>
            <th>&gt;50 ms</th>
            <th>calls</th>
          </tr>
        </thead>
        <tbody>
          {report.stops.map((s) => (
            <tr key={s.name}>
              <td>{s.name}</td>
              <td>{s.avgFps}</td>
              <td>{s.low1Fps}</td>
              <td>{s.p95Ms}</td>
              <td>{s.over50}%</td>
              <td>{s.calls}</td>
            </tr>
          ))}
          <tr className="total">
            <td>All</td>
            <td>{o.avgFps}</td>
            <td>{o.low1Fps}</td>
            <td>{o.p95Ms}</td>
            <td>{o.over50}%</td>
            <td>{o.calls}</td>
          </tr>
        </tbody>
      </table>
      <p className="hint">
        Loaded in {report.loadS ?? "?"} s{o.heapMB ? ` · JS heap ${o.heapMB} MB` : ""}. Copy this into docs/perf-report.md with the device's name.
      </p>
      <button
        onClick={() => {
          void navigator.clipboard?.writeText(text).then(() => setCopied(true));
        }}
      >
        {copied ? "Copied" : "Copy report"}
      </button>
      <textarea readOnly value={text} rows={4} aria-label="Report text" />
    </div>
  );
}
