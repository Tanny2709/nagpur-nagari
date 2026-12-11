// The vehicle the player is on, as three.js objects that move: a ground frame that follows the
// road surface under the wheels, the chassis on top that rolls, pitches or leans, wheels that
// spin and steer and ride the suspension, and a two-wheeler's handlebar and fork that steer.
//
//   ground (tilted to the road, heaving on the springs)
//   ├─ chassis (body roll and pitch, or a two-wheeler's lean): body, glass, steering front, rider
//   └─ wheels (four-wheelers: they stay on the road while the body rolls)
//   two-wheelers' wheels hang off the chassis instead, leaning with it.

import { type BufferGeometry, Group, Mesh, MeshStandardMaterial } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { vehicleMaterial } from "../world/vehicleModels";
import { modelParts, wheelGeometry } from "./models";
import { BODY_UP, type DriveKind, SPECS } from "./specs";

export class VehicleVisual {
  readonly ground = new Group();
  readonly chassis = new Group();
  private readonly front = new Group();
  private readonly wheels: Group[] = [];
  private readonly geometries: BufferGeometry[] = [];
  private readonly materials = [vehicleMaterial(), new MeshStandardMaterial({ color: "#1d2a33", transparent: true, opacity: 0.4, roughness: 0.1, metalness: 0.2, depthWrite: false })];
  private spin = 0;

  constructor(readonly kind: DriveKind, paint: string) {
    const spec = SPECS[kind];
    const parts = modelParts(kind, paint);
    const add = (parent: Group, gs: BufferGeometry[], material: 0 | 1) => {
      if (!gs.length) return;
      const g = mergeGeometries(gs)!;
      this.geometries.push(g);
      const m = new Mesh(g, this.materials[material]);
      m.castShadow = material === 0;
      parent.add(m);
    };
    this.ground.add(this.chassis);
    add(this.chassis, parts.body, 0);
    add(this.chassis, parts.glass, 1);
    this.chassis.add(this.front);
    this.front.position.z = parts.frontPivot;
    add(this.front, parts.front.map((g) => g.translate(0, 0, -parts.frontPivot)), 0);
    const wheel = wheelGeometry(kind);
    this.geometries.push(wheel);
    for (const w of spec.wheels) {
      const holder = new Group();
      holder.position.set(w.x, w.r, w.z);
      const spinner = new Mesh(wheel, this.materials[0]);
      holder.add(spinner);
      (spec.twoWheeler ? this.chassis : this.ground).add(holder);
      this.wheels.push(holder);
    }
  }

  /**
   * Sets this frame's pose. heave: the ground frame's height (m) relative to the body's flat
   * ground; groundPitch / groundRoll: the road's tilt under the vehicle; tilt: [chassis pitch
   * (+ nose up), roll (+ right side down, or lean right)]; steer: front wheel angle (+ right);
   * travel: metres rolled this frame; wheelDrop: each wheel's offset from the road plane.
   */
  update(heave: number, groundPitch: number, groundRoll: number, tilt: [number, number], steer: number, travel: number, wheelDrop: number[]) {
    const spec = SPECS[this.kind];
    this.ground.position.y = -BODY_UP + heave;
    this.ground.rotation.set(-groundPitch, 0, groundRoll, "YXZ");
    this.chassis.rotation.set(-tilt[0], 0, tilt[1], "YXZ");
    this.front.rotation.y = -steer;
    this.spin += travel / spec.wheels[0].r;
    spec.wheels.forEach((w, i) => {
      const h = this.wheels[i];
      h.position.y = w.r + (wheelDrop[i] ?? 0);
      h.rotation.set(this.spin, w.front ? -steer : 0, 0, "YXZ");
    });
  }

  dispose() {
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}
