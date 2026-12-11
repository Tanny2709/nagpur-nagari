// The vehicles the player can take, built from boxes (placeholders until the vehicle art, plan
// D2) in parts that move: the body (which rolls and pitches on its springs), the wheels (which
// spin, steer and ride the suspension), a two-wheeler's handlebar and fork (which steer), and
// see-through glass so a car's driver shows. Each faces +z with its origin on the ground at its
// middle, matching specs.ts. Colours use vehicleMaterial()'s masks (world/vehicleModels.ts).

import type { BufferGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { box, DARK, FIXED, GLASS, HEAD, LAMP, PAINT, TAIL, wheel } from "../world/vehicleModels";
import { type DriveKind, SPECS } from "./specs";

export interface ModelParts {
  body: BufferGeometry[];
  glass: BufferGeometry[];
  /** Parts that turn with the steering, about a vertical axis at z = frontPivot. */
  front: BufferGeometry[];
  frontPivot: number;
}

const CHROME = "#9a9a9a";
const SEAT = "#2b2420";

/** All parts, painted `paintHex` (white lets an instance colour paint them instead). */
export function modelParts(kind: DriveKind, paintHex = "#ffffff"): ModelParts {
  const P = paintHex;
  const p = (w: number, h: number, l: number, x: number, y: number, z: number) => box(w, h, l, x, y, z, P, PAINT);
  switch (kind) {
    case "scooter":
      return {
        body: [
          p(0.4, 0.14, 1.0, 0, 0.3, -0.05), // floorboard
          p(0.46, 0.42, 0.6, 0, 0.4, -0.42), // rear body over the engine
          box(0.36, 0.09, 0.62, 0, 0.82, -0.38, SEAT),
          p(0.42, 0.72, 0.1, 0, 0.3, 0.5), // leg shield
          p(0.2, 0.06, 0.34, 0, 0.5, 0.62), // front mudguard
          box(0.14, 0.06, 0.04, 0, 0.68, -0.73, TAIL, LAMP),
        ],
        glass: [],
        front: [
          box(0.06, 0.62, 0.06, 0, 0.42, 0.56, DARK), // steering column
          p(0.3, 0.14, 0.14, 0, 0.98, 0.55), // headlamp housing
          box(0.66, 0.035, 0.035, 0, 1.1, 0.5, DARK), // handlebar
          box(0.15, 0.09, 0.03, 0, 1.0, 0.63, HEAD, LAMP),
        ],
        frontPivot: 0.56,
      };
    case "motorbike":
      return {
        body: [
          box(0.28, 0.3, 0.46, 0, 0.3, 0.02, DARK), // engine
          box(0.07, 0.07, 0.72, -0.17, 0.3, -0.42, CHROME), // exhaust
          p(0.34, 0.22, 0.5, 0, 0.74, 0.18), // tank
          p(0.3, 0.24, 0.36, 0, 0.55, -0.22), // side panels
          box(0.28, 0.1, 0.66, 0, 0.8, -0.32, SEAT),
          p(0.15, 0.04, 0.42, 0, 0.62, -0.62), // rear mudguard
          box(0.14, 0.06, 0.04, 0, 0.7, -0.84, TAIL, LAMP),
        ],
        glass: [],
        front: [
          box(0.06, 0.62, 0.06, 0.07, 0.32, 0.66, CHROME), // fork legs
          box(0.06, 0.62, 0.06, -0.07, 0.32, 0.66, CHROME),
          p(0.14, 0.04, 0.34, 0, 0.6, 0.68), // front mudguard
          box(0.2, 0.18, 0.12, 0, 0.84, 0.62, DARK), // headlamp shell
          box(0.15, 0.13, 0.03, 0, 0.86, 0.69, HEAD, LAMP),
          box(0.74, 0.035, 0.035, 0, 1.03, 0.5, DARK), // handlebar
        ],
        frontPivot: 0.62,
      };
    case "auto":
      return {
        body: [
          p(1.3, 0.62, 2.2, 0, 0.3, -0.2), // lower body
          p(0.5, 0.55, 0.45, 0, 0.3, 1.0), // nose
          p(1.36, 0.08, 2.4, 0, 1.68, -0.1), // canopy roof
          box(1.36, 0.75, 0.9, 0, 0.92, -0.75, DARK), // canopy back
          box(0.06, 0.76, 0.06, -0.64, 0.92, 0.95, DARK), // pillars
          box(0.06, 0.76, 0.06, 0.64, 0.92, 0.95, DARK),
          box(0.6, 0.1, 0.36, 0, 0.82, 0.3, SEAT), // driver's seat
          box(1.2, 0.12, 0.5, 0, 0.78, -0.6, SEAT), // passenger bench
          box(0.18, 0.12, 0.05, 0, 0.62, 1.24, HEAD, LAMP),
          box(1.0, 0.08, 0.04, 0, 0.6, -1.31, TAIL, LAMP),
        ],
        glass: [box(1.2, 0.6, 0.04, 0, 1.05, 0.96, GLASS)],
        front: [box(0.05, 0.3, 0.05, 0, 0.9, 0.72, DARK), box(0.62, 0.035, 0.035, 0, 1.18, 0.7, DARK)],
        frontPivot: 0.72,
      };
    case "car":
      return {
        body: [
          p(1.75, 0.62, 4.1, 0, 0.3, 0), // body
          p(1.62, 0.08, 2.0, 0, 1.38, -0.3), // roof
          p(0.08, 0.46, 0.08, 0.78, 0.92, 0.72), // A pillars
          p(0.08, 0.46, 0.08, -0.78, 0.92, 0.72),
          p(0.08, 0.46, 0.08, 0.78, 0.92, -1.25), // C pillars
          p(0.08, 0.46, 0.08, -0.78, 0.92, -1.25),
          box(1.5, 0.18, 0.3, 0, 0.92, 0.65, DARK), // dashboard
          box(0.5, 0.5, 0.5, 0.38, 0.62, -0.25, SEAT), // front seats' backs
          box(0.5, 0.5, 0.5, -0.38, 0.62, -0.25, SEAT),
          box(0.3, 0.12, 0.05, -0.6, 0.68, 2.05, HEAD, LAMP),
          box(0.3, 0.12, 0.05, 0.6, 0.68, 2.05, HEAD, LAMP),
          box(0.3, 0.1, 0.05, -0.65, 0.72, -2.05, TAIL, LAMP),
          box(0.3, 0.1, 0.05, 0.65, 0.72, -2.05, TAIL, LAMP),
        ],
        glass: [box(1.6, 0.46, 2.1, 0, 0.92, -0.25, GLASS)],
        front: [box(0.36, 0.36, 0.04, 0.38, 0.9, 0.45, DARK)], // steering wheel
        frontPivot: 0.45,
      };
  }
}

/** One wheel, centred on its axle (along x). */
export function wheelGeometry(kind: DriveKind): BufferGeometry {
  const r = SPECS[kind].wheels[0].r;
  const t = SPECS[kind].twoWheeler ? 0.1 : 0.2;
  return mergeGeometries([wheel(r, t, 0, 0).translate(0, -r, 0), box(t + 0.01, r * 0.9, r * 0.25, 0, -r * 0.45, 0, CHROME, FIXED)])!;
}

/** Everything in one piece, for the parked vehicles (instanced, painted by instance colour). */
export function wholeGeometry(kind: DriveKind): BufferGeometry {
  const parts = modelParts(kind);
  const wheels = SPECS[kind].wheels.map((w) => {
    const t = SPECS[kind].twoWheeler ? 0.1 : 0.2;
    return wheel(w.r, t, w.x, w.z);
  });
  return mergeGeometries([...parts.body, ...parts.glass, ...parts.front, ...wheels])!;
}

