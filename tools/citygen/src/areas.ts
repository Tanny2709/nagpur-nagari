import { readFileSync } from "node:fs";
import { bboxAround, type Bbox, type LatLon, localRect, makeProjection, type Projection } from "./geo.ts";

interface AreasFile {
  origin: LatLon & { name: string };
  tileSizeM: number;
  landmarks?: Landmark[];
  /** One of: halfSizeM (a square round the origin), rectM (local metres), or bbox (lat/lon). */
  areas: Record<string, { label: string; halfSizeM?: number; rectM?: LocalRect; bbox?: Bbox }>;
}

/** A hand-made model's spot, kept clear of generated buildings. Local metres. */
export interface Landmark {
  name: string;
  x: number;
  y: number;
  radiusM: number;
}

type LocalRect = { minX: number; maxX: number; minY: number; maxY: number };

/** Lat/lon box enclosing a rectangle given in local metres (x east, y north). */
function bboxOfRect(proj: Projection, r: LocalRect): Bbox {
  const corners = [proj.toLatLon(r.minX, r.minY), proj.toLatLon(r.maxX, r.minY), proj.toLatLon(r.minX, r.maxY), proj.toLatLon(r.maxX, r.maxY)];
  return {
    south: Math.min(...corners.map((c) => c.lat)),
    north: Math.max(...corners.map((c) => c.lat)),
    west: Math.min(...corners.map((c) => c.lon)),
    east: Math.max(...corners.map((c) => c.lon)),
  };
}

export interface Area {
  id: string;
  label: string;
  origin: LatLon;
  proj: Projection;
  tileSizeM: number;
  /** Area to build, lat/lon. */
  bbox: Bbox;
  /** Area to build, local metres, snapped outward to whole tiles. */
  rect: { minX: number; maxX: number; minY: number; maxY: number };
  landmarks: Landmark[];
}

export function loadArea(id: string, file = new URL("../areas.json", import.meta.url)): Area {
  const cfg = JSON.parse(readFileSync(file, "utf8")) as AreasFile;
  const a = cfg.areas[id];
  if (!a) throw new Error(`Unknown area "${id}". Known: ${Object.keys(cfg.areas).join(", ")}`);
  const proj = makeProjection(cfg.origin);
  const bbox = a.bbox ?? (a.rectM ? bboxOfRect(proj, a.rectM) : bboxAround(proj, a.halfSizeM ?? 500));
  const r = a.rectM ?? localRect(proj, bbox);
  const t = cfg.tileSizeM;
  // Half a metre of tolerance: a lat/lon box's projected corners overshoot a round size by
  // millimetres (meridian convergence), which shouldn't add a whole row of tiles.
  const snap = (v: number, up: boolean) => (up ? Math.ceil((v - 0.5) / t) : Math.floor((v + 0.5) / t)) * t;
  return {
    id,
    label: a.label,
    origin: { lat: cfg.origin.lat, lon: cfg.origin.lon },
    proj,
    tileSizeM: t,
    bbox,
    rect: { minX: snap(r.minX, false), maxX: snap(r.maxX, true), minY: snap(r.minY, false), maxY: snap(r.maxY, true) },
    landmarks: cfg.landmarks ?? [],
  };
}
