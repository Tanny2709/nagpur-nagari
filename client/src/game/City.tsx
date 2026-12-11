import { CuboidCollider, RigidBody, useRapier } from "@react-three/rapier";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  ExtrudeGeometry,
  InstancedMesh,
  Object3D,
  Shape,
  ShapeGeometry,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { useGame } from "../store";
import { ZeroMile, ChaiTapri } from "./landmarks";

/** Format written by tools/osm/fetch-tile.mjs. Coordinates are metres; +x east, -z north. */
export interface Tile {
  name: string;
  origin: { lat: number; lon: number };
  buildings: { h: number; pts: [number, number][] }[];
  roads: { kind: string; w: number; pts: [number, number][] }[];
  water: [number, number][][];
  parks: [number, number][][];
}

const FACADE = ["#e8d9b5", "#f1e3c6", "#d8b48a", "#c98d6b", "#e9c46a", "#cfd8dc", "#f4f1ea", "#b5c99a", "#e7a977", "#9fb4c7"];

export function City() {
  const [tile, setTile] = useState<Tile | null | undefined>(undefined);

  useEffect(() => {
    fetch("/tiles/sitabuldi.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((t: Tile | null) => (t?.buildings ? t : null))
      .catch(() => null) // Vite serves index.html for missing files, which fails JSON parsing
      .then((t) => {
        setTile(t);
        useGame.setState({ mapSource: t ? "osm" : "procedural" });
      });
  }, []);

  return (
    <>
      <Ground />
      <ZeroMile />
      <ChaiTapri position={[15, 0, 3]} />
      {tile === null && <ProceduralBlock />}
      {tile && <OsmTile tile={tile} />}
    </>
  );
}

function Ground() {
  return (
    <RigidBody type="fixed" colliders={false}>
      <CuboidCollider args={[1500, 0.5, 1500]} position={[0, -0.5, 0]} friction={0} />
      <mesh rotation-x={-Math.PI / 2}>
        <planeGeometry args={[3000, 3000]} />
        <meshStandardMaterial color="#c4ae86" />
      </mesh>
    </RigidBody>
  );
}

// ---------------------------------------------------------------------------
// OSM tile: buildings extruded from real footprints, roads as flat ribbons.
// ---------------------------------------------------------------------------

function OsmTile({ tile }: { tile: Tile }) {
  const { world, rapier } = useRapier();

  const { buildings, roads, water, parks } = useMemo(() => buildTileGeometry(tile), [tile]);

  // Static colliders created directly in Rapier: thousands of React collider components would be slow to mount.
  useEffect(() => {
    const created = tile.buildings.flatMap((b) => {
      const verts = new Float32Array(b.pts.length * 6);
      b.pts.forEach(([x, z], i) => verts.set([x, 0, z, x, b.h, z], i * 6));
      const desc = rapier.ColliderDesc.convexHull(verts);
      return desc ? [world.createCollider(desc.setFriction(0))] : [];
    });
    return () => created.forEach((c) => world.removeCollider(c, false));
  }, [tile, world, rapier]);

  return (
    <group>
      <mesh geometry={buildings}>
        <meshStandardMaterial vertexColors />
      </mesh>
      <mesh geometry={roads} position-y={0.03}>
        <meshStandardMaterial color="#4a4744" />
      </mesh>
      <mesh geometry={parks} position-y={0.02}>
        <meshStandardMaterial color="#7fa35a" />
      </mesh>
      <mesh geometry={water} position-y={0.04}>
        <meshStandardMaterial color="#4f8fb3" roughness={0.2} />
      </mesh>
    </group>
  );
}

function buildTileGeometry(tile: Tile) {
  const color = new Color();
  const parts = tile.buildings.map((b, i) => {
    // Shape lives in XY; after rotateX(-90deg) shape y becomes world -z, extrusion becomes +y.
    const shape = new Shape(b.pts.map(([x, z]) => ({ x, y: -z }) as never));
    const g = new ExtrudeGeometry(shape, { depth: b.h, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    color.set(FACADE[i % FACADE.length]);
    const n = g.attributes.position.count;
    const c = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) c.set([color.r, color.g, color.b], k * 3);
    g.setAttribute("color", new BufferAttribute(c, 3));
    return g;
  });
  const buildings = (parts.length && mergeGeometries(parts)) || new BufferGeometry();
  parts.forEach((p) => p.dispose());

  return {
    buildings,
    roads: ribbons(tile.roads),
    parks: flatPolygons(tile.parks),
    water: flatPolygons(tile.water),
  };
}

function ribbons(roads: Tile["roads"]) {
  const pos: number[] = [];
  for (const r of roads) {
    const hw = r.w / 2;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i];
      const [bx, bz] = r.pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az) || 1;
      const nx = (-(bz - az) / len) * hw;
      const nz = ((bx - ax) / len) * hw;
      // two triangles, counter-clockwise seen from above
      pos.push(ax + nx, 0, az + nz, bx - nx, 0, bz - nz, bx + nx, 0, bz + nz);
      pos.push(ax + nx, 0, az + nz, ax - nx, 0, az - nz, bx - nx, 0, bz - nz);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.computeVertexNormals();
  // Normals can point down depending on winding; roads are flat, so force them up.
  const nrm = g.attributes.normal as BufferAttribute;
  for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
  return g;
}

function flatPolygons(polys: [number, number][][]) {
  const parts = polys
    .filter((p) => p.length >= 3)
    .map((p) => {
      const g = new ShapeGeometry(new Shape(p.map(([x, z]) => ({ x, y: -z }) as never)));
      g.rotateX(-Math.PI / 2);
      return g;
    });
  return (parts.length && mergeGeometries(parts)) || new BufferGeometry();
}

// ---------------------------------------------------------------------------
// Fallback when no OSM tile has been generated: a seeded grid of blocks.
// ---------------------------------------------------------------------------

const BLOCK = 46;
const ROAD = 14;
const GRID = 6; // blocks each side of the centre

interface Box {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  color: string;
}

function ProceduralBlock() {
  const { world, rapier } = useRapier();
  const boxes = useMemo(generateBoxes, []);
  const mesh = useRef<InstancedMesh>(null);

  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const o = new Object3D();
    const c = new Color();
    boxes.forEach((b, i) => {
      o.position.set(b.x, b.h / 2, b.z);
      o.scale.set(b.w, b.h, b.d);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      m.setColorAt(i, c.set(b.color));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [boxes]);

  useEffect(() => {
    const created = boxes.map((b) =>
      world.createCollider(rapier.ColliderDesc.cuboid(b.w / 2, b.h / 2, b.d / 2).setTranslation(b.x, b.h / 2, b.z).setFriction(0)),
    );
    return () => created.forEach((c) => world.removeCollider(c, false));
  }, [boxes, world, rapier]);

  return (
    <group>
      <instancedMesh ref={mesh} args={[undefined, undefined, boxes.length]}>
        <boxGeometry />
        <meshStandardMaterial />
      </instancedMesh>
      <Pavements />
      <Trees />
    </group>
  );
}

function generateBoxes(): Box[] {
  const rnd = mulberry32(440001); // Nagpur PIN code as seed
  const out: Box[] = [];
  const step = BLOCK + ROAD;
  for (let i = -GRID; i <= GRID; i++) {
    for (let j = -GRID; j <= GRID; j++) {
      if (i === 0 && j === 0) continue; // Zero Mile square
      const cx = i * step;
      const cz = j * step;
      // split each block into 2x2 lots with small gaps (gullies)
      for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        if (rnd() < 0.12) continue; // empty plot
        const w = BLOCK / 2 - 2 - rnd() * 4;
        const d = BLOCK / 2 - 2 - rnd() * 4;
        const floors = 2 + Math.floor(rnd() * (Math.abs(i) + Math.abs(j) < 4 ? 7 : 4));
        out.push({
          x: cx + (lx * BLOCK) / 4,
          z: cz + (lz * BLOCK) / 4,
          w,
          d,
          h: floors * 3.2,
          color: FACADE[Math.floor(rnd() * FACADE.length)],
        });
      }
    }
  }
  return out;
}

function Pavements() {
  const ref = useRef<InstancedMesh>(null);
  const count = (GRID * 2 + 1) ** 2;
  useLayoutEffect(() => {
    const o = new Object3D();
    let k = 0;
    const step = BLOCK + ROAD;
    for (let i = -GRID; i <= GRID; i++)
      for (let j = -GRID; j <= GRID; j++) {
        o.position.set(i * step, 0.04, j * step);
        o.scale.set(BLOCK + 3, 0.08, BLOCK + 3);
        o.updateMatrix();
        ref.current!.setMatrixAt(k++, o.matrix);
      }
    ref.current!.instanceMatrix.needsUpdate = true;
  }, [count]);
  return (
    <>
      {/* asphalt under the whole grid */}
      <mesh rotation-x={-Math.PI / 2} position-y={0.01}>
        <planeGeometry args={[(GRID * 2 + 1) * (BLOCK + ROAD), (GRID * 2 + 1) * (BLOCK + ROAD)]} />
        <meshStandardMaterial color="#4a4744" />
      </mesh>
      <instancedMesh ref={ref} args={[undefined, undefined, count]}>
        <boxGeometry />
        <meshStandardMaterial color="#b9a88c" />
      </instancedMesh>
    </>
  );
}

/** Neem trees along the roads (visual only). */
function Trees() {
  const trunks = useRef<InstancedMesh>(null);
  const crowns = useRef<InstancedMesh>(null);
  const spots = useMemo(() => {
    const rnd = mulberry32(7);
    const pts: [number, number][] = [];
    const step = BLOCK + ROAD;
    for (let i = -GRID; i <= GRID; i++)
      for (let j = -GRID; j <= GRID; j++)
        if (rnd() < 0.5) pts.push([i * step + BLOCK / 2 + 1, j * step + (rnd() - 0.5) * BLOCK]);
    return pts;
  }, []);
  useLayoutEffect(() => {
    const o = new Object3D();
    spots.forEach(([x, z], i) => {
      o.position.set(x, 1.5, z);
      o.scale.set(1, 1, 1);
      o.updateMatrix();
      trunks.current!.setMatrixAt(i, o.matrix);
      o.position.set(x, 4.2, z);
      o.scale.setScalar(2.4);
      o.updateMatrix();
      crowns.current!.setMatrixAt(i, o.matrix);
    });
    trunks.current!.instanceMatrix.needsUpdate = true;
    crowns.current!.instanceMatrix.needsUpdate = true;
  }, [spots]);
  return (
    <>
      <instancedMesh ref={trunks} args={[undefined, undefined, spots.length]}>
        <cylinderGeometry args={[0.18, 0.25, 3, 6]} />
        <meshStandardMaterial color="#6b4f35" />
      </instancedMesh>
      <instancedMesh ref={crowns} args={[undefined, undefined, spots.length]}>
        <icosahedronGeometry args={[1, 0]} />
        <meshStandardMaterial color="#5d8a3a" flatShading />
      </instancedMesh>
    </>
  );
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
