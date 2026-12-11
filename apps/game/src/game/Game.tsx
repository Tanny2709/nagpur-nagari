import { Canvas, useFrame } from "@react-three/fiber";
import { Physics } from "@react-three/rapier";
import { Suspense, useEffect, useMemo, useRef } from "react";
import { Vector3 } from "three";
import { listen, setSoundOn } from "../world/audio";
import { bindCameraDrag } from "../input";
import { CITY_AREA } from "../config";
import { PEOPLE_COUNT, TRAFFIC_COUNT } from "../debug";
import { QUALITY } from "../quality";
import { useGame } from "../store";
import { Pedestrians } from "../world/Pedestrians";
import { Traffic } from "../world/Traffic";
import { DayNight } from "../world/DayNight";
import { OnGround } from "../world/ground";
import { Props } from "../world/Props";
import { setSurfaceDetail } from "../world/materials";
import { World } from "../world/World";
import { ChaiTapri, ZeroMile } from "./landmarks";
import { LocalPlayer } from "../player/LocalPlayer";
import { ParkedVehicles } from "../vehicles/ParkedVehicles";

export function Game() {
  const quality = useGame((s) => s.settings.quality);
  const cityReady = useGame((s) => s.city?.status === "ready");
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => (wrap.current ? bindCameraDrag(wrap.current) : undefined), []);
  useEffect(() => setSurfaceDetail(quality), [quality]);
  const sound = useGame((s) => s.settings.sound);
  useEffect(() => setSoundOn(sound), [sound]);

  return (
    <div ref={wrap} className="game">
      <Canvas
        dpr={QUALITY[quality].dpr}
        gl={{ antialias: QUALITY[quality].antialias, powerPreference: "high-performance" }}
        camera={{ fov: 60, near: 0.1, far: 1500, position: [0, 6, 20] }}
      >
        <DayNight fogFar={QUALITY[quality].fogFar} />
        <Suspense fallback={null}>
          <Physics gravity={[0, -20, 0]} paused={!cityReady}>
            <World area={CITY_AREA} />
            <OnGround x={0} z={0}>
              <ZeroMile />
            </OnGround>
            {/* On open ground south of the stone, behind the side road's footpath. */}
            <OnGround x={-0.7} z={28.8} rotationY={Math.PI / 2}>
              <ChaiTapri position={[0, 0, 0]} />
            </OnGround>
            <Props area={CITY_AREA} quality={quality} />
            <ParkedVehicles area={CITY_AREA} />
            <LocalPlayer />
          </Physics>
          {cityReady && (TRAFFIC_COUNT ?? QUALITY[quality].traffic) > 0 && <Traffic area={CITY_AREA} count={TRAFFIC_COUNT ?? QUALITY[quality].traffic} />}
          {cityReady && (PEOPLE_COUNT ?? QUALITY[quality].people) > 0 && <Pedestrians area={CITY_AREA} count={PEOPLE_COUNT ?? QUALITY[quality].people} />}
        </Suspense>
        <FpsMeter />
        <Listener />
      </Canvas>
    </div>
  );
}

/** Keeps the sound listener at the camera. */
function Listener() {
  const forward = useMemo(() => new Vector3(), []);
  useFrame(({ camera }) => {
    camera.getWorldDirection(forward);
    listen(camera.position.x, camera.position.y, camera.position.z, forward.x, forward.y, forward.z);
  });
  return null;
}

/**
 * Reports frames per second to the HUD once a second (for the low-end Android test), and the
 * renderer's draw calls, triangles and GPU objects for the debug panel and the CI budget check.
 */
function FpsMeter() {
  const acc = useRef({ frames: 0, time: 0 });
  useFrame(({ gl }, dt) => {
    acc.current.frames++;
    acc.current.time += dt;
    if (acc.current.time >= 1) {
      // useFrame runs before this frame renders, so info.render still holds the last frame.
      const { render, memory } = gl.info;
      useGame.setState({
        fps: Math.round(acc.current.frames / acc.current.time),
        stats: { calls: render.calls, triangles: render.triangles, geometries: memory.geometries, textures: memory.textures },
      });
      acc.current = { frames: 0, time: 0 };
    }
  });
  return null;
}
