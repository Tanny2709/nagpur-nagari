// Runs the clock and the weather, and sets the sky, fog and lights from them each frame (sky.ts,
// weather.ts): clouds grey the sky and dim the sun, haze and rain draw the fog in.
//
// R1 additions (plan §"Lighting and rendering"):
//   • Sun DirectionalLight casts PCFSoft shadow maps on Medium/High; shadow camera follows
//     the player so the coverage stays tight where you are.
//   • A PMREM environment map is rebuilt every few seconds from the sky gradient and set on
//     scene.environment, so wet roads, glass and car paint reflect the actual sky colour.
//   • liveSunDir / liveSunColor / liveSunIntensity in sky.ts are kept current each frame.

import { edgeDistance } from "./tiles";
import { playerPose } from "../player/LocalPlayer";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  CanvasTexture,
  Color,
  type DirectionalLight,
  EquirectangularReflectionMapping,
  Fog,
  type HemisphereLight,
  Object3D,
  PMREMGenerator,
  type Texture,
} from "three";
import { START_TIME } from "../debug";
import { useGame } from "../store";
import { dayClock, GAME_MINUTES_PER_SECOND, nightUniform, skyUniform, START_HOUR, skyAt, liveSunDir, liveSunColor, liveSunIntensity } from "./sky";
import { stepWeather, weather } from "./weather";
import type { Quality } from "../save";
import { QUALITY } from "../quality";

const OVERCAST = new Color("#8d9196");
/** Fog starts this far out (m) in clear weather, and comes in to FOG_NEAR_RAIN in haze or rain. */
const FOG_NEAR = 120;
const FOG_NEAR_RAIN = 25;
const EDGE_HAZE_M = 60;

const GROUND_DAY = new Color("#8a7350");
const GROUND_NIGHT = new Color("#4a3a2c");

/** The real system time as an hour of the day (0..24). */
function realHour(): number {
  const d = new Date();
  return (d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600) % 24;
}

/** Build a 64×32 equirectangular gradient texture from the current sky for PMREM IBL. */
function buildEnvTex(pmrem: PMREMGenerator, sky: ReturnType<typeof skyAt>): Texture {
  const W = 64, H = 32;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, `#${sky.sky.getHexString()}`);
  grad.addColorStop(0.42, `#${sky.sky.getHexString()}`);
  grad.addColorStop(0.52, `#${sky.sky.clone().lerp(new Color("#c8b89a"), 0.5).getHexString()}`);
  grad.addColorStop(1, `#${new Color("#4a3a28").lerp(new Color("#1a130a"), sky.night).getHexString()}`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  const src = new CanvasTexture(canvas);
  src.mapping = EquirectangularReflectionMapping;
  const env = pmrem.fromEquirectangular(src).texture;
  src.dispose();
  return env;
}

