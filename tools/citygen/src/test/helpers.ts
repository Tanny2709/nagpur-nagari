// Test helpers: an independent geodesic distance (Vincenty, WGS84) and a tiny OSM builder.

import type { OverpassElement, OverpassResult } from "../fetch.ts";
import type { Projection } from "../geo.ts";

/** Ellipsoidal distance in metres between two lat/lon points (Vincenty inverse, WGS84). */
export function vincenty(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const a = 6378137;
  const f = 1 / 298.257223563;
  const b = a * (1 - f);
  const rad = Math.PI / 180;
  const L = (lon2 - lon1) * rad;
  const U1 = Math.atan((1 - f) * Math.tan(lat1 * rad));
  const U2 = Math.atan((1 - f) * Math.tan(lat2 * rad));
  const sinU1 = Math.sin(U1), cosU1 = Math.cos(U1), sinU2 = Math.sin(U2), cosU2 = Math.cos(U2);
  let lambda = L;
  let sinSigma = 0, cosSigma = 0, sigma = 0, cos2Alpha = 0, cos2SigmaM = 0;
  for (let i = 0; i < 200; i++) {
    const sinL = Math.sin(lambda), cosL = Math.cos(lambda);
    sinSigma = Math.hypot(cosU2 * sinL, cosU1 * sinU2 - sinU1 * cosU2 * cosL);
    if (sinSigma === 0) return 0;
    cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosL;
    sigma = Math.atan2(sinSigma, cosSigma);
    const sinAlpha = (cosU1 * cosU2 * sinL) / sinSigma;
    cos2Alpha = 1 - sinAlpha * sinAlpha;
    cos2SigmaM = cos2Alpha ? cosSigma - (2 * sinU1 * sinU2) / cos2Alpha : 0;
    const C = (f / 16) * cos2Alpha * (4 + f * (4 - 3 * cos2Alpha));
    const prev = lambda;
    lambda = L + (1 - C) * f * sinAlpha * (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)));
    if (Math.abs(lambda - prev) < 1e-13) break;
  }
  const u2 = (cos2Alpha * (a * a - b * b)) / (b * b);
  const A = 1 + (u2 / 16384) * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)));
  const B = (u2 / 1024) * (256 + u2 * (-128 + u2 * (74 - 47 * u2)));
  const dSigma = B * sinSigma * (cos2SigmaM + (B / 4) * (cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM) - (B / 6) * cos2SigmaM * (-3 + 4 * sinSigma * sinSigma) * (-3 + 4 * cos2SigmaM * cos2SigmaM)));
  return b * A * (sigma - dSigma);
}

/** Builds Overpass-style JSON from local metre coordinates, for synthetic road networks. */
export class OsmBuilder {
  private elements: OverpassElement[] = [];
  private nextNode = 1;
  private nextWay = 1000;
  constructor(private proj: Projection) {}

  node(x: number, y: number, tags?: Record<string, string>): number {
    const { lat, lon } = this.proj.toLatLon(x, y);
    const id = this.nextNode++;
    this.elements.push({ type: "node", id, lat, lon, ...(tags ? { tags } : {}) });
    return id;
  }

  way(nodes: number[], tags: Record<string, string>): number {
    const id = this.nextWay++;
    this.elements.push({ type: "way", id, nodes, tags });
    return id;
  }

  result(): OverpassResult {
    return { elements: this.elements };
  }
}
