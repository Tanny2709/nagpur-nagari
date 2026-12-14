// Animated escalator tread meshes — the visible moving band that makes the escalator feel
// real (plan R2 §"Physical escalators"). The player movement still uses the teleport lerp in
// stepStation(); what this adds is the visual: rubber treads scroll up the ramp continuously
// so the escalator looks live whether or not the player is on it.
//
// One EscalatorSteps is rendered per station; each station has one staircase (left of the
// near end) and one escalator (right), so only the escalator side gets moving steps.

import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import { BoxGeometry, InstancedMesh, MeshStandardMaterial, Object3D } from "three";
import type { MetroFile } from "./track";
import { CONCOURSE_Y, PLATFORM_Y, stationAt } from "./Metro";

/** Escalator speed, metres/second of vertical travel. */
const ESC_SPEED_MPS = 0.42;
/** Number of step instances in the pool — enough to fill the visible band with overlap. */
const POOL = 24;
/** Tread dimensions: width × height × depth. */
const TREAD_W = 2.6, TREAD_H = 0.14, TREAD_D = 0.68;

const RUBBER = "#2b2e31";
const STEEL = "#8d9196";

export function EscalatorSteps({ station }: { station: MetroFile["stations"][number] }) {
  const { treadMesh, sideMesh, dummy } = useMemo(() => {
    const rubberMat = new MeshStandardMaterial({ color: RUBBER, roughness: 0.9 });
    const steelMat = new MeshStandardMaterial({ color: STEEL, roughness: 0.5, metalness: 0.3 });
    const treadGeo = new BoxGeometry(TREAD_W, TREAD_H, TREAD_D);
    const sideGeo = new BoxGeometry(0.06, TREAD_H * 0.6, TREAD_D); // riser between treads
    const tread = new InstancedMesh(treadGeo, rubberMat, POOL);
    const side = new InstancedMesh(sideGeo, steelMat, POOL);
    tread.frustumCulled = false; tread.matrixAutoUpdate = false;
    side.frustumCulled = false; side.matrixAutoUpdate = false;
    return { treadMesh: tread, sideMesh: side, dummy: new Object3D() };
  }, []);

  // Escalator geometry: right (+x) side from concourseY to platformY, z from 20→4.
  const concourseY = CONCOURSE_Y;
  const platformY = PLATFORM_Y;
  const zBot = 20, zTop = 4;
  const dy = platformY - concourseY;      // ~5.65 m vertical
  const dz = zTop - zBot;                 // -16 m horizontal
  const bandLen = Math.hypot(dy, dz);     // length along the escalator slope
  const stepSpacing = bandLen / POOL;
  const angle = Math.atan2(dy, Math.abs(dz)); // slope angle (radians, positive)

  useFrame(({ clock }) => {
    const t = (clock.elapsedTime * ESC_SPEED_MPS) % bandLen;
    for (let i = 0; i < POOL; i++) {
      // Each step's fractional position along the band, looping.
      const frac = ((t + i * stepSpacing) % bandLen) / bandLen;
      const z = zBot + dz * frac;
      const y = concourseY + dy * frac;

      const [wx, wy, wz] = stationAt(station, 3.4, y, z);
      dummy.position.set(wx, wy + TREAD_H / 2, wz);
      // Rotate: station heading in Y, then tilt along the slope.
      dummy.rotation.set(-angle, station.heading, 0, "YXZ");
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      treadMesh.setMatrixAt(i, dummy.matrix);

      // Side panel / riser at the left edge of each tread.
      const [sx, sy, sz] = stationAt(station, 2.1, y + TREAD_H * 0.5, z);
      dummy.position.set(sx, sy, sz);
      dummy.updateMatrix();
      sideMesh.setMatrixAt(i, dummy.matrix);
    }
    treadMesh.instanceMatrix.needsUpdate = true;
    sideMesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      <primitive object={treadMesh} />
      <primitive object={sideMesh} />
    </>
  );
}
