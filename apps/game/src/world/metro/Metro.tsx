// Nagpur Metro: the elevated viaduct along citygen's metro.json tracks, its piers, the stations,
// and trains running to the timetable in track.ts.
//
// All placeholder geometry (art comes later, plan D2). The viaduct is a U-girder per track,
// built in 250 m chunks so those off screen or beyond the fog are skipped. Piers reach well
// below any ground, so they need no ground probe. Piers and station columns have colliders.
// TODO-VERIFY: station size and look (Nagpur's stations each have their own design).

import { useFrame } from "@react-three/fiber";
import { cityColliders, citySurface } from "../ground";
import { useRapier } from "@react-three/rapier";
import { useEffect, useMemo, useState } from "react";
import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, Fog, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { cityFile } from "../cityData";
import { dayClock } from "../sky";
import { COACH_GAP_M, COACH_M, COACHES, type MetroFile, Run, runningTracks, type Track, trainsOut } from "./track";
import { NextTrainBoard } from "./NextTrainBoard";
import { EscalatorSteps } from "./EscalatorSteps";

const CHUNK_M = 250;
const PIER_EVERY_M = 30;
/** Pier tops sit this far under the rail, and reach this far below it. */
const PIER_TOP = 2.0;
const PIER_DEPTH = 45;
/** Station platform length and the roof's height over the rail. */
const STATION_M = 70;
const ROOF_Y = 6.5;

const CONCRETE = new Color("#b9b4aa");
const CONCRETE_DARK = new Color("#8f8a80");
const RAIL = new Color("#3b3733");
const UP = new Vector3(0, 1, 0);

/** /city/<area>/metro.json, or undefined for an area without one. */
const loadMetro = (area: string) => cityFile(area, "metro.json");

/** Cross-section of a track's U-girder, (across, up) from the rail top's centre, as quads in order. */
const GIRDER: [number, number][] = [
  [-2.2, 0.9],
  [-2.2, -PIER_TOP],
  [2.2, -PIER_TOP],
  [2.2, 0.9],
  [1.95, 0.9],
  [1.95, -0.3],
  [-1.95, -0.3],
  [-1.95, 0.9],
];

/** The viaduct along one track, as flat-shaded quads with vertex colours, chunked by position. */
function viaduct(t: Track, chunks: Map<string, number[][]>) {
  const p = t.pts;
  const put = (x: number, z: number) => {
    const key = `${Math.floor(x / CHUNK_M)},${Math.floor(z / CHUNK_M)}`;
    let c = chunks.get(key);
    if (!c) chunks.set(key, (c = [[], []]));
    return c;
  };
  const across = (i: number): [number, number] => {
    const a = Math.max(0, i - 1),
      b = Math.min(t.n - 1, i + 1);
    const fx = p[b * 3] - p[a * 3],
      fz = p[b * 3 + 2] - p[a * 3 + 2];
    const l = Math.hypot(fx, fz) || 1;
    return [-fz / l, fx / l]; // right of the direction of travel
  };
  for (let i = 0; i + 1 < t.n; i++) {
    const [pos, col] = put(p[i * 3], p[i * 3 + 2]);
    const r0 = across(i),
      r1 = across(i + 1);
    const at = (k: number, [u, v]: [number, number], r: [number, number]) => [p[k * 3] + r[0] * u, p[k * 3 + 1] + v, p[k * 3 + 2] + r[1] * u];
    const quad = (a: number[], b: number[], c: number[], d: number[], colour: Color) => {
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      for (let k = 0; k < 6; k++) col.push(colour.r, colour.g, colour.b);
    };
    for (let k = 0; k < GIRDER.length; k++) {
      const u = GIRDER[k],
        w = GIRDER[(k + 1) % GIRDER.length];
      // Inside faces of the U face up and in; the outer faces out and down.
      quad(at(i, u, r0), at(i, w, r0), at(i + 1, w, r1), at(i + 1, u, r1), k === 1 ? CONCRETE_DARK : CONCRETE);
    }
    // Two rails on the deck.
    for (const g of [-0.75, 0.75]) quad(at(i, [g - 0.06, -0.15], r0), at(i, [g + 0.06, -0.15], r0), at(i + 1, [g + 0.06, -0.15], r1), at(i + 1, [g - 0.06, -0.15], r1), RAIL);
  }
}

