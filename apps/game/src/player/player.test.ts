import { describe, expect, it } from "vitest";
import { Animator, type AnimInput, strideLength } from "./animator";
import { animatedFoot, FootIK, legFK, legIK, LookAt, lookAngles, LOOK_YAW_MAX } from "./ik";
import { ANKLE, gait, HIP_HEIGHT, J, newPose, SHIN, THIGH } from "./pose";
import { ARM_MIN_M, recentreYaw, SpringArm } from "./springArm";

const run = (a: Animator, seconds: number, inp: Partial<AnimInput>) => {
  const full: AnimInput = { speed: 0, grounded: true, vy: 0, riding: false, steer: 0, ...inp };
  for (let k = Math.round(seconds * 60); k > 0; k--) a.update(1 / 60, full);
  return a;
};

describe("animator", () => {
  it("stands, walks and runs by speed, all in one state", () => {
    const a = run(new Animator(), 1, { speed: 0 });
    expect(a.state).toBe("locomotion");
    const still = Math.abs(a.pose[J.hipL]);
    run(a, 1, { speed: 1.4 });
    expect(a.state).toBe("locomotion");
    let swing = 0;
    for (let t = 0; t < 1; t += 1 / 60) swing = Math.max(swing, Math.abs(run(a, 1 / 60, { speed: 1.4 }).pose[J.hipL]));
    expect(still).toBeLessThan(0.05);
    expect(swing).toBeGreaterThan(0.3);
    let runKnee = 0;
    for (let t = 0; t < 1; t += 1 / 60) runKnee = Math.max(runKnee, run(a, 1 / 60, { speed: 6.5 }).pose[J.kneeL]);
    expect(runKnee).toBeGreaterThan(1.2); // knees come up at a run
  });

  it("advances the gait by distance, so feet don't slide", () => {
    const a = new Animator();
    const before = a.phase;
    run(a, 0.5, { speed: 2 });
    // Half a second at 2 m/s is 1 m: that fraction of a stride.
    expect(a.phase - before).toBeCloseTo((2 * Math.PI * 1) / strideLength(2), 1);
  });

  it("jumps, falls, lands with a crouch, and goes back to walking", () => {
    const a = run(new Animator(), 0.5, {});
    run(a, 1 / 60, { jumped: true });
    expect(a.state).toBe("jump"); // at once, on the frame the jump starts
    run(a, 0.05, { grounded: false, vy: 7 });
    expect(a.state).toBe("jump");
    run(a, 0.05, { grounded: false, vy: -2 });
    expect(a.state).toBe("fall");
    run(a, 0.3, { grounded: false, vy: -8 });
    run(a, 0.1, { grounded: true, vy: 0 });
    expect(a.state).toBe("land");
    expect(a.pose[J.pelvisY]).toBeLessThan(-0.05);
    run(a, 0.5, {});
    expect(a.state).toBe("locomotion");
  });

  it("doesn't fall for a step off a kerb", () => {
    const a = run(new Animator(), 0.5, { speed: 1.4 });
    run(a, 0.15, { speed: 1.4, grounded: false, vy: -1.5 });
    expect(a.state).toBe("locomotion");
    run(a, 0.2, { speed: 1.4, grounded: false, vy: -2 });
    expect(a.state).toBe("fall");
  });

  it("sits on the scooter and leans into turns, and cross-fades rather than snapping", () => {
    const a = run(new Animator(), 0.5, {});
    const standing = a.pose[J.hipL];
    run(a, 1 / 60, { riding: true });
    expect(a.state).toBe("ride");
    expect(a.pose[J.hipL]).toBeLessThan(standing + 0.5); // still fading in
    run(a, 1, { riding: true, steer: 1 });
    expect(a.pose[J.hipL]).toBeGreaterThan(1.3);
    expect(a.pose[J.spineRoll]).toBeGreaterThan(0.05);
    run(a, 1, { riding: false });
    expect(a.state).toBe("locomotion");
  });
});

