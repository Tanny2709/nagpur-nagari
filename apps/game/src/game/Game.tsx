import { Canvas, useFrame } from "@react-three/fiber";
import { Physics } from "@react-three/rapier";
import { Suspense, useEffect, useRef } from "react";
import { bindCameraDrag } from "../input";
import { CITY_AREA } from "../config";
import { useGame } from "../store";
import { World } from "../world/World";
import { ChaiTapri, ZeroMile } from "./landmarks";
import { LocalPlayer } from "./LocalPlayer";

export function Game() {
  const quality = useGame((s) => s.settings.quality);
  const cityReady = useGame((s) => s.city?.status === "ready");
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => (wrap.current ? bindCameraDrag(wrap.current) : undefined), []);

  return (
    <div ref={wrap} className="game">
      <Canvas
        dpr={quality === "low" ? 1 : [1, 1.75]}
        gl={{ antialias: quality === "high", powerPreference: "high-performance" }}
        camera={{ fov: 60, near: 0.1, far: 1500, position: [0, 6, 20] }}
      >
        <color attach="background" args={["#f2d3a2"]} />
        <fog attach="fog" args={["#f2d3a2", 120, quality === "low" ? 450 : 750]} />
        <hemisphereLight args={["#fff4e0", "#8a7350", 1.6]} />
        <directionalLight position={[120, 200, 80]} intensity={2.2} color="#ffe2b8" />
        <Suspense fallback={null}>
          <Physics gravity={[0, -20, 0]} paused={!cityReady}>
            <World area={CITY_AREA} />
            <ZeroMile />
            <ChaiTapri position={[15, 0, 3]} />
            <LocalPlayer />
          </Physics>
        </Suspense>
        <FpsMeter />
      </Canvas>
    </div>
  );
}

/** Reports frames per second to the HUD once a second (for the low-end Android test). */
function FpsMeter() {
  const acc = useRef({ frames: 0, time: 0 });
  useFrame((_, dt) => {
    acc.current.frames++;
    acc.current.time += dt;
    if (acc.current.time >= 1) {
      useGame.setState({ fps: Math.round(acc.current.frames / acc.current.time) });
      acc.current = { frames: 0, time: 0 };
    }
  });
  return null;
}