function chunkMeshes(chunks: Map<string, number[][]>, material: MeshStandardMaterial) {
  return [...chunks.values()].map(([pos, col]) => {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new Mesh(g, material);
    m.matrixAutoUpdate = false;
    return m;
  });
}

/** A box with its vertex colour, placed by a matrix. */
function box(w: number, h: number, d: number, colour: Color, m: Matrix4) {
  const g = new BoxGeometry(w, h, d).toNonIndexed().applyMatrix4(m);
  const c = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < c.length; i += 3) c.set([colour.r, colour.g, colour.b], i);
  g.setAttribute("color", new Float32BufferAttribute(c, 3));
  g.deleteAttribute("uv");
  return g;
}

// The station's local frame is centred at the rail/platform height (~7 m above the street), so the
// concourse floor (about 1 m above the street) is well below the origin.
export const CONCOURSE_Y = -5.6; // walkable concourse floor (local), ~1 m above the street
export const PLATFORM_Y = 0.05; // walkable deck, up on the viaduct
export const CONCOURSE_HALF = { x: 10.5, z: 21 };
export const PLATFORM_HALF = { x: 8.3, z: 34 };

/** The station's local frame -> world (x across, z along the track). */
export function stationAt(s: { x: number; y: number; z: number; heading: number }, x: number, y: number, z: number): [number, number, number] {
  return [s.x + Math.cos(s.heading) * x + Math.sin(s.heading) * z, s.y + y, s.z - Math.sin(s.heading) * x + Math.cos(s.heading) * z];
}

/** Flat walkable floors and bounding walls for the concourse and platform (metro2 MT1/MT2). */
function stationColliders(s: MetroFile["stations"][number]) {
  const out: { x: number; y: number; z: number; hx: number; hy: number; hz: number }[] = [];
  const box = (lx: number, ly: number, lz: number, hx: number, hy: number, hz: number) => {
    const [x, y, z] = stationAt(s, lx, ly, lz);
    out.push({ x, y, z, hx, hy, hz });
  };
  const WALL_H = 1.6;
  // Concourse: floor + four low walls.
  box(0, CONCOURSE_Y - 0.3, 0, CONCOURSE_HALF.x, 0.3, CONCOURSE_HALF.z);
  box(CONCOURSE_HALF.x, CONCOURSE_Y + WALL_H, 0, 0.3, WALL_H, CONCOURSE_HALF.z);
  box(-CONCOURSE_HALF.x, CONCOURSE_Y + WALL_H, 0, 0.3, WALL_H, CONCOURSE_HALF.z);
  box(0, CONCOURSE_Y + WALL_H, CONCOURSE_HALF.z, CONCOURSE_HALF.x, WALL_H, 0.3);
  box(0, CONCOURSE_Y + WALL_H, -CONCOURSE_HALF.z, CONCOURSE_HALF.x, WALL_H, 0.3);
  // Platform: a flat deck + four low walls so you can't fall off.
  box(0, PLATFORM_Y - 0.2, 0, PLATFORM_HALF.x, 0.2, PLATFORM_HALF.z);
  box(PLATFORM_HALF.x, PLATFORM_Y + WALL_H, 0, 0.3, WALL_H, PLATFORM_HALF.z);
  box(-PLATFORM_HALF.x, PLATFORM_Y + WALL_H, 0, 0.3, WALL_H, PLATFORM_HALF.z);
  box(0, PLATFORM_Y + WALL_H, PLATFORM_HALF.z, PLATFORM_HALF.x, WALL_H, 0.3);
  box(0, PLATFORM_Y + WALL_H, -PLATFORM_HALF.z, PLATFORM_HALF.x, WALL_H, 0.3);
  return out;
}

