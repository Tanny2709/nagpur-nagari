import { describe, expect, it } from "vitest";
import { ambienceLevels } from "./ambience";
import { composeSong, degreeHz, ragaAt } from "./radio";
import { resetWeather, stepWeather, weather, wetGrip } from "./weather";

describe("weather", () => {
  it("rain soaks the roads, which dry slowly after it stops, and wet roads grip less", () => {
    resetWeather("clear");
    expect(weather.wet).toBe(0);
    expect(wetGrip()).toBe(1);
    resetWeather("storm");
    expect(weather.rain).toBe(1);
    expect(weather.wet).toBe(1);
    expect(wetGrip()).toBeCloseTo(0.7);
    // The storm passes (forced): rain eases off within a minute, the roads take minutes to dry.
    weather.kind = "clear";
    for (let t = 0; t < 60; t += 0.1) stepWeather(0.1);
    expect(weather.rain).toBe(0);
    expect(weather.wet).toBeGreaterThan(0.6);
    for (let t = 0; t < 300; t += 0.1) stepWeather(0.1);
    expect(weather.wet).toBe(0);
  });

  it("moves on through spells, and keeps a forecast of the next three", () => {
    resetWeather(undefined);
    const seen = new Set<string>([weather.kind]);
    for (let t = 0; t < 3 * 3600; t += 1) {
      stepWeather(1);
      seen.add(weather.kind);
      expect(weather.next.length).toBe(3);
    }
    expect(seen.size).toBeGreaterThanOrEqual(3);
  });

  it("flashes lightning only in storms", () => {
    resetWeather("rain");
    let flashes = 0;
    for (let t = 0; t < 120; t += 0.1) (stepWeather(0.1), (flashes += weather.flash === 1 ? 1 : 0));
    expect(flashes).toBe(0);
    resetWeather("storm");
    for (let t = 0; t < 120; t += 0.1) (stepWeather(0.1), (flashes += weather.flash === 1 ? 1 : 0));
    expect(flashes).toBeGreaterThan(3);
  });
});

describe("the sound of a place", () => {
  const base = { vehicles: 0, people: 0, waterM: 200, parkM: 200, night: 0, rain: 0 };
  it("is busy on busy streets, lapping by the lake, with birds in parks by day and crickets by night", () => {
    const quiet = ambienceLevels(base);
    const market = ambienceLevels({ ...base, vehicles: 8, people: 12 });
    expect(market.traffic).toBeGreaterThan(quiet.traffic);
    expect(market.crowd).toBe(1);
    expect(ambienceLevels({ ...base, waterM: 10 }).water).toBeGreaterThan(0.8);
    expect(quiet.water).toBe(0);
    const park = ambienceLevels({ ...base, parkM: 0 });
    expect(park.birds).toBeGreaterThan(quiet.birds * 3);
    expect(park.crickets).toBe(0);
    expect(ambienceLevels({ ...base, parkM: 0, night: 1 }).birds).toBe(0);
    expect(ambienceLevels({ ...base, parkM: 0, night: 1 }).crickets).toBe(1);
    expect(ambienceLevels({ ...base, parkM: 0, rain: 1 }).birds).toBeLessThan(park.birds / 2);
  });
});

describe("the radio", () => {
  it("plays the raga of the hour on Raag Rang", () => {
    expect(ragaAt(6).name).toBe("Bhairav");
    expect(ragaAt(10).name).toBe("Bilawal");
    expect(ragaAt(15).name).toBe("Bhimpalasi");
    expect(ragaAt(19).name).toBe("Yaman");
    expect(ragaAt(23.5).name).toBe("Malkauns");
    expect(ragaAt(2).name).toBe("Malkauns");
    expect(composeSong("classical", 1, 19).title).toBe("Raag Yaman");
  });

  it("composes the same song from the same seed, in its scale and a sensible range", () => {
    const a = composeSong("filmi", 42);
    expect(composeSong("filmi", 42)).toEqual(a);
    expect(composeSong("filmi", 43)).not.toEqual(a);
    expect(a.melody.length).toBe(a.bars * a.beatsPerBar * 2);
    for (const style of ["filmi", "lofi", "classical"] as const)
      for (let seed = 0; seed < 20; seed++) {
        const s = composeSong(style, seed, 12);
        for (const n of s.melody) if (n !== null) expect(degreeHz(s, n, 1)).toBeLessThan(1600);
        expect(s.melody.some((n) => n !== null)).toBe(true);
      }
  });
});
