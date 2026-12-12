// What the weather looks like: rain streaks round the camera (one draw call: the drops fall and
// wrap round in the vertex shader), wet roads (materials.ts reads wetUniform), and stars on clear
// nights (one draw call).

import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import { AdditiveBlending, BufferGeometry, Float32BufferAttribute, LineSegments, Points, ShaderMaterial, Vector3 } from "three";
import { mulberry32 } from "../game/math";
import type { Quality } from "../save";
import { wetUniform } from "./materials";
import { nightUniform } from "./sky";
import { weather } from "./weather";

/** Raindrops at full rain, by quality. */
const DROPS: Record<Quality, number> = { low: 700, medium: 1600, high: 3200 };
/** The box of rain kept round the camera (m). */
const BOX = new Vector3(44, 26, 44);
const FALL_MS = 16;
const STREAK_M = 0.9;
/** Wind slant of the rain: metres sideways per metre down. */
const SLANT = new Vector3(0.12, 0, 0.05);

const STARS = 900;
const STAR_R = 1000;

export function WeatherView({ quality }: { quality: Quality }) {
  const rain = useMemo(() => makeRain(DROPS[quality]), [quality]);
  const stars = useMemo(makeStars, []);

  useFrame(({ camera, clock }) => {
    wetUniform.value = weather.wet;
    const u = rain.material.uniforms;
    u.uTime.value = clock.elapsedTime;
    u.uCam.value.copy(camera.position);
    u.uAmount.value = weather.rain;
    rain.visible = weather.rain > 0.01;
    rain.geometry.setDrawRange(0, 2 * Math.ceil(DROPS[quality] * Math.min(1, weather.rain * 1.2)));

    stars.position.copy(camera.position);
    const show = nightUniform.value * (1 - weather.cloud) * (1 - weather.haze * 0.7);
    stars.material.uniforms.uAlpha.value = show;
    stars.visible = show > 0.02;
  });

  return (
    <>
      <primitive object={rain} />
      <primitive object={stars} />
    </>
  );
}

function makeRain(n: number) {
  const rand = mulberry32(5);
  const seed = new Float32Array(n * 2 * 3);
  const tip = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const s = [rand(), rand(), rand()];
    seed.set(s, i * 6);
    seed.set(s, i * 6 + 3);
    tip[i * 2 + 1] = 1;
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(seed, 3)); // the seed; the shader places it
  g.setAttribute("tip", new Float32BufferAttribute(tip, 1));
  const material = new ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCam: { value: new Vector3() },
      uAmount: { value: 0 },
      uBox: { value: BOX },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uCam;
      uniform vec3 uBox;
      attribute float tip;
      varying float vTip;
      void main() {
        vec3 fall = vec3(${SLANT.x.toFixed(2)}, -1.0, ${SLANT.z.toFixed(2)});
        // Each drop's own speed varies a little; positions wrap round the box centred on the camera.
        float speed = ${FALL_MS.toFixed(1)} * (0.85 + 0.3 * position.y);
        vec3 p = position * uBox + fall * speed * uTime;
        vec3 corner = uCam - uBox * 0.5;
        p = corner + mod(p - corner, uBox);
        p -= fall * ${STREAK_M.toFixed(2)} * tip;
        vTip = tip;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uAmount;
      varying float vTip;
      void main() {
        gl_FragColor = vec4(0.78, 0.82, 0.88, (0.18 + 0.22 * uAmount) * (1.0 - vTip * 0.8));
      }`,
    transparent: true,
    depthWrite: false,
  });
  const lines = new LineSegments(g, material);
  lines.frustumCulled = false;
  lines.visible = false;
  lines.renderOrder = 2;
  return lines as LineSegments<BufferGeometry, ShaderMaterial>;
}

function makeStars() {
  const rand = mulberry32(9);
  const pos: number[] = [];
  const size: number[] = [];
  for (let i = 0; i < STARS; i++) {
    // Upper hemisphere, thinning towards the horizon haze.
    const y = 0.03 + 0.97 * rand();
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    pos.push(Math.cos(a) * r * STAR_R, y * STAR_R, Math.sin(a) * r * STAR_R);
    size.push(1.4 + 2.4 * rand() ** 3);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("size", new Float32BufferAttribute(size, 1));
  const material = new ShaderMaterial({
    uniforms: { uAlpha: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float size;
      varying float vFade;
      void main() {
        vFade = smoothstep(0.02, 0.14, normalize(position).y);
        gl_PointSize = size;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uAlpha;
      varying float vFade;
      void main() {
        gl_FragColor = vec4(1.0, 0.97, 0.9, uAlpha * vFade);
      }`,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    fog: false,
  });
  const points = new Points(g, material);
  points.frustumCulled = false;
  points.visible = false;
  points.renderOrder = -1;
  return points as Points<BufferGeometry, ShaderMaterial>;
}
