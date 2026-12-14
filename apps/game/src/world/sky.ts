// Time of day: sky, fog and light colours from keyframes, and how dark it is (`night`, 0..1),
// which lights windows, shops, signs and street lights. One game hour passes per real minute.

import { Color, Vector3 } from "three";

export const GAME_MINUTES_PER_SECOND = 1;
/** Late afternoon: golden light, with dusk a couple of minutes in. */
export const START_HOUR = 16.5;

interface Key {
  hour: number;
  sky: string;
  hemi: number;
  sun: number;
  sunColor: string;
  night: number;
}

// Nagpur is at 21° N: the sun rises around 6 and sets around 18 to 19 through the year.
const KEYS: Key[] = [
  { hour: 0, sky: "#141d36", hemi: 0.8, sun: 0.3, sunColor: "#9fb4ff", night: 1 },
  { hour: 5, sky: "#1f2848", hemi: 0.85, sun: 0.3, sunColor: "#9fb4ff", night: 1 },
  { hour: 6, sky: "#e9a77c", hemi: 1.0, sun: 0.9, sunColor: "#ffb27a", night: 0.5 },
  { hour: 7, sky: "#f2d3a2", hemi: 1.4, sun: 2.0, sunColor: "#ffd9a8", night: 0 },
  { hour: 12, sky: "#f2d3a2", hemi: 1.6, sun: 2.2, sunColor: "#ffe2b8", night: 0 },
  { hour: 17, sky: "#f2c690", hemi: 1.5, sun: 2.0, sunColor: "#ffd29a", night: 0 },
  { hour: 18, sky: "#e88a5a", hemi: 1.0, sun: 1.1, sunColor: "#ff9a5a", night: 0.35 },
  { hour: 19, sky: "#3a3658", hemi: 0.85, sun: 0.4, sunColor: "#8f8fd0", night: 0.9 },
  { hour: 20, sky: "#18213a", hemi: 0.8, sun: 0.3, sunColor: "#9fb4ff", night: 1 },
  { hour: 24, sky: "#141d36", hemi: 0.8, sun: 0.3, sunColor: "#9fb4ff", night: 1 },
];

export interface Sky {
  sky: Color;
  hemi: number;
  sun: number;
  sunColor: Color;
  /** Direction towards the sun by day, the moon by night (unit, y up). */
  sunDir: Vector3;
  night: number;
}

const wrap = (h: number) => ((h % 24) + 24) % 24;

export function skyAt(hour: number, out?: Sky): Sky {
  const h = wrap(hour);
  let k = 0;
  while (KEYS[k + 1].hour <= h && k < KEYS.length - 2) k++;
  const a = KEYS[k], b = KEYS[k + 1];
  const t = (h - a.hour) / (b.hour - a.hour);
  const lerp = (x: number, y: number) => x + (y - x) * t;
  const o = out ?? { sky: new Color(), hemi: 0, sun: 0, sunColor: new Color(), sunDir: new Vector3(), night: 0 };
  o.sky.set(a.sky).lerp(new Color(b.sky), t);
  o.sunColor.set(a.sunColor).lerp(new Color(b.sunColor), t);
  o.hemi = lerp(a.hemi, b.hemi);
  o.sun = lerp(a.sun, b.sun);
  o.night = lerp(a.night, b.night);
  // Sun from the east at 6 to the west at 18, highest at noon (a little south, at 21° N).
  const day = (h - 6) / 12;
  if (day > 0 && day < 1) {
    const el = Math.sin(day * Math.PI) * (Math.PI / 2 - 0.3) + 0.08;
    const az = Math.PI * day; // east (+x) at sunrise to west (-x) at sunset
    o.sunDir.set(Math.cos(az) * Math.cos(el), Math.sin(el), 0.35 * Math.cos(el)).normalize();
  } else o.sunDir.set(-0.3, 0.9, -0.3).normalize(); // moonlight from high up
  return o;
}

/** The clock everything reads: hours, 0..24. */
export const dayClock = { hour: START_HOUR };

/** The sky's colour as drawn (weather included), for wet roads to reflect (materials.ts). */
export const skyUniform = { value: new Color("#f2d3a2") };

/** Shared by the facade shader (cityNight) and the street lights. */
export const nightUniform = { value: skyAt(START_HOUR).night };

// Live sun state — updated every frame by DayNight.tsx for shadow CSM and env maps.
export const liveSunDir = new Vector3(0, 1, 0);
export const liveSunColor = new Color("#ffe2b8");
export const liveSunIntensity = { value: 2.2 };

export function formatClock(hour: number): string {
  const h = wrap(hour);
  const m = Math.floor((h % 1) * 60);
  return `${String(Math.floor(h)).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
