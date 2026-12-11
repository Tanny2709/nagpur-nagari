// Projection between WGS84 lat/lon and game-local metres.
//
// A transverse Mercator centred on the origin (Zero Mile) with scale 1 keeps scale error
// below 1 part in 10 million across the whole Phase 1 area: millimetres, not metres.
// Local axes here are east (x) and north (y); the game flips north to -z at export.

import proj4 from "proj4";

export interface LatLon {
  lat: number;
  lon: number;
}

export interface Bbox {
  south: number;
  west: number;
  north: number;
  east: number;
}

export type XY = [number, number];

export function makeProjection(origin: LatLon) {
  const def = `+proj=tmerc +lat_0=${origin.lat} +lon_0=${origin.lon} +k=1 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs`;
  const p = proj4("WGS84", def);
  return {
    def,
    /** lat/lon to local metres (east, north). */
    toLocal(lat: number, lon: number): XY {
      const [x, y] = p.forward([lon, lat]);
      return [x, y];
    },
    /** local metres (east, north) to lat/lon. */
    toLatLon(x: number, y: number): LatLon {
      const [lon, lat] = p.inverse([x, y]);
      return { lat, lon };
    },
  };
}

export type Projection = ReturnType<typeof makeProjection>;

/** Bounding box in lat/lon that covers a local square of the given half-size (plus margin). */
export function bboxAround(proj: Projection, halfSizeM: number, marginM = 0): Bbox {
  const h = halfSizeM + marginM;
  const sw = proj.toLatLon(-h, -h);
  const ne = proj.toLatLon(h, h);
  return { south: sw.lat, west: sw.lon, north: ne.lat, east: ne.lon };
}

/** Grows a lat/lon box by a margin in metres. */
export function expandBbox(proj: Projection, b: Bbox, marginM: number): Bbox {
  const [x0, y0] = proj.toLocal(b.south, b.west);
  const [x1, y1] = proj.toLocal(b.north, b.east);
  const sw = proj.toLatLon(Math.min(x0, x1) - marginM, Math.min(y0, y1) - marginM);
  const ne = proj.toLatLon(Math.max(x0, x1) + marginM, Math.max(y0, y1) + marginM);
  return { south: sw.lat, west: sw.lon, north: ne.lat, east: ne.lon };
}

/** Local rectangle (east/north metres) of a lat/lon box. */
export function localRect(proj: Projection, b: Bbox) {
  const corners = [
    proj.toLocal(b.south, b.west),
    proj.toLocal(b.south, b.east),
    proj.toLocal(b.north, b.west),
    proj.toLocal(b.north, b.east),
  ];
  return {
    minX: Math.min(...corners.map((c) => c[0])),
    maxX: Math.max(...corners.map((c) => c[0])),
    minY: Math.min(...corners.map((c) => c[1])),
    maxY: Math.max(...corners.map((c) => c[1])),
  };
}
