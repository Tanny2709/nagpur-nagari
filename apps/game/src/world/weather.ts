// Weather: spells of clear, hazy, cloudy, rainy or stormy weather, a few game hours each, picked
// at random (seeded) and eased between. The sky, fog, rain, wet roads, grip and sound read the
// eased values below. One game hour is one real minute (sky.ts).
//
// The mix of weathers is a game choice, not Nagpur's climate: the game has no calendar, so it
// can't follow the monsoon. TODO-VERIFY if seasons are added: Nagpur's rain falls mostly from
// June to September.

import { WEATHER } from "../debug";
import { mulberry32 } from "../game/math";

export type WeatherKind = "clear" | "hazy" | "cloudy" | "rain" | "storm";

/** Cloud cover and rain (0..1) each kind settles to. */
const KINDS: Record<WeatherKind, { cloud: number; rain: number; haze: number; weight: number; label: string }> = {
  clear: { cloud: 0, rain: 0, haze: 0, weight: 0.42, label: "Clear" },
  hazy: { cloud: 0.15, rain: 0, haze: 1, weight: 0.15, label: "Hazy" },
  cloudy: { cloud: 0.7, rain: 0, haze: 0.2, weight: 0.2, label: "Cloudy" },
  rain: { cloud: 0.85, rain: 0.55, haze: 0.4, weight: 0.16, label: "Rain" },
  storm: { cloud: 1, rain: 1, haze: 0.6, weight: 0.07, label: "Thunderstorm" },
};
export const WEATHER_LABEL = (k: WeatherKind) => KINDS[k].label;

/** A spell lasts this many game hours (real minutes), give or take. */
const SPELL_MIN_H = 3;
const SPELL_MAX_H = 7;
/** Seconds for cloud and rain to move all the way from one spell's level to the next. */
const EASE_S = 50;
/** Seconds of heavy rain to soak the roads, and of dry weather to dry them. */
const SOAK_S = 30;
const DRY_S = 240;

export interface Spell {
  kind: WeatherKind;
  /** Game hours it lasts. */
  hours: number;
}

/** The eased state everything reads. */
export const weather = {
  kind: "clear" as WeatherKind,
  cloud: 0,
  rain: 0,
  haze: 0,
  /** How wet the roads are, 0..1: rises in rain, dries slowly after. */
  wet: 0,
  /** Brightness of a lightning flash, 0..1 (storms only). */
  flash: 0,
  /** Game hours left in this spell, and the ones queued after it (for the phone's forecast). */
  left: 0,
  next: [] as Spell[],
};

const rand = mulberry32(2026);

function pick(): Spell {
  let r = rand();
  let kind: WeatherKind = "clear";
  for (const [k, v] of Object.entries(KINDS) as [WeatherKind, (typeof KINDS)[WeatherKind]][]) {
    if (r < v.weight) {
      kind = k;
      break;
    }
    r -= v.weight;
  }
  return { kind, hours: SPELL_MIN_H + rand() * (SPELL_MAX_H - SPELL_MIN_H) };
}

/** Starts the weather afresh: the ?weather= kind for good, or a random first spell. */
export function resetWeather(fixed: WeatherKind | undefined = WEATHER) {
  const first = fixed ? { kind: fixed, hours: Infinity } : pick();
  const k = KINDS[first.kind];
  Object.assign(weather, { kind: first.kind, cloud: k.cloud, rain: k.rain, haze: k.haze, wet: k.rain > 0 ? 1 : 0, flash: 0, left: first.hours, next: fixed ? [] : [pick(), pick(), pick()] });
}
resetWeather();

let flashIn = 8;

/** Advances the weather by dt real seconds (dt / 60 game hours). */
export function stepWeather(dt: number) {
  weather.left -= dt / 60;
  if (weather.left <= 0 && weather.next.length) {
    const s = weather.next.shift()!;
    weather.next.push(pick());
    weather.kind = s.kind;
    weather.left = s.hours;
  }
  const k = KINDS[weather.kind];
  const ease = (v: number, to: number, s = EASE_S) => v + Math.max(-dt / s, Math.min(dt / s, to - v));
  weather.cloud = ease(weather.cloud, k.cloud);
  // Rain waits for the clouds, and stops before they clear.
  weather.rain = ease(weather.rain, weather.cloud > k.cloud - 0.1 ? k.rain : 0, EASE_S / 2);
  weather.haze = ease(weather.haze, k.haze);
  weather.wet = Math.max(0, Math.min(1, weather.wet + (weather.rain > 0.05 ? (weather.rain * dt) / SOAK_S : -dt / DRY_S)));
  // Lightning: a flash every 6 to 20 s in a storm, fading in a fraction of a second.
  weather.flash = Math.max(0, weather.flash - dt * 4);
  if (weather.kind === "storm" && weather.rain > 0.7 && (flashIn -= dt) <= 0) {
    weather.flash = 1;
    flashIn = 6 + rand() * 14;
  }
}

/** The tyres' grip on wet roads, as a share of dry grip. TODO-VERIFY: a rule of thumb. */
export function wetGrip() {
  return 1 - 0.3 * weather.wet;
}
