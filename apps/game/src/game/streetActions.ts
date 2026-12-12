// Street interactions (Phase 2 P6), non-lethal with guardrails: shove people over and snatch a
// vehicle off the road, with a light police "heat" that busts you if it maxes out. No weapons, no
// blood, generic NPCs only, and nothing near a place of worship.

import { create } from "zustand";
import { toast } from "./progress";

/** Heat 0..100. Stars = ceil(heat / 34), so 1 star at a nudge, 3 near the top. */
export const useHeat = create<{ heat: number }>(() => ({ heat: 0 }));

const KNOCK_HEAT = 22;
const JACK_HEAT = 45;
const DECAY_PER_S = 6;
/** No heat added for this long after a crime counts as "lying low" starts the decay sooner. */
const BUST_COINS_FRACTION = 0.3;

let sinceCrime = 999;
let bustCooldown = 0;

/** Places where shoving and carjacking are off (guardrail): Deekshabhoomi always, plus every place
 * of worship citygen found (setWorshipZones, from map.json). */
export const NO_VIOLENCE_ZONES: { x: number; z: number; r: number; name: string }[] = [{ x: -1425.1, z: 2387.0, r: 130, name: "Deekshabhoomi" }];

/** Replace the worship zones with the ones from the loaded area (flat [x, z, radius, ...]). */
export function setWorshipZones(flat: number[] | undefined) {
  NO_VIOLENCE_ZONES.length = 0;
  NO_VIOLENCE_ZONES.push({ x: -1425.1, z: 2387.0, r: 130, name: "Deekshabhoomi" });
  for (let k = 0; k + 2 < (flat?.length ?? 0); k += 3) NO_VIOLENCE_ZONES.push({ x: flat![k], z: flat![k + 1], r: flat![k + 2], name: "a place of worship" });
}

export function violenceAllowed(x: number, z: number): { ok: boolean; why?: string } {
  for (const zone of NO_VIOLENCE_ZONES) if (Math.hypot(zone.x - x, zone.z - z) < zone.r) return { ok: false, why: `Not near ${zone.name}` };
  return { ok: true };
}

export function addHeat(n: number) {
  sinceCrime = 0;
  useHeat.setState((s) => ({ heat: Math.min(100, s.heat + n) }));
}
export const knockHeat = () => addHeat(KNOCK_HEAT);
export const jackHeat = () => addHeat(JACK_HEAT);

/** Advance the heat each frame. Decays when you lie low; busts you (coins) if it hits the top. */
export function stepHeat(dt: number, coins: number, loseCoins: (n: number) => void) {
  sinceCrime += dt;
  bustCooldown = Math.max(0, bustCooldown - dt);
  const s = useHeat.getState();
  if (s.heat >= 100 && bustCooldown <= 0) {
    const fine = Math.ceil(coins * BUST_COINS_FRACTION);
    loseCoins(fine);
    toast(`Police caught you! Lost ${fine} coins.`, 4);
    useHeat.setState({ heat: 20 });
    bustCooldown = 8;
    return;
  }
  // Lie low (no crime for 3 s) and it cools faster.
  if (sinceCrime > 3 && s.heat > 0) useHeat.setState({ heat: Math.max(0, s.heat - DECAY_PER_S * dt) });
}

export const stars = (heat: number) => Math.min(3, Math.ceil(heat / 34));
