// Placeholder low-poly models. Swap for glTF (meshopt + KTX2) from Blender once art is ready.
// Convention: group origin is the physics body centre; feet are at y = FEET_Y. The player's
// body is in player/rig.ts.

export const FEET_Y = -0.85;

export function Scooter({ color = "#d9381e" }: { color?: string }) {
  const wheelY = FEET_Y + 0.25;
  return (
    <group>
      {[0.62, -0.62].map((z) => (
        <mesh key={z} position={[0, wheelY, z]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.25, 0.25, 0.12, 16]} />
          <meshStandardMaterial color="#222" />
        </mesh>
      ))}
      {/* floorboard + body */}
      <mesh position={[0, FEET_Y + 0.38, -0.05]}>
        <boxGeometry args={[0.42, 0.14, 1.1]} />
        <meshStandardMaterial color={color} />
      </mesh>
      <mesh position={[0, FEET_Y + 0.62, -0.42]}>
        <boxGeometry args={[0.46, 0.42, 0.55]} />
        <meshStandardMaterial color={color} />
      </mesh>
      {/* front apron, handlebar */}
      <mesh position={[0, FEET_Y + 0.72, 0.55]} rotation={[-0.25, 0, 0]}>
        <boxGeometry args={[0.4, 0.75, 0.1]} />
        <meshStandardMaterial color={color} />
      </mesh>
      <mesh position={[0, FEET_Y + 1.12, 0.48]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.03, 0.03, 0.62, 8]} />
        <meshStandardMaterial color="#555" />
      </mesh>
      <mesh position={[0, FEET_Y + 1.02, 0.62]}>
        <sphereGeometry args={[0.08, 10, 8]} />
        <meshStandardMaterial color="#fff6c8" emissive="#fff0a0" emissiveIntensity={0.6} />
      </mesh>
    </group>
  );
}
