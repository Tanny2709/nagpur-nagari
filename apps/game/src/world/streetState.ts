// What the street simulations share each frame: the traffic (for walkers judging a gap or a
// light), everyone on a crossing (for vehicles to brake for), and for the player to glance at,
// the walkers and the last horn.

import type { TrafficSim } from "./trafficSim";
import type { WalkSim } from "./walkSim";

export const street: {
  traffic?: TrafficSim;
  walkers?: WalkSim;
  blockers: number[];
  /** Where and when (performance.now() ms) the last horn within earshot sounded. */
  lastHonk?: { x: number; y: number; z: number; at: number };
  /** How busy it is round the camera, for the ambient sound: the sum over vehicles (people) of
   * 1 - distance / BUSY_M, for those within it. */
  busy: { vehicles: number; people: number };
} = { blockers: [], busy: { vehicles: 0, people: 0 } };

export const BUSY_M = 70;
