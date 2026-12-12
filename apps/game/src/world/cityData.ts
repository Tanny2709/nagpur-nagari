// The city's JSON files (citygen output), fetched once per area and shared: the traffic, the
// walkers, the map and the GPS all read the same road graph. Treat what comes back as read-only.

import type { MetroFile } from "./metro/track";
import type { PropsFile } from "./Props";
import type { RoadGraph } from "./trafficSim";
import type { WalkGraph } from "./walkSim";

/** Water and park outlines, and named lakes and parks (tools/citygen/src/mapdata.ts). */
export interface MapFile {
  version: 1;
  /** Rings of [x, z, x, z, ...]: outer rings and holes together, for the even-odd rule. */
  water: number[][];
  park: number[][];
  labels: { name: string; kind: "water" | "park"; x: number; z: number }[];
  /** Places of worship: flat [x, z, radius] (P6 guardrail; absent before Phase 2). */
  worship?: number[];
}

interface Files {
  "roadgraph.json": RoadGraph;
  "walkgraph.json": WalkGraph;
  "metro.json": MetroFile;
  "map.json": MapFile;
  /** Parked vehicles too ([x, z, heading, kind], vehicles/ParkedVehicles.tsx). */
  "props.json": PropsFile & { parked?: number[] };
  /** Named shops you can enter: { shops: [x, z, cat, variant] } (game/shopsData.ts). */
  "shops.json": { version: 1; categories: string[]; shops: number[] };
}

const cache = new Map<string, Promise<unknown>>();

/** /city/<area>/<name>, parsed; undefined if the area has no such file (older builds). */
export function cityFile<K extends keyof Files>(area: string, name: K): Promise<Files[K] | undefined> {
  const url = `/city/${area}/${name}`;
  let p = cache.get(url) as Promise<Files[K] | undefined> | undefined;
  if (!p) {
    p = fetch(url).then((res) => (res.ok && (res.headers.get("content-type") ?? "").includes("json") ? (res.json() as Promise<Files[K]>) : undefined));
    // A failed fetch may be retried later.
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p;
}
