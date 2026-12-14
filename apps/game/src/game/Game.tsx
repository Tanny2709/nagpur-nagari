import { Canvas, useFrame } from "@react-three/fiber";
import { StationView } from "./StationView";
import { SmartNpcView } from "./SmartNpcView";
import { StreetActionsView } from "./StreetActionsView";
import { MetroRide } from "./MetroRide";
import { FpsGovernor } from "../autoQuality";
import { toast } from "./progress";
import { ChallengeView } from "./ChallengeView";
import { ActivitiesView } from "./ActivitiesView";
import { Physics } from "@react-three/rapier";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { AgXToneMapping, PCFSoftShadowMap, Vector3 } from "three";
import { listen, setAudioPaused, setSoundOn } from "../world/audio";
import { bindCameraDrag } from "../input";
import { CITY_AREAS } from "../config";
import { AREA, BENCH, PEOPLE_COUNT, TRAFFIC_COUNT } from "../debug";
import { Bench } from "./BenchRunner";
import { QUALITY } from "../quality";
import { updateSettings, useGame } from "../store";
import { Pedestrians } from "../world/Pedestrians";
import { Traffic } from "../world/Traffic";
import { DayNight } from "../world/DayNight";
import { WeatherView } from "../world/WeatherView";
import { AmbienceView } from "../world/AmbienceView";
import { OnGround } from "../world/ground";
import { Props } from "../world/Props";
import { setSurfaceDetail } from "../world/materials";
import { pickArea, World } from "../world/World";
import { ChaiTapri, Deekshabhoomi, ZeroMile } from "./landmarks";
import { LocalPlayer } from "../player/LocalPlayer";
import { ParkedVehicles } from "../vehicles/ParkedVehicles";
import { Metro } from "../world/metro/Metro";
import { cameraDir } from "../map/draw";
import { photoListeners, photoRequest } from "../ui/Phone";
import { dayClock, formatClock } from "../world/sky";
import { CheatRapierBridge } from "../ui/CheatPanel";
import { PostFX } from "../world/PostFX";
import { InteractFocus } from "./InteractFocus";
import { NearShopInteriors } from "../world/NearShopInteriors";
import { AudioOcclusion } from "../world/AudioOcclusion";
import { FoodProp } from "./FoodProp";

