// Custom GLB writer — no browser APIs needed.
// GLB = binary GLTF 2.0.  Format spec: https://registry.khronos.org/glTF/specs/2.0/
//
// File layout:
//   12-byte header (magic, version, total length)
//   JSON chunk  (type 0x4E4F534A, padded to 4 bytes with spaces)
//   BIN  chunk  (type 0x004E4942, padded to 4 bytes with zeros)

import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { BufferGeometry } from "three";

type ComponentType = 5120 | 5121 | 5122 | 5123 | 5125 | 5126; // GLTF component types
const CT_FLOAT = 5126 as ComponentType;

/** Build a GLB Buffer from a non-indexed BufferGeometry. */
function geometryToGlb(geo: BufferGeometry): Buffer {
  const attrs = geo.attributes;
  const names = Object.keys(attrs);

  // Map THREE.js attribute names to GLTF semantic names.
  const semanticOf = (name: string): string => {
    if (name === "position") return "POSITION";
    if (name === "normal")   return "NORMAL";
    if (name === "color")    return "COLOR_0";
    return `_${name.toUpperCase()}`; // custom attributes
  };

  // Pack all attribute data into one binary buffer, tracking byte offsets.
  const chunks: { name: string; buf: ArrayBuffer; count: number; type: string; componentType: ComponentType; min?: number[]; max?: number[] }[] = [];
  let totalBytes = 0;

  for (const name of names) {
    const attr = attrs[name];
    const f32 = new Float32Array(attr.count * attr.itemSize);
    for (let i = 0; i < attr.count; i++)
      for (let j = 0; j < attr.itemSize; j++)
        f32[i * attr.itemSize + j] = attr.getComponent(i, j);

    // Compute min/max for POSITION (required by spec).
    let min: number[] | undefined, max: number[] | undefined;
    if (name === "position") {
      min = Array(attr.itemSize).fill(Infinity);
      max = Array(attr.itemSize).fill(-Infinity);
      for (let i = 0; i < attr.count; i++)
        for (let j = 0; j < attr.itemSize; j++) {
          const v = f32[i * attr.itemSize + j];
          if (v < min[j]) min[j] = v;
          if (v > max[j]) max[j] = v;
        }
    }

    const typeMap: Record<number, string> = { 1: "SCALAR", 2: "VEC2", 3: "VEC3", 4: "VEC4" };
    chunks.push({
      name, buf: f32.buffer,
      count: attr.count,
      type: typeMap[attr.itemSize] ?? "SCALAR",
      componentType: CT_FLOAT,
      ...(min ? { min, max } : {}),
    });
    totalBytes += f32.byteLength;
  }

  // Build the binary buffer (concatenated attribute data).
  const binBuf = Buffer.alloc(totalBytes);
  let offset = 0;
  const byteOffsets: number[] = [];
  for (const ch of chunks) {
    byteOffsets.push(offset);
    Buffer.from(ch.buf).copy(binBuf, offset);
    offset += ch.buf.byteLength;
  }

  // Build GLTF JSON.
  const bufferViews = chunks.map((ch, i) => ({
    buffer: 0,
    byteOffset: byteOffsets[i],
    byteLength: ch.buf.byteLength,
    target: ch.name === "position" || ch.name === "normal" ? 34962 : undefined,
  }));

  const accessors = chunks.map((ch, i) => ({
    bufferView: i,
    byteOffset: 0,
    componentType: ch.componentType,
    count: ch.count,
    type: ch.type,
    ...(ch.min ? { min: ch.min, max: ch.max } : {}),
  }));

  const attributesObj: Record<string, number> = {};
  chunks.forEach((ch, i) => { attributesObj[semanticOf(ch.name)] = i; });

  const gltf = {
    asset: { version: "2.0", generator: "nagari-modelgen" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: attributesObj, mode: 4 }] }],
    accessors,
    bufferViews,
    buffers: [{ byteLength: totalBytes }],
  };

  const jsonStr = JSON.stringify(gltf);
  // Pad JSON to 4-byte boundary with spaces.
  const jsonPadded = jsonStr + " ".repeat((4 - (jsonStr.length % 4)) % 4);
  const jsonBuf = Buffer.from(jsonPadded, "utf8");

  // Pad binary to 4-byte boundary with zeros.
  const binPadded = binBuf.length % 4 === 0 ? binBuf : Buffer.concat([binBuf, Buffer.alloc(4 - (binBuf.length % 4))]);

  // Assemble GLB.
  const headerLen = 12;
  const jsonChunkLen = 8 + jsonBuf.length;
  const binChunkLen  = 8 + binPadded.length;
  const totalLen = headerLen + jsonChunkLen + binChunkLen;

  const out = Buffer.alloc(totalLen);
  let p = 0;
  // Header
  out.writeUInt32LE(0x46546C67, p); p += 4; // 'glTF'
  out.writeUInt32LE(2, p);          p += 4;
  out.writeUInt32LE(totalLen, p);   p += 4;
  // JSON chunk
  out.writeUInt32LE(jsonBuf.length, p); p += 4;
  out.writeUInt32LE(0x4E4F534A, p);    p += 4; // 'JSON'
  jsonBuf.copy(out, p); p += jsonBuf.length;
  // BIN chunk
  out.writeUInt32LE(binPadded.length, p); p += 4;
  out.writeUInt32LE(0x004E4942, p);       p += 4; // 'BIN\0'
  binPadded.copy(out, p);

  return out;
}

/** Export a BufferGeometry as a binary .glb file. */
export function exportGlb(geometry: BufferGeometry, outPath: string): void {
  const glb = geometryToGlb(geometry);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, glb);
}
