import { CuboidCollider, RigidBody } from "@react-three/rapier";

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

function Horse({ position, facing }: { position: [number, number, number]; facing: number }) {
  return (
    <group position={position} rotation-y={facing}>
      <mesh position={[0, 0.9, 0]}>
        <boxGeometry args={[0.45, 0.5, 1.2]} />
        <meshStandardMaterial color="#e2d4bf" />
      </mesh>
      <mesh position={[0, 1.45, 0.55]} rotation-x={-0.5}>
        <boxGeometry args={[0.3, 0.75, 0.35]} />
        <meshStandardMaterial color="#e2d4bf" />
      </mesh>
      {[
        [0.15, 0.4],
        [-0.15, 0.4],
        [0.15, -0.4],
        [-0.15, -0.4],
      ].map(([x, z]) => (
        <mesh key={`${x}${z}`} position={[x, 0.33, z]}>
          <boxGeometry args={[0.1, 0.66, 0.1]} />
          <meshStandardMaterial color="#e2d4bf" />
        </mesh>
      ))}
    </group>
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
