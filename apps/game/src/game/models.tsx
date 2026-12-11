// Placeholder low-poly models. Swap for glTF (meshopt + KTX2) from Blender once art is ready.
// Convention: group origin is the physics body centre; feet are at y = FEET_Y.

export const FEET_Y = -0.85;

export function Avatar({ color, seated = false }: { color: string; seated?: boolean }) {
  const legY = FEET_Y + 0.42;
  return (
    <group position={[0, seated ? 0.15 : 0, 0]}>
      {!seated && (
        <>
          <mesh position={[-0.12, legY, 0]}>
            <boxGeometry args={[0.16, 0.84, 0.18]} />
            <meshStandardMaterial color="#2f3640" />
          </mesh>
          <mesh position={[0.12, legY, 0]}>
            <boxGeometry args={[0.16, 0.84, 0.18]} />
            <meshStandardMaterial color="#2f3640" />
          </mesh>
        </>
      )}
      {/* kurta / shirt */}
      <mesh position={[0, FEET_Y + 1.15, 0]}>
        <boxGeometry args={[0.5, 0.65, 0.28]} />
        <meshStandardMaterial color={color} />
      </mesh>
      <mesh position={[0, FEET_Y + 1.62, 0]}>
        <sphereGeometry args={[0.17, 16, 12]} />
        <meshStandardMaterial color="#b07a4f" />
      </mesh>
      {/* hair, also marks which way is the face (+z) */}
      <mesh position={[0, FEET_Y + 1.7, -0.04]}>
        <sphereGeometry args={[0.17, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color="#1e1a17" />
      </mesh>
    </group>
  );
}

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