export function DayNight({ fogFar, quality }: { fogFar: number; quality: Quality }) {
  const { scene, gl } = useThree();
  const hemi = useRef<HemisphereLight>(null);
  const sun = useRef<DirectionalLight>(null);
  const running = useGame((s) => s.city?.status === "ready");
  const sky = useMemo(() => skyAt(START_TIME ?? START_HOUR), []);
  const background = useMemo(() => new Color(), []);
  const grey = useMemo(() => new Color(), []);

  // Shadow target — must live in the scene so the DirectionalLight can aim at it.
  const shadowTarget = useMemo(() => new Object3D(), []);
  useEffect(() => {
    scene.add(shadowTarget);
    return () => { scene.remove(shadowTarget); };
  }, [scene, shadowTarget]);

  // Wire up the shadow light target once after both refs are set.
  useEffect(() => {
    if (sun.current) {
      sun.current.target = shadowTarget;
      shadowTarget.updateMatrixWorld();
    }
  });

  // PMREM for IBL — rebuild every ~3 s when the sky colour shifts (sunrise/sunset).
  const pmrem = useMemo(() => new PMREMGenerator(gl), [gl]);
  const envRef = useRef<Texture | null>(null);
  const lastEnvRebuild = useRef(-999);
  useEffect(() => () => { pmrem.dispose(); envRef.current?.dispose(); }, [pmrem]);

  useEffect(() => {
    dayClock.hour = START_TIME ?? realHour();
  }, []);

  useEffect(() => {
    scene.background = background;
    scene.fog = new Fog(background, 120, fogFar);
    return () => {
      scene.background = null;
      scene.fog = null;
    };
  }, [scene, background, fogFar]);

  const qp = QUALITY[quality];

  useFrame(({ scene, clock }, dt) => {
    if (running) {
      if (START_TIME === undefined) dayClock.hour = realHour();
      else dayClock.hour = (dayClock.hour + (dt * GAME_MINUTES_PER_SECOND) / 60) % 24;
      stepWeather(dt);
    }
    skyAt(dayClock.hour, sky);
    nightUniform.value = sky.night;

    // Export live sun state for shadows and other systems.
    liveSunDir.copy(sky.sunDir);
    liveSunColor.copy(sky.sunColor);
    liveSunIntensity.value = sky.sun * (1 - 0.75 * weather.cloud);

    const lum = sky.sky.r * 0.3 + sky.sky.g * 0.55 + sky.sky.b * 0.15;
    grey.copy(OVERCAST).multiplyScalar(lum / 0.55);
    background.copy(sky.sky).lerp(grey, weather.cloud * 0.8);
    if (weather.flash > 0) background.lerp(new Color("#dfe6ff"), weather.flash * 0.6);
    skyUniform.value.copy(background);

    if (scene.fog instanceof Fog) {
      scene.fog.near = FOG_NEAR + (FOG_NEAR_RAIN - FOG_NEAR) * Math.max(weather.haze * 0.6, weather.rain);
      const edge = edgeDistance(playerPose.x, playerPose.z);
      scene.fog.far = Math.min(fogFar, Math.max(70, edge + EDGE_HAZE_M));
      scene.fog.near = Math.min(scene.fog.near, scene.fog.far * 0.35);
    }

    if (hemi.current) {
      hemi.current.intensity = sky.hemi * (1 - 0.2 * weather.cloud) + weather.flash * 2.5;
      hemi.current.color.copy(sky.sky).lerp(new Color("#fff4e0"), 1 - sky.night * 0.6);
      hemi.current.groundColor.copy(GROUND_DAY).lerp(GROUND_NIGHT, sky.night);
    }

    if (sun.current) {
      sun.current.intensity = liveSunIntensity.value + weather.flash * 2;
      sun.current.color.copy(sky.sunColor);

      // Keep the shadow camera centred on the player so coverage never drifts.
      if (playerPose.ready) {
        const dist = 180;
        sun.current.position.set(
          playerPose.x + sky.sunDir.x * dist,
          Math.abs(sky.sunDir.y) * dist + playerPose.y,
          playerPose.z + sky.sunDir.z * dist,
        );
        shadowTarget.position.set(playerPose.x, playerPose.y, playerPose.z);
        shadowTarget.updateMatrixWorld();
        sun.current.shadow.camera.updateProjectionMatrix();
      }
    }

    // Rebuild the PMREM env map every 3 real seconds (cheap — 64×32 canvas).
    if (clock.elapsedTime - lastEnvRebuild.current > 3) {
      lastEnvRebuild.current = clock.elapsedTime;
      const old = envRef.current;
      const env = buildEnvTex(pmrem, sky);
      envRef.current = env;
      scene.environment = env;
      scene.environmentIntensity = 0.35;
      old?.dispose();
    }
  });

  const half = qp.shadowDist;

  return (
    <>
      <hemisphereLight ref={hemi} args={["#fff4e0", "#8a7350", 1.6]} />
      <directionalLight
        ref={sun}
        position={[120, 200, 80]}
        intensity={2.2}
        color="#ffe2b8"
        castShadow={qp.shadows}
        shadow-mapSize-width={qp.shadowMapSize}
        shadow-mapSize-height={qp.shadowMapSize}
        shadow-camera-near={1}
        shadow-camera-far={260}
        shadow-camera-left={-half}
        shadow-camera-right={half}
        shadow-camera-top={half}
        shadow-camera-bottom={-half}
        shadow-bias={-0.0005}
        shadow-normalBias={0.03}
      />
    </>
  );
}
