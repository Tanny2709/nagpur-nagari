import { CuboidCollider, CylinderCollider, RigidBody } from "@react-three/rapier";
import { BoxGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// Blockout stand-ins for hero landmarks. Replace with hand-modelled glTF built
// from on-site reference photos (plan: 2 to 5 days per landmark).

const SANDSTONE = "#d9a066";

/** Zero Mile Stone: plinth, tapering sandstone pillar, four horses at the corners. */
export function ZeroMile() {
  return (
    <RigidBody type="fixed" colliders={false}>
      <CuboidCollider args={[3.2, 0.3, 3.2]} position={[0, 0.3, 0]} />
      <CuboidCollider args={[0.7, 3, 0.7]} position={[0, 3.6, 0]} />
      {/* railing-lined platform */}
      <mesh position={[0, 0.3, 0]}>
        <boxGeometry args={[6.4, 0.6, 6.4]} />
        <meshStandardMaterial color="#cbb79a" />
      </mesh>
      <mesh position={[0, 0.9, 0]}>
        <boxGeometry args={[2.2, 0.6, 2.2]} />
        <meshStandardMaterial color={SANDSTONE} />
      </mesh>
      <mesh position={[0, 3.6, 0]}>
        <cylinderGeometry args={[0.38, 0.62, 5.4, 4]} />
        <meshStandardMaterial color={SANDSTONE} flatShading />
      </mesh>
      <mesh position={[0, 6.5, 0]}>
        <coneGeometry args={[0.5, 0.6, 4]} />
        <meshStandardMaterial color={SANDSTONE} flatShading />
      </mesh>
      {[
        [2.3, 2.3],
        [-2.3, 2.3],
        [2.3, -2.3],
        [-2.3, -2.3],
      ].map(([x, z]) => (
        <Horse key={`${x}${z}`} position={[x, 0.6, z]} facing={Math.atan2(x, z)} />
      ))}
    </RigidBody>
  );
}

/** A horse statue, as one mesh: body, neck and four legs. */
const HORSE = (() => {
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0) => new BoxGeometry(w, h, d).rotateX(rx).translate(x, y, z);
  const legs = [
    [0.15, 0.4],
    [-0.15, 0.4],
    [0.15, -0.4],
    [-0.15, -0.4],
  ].map(([x, z]) => box(0.1, 0.66, 0.1, x, 0.33, z));
  return mergeGeometries([box(0.45, 0.5, 1.2, 0, 0.9, 0), box(0.3, 0.75, 0.35, 0, 1.45, 0.55, -0.5), ...legs])!;
})();

function Horse({ position, facing }: { position: [number, number, number]; facing: number }) {
  return (
    <mesh geometry={HORSE} position={position} rotation-y={facing}>
      <meshStandardMaterial color="#e2d4bf" />
    </mesh>
  );
}

/** Generic roadside chai tapri: a stall with a tin roof and a bench. */
export function ChaiTapri({ position }: { position: [number, number, number] }) {
  return (
    <RigidBody type="fixed" colliders={false} position={position}>
      <CuboidCollider args={[1.4, 0.55, 0.7]} position={[0, 0.55, 0]} />
      <mesh position={[0, 0.55, 0]}>
        <boxGeometry args={[2.8, 1.1, 1.4]} />
        <meshStandardMaterial color="#2f7a5b" />
      </mesh>
      {/* kettle */}
      <mesh position={[0.6, 1.25, 0]}>
        <cylinderGeometry args={[0.15, 0.18, 0.3, 10]} />
        <meshStandardMaterial color="#b0b0b0" metalness={0.6} roughness={0.3} />
      </mesh>
      {/* posts and tin roof */}
      {[-1.3, 1.3].map((x) => (
        <mesh key={x} position={[x, 1.3, -0.6]}>
          <boxGeometry args={[0.08, 2.6, 0.08]} />
          <meshStandardMaterial color="#5a4a3a" />
        </mesh>
      ))}
      <mesh position={[0, 2.6, 0.1]} rotation-x={0.15}>
        <boxGeometry args={[3.4, 0.05, 2.4]} />
        <meshStandardMaterial color="#8c9aa3" metalness={0.4} />
      </mesh>
      {/* bench in front */}
      <mesh position={[0, 0.25, 1.6]}>
        <boxGeometry args={[2.4, 0.08, 0.4]} />
        <meshStandardMaterial color="#7a5a3a" />
      </mesh>
    </RigidBody>
  );
}

/**
 * Deekshabhoomi, the stupa where Dr B. R. Ambedkar and his followers took up Buddhism in 1956:
 * a drum and a dome, sized from Google Open Buildings 2.5D heights (about 40 m across, its top
 * about 25 m up). A respectful stand-in until the hand-made model.
 * TODO-VERIFY: proportions, colour, the base and the top, from reference photos; reviewed by
 * the community before launch (plan R8).
 */
export function Deekshabhoomi() {
  const R = 20;
  const DRUM = 10;
  const RISE = 15;
  return (
    <RigidBody type="fixed" colliders={false}>
      <CylinderCollider args={[DRUM / 2, R]} position={[0, DRUM / 2, 0]} />
      <CylinderCollider args={[RISE / 2, R * 0.7]} position={[0, DRUM + RISE / 2, 0]} />
      <mesh position={[0, DRUM / 2, 0]}>
        <cylinderGeometry args={[R, R, DRUM, 48]} />
        <meshStandardMaterial color="#efece4" roughness={0.6} />
      </mesh>
      <mesh position={[0, DRUM, 0]} scale={[R, RISE, R]}>
        <sphereGeometry args={[1, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color="#f4f2ec" roughness={0.5} />
      </mesh>
    </RigidBody>
  );
}