/** A station: side platforms, a roof in the line's colour, and the concourse slung under the deck. */
function stationGeometry(s: MetroFile["stations"][number], colour: Color, columns: Matrix4[]) {
  const o = new Object3D();
  const parts: BufferGeometry[] = [];
  const place = (x: number, y: number, z: number) => {
    // Local: x across, z along the track.
    o.position.set(s.x + Math.cos(s.heading) * x + Math.sin(s.heading) * z, s.y + y, s.z - Math.sin(s.heading) * x + Math.cos(s.heading) * z);
    o.rotation.set(0, s.heading, 0);
    o.updateMatrix();
    return o.matrix.clone();
  };
  const glass = new Color("#5d7480");
  const white = new Color("#e8e4dc");
  for (const side of [-1, 1]) {
    parts.push(box(3.6, 1.1, STATION_M, CONCRETE, place(side * 6.2, -0.5, 0))); // platform
    parts.push(box(0.3, 2.6, STATION_M, glass, place(side * 8.1, 1.3, 0))); // screen wall
    for (let k = -3; k <= 3; k++) parts.push(box(0.35, ROOF_Y, 0.35, white, place(side * 7.8, ROOF_Y / 2, k * (STATION_M / 7))));
  }
  parts.push(box(17.5, 0.7, STATION_M + 6, white, place(0, ROOF_Y, 0))); // roof
  parts.push(box(17.8, 0.8, STATION_M + 6.3, colour, place(0, ROOF_Y - 0.6, 0))); // fascia in the line colour
  // Concourse under the deck, on four big columns.
  parts.push(box(22, 5.5, 44, white, place(0, -PIER_TOP - 5.2, 0)));
  parts.push(box(22.2, 1.2, 44.2, glass, place(0, -PIER_TOP - 4.2, 0)));
  for (const [x, z] of [
    [-7, -16],
    [7, -16],
    [-7, 16],
    [7, 16],
  ]) {
    const m = place(x, -PIER_TOP - 7.9 - PIER_DEPTH / 2, z);
    parts.push(box(2.2, PIER_DEPTH, 2.2, CONCRETE, m));
    columns.push(m);
  }

  // How you get up (P3): a staircase and an escalator from the concourse floor up to the platform,
  // and a small entrance canopy at the concourse end, so the way in reads at a glance.
  const concourseY = -PIER_TOP - 4.0; // concourse floor (local)
  const platformY = 0.05; // platform top (local)
  const steps = 16;
  const yStep = (platformY - concourseY) / steps;
  const zTop = 4,
    zBot = 20;
  const zStep = (zBot - zTop) / steps;
  const metal = new Color("#8d9196");
  const rubber = new Color("#2b2e31");
  for (let k = 0; k <= steps; k++) {
    const y = concourseY + k * yStep;
    const z = zBot - k * zStep;
    // Staircase on the left of this end, escalator on the right.
    parts.push(box(3.0, 0.28, zStep + 0.15, CONCRETE, place(-3.4, y, z))); // step tread
    parts.push(box(0.2, Math.max(0.3, platformY - y + 1), 0.2, white, place(-5.0, (y + platformY) / 2, z))); // handrail post
    parts.push(box(2.6, 0.16, zStep + 0.1, rubber, place(3.4, y + 0.08, z))); // escalator step band
  }
  parts.push(box(2.9, 0.5, zBot - zTop + 1, metal, place(3.4, concourseY - 0.2, (zTop + zBot) / 2))); // escalator truss underside
  parts.push(box(0.18, 1.1, zBot - zTop + 1, glass, place(4.9, concourseY + 2.5, (zTop + zBot) / 2))); // escalator balustrade
  parts.push(box(0.18, 1.1, zBot - zTop + 1, glass, place(1.9, concourseY + 2.5, (zTop + zBot) / 2)));
  // Ground entrance canopy at the foot, in the line colour.
  parts.push(box(10, 0.4, 7, white, place(0, concourseY + 3.2, zBot + 4.5))); // canopy roof
  parts.push(box(10.2, 0.5, 7.2, colour, place(0, concourseY + 2.7, zBot + 4.5))); // fascia in the line colour
  for (const ex of [-4.2, 4.2]) parts.push(box(0.4, 3.4, 0.4, white, place(ex, concourseY + 1.5, zBot + 7.6))); // canopy posts
  // Station name board above canopy
  parts.push(box(9, 0.6, 0.12, colour, place(0, concourseY + 3.7, zBot + 7.4)));

  // ---- Ticket counter wing (plan R2 §"Concourse, unpaid side") ----
  const counterY = concourseY + 1.1;
  const steel = new Color("#9daab0");
  const dark = new Color("#1a1a1a");
  parts.push(box(6, 1.1, 1.0, CONCRETE, place(-7, concourseY + 0.55, 2)));  // counter desk
  parts.push(box(6, 1.4, 0.08, glass, place(-7, concourseY + 1.8, 1.5)));    // glass window above desk
  parts.push(box(2, 0.08, 0.5, steel, place(-7, counterY, 2.6)));             // ledge for documents
  // Queue rails (3 posts on the approach side)
  for (const qz of [-2, 0, 2]) parts.push(box(0.06, 0.95, 0.06, steel, place(-3.5, concourseY + 0.95, qz)));
  parts.push(box(0.04, 0.04, 6, steel, place(-3.5, concourseY + 1.0, 0)));   // queue rail bar

  // ---- Ticket vending machines (plan R2 §"TVMs with UPI") ----
  for (const tvmZ of [-4, -6]) {
    parts.push(box(0.7, 1.9, 0.5, steel, place(-5, concourseY + 0.95, tvmZ)));  // body
    parts.push(box(0.5, 0.65, 0.04, dark, place(-5, concourseY + 1.4, tvmZ - 0.28))); // screen face
    parts.push(box(0.2, 0.08, 0.04, new Color("#2a7a2a"), place(-5, concourseY + 0.95, tvmZ - 0.28))); // card reader
  }

  // ---- Security scanner arch (plan R2 §"Baggage scanner and a security guard") ----
  const archZ = -8;
  parts.push(box(0.2, 2.2, 0.2, steel, place(-1, concourseY + 1.1, archZ)));   // left post
  parts.push(box(0.2, 2.2, 0.2, steel, place(1, concourseY + 1.1, archZ)));    // right post
  parts.push(box(2.4, 0.2, 0.2, steel, place(0, concourseY + 2.3, archZ)));    // lintel
  parts.push(box(1.0, 0.65, 0.5, dark, place(-3.5, concourseY + 0.33, archZ))); // baggage scanner

  // ---- Fare gate row (plan R2 §"row of entry and exit gates") ----
  const gateY = concourseY;
  for (let g = -2; g <= 2; g++) {
    const gx = g * 1.3;
    parts.push(box(0.12, 1.0, 0.65, steel, place(gx - 0.56, gateY + 0.5, -11)));  // left gate pillar
    parts.push(box(0.12, 1.0, 0.65, steel, place(gx + 0.56, gateY + 0.5, -11)));  // right gate pillar
    parts.push(box(0.06, 0.06, 0.65, colour, place(gx, gateY + 0.9, -11)));         // gate flap indicator (line colour)
    parts.push(box(0.14, 0.14, 0.14, dark, place(gx, gateY + 1.05, -11.4)));       // QR reader head
  }
  // Wide accessibility gate on one side
  parts.push(box(0.12, 1.0, 0.65, steel, place(3.4, gateY + 0.5, -11)));
  parts.push(box(0.12, 1.0, 0.65, steel, place(5.0, gateY + 0.5, -11)));
  parts.push(box(1.5, 0.06, 0.65, colour, place(4.2, gateY + 0.9, -11)));          // wide flap

  // ---- Platform furniture (plan R2 §"Platform") ----
  // Yellow tactile edge strip
  const yellow = new Color("#f9c01e");
  for (const side of [-1, 1]) {
    parts.push(box(0.5, 0.04, STATION_M, yellow, place(side * 7.9, platformY + 0.02, 0)));
    // Platform benches (4 per side)
    for (let bk = -1; bk <= 1; bk += 1) {
      const bz = bk * (STATION_M / 4);
      parts.push(box(0.4, 0.42, 2.8, CONCRETE, place(side * 5.5, platformY, bz)));  // bench seat
      parts.push(box(0.08, 0.6, 2.8, CONCRETE, place(side * 5.3, platformY + 0.5, bz)));  // back rest
    }
    // PA speakers at every other roof column
    for (let k = -2; k <= 2; k++) {
      parts.push(box(0.3, 0.2, 0.2, dark, place(side * 7.5, ROOF_Y - 0.5, k * (STATION_M / 5))));
    }
  }

  // ---- Next-train display (canvas texture later; placeholder mesh) ----
  parts.push(box(5, 0.8, 0.12, dark, place(0, ROOF_Y - 1.0, -STATION_M / 2 + 2))); // display board

  const g = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  g.computeBoundingSphere();
  return g;
}

