// Road cross-sections from OSM tags, with Nagpur defaults where tags are missing (v2 brief 3.3).
// Only about 3% of roads in the Phase 1 area are tagged with lanes and none with width,
// so these defaults decide what most streets look like. Tune here, not in the geometry code.

export type Markings = "full" | "faded" | "none";

export interface RoadParams {
  highway: string;
  /** Vehicles use it (lane graph, carriageway); otherwise it's a footway-type path. */
  drivable: boolean;
  /** Lanes in the way's direction (OSM node order) and against it. */
  lanesFwd: number;
  lanesBwd: number;
  laneWidth: number;
  /** Carriageway width including any median, metres. */
  width: number;
  /** Raised central divider width (0 if none). */
  median: number;
  /** Footpath width on the left and right of the way (OSM node order), metres. */
  footLeft: number;
  footRight: number;
  markings: Markings;
  speedKmh: number;
  /** 0 = ground. Bridges default to layer 1. */
  layer: number;
  bridge: boolean;
  name?: string;
}

interface ClassDefaults {
  lanes: number; // two-way total
  laneWidth: number;
  median: number;
  foot: number;
  markings: Markings;
  speed: number;
}

const DEFAULTS: Record<string, ClassDefaults> = {
  motorway: { lanes: 4, laneWidth: 3.5, median: 1.2, foot: 0, markings: "full", speed: 60 },
  trunk: { lanes: 4, laneWidth: 3.5, median: 1.2, foot: 2.5, markings: "full", speed: 50 },
  primary: { lanes: 4, laneWidth: 3.5, median: 1.2, foot: 2.5, markings: "full", speed: 50 },
  secondary: { lanes: 2, laneWidth: 3.5, median: 0, foot: 2.0, markings: "full", speed: 40 },
  tertiary: { lanes: 2, laneWidth: 3.25, median: 0, foot: 1.5, markings: "faded", speed: 30 },
  unclassified: { lanes: 2, laneWidth: 3.0, median: 0, foot: 0, markings: "none", speed: 30 },
  residential: { lanes: 2, laneWidth: 3.0, median: 0, foot: 0, markings: "none", speed: 25 },
  living_street: { lanes: 2, laneWidth: 2.5, median: 0, foot: 0, markings: "none", speed: 15 },
  service: { lanes: 2, laneWidth: 2.0, median: 0, foot: 0, markings: "none", speed: 15 },
  link: { lanes: 1, laneWidth: 4.0, median: 0, foot: 0, markings: "full", speed: 30 },
};

const WALKWAYS = new Set(["footway", "pedestrian", "path", "steps", "cycleway"]);
const SKIP = new Set(["construction", "proposed", "platform", "corridor", "elevator", "raceway", "bus_stop", "abandoned", "razed"]);

function num(v: string | undefined): number | undefined {
  if (v === undefined) return undefined;
  const n = parseFloat(v.replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
}

/** -1: reversed one-way, 1: one-way, 0: two-way. */
export function onewayOf(tags: Record<string, string>): -1 | 0 | 1 {
  const o = tags.oneway;
  if (o === "-1" || o === "reverse") return -1;
  if (o === "yes" || o === "1" || o === "true") return 1;
  if (o === "no" || o === "false" || o === "0") return 0;
  if (tags.junction === "roundabout" || tags.junction === "circular") return 1;
  if (tags.highway === "motorway" || tags.highway?.endsWith("_link")) return 1;
  return 0;
}

/**
 * Cross-section for a way, or undefined if it isn't a road we build.
 * Assumes a reversed one-way (oneway=-1) has already had its nodes reversed.
 */
export function roadParams(tags: Record<string, string>): RoadParams | undefined {
  const hw = tags.highway;
  if (!hw || SKIP.has(hw) || tags.area === "yes" || tags.tunnel === "yes") return undefined;
  const layer = Math.max(0, Math.round(num(tags.layer) ?? (tags.bridge && tags.bridge !== "no" ? 1 : 0)));
  const bridge = !!tags.bridge && tags.bridge !== "no";
  const name = tags.name;

  if (WALKWAYS.has(hw)) {
    const w = num(tags.width) ?? (hw === "pedestrian" ? 4 : 2);
    return {
      highway: hw, drivable: false, lanesFwd: 0, lanesBwd: 0, laneWidth: 0, width: w, median: 0,
      footLeft: 0, footRight: 0, markings: "none", speedKmh: 5, layer, bridge, name,
    };
  }

  const cls = hw.endsWith("_link") ? "link" : hw;
  const d = DEFAULTS[cls];
  if (!d) return undefined; // track, bridleway, unknown: not built in M1

  const oneway = onewayOf(tags) !== 0;
  const total = num(tags.lanes);
  let lanesFwd: number;
  let lanesBwd: number;
  const fwdTag = num(tags["lanes:forward"]);
  const bwdTag = num(tags["lanes:backward"]);
  if (oneway) {
    // A one-way half of a dual carriageway (common for trunk/primary in Nagpur) has half the lanes.
    lanesFwd = Math.max(1, Math.round(total ?? (cls === "link" ? d.lanes : Math.max(1, d.lanes / 2))));
    lanesBwd = 0;
  } else if (fwdTag !== undefined && bwdTag !== undefined) {
    lanesFwd = Math.max(1, Math.round(fwdTag));
    lanesBwd = Math.max(1, Math.round(bwdTag));
  } else {
    const t = Math.max(2, Math.round(total ?? d.lanes));
    lanesFwd = Math.ceil(t / 2);
    lanesBwd = Math.floor(t / 2);
  }
  const lanes = lanesFwd + lanesBwd;

  const divider = tags.divider ?? tags["divider:both"];
  const median = !oneway && lanes >= 4 && divider !== "no" ? d.median : 0;

  const tagWidth = num(tags.width) ?? num(tags["width:carriageway"]);
  const laneWidth = tagWidth ? Math.max(2, (tagWidth - median) / lanes) : d.laneWidth;
  const width = laneWidth * lanes + median;

  // Footpaths: OSM's sidewalk tag wins. One-way halves of a dual carriageway get one on the
  // kerb side only: the left in the direction of travel (India drives on the left).
  const sw = tags.sidewalk ?? tags["sidewalk:both"];
  let footLeft = d.foot;
  let footRight = oneway && (cls === "trunk" || cls === "primary" || cls === "motorway") ? 0 : d.foot;
  if (sw === "no" || sw === "none" || sw === "separate") footLeft = footRight = 0;
  else if (sw === "left") footRight = 0;
  else if (sw === "right") footLeft = 0;
  else if (sw === "both" || sw === "yes") {
    footLeft ||= 1.5;
    footRight ||= 1.5;
  }
  if (bridge) footLeft = footRight = 0; // flyovers in Nagpur have crash barriers, not footpaths

  const maxspeed = num(tags.maxspeed);

  return {
    highway: hw,
    drivable: true,
    lanesFwd,
    lanesBwd,
    laneWidth,
    width,
    median,
    footLeft,
    footRight,
    markings: d.markings,
    speedKmh: maxspeed ?? d.speed,
    layer,
    bridge,
    name,
  };
}
