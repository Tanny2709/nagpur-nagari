import { describe, expect, it } from "vitest";
import { Dynamics } from "./dynamics";
import { Engine } from "./engine";
import { SPECS } from "./specs";

const G = 9.81;
const steps = (d: Dynamics, seconds: number, throttle: number, steer: number, each?: (t: number) => void) => {
  for (let k = 0; k < Math.round(seconds * 60); k++) {
    d.step(1 / 60, { throttle, steer });
    each?.(k / 60);
  }
};

describe("two-wheeler handling", () => {
  const atSpeed = (v: number) => {
    const d = new Dynamics(SPECS.motorbike);
    d.speed = v;
    steps(d, 1, 0.3, 0); // settle upright
    d.speed = v;
    return d;
  };

  it("counter-steers: to turn right it first steers left, leans right, then turns right", () => {
    const d = atSpeed(12);
    let firstSteer = 0;
    let firstYaw = 0;
    steps(d, 1.5, 0.15, 1, (t) => {
      if (t < 0.05 && !firstSteer) [firstSteer, firstYaw] = [d.steerAngle, d.yawRate];
    });
    expect(firstSteer).toBeLessThan(0); // steered left
    expect(firstYaw).toBeLessThan(0); // and began to turn left
    expect(d.lean).toBeGreaterThan(0.4); // then leaned right
    expect(d.yawRate).toBeGreaterThan(0.2); // and turns right
  });

  it("leans as much as the turn needs: tan(lean) = v * yaw rate / g", () => {
    const d = atSpeed(10);
    steps(d, 2.5, 0.12, -0.6); // steady left turn
    expect(d.lean).toBeLessThan(0);
    expect(Math.tan(d.lean)).toBeCloseTo((d.speed * d.yawRate) / G, 1);
  });

  it("stands back up when the stick is let go, without wobbling", () => {
    const d = atSpeed(12);
    steps(d, 1.2, 0.15, 1);
    let overshoot = 0;
    steps(d, 2, 0.15, 0, () => (overshoot = Math.min(overshoot, d.lean)));
    expect(Math.abs(d.lean)).toBeLessThan(0.02);
    expect(overshoot).toBeGreaterThan(-0.08);
  });

  it("stays stable at a low frame rate", () => {
    const d = atSpeed(15);
    for (let k = 0; k < 40; k++) d.step(1 / 10, { throttle: 0.2, steer: k < 20 ? 1 : 0 });
    expect(Number.isFinite(d.lean)).toBe(true);
    expect(Math.abs(d.lean)).toBeLessThan(0.1);
  });

  it("steers directly at walking pace", () => {
    const d = new Dynamics(SPECS.scooter);
    d.speed = 1;
    steps(d, 0.5, 0.05, 1);
    expect(d.steerAngle).toBeGreaterThan(0.2);
    expect(d.yawRate).toBeGreaterThan(0);
  });
});

describe("four-wheeler handling", () => {
  it("accelerates, tops out, brakes, and reverses once stopped", () => {
    const d = new Dynamics(SPECS.car);
    steps(d, 4, 1, 0);
    expect(d.speed).toBeGreaterThan(8);
    expect(d.pitch).toBeGreaterThan(0); // squats under power
    steps(d, 60, 1, 0);
    expect(d.speed).toBeCloseTo(SPECS.car.topSpeed, 0);
    steps(d, 0.5, -1, 0);
    expect(d.pitch).toBeLessThan(0); // dives under braking
    steps(d, 10, -1, 0);
    expect(d.speed).toBeLessThan(0);
    expect(d.speed).toBeGreaterThanOrEqual(-SPECS.car.reverseSpeed);
  });

  it("runs out of grip: sideways acceleration is capped, and the body rolls out of the turn", () => {
    const d = new Dynamics(SPECS.auto);
    d.speed = 14;
    steps(d, 2, 0.3, 1); // hard right
    expect(Math.abs(d.lateral)).toBeLessThanOrEqual(SPECS.auto.grip + 1e-6);
    expect(d.roll).toBeLessThan(-0.03); // left side down in a right turn
    const car = new Dynamics(SPECS.car);
    car.speed = 14;
    steps(car, 2, 0.3, 1);
    expect(Math.abs(car.roll)).toBeLessThan(Math.abs(d.roll)); // autos lean more than cars
  });
});

describe("engine", () => {
  it("changes up through the gears as a geared vehicle speeds up, and back down", () => {
    const e = new Engine(SPECS.car.engine);
    const gears: number[] = [];
    for (let v = 0; v <= 38; v += 0.05) {
      e.update(1 / 60, v, 1);
      if (gears.at(-1) !== e.gear) gears.push(e.gear);
    }
    expect(gears).toEqual([1, 2, 3, 4, 5]);
    expect(e.rpm).toBeLessThanOrEqual(SPECS.car.engine.redline);
    for (let v = 38; v >= 0; v -= 0.05) e.update(1 / 60, v, 0);
    expect(e.gear).toBe(1);
    expect(e.rpm).toBeCloseTo(SPECS.car.engine.idle, -2);
  });

  it("revs a scooter's CVT up to a band and holds it there as speed builds", () => {
    const e = new Engine(SPECS.scooter.engine);
    for (let k = 0; k < 60; k++) e.update(1 / 60, 2, 1);
    const early = e.rpm;
    for (let k = 0; k < 60; k++) e.update(1 / 60, 10, 1);
    expect(early).toBeGreaterThan(5000);
    expect(Math.abs(e.rpm - early)).toBeLessThan(800);
    for (let k = 0; k < 120; k++) e.update(1 / 60, 0, 0);
    expect(e.rpm).toBeCloseTo(SPECS.scooter.engine.idle, -2);
    // A single-cylinder four-stroke fires every other turn: the scooter's putt-putt.
    expect(e.pulseHz).toBeCloseTo(SPECS.scooter.engine.idle / 120, 0);
  });
});

describe("parked vehicles", () => {
  it("are within reach from beside them, measured from their sides, and taken once", async () => {
    const { ParkedStore, distanceTo, REACH_M } = await import("./parked");
    const store = new ParkedStore();
    // A car facing east (+x): heading π/2. Its sides are 0.85 m either side of its middle.
    const car = store.add({ kind: "car", x: 0, z: 0, y: 0, heading: Math.PI / 2, paint: "#fff" });
    expect(distanceTo(car, 0, 0)).toBe(0);
    expect(distanceTo(car, 0, 2.85)).toBeCloseTo(2); // beside it
    expect(distanceTo(car, 4, 0)).toBeCloseTo(2); // off its nose (2 m long each way)
    expect(store.nearest(0, 2.6)?.id).toBe(car.id);
    expect(store.nearest(0, 0.85 + REACH_M + 0.1)).toBeUndefined();
    let dropped = -1;
    store.onTake = (id) => (dropped = id);
    expect(store.take(car.id)?.kind).toBe("car");
    expect(dropped).toBe(car.id);
    expect(store.take(car.id)).toBeUndefined();
    expect(store.nearest(0, 2.6)).toBeUndefined();
  });
});
