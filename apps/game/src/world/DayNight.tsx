// Runs the clock and the weather, and sets the sky, fog and lights from them each frame (sky.ts,
// weather.ts): clouds grey the sky and dim the sun, haze and rain draw the fog in.

import { edgeDistance } from "./tiles";
import { playerPose } from "../player/LocalPlayer";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { Color, type DirectionalLight, Fog, type HemisphereLight } from "three";
import { START_TIME } from "../debug";
import { useGame } from "../store";
import { dayClock, GAME_MINUTES_PER_SECOND, nightUniform, skyUniform, START_HOUR, skyAt } from "./sky";
import { stepWeather, weather } from "./weather";

const OVERCAST = new Color("#8d9196");
/** Fog starts this far out (m) in clear weather, and comes in to FOG_NEAR_RAIN in haze or rain. */
const FOG_NEAR = 120;
const FOG_NEAR_RAIN = 25;
const EDGE_HAZE_M = 60;

const GROUND_DAY = new Color("#8a7350");
// City glow from below at night: the warm haze of street and shop lights.
const GROUND_NIGHT = new Color("#4a3a2c");

/** The real system time as an hour of the day (0..24), for the real-life clock (metro2-plan MT4). */
function realHour(): number {
  const d = new Date();
  return (d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600) % 24;
}

export function DayNight({ fogFar }: { fogFar: number }) {
  const scene = useThree((s) => s.scene);
  const hemi = useRef<HemisphereLight>(null);
  const sun = useRef<DirectionalLight>(null);
  const running = useGame((s) => s.city?.status === "ready");
  const sky = useMemo(() => skyAt(START_TIME ?? START_HOUR), []);
  const background = useMemo(() => new Color(), []);
  const grey = useMemo(() => new Color(), []);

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

  useFrame(({ scene }, dt) => {
    if (running) {
      // The world runs on your real system clock (so day/night matches real life), unless ?time=
      // pins it for debugging or the benchmark (then it runs at the old fast rate from there).
      // Paused (the map open) stops this useFrame, so the clock freezes while the map is up.
      if (START_TIME === undefined) dayClock.hour = realHour();
      else dayClock.hour = (dayClock.hour + (dt * GAME_MINUTES_PER_SECOND) / 60) % 24;
      stepWeather(dt);
    }
    skyAt(dayClock.hour, sky);
    nightUniform.value = sky.night;
    // Overcast: the sky goes grey (as dark as it already is), the sun goes in.
    const lum = sky.sky.r * 0.3 + sky.sky.g * 0.55 + sky.sky.b * 0.15;
    grey.copy(OVERCAST).multiplyScalar(lum / 0.55);
    background.copy(sky.sky).lerp(grey, weather.cloud * 0.8);
    if (weather.flash > 0) background.lerp(new Color("#dfe6ff"), weather.flash * 0.6);
    skyUniform.value.copy(background);
    if (scene.fog instanceof Fog) {
      scene.fog.near = FOG_NEAR + (FOG_NEAR_RAIN - FOG_NEAR) * Math.max(weather.haze * 0.6, weather.rain);
      // Near the edge of the built area, a haze closes in so there's never a view off the end of
      // the world: it reaches EDGE_HAZE_M past the edge at most.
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
      sun.current.intensity = sky.sun * (1 - 0.75 * weather.cloud);
      sun.current.color.copy(sky.sunColor);
      sun.current.position.copy(sky.sunDir).multiplyScalar(250);
    }
  });

  return (
    <>
      <hemisphereLight ref={hemi} args={["#fff4e0", "#8a7350", 1.6]} />
      <directionalLight ref={sun} position={[120, 200, 80]} intensity={2.2} color="#ffe2b8" />
    </>
  );
}
