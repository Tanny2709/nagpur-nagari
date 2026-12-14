// Eating/drinking animation: a food item appears in the player's right hand for a few seconds
// after buying food (plan R6 §"After buying, the player eats or drinks with a short animation").
//
// The prop is a simple mesh (glass for chai, triangle for samosa, disc for puri) positioned
// relative to the player's body. When the food's energy has ~90 s or less remaining, the
// prop fades out.

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import {
  BoxGeometry,
  CylinderGeometry,
  Mesh,
  MeshStandardMaterial,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { playerPose } from "../player/LocalPlayer";
import { energy } from "./activities";
import { useActivity } from "./activities";

/** Seconds of energy remaining above which we show the prop at full opacity. */
const SHOW_ABOVE_S = 25;
/** Seconds below which we start fading. */
const FADE_BELOW_S = 8;

function chaiGlass(): Mesh {
  const g = mergeGeometries([
    new CylinderGeometry(0.028, 0.022, 0.09, 12).translate(0, 0.045, 0), // body
    new CylinderGeometry(0.025, 0.025, 0.004, 12).translate(0, 0.09, 0), // rim
  ])!;
  g.computeVertexNormals();
  const mat = new MeshStandardMaterial({ color: "#d4a84a", roughness: 0.4, transparent: true, opacity: 1 });
  return new Mesh(g, mat);
}

function samosaMesh(): Mesh {
  const g = new BoxGeometry(0.07, 0.04, 0.09);
  g.applyMatrix4(new (require("three").Matrix4)().makeRotationX(-0.3));
  const mat = new MeshStandardMaterial({ color: "#c8782a", roughness: 0.9, transparent: true, opacity: 1 });
  return new Mesh(g, mat);
}

function puriMesh(): Mesh {
  const g = new CylinderGeometry(0.055, 0.055, 0.03, 16);
  const mat = new MeshStandardMaterial({ color: "#d4a84a", roughness: 0.9, transparent: true, opacity: 1 });
  return new Mesh(g, mat);
}

function bananaBundle(): Mesh {
  const g = new BoxGeometry(0.04, 0.03, 0.12);
  const mat = new MeshStandardMaterial({ color: "#f9d030", roughness: 0.9, transparent: true, opacity: 1 });
  return new Mesh(g, mat);
}

const PROP_BY_FOOD: Record<string, () => Mesh> = {
  chai: chaiGlass,
  samosa: samosaMesh,
  poha: samosaMesh,
  panipuri: puriMesh,
  santra: puriMesh,
  banana: bananaBundle,
  thali: samosaMesh,
  sweets: puriMesh,
};

const _up = new Vector3(0, 1, 0);
const _right = new Vector3();
const _handPos = new Vector3();

export function FoodProp() {
  const meshRef = useRef<Mesh | null>(null);
  const lastFood = useRef<string>("chai");
  const running = useActivity((s) => s.running);

  // Build a prop for the most recently eaten food.
  const prop = useMemo(() => {
    const food = running?.kind === "food" ? (Object.keys(PROP_BY_FOOD)[running.stall] ?? "chai") : lastFood.current;
    lastFood.current = food;
    const maker = PROP_BY_FOOD[food] ?? chaiGlass;
    const m = maker();
    m.name = "food-prop";
    m.visible = false;
    return m;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useFrame(({ camera }) => {
    const remaining = (energy.until - performance.now()) / 1000;
    const show = remaining > 0;
    prop.visible = show;
    if (!show || !playerPose.ready) return;

    // Position: in front of the player at right-hand height, raised slightly.
    const camForward = new Vector3();
    camera.getWorldDirection(camForward);
    _right.crossVectors(camForward, _up).normalize();

    _handPos.set(
      playerPose.x + _right.x * 0.28 + camForward.x * 0.18,
      playerPose.y + 1.1 + Math.sin(performance.now() / 600) * 0.012, // subtle drinking bob
      playerPose.z + _right.z * 0.28 + camForward.z * 0.18,
    );
    prop.position.copy(_handPos);
    prop.rotation.y = camera.rotation.y + 0.3;

    // Fade out as energy runs out.
    const opacity = remaining > SHOW_ABOVE_S ? 1 : Math.max(0, remaining / FADE_BELOW_S);
    (prop.material as MeshStandardMaterial).opacity = opacity;
  });

  return <primitive object={prop} />;
}
