import { describe, expect, it } from "vitest";
import { DWELL_S, HEADWAY_S, LINE_SPEED, Run, runningTracks, Track, trainsOut } from "./track";

// Two parallel tracks 4 m apart running north (-z), 2 km long.
const line = (x: number) => Array.from({ length: 201 }, (_, i) => [x, 10, -i * 10]).flat();

describe("metro", () => {
  it("measures and interpolates a track", () => {
    const t = new Track(Float64Array.from(line(0)));
    expect(t.length).toBeCloseTo(2000);
    const p = t.at(15);
    expect(p.z).toBeCloseTo(-15);
    expect(p.heading).toBeCloseTo(Math.PI); // heading π faces north
    expect(t.nearest(3, -503).s).toBeCloseTo(500);
  });

  it("runs trains on the left-hand track", () => {
    // x = 0 is west of x = 4. Northbound (heading π), left is west: so x = 0 runs north, x = 4 south.
    const [w, e] = runningTracks([line(0), line(4)]);
    expect(w.at(100).heading).toBeCloseTo(Math.PI);
    expect(Math.abs(e.at(100).heading)).toBeLessThan(1e-6);
    // Given the other way round, the same answer.
    const [w2] = runningTracks([
      line(0)
        .reverse()
        .map((_, i, a) => a[a.length - 1 - i]),
      line(4),
    ]);
    expect(w2.at(100).heading).toBeCloseTo(Math.PI);
  });

  it("stops at each station for the dwell, and keeps to line speed between", () => {
    const run = new Run(2000, [700, 1400]);
    // Standing at the first stop for about DWELL_S.
    const at = Array.from({ length: run.duration + 1 }, (_, t) => run.at(t));
    const stopped = at.filter((s) => Math.abs(s - 700) < 0.01).length;
    expect(stopped).toBeGreaterThanOrEqual(DWELL_S - 1);
    expect(stopped).toBeLessThanOrEqual(DWELL_S + 2);
    for (let t = 1; t < at.length; t++) expect(at[t] - at[t - 1]).toBeLessThanOrEqual(LINE_SPEED + 0.01);
    expect(at.at(-1)).toBeCloseTo(2000, 0);
    // Never goes backwards.
    for (let t = 1; t < at.length; t++) expect(at[t]).toBeGreaterThanOrEqual(at[t - 1]);
  });

  it("puts trains out on the timetable, and fewer at night", () => {
    const duration = 600;
    // 15:00 (900 service seconds): a train every HEADWAY_S over the last 600 s.
    expect(trainsOut(15 * 60, duration).length).toBe(Math.ceil(duration / HEADWAY_S));
    // 05:00: no departures since 22:00 (a run takes 10 game hours, so the last is still out).
    expect(trainsOut(5 * 60, duration).length).toBeLessThan(2);
    // Each train is a departure's age.
    for (const tau of trainsOut(600, duration)) expect(tau).toBeLessThan(duration);
  });
});