describe("leg IK", () => {
  it("puts the ankle exactly on reachable targets", () => {
    for (const [f, d] of [[0, 0.8], [0.3, 0.7], [-0.2, 0.6], [0.1, 0.4]]) {
      const { hip, knee } = legIK(f, d);
      const p = legFK(hip, knee);
      expect(p.f).toBeCloseTo(f, 4);
      expect(p.d).toBeCloseTo(d, 4);
      expect(knee).toBeGreaterThanOrEqual(0); // knees only bend backwards
    }
  });

  it("straightens towards targets out of reach", () => {
    const { hip, knee } = legIK(0, 2);
    expect(knee).toBeLessThan(0.05);
    expect(Math.abs(hip)).toBeLessThan(0.05);
  });

  it("drops the pelvis and bends the higher leg to stand across a kerb", () => {
    const pose = newPose();
    const ik = new FootIK();
    // Left foot on the road 15 cm below, right on the footpath level with the capsule's base.
    for (let k = 0; k < 60; k++) {
      pose.fill(0);
      ik.apply(pose, [{ rise: -0.15, slope: 0 }, { rise: 0, slope: 0 }], 1, 1 / 60);
    }
    expect(pose[J.pelvisY]).toBeCloseTo(-0.15, 2);
    expect(animatedFoot(pose, 0).height).toBeCloseTo(-0.15, 2);
    expect(animatedFoot(pose, 1).height).toBeCloseTo(0, 2);
    expect(pose[J.kneeR]).toBeGreaterThan(pose[J.kneeL]);
    expect(HIP_HEIGHT).toBeCloseTo(THIGH + SHIN + ANKLE);
  });

  it("keeps feet where the animation put them on flat ground", () => {
    const pose = gait(newPose(), 1, 0);
    const before = [animatedFoot(pose, 0), animatedFoot(pose, 1)];
    new FootIK().apply(pose, [{ rise: 0, slope: 0 }, { rise: 0, slope: 0 }], 1, 1 / 60);
    for (const side of [0, 1] as const) {
      expect(animatedFoot(pose, side).f).toBeCloseTo(before[side].f, 4);
      expect(animatedFoot(pose, side).height).toBeCloseTo(before[side].height, 4);
    }
  });
});

describe("look-at", () => {
  it("turns the head left, right, up and down, within limits, and ignores what's behind", () => {
    // Facing +z (heading 0); +x is the character's left.
    expect(lookAngles(1, 0, 1, 0)!.yaw).toBeCloseTo(Math.PI / 4);
    expect(lookAngles(-1, 0, 1, 0)!.yaw).toBeCloseTo(-Math.PI / 4);
    expect(lookAngles(0, -1, 2, 0)!.pitch).toBeGreaterThan(0); // looking down
    expect(lookAngles(5, 0, 0.1, 0)!.yaw).toBeCloseTo(LOOK_YAW_MAX);
    expect(lookAngles(0, 0, -1, 0)).toBeUndefined();
    // Facing north (-z, heading π): something to the west (-x) is on the left.
    expect(lookAngles(-1, 0, -1, Math.PI)!.yaw).toBeCloseTo(Math.PI / 4);
  });

  it("eases the head round rather than snapping", () => {
    const look = new LookAt();
    const pose = newPose();
    look.apply(pose, { yaw: 1, pitch: 0 }, 1 / 60);
    expect(pose[J.neckYaw]).toBeLessThan(0.2);
    for (let k = 0; k < 120; k++) look.apply(pose.fill(0), { yaw: 1, pitch: 0 }, 1 / 60);
    expect(pose[J.neckYaw] + pose[J.spineYaw]).toBeCloseTo(1, 2);
  });
});

describe("spring arm camera", () => {
  const inp = { x: 0, y: 1.5, z: 0, yaw: 0, pitch: 0, length: 5 };

  it("hangs behind the pivot at its length when nothing is in the way", () => {
    const arm = new SpringArm();
    const p = arm.update(inp, 1 / 60);
    expect(p.z).toBeCloseTo(5);
    expect(p.y).toBeCloseTo(1.5);
  });

  it("snaps in at once in front of a wall, and grows back slowly", () => {
    const arm = new SpringArm();
    arm.update(inp, 1 / 60);
    const wall = () => 2; // a wall 2 m behind the pivot
    const p = arm.update(inp, 1 / 60, wall);
    expect(p.z).toBeLessThan(2); // never inside the wall
    expect(p.z).toBeGreaterThan(ARM_MIN_M);
    arm.update(inp, 1 / 60); // clear again
    expect(arm.length).toBeLessThan(2.5);
    for (let k = 0; k < 180; k++) arm.update(inp, 1 / 60);
    expect(arm.length).toBeGreaterThan(4.9);
  });

  it("swings behind the player once they move and leave the camera alone", () => {
    // Heading east (+x, π/2): behind is yaw 3π/2 ≡ -π/2. Start looking from the south (yaw 0).
    let yaw = 0;
    yaw = recentreYaw(yaw, Math.PI / 2, 3, 0.5, 1 / 60, 1.5);
    expect(yaw).toBe(0); // the player just moved the camera
    for (let k = 0; k < 600; k++) yaw = recentreYaw(yaw, Math.PI / 2, 3, 2 + k / 60, 1 / 60, 1.5);
    expect(Math.cos(yaw - (Math.PI / 2 + Math.PI))).toBeGreaterThan(0.99);
    // Walking towards the camera: no sudden half-turn.
    expect(recentreYaw(0, 0, 3, 5, 1 / 60, 1.5)).toBe(0);
  });
});
