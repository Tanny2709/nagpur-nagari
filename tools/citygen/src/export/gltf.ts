// Writes one .glb per tile: one mesh per material, positions relative to the tile corner,
// compressed with meshopt (EXT_meshopt_compression + KHR_mesh_quantization).
// Materials are placeholders carrying only a name; the game assigns the real ones.

import { Document, Logger, NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMeshQuantization } from "@gltf-transform/extensions";
import { meshopt } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";
import type { MaterialName, MeshBuilder } from "../mesh.ts";

export async function writeTileGlb(
  name: string,
  origin: [number, number, number],
  parts: Map<MaterialName, MeshBuilder>,
): Promise<{ glb: Uint8Array; triangles: number }> {
  await MeshoptEncoder.ready;
  const doc = new Document().setLogger(new Logger(Logger.Verbosity.WARN));
  const buffer = doc.createBuffer();
  const root = doc.createNode(name).setTranslation(origin);
  doc.createScene(name).addChild(root);
  let triangles = 0;

  // Stable order so builds are reproducible.
  for (const mat of [...parts.keys()].sort()) {
    const b = parts.get(mat)!;
    if (!b.idx.length) continue;
    const pos = new Float32Array(b.pos.length);
    for (let k = 0; k < b.pos.length; k += 3) {
      pos[k] = b.pos[k] - origin[0];
      pos[k + 1] = b.pos[k + 1] - origin[1];
      pos[k + 2] = b.pos[k + 2] - origin[2];
    }
    const vertexCount = pos.length / 3;
    const prim = doc
      .createPrimitive()
      .setAttribute("POSITION", doc.createAccessor().setType("VEC3").setArray(pos).setBuffer(buffer))
      .setAttribute("NORMAL", doc.createAccessor().setType("VEC3").setArray(normals(pos, b.idx)).setBuffer(buffer))
      .setIndices(
        doc
          .createAccessor()
          .setType("SCALAR")
          .setArray(vertexCount > 65535 ? new Uint32Array(b.idx) : new Uint16Array(b.idx))
          .setBuffer(buffer),
      )
      .setMaterial(doc.createMaterial(mat));
    if (b.facade) prim.setAttribute("_FACADE", doc.createAccessor().setType("VEC4").setArray(new Float32Array(b.facade)).setBuffer(buffer));
    if (b.color) prim.setAttribute("COLOR_0", doc.createAccessor().setType("VEC3").setArray(new Float32Array(b.color)).setBuffer(buffer));
    root.addChild(doc.createNode(mat).setMesh(doc.createMesh(mat).addPrimitive(prim)));
    triangles += b.idx.length / 3;
  }

  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: "medium", quantizeGeneric: 16 }));
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({
    "meshopt.encoder": MeshoptEncoder,
  });
  return { glb: await io.writeBinary(doc), triangles };
}

/** Smooth vertex normals (area-weighted) from indexed triangles. */
function normals(pos: Float32Array, idx: number[]): Float32Array {
  const n = new Float32Array(pos.length);
  for (let k = 0; k < idx.length; k += 3) {
    const a = idx[k] * 3, b = idx[k + 1] * 3, c = idx[k + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const v of [a, b, c]) {
      n[v] += nx;
      n[v + 1] += ny;
      n[v + 2] += nz;
    }
  }
  for (let k = 0; k < n.length; k += 3) {
    const l = Math.hypot(n[k], n[k + 1], n[k + 2]) || 1;
    n[k] /= l;
    n[k + 1] /= l;
    n[k + 2] /= l;
    if (l === 1 && n[k] === 0 && n[k + 1] === 0 && n[k + 2] === 0) n[k + 1] = 1;
  }
  return n;
}