/** One coach: a long box with window band and a stripe in the line colour (instance colour). */
function coachGeometries() {
  const id = new Matrix4();
  const body = mergeGeometries([
    box(2.9, 3.0, COACH_M, new Color("#e9ecef"), id.clone().makeTranslation(0, 1.7, 0)),
    box(2.95, 1.0, COACH_M - 1, new Color("#22303a"), id.clone().makeTranslation(0, 2.25, 0)), // windows
    box(2.6, 0.5, COACH_M - 2, new Color("#55595e"), id.clone().makeTranslation(0, 0.2, 0)), // bogies
  ])!;
  const stripe = new BoxGeometry(2.97, 0.35, COACH_M - 0.4).translate(0, 1.3, 0);
  return { body, stripe };
}

interface Built {
  root: Group;
  colliders: ReturnType<ReturnType<typeof useRapier>["world"]["createCollider"]>[];
  trains: { line: number; track: Track; run: Run; offset: number }[];
  coachBody: InstancedMesh;
  coachStripe: InstancedMesh;
  dispose: () => void;
}

export function Metro({ area }: { area: string }) {
  const { world, rapier } = useRapier();
  const [data, setData] = useState<MetroFile>();
  useEffect(() => {
    let cancelled = false;
    loadMetro(area)
      .then((d) => !cancelled && setData(d))
      .catch((e) => console.warn("metro: none", e));
    return () => {
      cancelled = true;
    };
  }, [area]);

  const built = useMemo<Built | undefined>(() => {
    if (!data) return undefined;
    const root = new Group();
    const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    const colliders: Built["colliders"] = [];
    const trains: Built["trains"] = [];
    const colours = data.lines.map((l) => new Color(l.colour));

    data.lines.forEach((line, li) => {
      const tracks = runningTracks(line.tracks);
      const chunks = new Map<string, number[][]>();
      for (const t of tracks) viaduct(t, chunks);
      for (const m of chunkMeshes(chunks, material)) {
        m.castShadow = true;
        m.receiveShadow = true;
        root.add(m);
      }
      // Piers along each track, shared where the line's two tracks run side by side.
      const piers: [number, number, number, number][] = [];
      const pierAt = new Matrix4();
      for (const t of tracks)
        for (let s = PIER_EVERY_M / 2; s < t.length; s += PIER_EVERY_M) {
          const p = t.at(s);
          if (piers.some(([x, , z]) => Math.hypot(x - p.x, z - p.z) < PIER_EVERY_M * 0.6)) continue;
          // Centre between the two tracks where the other is close.
          let [cx, cz] = [p.x, p.z];
          for (const u of tracks) {
            if (u === t) continue;
            const n = u.nearest(p.x, p.z);
            if (n.d < 7) {
              const q = u.at(n.s);
              [cx, cz] = [(p.x + q.x) / 2, (p.z + q.z) / 2];
            }
          }
          piers.push([cx, p.y, cz, p.heading]);
        }
      const pier = new BoxGeometry(1.9, PIER_DEPTH, 1.9);
      const cap = new BoxGeometry(8.6, 1.3, 2.2);
      const pierMesh = new InstancedMesh(pier, new MeshStandardMaterial({ color: CONCRETE, roughness: 0.9 }), piers.length);
      const capMesh = new InstancedMesh(cap, pierMesh.material, piers.length);
      const q = new Quaternion();
      piers.forEach(([x, y, z, h], i) => {
        q.setFromAxisAngle(UP, h);
        pierMesh.setMatrixAt(i, pierAt.compose(new Vector3(x, y - PIER_TOP - PIER_DEPTH / 2, z), q, new Vector3(1, 1, 1)));
        capMesh.setMatrixAt(i, pierAt.compose(new Vector3(x, y - PIER_TOP - 0.65, z), q, new Vector3(1, 1, 1)));
        colliders.push(
          world.createCollider(
            rapier.ColliderDesc.cuboid(0.95, PIER_DEPTH / 2, 0.95)
              .setTranslation(x, y - PIER_TOP - PIER_DEPTH / 2, z)
              .setRotation(q),
          ),
        );
      });
      for (const m of [pierMesh, capMesh]) {
        m.computeBoundingSphere();
        m.matrixAutoUpdate = false;
        root.add(m);
      }
      // Trains on each running track, stopping at the line's stations.
      tracks.forEach((track, ti) => {
        const stops = data.stations
          .filter((s) => s.line === line.name)
          .map((s) => track.nearest(s.x, s.z))
          .filter((n) => n.d < 15)
          .map((n) => n.s);
        // Timetables of the two directions are offset by half a headway, and lines by a little more.
        trains.push({ line: li, track, run: new Run(track.length, stops), offset: ti * 60 + li * 17 });
      });
    });

    // Stations.
    const columns: Matrix4[] = [];
    for (const s of data.stations) {
      const li = data.lines.findIndex((l) => l.name === s.line);
      const g = stationGeometry(s, colours[Math.max(0, li)], columns);
      const m = new Mesh(g, material);
      m.matrixAutoUpdate = false;
      m.castShadow = true;
      m.receiveShadow = true;
      root.add(m);
      // Walkable floors and bounding walls for the concourse (near ground) and the platform (up on
      // the deck), so you can walk round them (metro2 MT1/MT2). One per station name is enough, but a
      // couple of extra on an interchange is harmless.
      // Physics-only floors/walls for the concourse and platform. NOT in cityColliders — that set
      // is the street's "ground", and the raised deck would hijack it for traffic and walkers below.
      // The player stands on these by ordinary collision; inside a station its ground check uses any
      // collider (LocalPlayer), and it's placed on each level by an exact-height teleport.
      for (const c of stationColliders(s)) {
        const q = new Quaternion().setFromAxisAngle(UP, s.heading);
        colliders.push(world.createCollider(rapier.ColliderDesc.cuboid(c.hx, c.hy, c.hz).setTranslation(c.x, c.y, c.z).setRotation(q)));
      }
    }
    const pos = new Vector3(),
      rot = new Quaternion(),
      scl = new Vector3();
    for (const m of columns) {
      m.decompose(pos, rot, scl);
      colliders.push(
        world.createCollider(
          rapier.ColliderDesc.cuboid(1.1, PIER_DEPTH / 2, 1.1)
            .setTranslation(pos.x, pos.y, pos.z)
            .setRotation(rot),
        ),
      );
    }

    // Coaches: as many instances as could ever be out at once.
    const { body, stripe } = coachGeometries();
    const most = trains.reduce((n, t) => n + Math.ceil(t.run.duration / 120 + 1) * COACHES, 0);
    const coachMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.2 });
    const stripeMat = new MeshStandardMaterial({ color: "#ffffff", roughness: 0.6 });
    const coachBody = new InstancedMesh(body, coachMat, most);
    const coachStripe = new InstancedMesh(stripe, stripeMat, most);
    for (let i = 0; i < most; i++) coachStripe.setColorAt(i, colours[0]);
    for (const m of [coachBody, coachStripe]) {
      m.count = 0;
      m.frustumCulled = false; // they move; bounds would need recomputing every frame
      root.add(m);
    }

    return {
      root,
      colliders,
      trains,
      coachBody,
      coachStripe,
      dispose: () => {
        root.traverse((o) => {
          const m = o as Mesh;
          if (m.isMesh) m.geometry.dispose();
        });
        material.dispose();
        coachMat.dispose();
        stripeMat.dispose();
        (pierMeshMaterial(root) ?? []).forEach((x) => x.dispose());
      },
    };
  }, [data, world, rapier]);

  useEffect(
    () => () => {
      if (!built) return;
      for (const c of built.colliders) {
        cityColliders.delete(c.handle);
        citySurface.delete(c.handle);
        world.removeCollider(c, false);
      }
      built.dispose();
    },
    [built, world],
  );

  // Trains where the timetable has them; chunks beyond the fog hidden.
  const o = useMemo(() => new Object3D(), []);
  const at = useMemo(() => ({ x: 0, y: 0, z: 0, heading: 0, pitch: 0 }), []);
  const colours = useMemo(() => data?.lines.map((l) => new Color(l.colour)) ?? [], [data]);
  useFrame(({ camera, scene }) => {
    if (!built) return;
    const far = scene.fog instanceof Fog ? scene.fog.far : Infinity;
    for (const c of built.root.children) {
      const m = c as Mesh;
      if (m.isMesh && !(m as InstancedMesh).isInstancedMesh && m.geometry.boundingSphere) {
        const b = m.geometry.boundingSphere;
        m.visible = Math.hypot(b.center.x - camera.position.x, b.center.z - camera.position.z) - b.radius < far;
      }
    }
    const serviceS = dayClock.hour * 60;
    let n = 0;
    const cap = built.coachBody.instanceMatrix.count;
    for (const t of built.trains) {
      for (const tau of trainsOut(serviceS, t.run.duration, t.offset)) {
        const head = t.run.at(tau);
        for (let c = 0; c < COACHES && n < cap; c++) {
          // Each coach's middle, behind the front of the train; not drawn before it's on the track.
          const s = head - COACH_M / 2 - c * (COACH_M + COACH_GAP_M);
          if (s < 0 || s > t.track.length) continue;
          t.track.at(s, at);
          if (Math.hypot(at.x - camera.position.x, at.z - camera.position.z) > far + 50) continue;
          o.position.set(at.x, at.y, at.z);
          o.rotation.set(-at.pitch, at.heading, 0, "YXZ");
          o.updateMatrix();
          built.coachBody.setMatrixAt(n, o.matrix);
          built.coachStripe.setMatrixAt(n, o.matrix);
          built.coachStripe.setColorAt(n, colours[t.line]);
          n++;
        }
      }
    }
    built.coachBody.count = built.coachStripe.count = n;
    built.coachBody.instanceMatrix.needsUpdate = built.coachStripe.instanceMatrix.needsUpdate = true;
    if (built.coachStripe.instanceColor) built.coachStripe.instanceColor.needsUpdate = true;
  });

  if (!built || !data) return null;

  // Build a direction-labelled run list per station, for NextTrainBoard.
  const stationRuns = data.stations.map((s) => {
    const line = data.lines.find((l) => l.name === s.line);
    if (!line) return [];
    const tracks = runningTracks(line.tracks);
    return tracks.map((track, ti) => {
      const terminus = data.stations.filter((x) => x.line === line.name);
      const dir = ti === 0 ? terminus[terminus.length - 1]?.name ?? "→" : terminus[0]?.name ?? "←";
      return { track, run: new Run(track.length, [track.nearest(s.x, s.z).s]), direction: dir };
    });
  });

  return (
    <>
      <primitive object={built.root} />
      {data.stations.map((s, i) => (
        <NextTrainBoard key={`ntb-${i}`} station={s} runs={stationRuns[i]} />
      ))}
      {data.stations.map((s, i) => (
        <EscalatorSteps key={`esc-${i}`} station={s} />
      ))}
    </>
  );
}

/** The pier material (shared by each line's pier and cap meshes), to dispose. */
function pierMeshMaterial(root: Group) {
  const set = new Set<MeshStandardMaterial>();
  root.traverse((o) => {
    const m = o as InstancedMesh;
    if (m.isInstancedMesh && m.material instanceof MeshStandardMaterial && !m.material.vertexColors && m.material.color.equals(CONCRETE)) set.add(m.material);
  });
  return [...set];
}
