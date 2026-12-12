// The player's placeholder body: boxes on a joint hierarchy that a Pose drives (pose.ts). Each
// segment is one mesh with vertex colours, all sharing one material: 13 draw calls. A skinned
// glTF model replaces this once the character art exists (plan D2), driven by the same pose.

import { BoxGeometry, type BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, Color } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ANKLE, HIP_HEIGHT, HIP_SPREAD, J, type Pose, SHIN, THIGH } from "./pose";

/** The body's origin is the physics capsule's centre; the feet stand this far below it. */
export const FEET_Y = -0.85;

const UPPER_ARM = 0.3;
const FOREARM = 0.27;
const SHOULDER = { x: 0.25, y: 0.5 };
const NECK_Y = 0.58;

export interface Look {
  shirt: string;
  trousers: string;
  skin: string;
  hair: string;
  shoes: string;
}

/** Box w x h x d with its top centre at (x, y, z), hanging down: limbs pivot at their tops. */
function box(w: number, h: number, d: number, x: number, y: number, z: number, hex: string): BufferGeometry {
  const g = new BoxGeometry(w, h, d).translate(x, y - h / 2, z);
  g.deleteAttribute("uv");
  const c = new Color(hex);
  const n = g.getAttribute("position").count;
  g.setAttribute("color", new Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3));
  return g;
}

export class Rig {
  readonly root = new Group();
  private readonly hips = new Group();
  private readonly spine = new Group();
  private readonly neck = new Group();
  private readonly hip: [Group, Group] = [new Group(), new Group()];
  private readonly knee: [Group, Group] = [new Group(), new Group()];
  private readonly ankle: [Group, Group] = [new Group(), new Group()];
  private readonly shoulder: [Group, Group] = [new Group(), new Group()];
  private readonly elbow: [Group, Group] = [new Group(), new Group()];
  private readonly material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  private readonly geometries: BufferGeometry[] = [];

  /** Repaints every vertex of colour `from` (a shirt bought in the phone's shop). */
  recolour(from: string, to: string) {
    const a = new Color(from), b = new Color(to);
    for (const g of this.geometries) {
      const c = g.getAttribute("color") as Float32BufferAttribute;
      let changed = false;
      for (let i = 0; i < c.count; i++)
        if (Math.abs(c.getX(i) - a.r) < 1e-4 && Math.abs(c.getY(i) - a.g) < 1e-4 && Math.abs(c.getZ(i) - a.b) < 1e-4) {
          c.setXYZ(i, b.r, b.g, b.b);
          changed = true;
        }
      if (changed) c.needsUpdate = true;
    }
  }

  constructor(look: Look) {
    const mesh = (parent: Group, g: BufferGeometry) => {
      this.geometries.push(g);
      const m = new Mesh(g, this.material);
      m.castShadow = true;
      parent.add(m);
    };
    this.root.add(this.hips);
    // Pelvis, then the torso (box rising from the spine joint).
    mesh(this.hips, box(0.36, 0.2, 0.22, 0, 0.12, 0, look.trousers));
    this.hips.add(this.spine);
    this.spine.position.y = 0.06;
    mesh(this.spine, box(0.46, 0.58, 0.26, 0, 0.58, 0, look.shirt));
    this.spine.add(this.neck);
    this.neck.position.y = NECK_Y;
    mesh(
      this.neck,
      mergeGeometries([
        box(0.1, 0.08, 0.1, 0, 0.08, 0, look.skin),
        box(0.24, 0.27, 0.25, 0, 0.34, 0.01, look.skin),
        box(0.26, 0.09, 0.27, 0, 0.36, -0.005, look.hair), // hair: also shows which way is the face (+z)
        box(0.26, 0.14, 0.06, 0, 0.3, -0.11, look.hair),
        box(0.06, 0.035, 0.03, 0, 0.2, 0.14, look.skin), // nose
      ]),
    );
    for (const side of [0, 1] as const) {
      const sx = side ? -1 : 1; // left is +x
      const hip = this.hip[side], knee = this.knee[side], ankle = this.ankle[side];
      this.hips.add(hip);
      hip.position.set(sx * HIP_SPREAD, 0, 0);
      mesh(hip, box(0.17, THIGH + 0.04, 0.19, 0, 0.04, 0, look.trousers));
      hip.add(knee);
      knee.position.y = -THIGH;
      mesh(knee, box(0.15, SHIN, 0.16, 0, 0, 0, look.trousers));
      knee.add(ankle);
      ankle.position.y = -SHIN;
      mesh(ankle, box(0.12, ANKLE, 0.27, 0, 0, 0.06, look.shoes));

      const shoulder = this.shoulder[side], elbow = this.elbow[side];
      this.spine.add(shoulder);
      shoulder.position.set(sx * SHOULDER.x, SHOULDER.y, 0);
      mesh(shoulder, box(0.12, UPPER_ARM + 0.05, 0.13, sx * 0.02, 0.05, 0, look.shirt));
      shoulder.add(elbow);
      elbow.position.set(sx * 0.02, -UPPER_ARM, 0);
      mesh(elbow, mergeGeometries([box(0.1, FOREARM - 0.06, 0.11, 0, 0, 0, look.skin), box(0.09, 0.1, 0.11, 0, -(FOREARM - 0.06), 0.01, look.skin)]));
    }
  }

  /** Sets every joint from the pose. A seat (hip joints' place above the ground) sits the hips there. */
  apply(p: Pose, seat?: { x: number; y: number; z: number }) {
    if (seat) this.hips.position.set(seat.x, FEET_Y + seat.y + p[J.pelvisY], seat.z);
    else this.hips.position.set(0, FEET_Y + HIP_HEIGHT + p[J.pelvisY], 0);
    this.spine.rotation.set(p[J.spinePitch], p[J.spineYaw], -p[J.spineRoll], "YXZ");
    this.neck.rotation.set(p[J.neckPitch], p[J.neckYaw], 0, "YXZ");
    const legs = [
      [J.hipL, J.hipLRoll, J.kneeL, J.footL],
      [J.hipR, J.hipRRoll, J.kneeR, J.footR],
    ] as const;
    const arms = [
      [J.shoulderL, J.shoulderLRoll, J.elbowL],
      [J.shoulderR, J.shoulderRRoll, J.elbowR],
    ] as const;
    for (const side of [0, 1] as const) {
      const out = side ? -1 : 1; // roll lifts a left limb towards +x, a right one towards -x
      const [h, hr, k, f] = legs[side];
      this.hip[side].rotation.set(-p[h], 0, out * p[hr], "ZXY");
      this.knee[side].rotation.x = p[k];
      this.ankle[side].rotation.x = -p[f];
      const [s, sr, e] = arms[side];
      this.shoulder[side].rotation.set(-p[s], 0, out * p[sr], "ZXY");
      this.elbow[side].rotation.x = -p[e];
    }
  }

  dispose() {
    for (const g of this.geometries) g.dispose();
    this.material.dispose();
  }
}
