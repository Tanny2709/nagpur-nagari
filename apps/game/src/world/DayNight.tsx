// Runs the clock and sets the sky, fog and lights from it each frame (sky.ts).

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { Color, type DirectionalLight, Fog, type HemisphereLight } from "three";
import { START_TIME } from "../debug";
import { useGame } from "../store";
import { dayClock, GAME_MINUTES_PER_SECOND, nightUniform, START_HOUR, skyAt } from "./sky";

const GROUND_DAY = new Color("#8a7350");
// City glow from below at night: the warm haze of street and shop lights.
const GROUND_NIGHT = new Color("#4a3a2c");

export function DayNight({ fogFar }: { fogFar: number }) {
  const scene = useThree((s) => s.scene);
  const hemi = useRef<HemisphereLight>(null);
  const sun = useRef<DirectionalLight>(null);
  const running = useGame((s) => s.city?.status === "ready");
  const sky = useMemo(() => skyAt(START_TIME ?? START_HOUR), []);
  const background = useMemo(() => new Color(), []);

  useEffect(() => {
    dayClock.hour = START_TIME ?? START_HOUR;
  }, []);
  useEffect(() => {
    scene.background = background;
    scene.fog = new Fog(background, 120, fogFar);
    return () => {
      scene.background = null;
      scene.fog = null;
    };
  }, [scene, background, fogFar]);

  useFrame((_, dt) => {
    if (running) dayClock.hour = (dayClock.hour + (dt * GAME_MINUTES_PER_SECOND) / 60) % 24;
    skyAt(dayClock.hour, sky);
    nightUniform.value = sky.night;
    background.copy(sky.sky);
    if (hemi.current) {
      hemi.current.intensity = sky.hemi;
      hemi.current.color.copy(sky.sky).lerp(new Color("#fff4e0"), 1 - sky.night * 0.6);
      hemi.current.groundColor.copy(GROUND_DAY).lerp(GROUND_NIGHT, sky.night);
    }
    if (sun.current) {
      sun.current.intensity = sky.sun;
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
