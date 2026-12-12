// Street chatter (Phase 2 P5/P5b): people speak now and then as you pass, in friendly Vidarbha
// Marathi. Voice only — there are no floating text boxes over people (the user asked for the
// voices, not the boxes). The lines are generated (marathi.ts) so they don't repeat, and voiced
// with a synthesised voice (voices.ts; no recordings, no real words).

import { Group } from "three";
import { marathiLine } from "./marathi";
import { speak } from "./voices";

/** How often, on average, a new line starts (seconds). Fewer at night. */
export function chatterGap(hour: number): number {
  const night = hour < 6 || hour > 22;
  return night ? 7 : 2.5;
}

/** Only people within this of the camera chatter. */
export const CHATTER_RANGE_M = 22;

/**
 * Voices-only street chatter: every so often, someone near the camera says a short line. Kept as a
 * class with an (empty) group so Pedestrians can treat it like the old bubble pool.
 */
export class Bubbles {
  readonly group = new Group();
  private nextAt = 0;
  private busy = new Map<number, number>();

  constructor() {}

  update(nowS: number, hour: number, candidates: number[], infoOf: (walker: number) => { x: number; y: number; z: number; look: number } | undefined) {
    // Let a speaker "hold the floor" for a couple of seconds so lines don't stack on one person.
    for (const [w, until] of this.busy) if (nowS > until) this.busy.delete(w);
    if (nowS < this.nextAt || !candidates.length) return;
    this.nextAt = nowS + chatterGap(hour) * (0.5 + Math.random());
    const free = candidates.filter((w) => !this.busy.has(w));
    if (!free.length) return;
    const walker = free[Math.floor(Math.random() * free.length)];
    const info = infoOf(walker);
    if (!info) return;
    const line = marathiLine(Math.random, info.look === 1 ? "woman" : "man");
    speak(info.x, info.y + 1.6, info.z, line.voice, 2 + Math.floor(Math.random() * 3));
    this.busy.set(walker, nowS + 2.4);
  }

  dispose() {}
}
