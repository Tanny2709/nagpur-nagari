// What the player can drive, and how each handles and sounds. Figures are plausible for the
// type (a 110 cc scooter, a 150 cc motorbike, a CNG auto, a small hatchback), not one model.
// TODO-VERIFY: tune against riding the real thing.
//
// Frames: a vehicle faces +z (the player's heading 0) with its origin on the ground under its
// middle. The physics body's centre sits BODY_UP above the ground, as the walking capsule does.

export type DriveKind = "car" | "auto" | "motorbike" | "scooter";

/** props.json parked kinds, by index. */
export const PARKED_KINDS: DriveKind[] = ["car", "auto", "motorbike", "scooter"];

/** Physics body centre above the ground (m), for every kind: the walking capsule's. */
export const BODY_UP = 0.85;

export interface EngineSpec {
  idle: number;
  redline: number;
  /** Engine rpm per m/s of road speed in each gear; empty for a CVT (scooters). */
  gears: number[];
  /** Firing pulses per engine revolution (cylinders / 2 for four-strokes). */
  pulsesPerRev: number;
  /** Tone: low-pass ceiling (Hz) and loudness. */
  bright: number;
  loud: number;
}

export interface DriveSpec {
  kind: DriveKind;
  /** For prompts: "ride the scooter", "drive the car". */
  verb: "ride" | "drive";
  noun: string;
  twoWheeler: boolean;
  /** m/s. */
  topSpeed: number;
  reverseSpeed: number;
  /** Acceleration (m/s²) from standstill, tapering towards top speed; braking. */
  accel: number;
  brake: number;
  wheelbase: number;
  /** Steering lock at walking pace (rad). */
  maxSteer: number;
  /** Most sideways acceleration the tyres hold (m/s²). */
  grip: number;
  /** Centre of mass height (m): two-wheelers lean about the ground under it. */
  cgHeight: number;
  /** Body roll and pitch (rad) per g of sideways and fore-aft acceleration (four-wheelers). */
  roll: number;
  pitch: number;
  /** Suspension spring (1/s²) and damping (1/s): softer is floatier. */
  spring: number;
  damping: number;
  /** Wheels: x across (+ left), z along (+ forward), radius; front wheels steer. */
  wheels: { x: number; z: number; r: number; front: boolean }[];
  /** Physics: a box (half sizes) for the body, raised `clearance` off the ground, on wheel balls. */
  body: { hx: number; hy: number; hz: number; clearance: number };
  /** Where the player's hips go, and which pose. */
  seat: { x: number; y: number; z: number };
  pose: "ride" | "drive";
  /** Camera arm length (m). */
  arm: number;
  engine: EngineSpec;
  paints: string[];
}

export const SPECS: Record<DriveKind, DriveSpec> = {
  scooter: {
    kind: "scooter",
    verb: "ride",
    noun: "scooter",
    twoWheeler: true,
    topSpeed: 22, // ~80 km/h
    reverseSpeed: 1.2, // paddling backwards with the feet
    accel: 3.2,
    brake: 7,
    wheelbase: 1.28,
    maxSteer: 0.6,
    grip: 8,
    cgHeight: 0.6,
    roll: 0,
    pitch: 0.04,
    spring: 260,
    damping: 22,
    wheels: [
      { x: 0, z: 0.62, r: 0.25, front: true },
      { x: 0, z: -0.62, r: 0.25, front: false },
    ],
    body: { hx: 0.3, hy: 0.45, hz: 0.85, clearance: 0.1 },
    seat: { x: 0, y: 0.9, z: -0.2 },
    pose: "ride",
    arm: 6,
    engine: { idle: 1600, redline: 8000, gears: [], pulsesPerRev: 0.5, bright: 1400, loud: 0.7 },
    paints: ["#d9381e", "#f0f0ee", "#1d1d1f", "#8a8d91", "#1f4f9e", "#7a1a2a"],
  },
  motorbike: {
    kind: "motorbike",
    verb: "ride",
    noun: "motorbike",
    twoWheeler: true,
    topSpeed: 30, // ~110 km/h
    reverseSpeed: 1.2,
    accel: 4.5,
    brake: 8,
    wheelbase: 1.33,
    maxSteer: 0.55,
    grip: 8.5,
    cgHeight: 0.62,
    roll: 0,
    pitch: 0.05,
    spring: 220,
    damping: 20,
    wheels: [
      { x: 0, z: 0.68, r: 0.3, front: true },
      { x: 0, z: -0.65, r: 0.3, front: false },
    ],
    body: { hx: 0.32, hy: 0.45, hz: 0.95, clearance: 0.12 },
    seat: { x: 0, y: 0.92, z: -0.25 },
    pose: "ride",
    arm: 6,
    engine: { idle: 1200, redline: 9500, gears: [520, 340, 255, 205, 172], pulsesPerRev: 0.5, bright: 1100, loud: 0.9 },
    paints: ["#1d1d1f", "#b22222", "#1d1d1f", "#24477e", "#8a8d91"],
  },
  auto: {
    kind: "auto",
    verb: "drive",
    noun: "auto",
    twoWheeler: false,
    topSpeed: 15, // ~55 km/h
    reverseSpeed: 2.5,
    accel: 2.2,
    brake: 6,
    wheelbase: 1.95,
    maxSteer: 0.65,
    grip: 4.5, // three wheels, high and narrow: it runs out of grip (and nerve) early
    cgHeight: 0.7,
    roll: 0.16,
    pitch: 0.06,
    spring: 110,
    damping: 9,
    wheels: [
      { x: 0, z: 1.05, r: 0.24, front: true },
      { x: 0.6, z: -0.85, r: 0.24, front: false },
      { x: -0.6, z: -0.85, r: 0.24, front: false },
    ],
    body: { hx: 0.68, hy: 0.75, hz: 1.3, clearance: 0.2 },
    seat: { x: 0, y: 0.95, z: 0.3 },
    pose: "drive",
    arm: 6.5,
    engine: { idle: 1100, redline: 5200, gears: [560, 330, 230, 170], pulsesPerRev: 0.5, bright: 900, loud: 1 },
    paints: ["#e8c21a", "#e8c21a", "#2e7d3a"],
  },
  car: {
    kind: "car",
    verb: "drive",
    noun: "car",
    twoWheeler: false,
    topSpeed: 40, // ~145 km/h
    reverseSpeed: 4,
    accel: 3.6,
    brake: 9,
    wheelbase: 2.45,
    maxSteer: 0.6,
    grip: 8,
    cgHeight: 0.55,
    roll: 0.07,
    pitch: 0.04,
    spring: 160,
    damping: 14,
    wheels: [
      { x: 0.76, z: 1.3, r: 0.3, front: true },
      { x: -0.76, z: 1.3, r: 0.3, front: true },
      { x: 0.76, z: -1.3, r: 0.3, front: false },
      { x: -0.76, z: -1.3, r: 0.3, front: false },
    ],
    body: { hx: 0.85, hy: 0.55, hz: 2.0, clearance: 0.28 },
    seat: { x: 0.38, y: 0.62, z: 0.05 }, // right-hand drive
    pose: "drive",
    arm: 7.5,
    engine: { idle: 850, redline: 6200, gears: [470, 270, 180, 135, 108], pulsesPerRev: 2, bright: 1600, loud: 0.8 },
    paints: ["#f2f2f0", "#f2f2f0", "#b9bcc0", "#7d8186", "#1d1d1f", "#9e1f1f", "#24477e"],
  },
};