export function Game() {
  const quality = useGame((s) => s.settings.quality);
  const cityReady = useGame((s) => s.city?.status === "ready");
  const wrap = useRef<HTMLDivElement>(null);
  // The browser can take the 3D view away (a phone short of graphics memory): say so, and offer
  // a reload rather than leave a blank screen.
  const [lost, setLost] = useState(false);
  useEffect(() => (wrap.current ? bindCameraDrag(wrap.current) : undefined), []);
  useEffect(() => setSurfaceDetail(quality), [quality]);
  const sound = useGame((s) => s.settings.sound);
  useEffect(() => setSoundOn(sound), [sound]);
  const [area, setArea] = useState<string>();
  const paused = useGame((s) => s.mapOpen);
  useEffect(() => setAudioPaused(paused), [paused]);
  useEffect(() => {
    let cancelled = false;
    pickArea(AREA ? [AREA] : CITY_AREAS).then((a) => {
      if (cancelled) return;
      setArea(a);
      useGame.setState({ area: a });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div ref={wrap} className="game">
      <Canvas
        frameloop={paused ? "never" : "always"}
        dpr={QUALITY[quality].dpr}
        gl={{
          antialias: QUALITY[quality].antialias,
          powerPreference: "high-performance",
        }}
        shadows={QUALITY[quality].shadows ? "soft" : false}
        camera={{ fov: 60, near: 0.1, far: 1500, position: [0, 6, 20] }}
        onCreated={({ gl }) => {
          // AgX tone mapping: warmer, filmic look without blown highlights (plan R1).
          gl.toneMapping = AgXToneMapping;
          gl.toneMappingExposure = 0.92;
          if (QUALITY[quality].shadows) {
            gl.shadowMap.enabled = true;
            gl.shadowMap.type = PCFSoftShadowMap;
          }
          gl.domElement.addEventListener("webglcontextlost", (e) => {
            e.preventDefault();
            setLost(true);
          });
          gl.domElement.addEventListener("webglcontextrestored", () => setLost(false));
        }}
      >
        <DayNight fogFar={QUALITY[quality].fogFar} quality={quality} />
        <WeatherView quality={quality} />
        {area && (
          <Suspense fallback={null}>
            <Physics gravity={[0, -20, 0]} paused={!cityReady}>
              <World area={area} />
              <OnGround x={0} z={0}>
                <ZeroMile />
              </OnGround>
              {/* On open ground south of the stone, behind the side road's footpath. */}
              <OnGround x={-0.7} z={28.8} rotationY={Math.PI / 2}>
                <ChaiTapri position={[0, 0, 0]} />
              </OnGround>
              {/* Keep in step with tools/citygen/areas.json landmarks (x, -y). */}
              <OnGround x={-1425.1} z={2387.0}>
                <Deekshabhoomi />
              </OnGround>
              <Props area={area} quality={quality} />
              <ParkedVehicles area={area} />
              <Metro area={area} />
              <LocalPlayer />
              {cityReady && <ActivitiesView area={area} />}
              {cityReady && <ChallengeView />}
              <MetroRide />
              {cityReady && <StreetActionsView />}
              {cityReady && <SmartNpcView />}
              {cityReady && <StationView />}
              {cityReady && <NearShopInteriors area={area} />}
              {cityReady && <AudioOcclusion />}
              {cityReady && BENCH && <Bench />}
              <CheatRapierBridge />
            </Physics>
            {cityReady && (TRAFFIC_COUNT ?? QUALITY[quality].traffic) > 0 && <Traffic area={area} count={TRAFFIC_COUNT ?? QUALITY[quality].traffic} />}
            {cityReady && (PEOPLE_COUNT ?? QUALITY[quality].people) > 0 && <Pedestrians area={area} count={PEOPLE_COUNT ?? QUALITY[quality].people} />}
          </Suspense>
        )}
        {area && cityReady && <AmbienceView area={area} />}
        <PostFX quality={quality} />
        {cityReady && <InteractFocus />}
        {cityReady && <FoodProp />}
        <FpsMeter />
        <PhotoTaker />
        <Listener />
      </Canvas>
      {lost && (
        <div className="context-lost" role="alert" data-testid="context-lost">
          <p>The graphics stopped: the device ran short of memory.</p>
          <p>Your coins and unlocks are saved. Reload to carry on, or try a lower Graphics setting.</p>
          <button onClick={() => location.reload()}>Reload</button>
        </div>
      )}
    </div>
  );
}

/** The phone's camera: renders the view once more and saves it as a PNG. */
function PhotoTaker() {
  useFrame(({ gl, scene, camera }) => {
    if (!photoRequest.pending) return;
    photoRequest.pending = false;
    gl.render(scene, camera);
    for (const l of photoListeners) l();
    // toBlob takes its snapshot now, while the frame just drawn is still in the buffer.
    gl.domElement.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `nagpur-nagari-${formatClock(dayClock.hour).replace(":", "")}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }, "image/png");
  });
  return null;
}

/** Keeps the sound listener at the camera. */
function Listener() {
  const forward = useMemo(() => new Vector3(), []);
  useFrame(({ camera }) => {
    camera.getWorldDirection(forward);
    const flat = Math.hypot(forward.x, forward.z);
    if (flat > 1e-3) [cameraDir.x, cameraDir.z] = [forward.x / flat, forward.z / flat];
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
  const governor = useMemo(() => new FpsGovernor(), []);
  useFrame(({ gl }, dt) => {
    acc.current.frames++;
    acc.current.time += dt;
    if (acc.current.time >= 1) {
      // Auto quality: a struggling device steps down a preset (only counting seconds of play).
      const g = useGame.getState();
      const fps = acc.current.frames / acc.current.time;
      if (!g.settings.auto || g.city?.status !== "ready" || g.mapOpen || document.hidden || BENCH) governor.pause();
      else {
        const lower = governor.sample(fps, g.settings.quality);
        if (lower) {
          void updateSettings({ quality: lower });
          toast(`Graphics set to ${QUALITY[lower].label.split(" ")[0]} to keep things smooth (Settings to change)`, 5);
        }
      }
      // useFrame runs before this frame renders, so info.render still holds the last frame.
      const { render, memory } = gl.info;
      useGame.setState({
        fps: Math.round(acc.current.frames / acc.current.time),
        stats: {
          calls: render.calls,
          triangles: render.triangles,
          geometries: memory.geometries,
          textures: memory.textures,
        },
      });
      acc.current = { frames: 0, time: 0 };
    }
  });
  return null;
}
