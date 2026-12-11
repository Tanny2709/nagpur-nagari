// What the street simulations share each frame: the traffic (for walkers judging a gap or a
// light) and everyone on a crossing (for vehicles to brake for).

import type { TrafficSim } from "./trafficSim";

export const street: { traffic?: TrafficSim; blockers: number[] } = { blockers: [] };
