// Keyboard and mouse, touch, and gamepad input, collected into one mutable object that the game
// loop reads every frame (no React re-renders).
//
// Keyboard: WASD or arrows, Shift to run, Space to jump, E to get on or off; drag to look,
//   wheel to zoom. M for the map, P for the phone, R to change radio station, Esc to close.
// Touch: the on-screen stick and buttons (ui/TouchControls.tsx); drag to look, pinch to zoom.
// Gamepad (standard mapping): left stick moves, right stick looks, A jumps, B or L3 runs,
//   Y gets on or off, RT and LT throttle and brake in a vehicle, LB and RB zoom. Start opens
//   the map, Back the phone, D-pad right changes radio station.

export const input = {
  keys: new Set<string>(),
  /** Touch joystick, -1..1 each. y is forward. */
  joyX: 0,
  joyY: 0,
  touchRun: false,
  touchJump: false,
  interactQueued: false,
  camYaw: 0, // camera sits south (+z) of the player, looking north (-z)
  camPitch: 0.35,
  /** Camera arm length multiplier (wheel, pinch, LB/RB). */
  zoom: 1,
  /** performance.now() of the last deliberate camera move, for swinging it back behind. */
  cameraMovedAt: 0,
  /** A minigame or menu has the controls: the player stands still (game/activities.ts). */
  frozen: false,
  /** Inside a walkable Metro station: StationView owns the E key (game/stationFlow.ts). */
  inStation: false,
  /** Gamepad, refreshed by pollGamepad() each frame. */
  pad: { connected: false, x: 0, y: 0, throttle: 0, run: false, jump: false, punch: false },
};

export const PITCH_MIN = -0.25;
export const PITCH_MAX = 1.2;
export const ZOOM_MIN = 0.55;
export const ZOOM_MAX = 1.8;

function turnCamera(dYaw: number, dPitch: number) {
  input.camYaw += dYaw;
  input.camPitch = Math.min(PITCH_MAX, Math.max(PITCH_MIN, input.camPitch + dPitch));
  input.cameraMovedAt = performance.now();
}

function zoomBy(factor: number) {
  input.zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, input.zoom * factor));
}

/** Menu actions, for the HUD: from keys and gamepad buttons alike. */
export type UiAction = "map" | "phone" | "radio" | "close";
const uiListeners = new Set<(a: UiAction) => void>();
export function onUiAction(cb: (a: UiAction) => void) {
  uiListeners.add(cb);
  return () => void uiListeners.delete(cb);
}
const uiAction = (a: UiAction) => uiListeners.forEach((cb) => cb(a));
const UI_KEYS: Record<string, UiAction> = { KeyM: "map", KeyP: "phone", KeyR: "radio", Escape: "close" };

const typing = () => {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
};

if (typeof window !== "undefined") {
  window.addEventListener("keydown", (e) => {
    if (typing()) return;
    input.keys.add(e.code);
    if (e.code === "KeyE" && !e.repeat) input.interactQueued = true;
    if (UI_KEYS[e.code] && !e.repeat) uiAction(UI_KEYS[e.code]);
    if (e.code === "Space") e.preventDefault();
  });
  window.addEventListener("keyup", (e) => input.keys.delete(e.code));
  window.addEventListener("blur", () => input.keys.clear());
}

export function readMove() {
  if (input.frozen) return { forward: 0, right: 0, throttle: 0, run: false, jump: false };
  const k = input.keys;
  const pad = input.pad;
  const forward = clamp((k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0) + input.joyY + pad.y);
  const right = clamp((k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) - (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0) + input.joyX + pad.x);
  return {
    forward,
    right,
    /** Throttle (+) and brake (-) on the scooter: forward, plus the gamepad triggers. */
    throttle: clamp(forward + pad.throttle),
    run: k.has("ShiftLeft") || k.has("ShiftRight") || input.touchRun || pad.run,
    jump: k.has("Space") || input.touchJump || pad.jump,
  };
}

/**
 * Radial dead zone for a stick: nothing inside `inner` (worn sticks drift), full tilt from
 * `outer`, smooth between, and the direction kept.
 */
export function deadzone(x: number, y: number, inner = 0.15, outer = 0.95): [number, number] {
  const len = Math.hypot(x, y);
  if (len <= inner) return [0, 0];
  const t = Math.min(1, (len - inner) / (outer - inner));
  return [(x / len) * t, (y / len) * t];
}

/** Camera turn rates at full right-stick tilt (rad/s). */
const PAD_YAW_RATE = 2.8;
const PAD_PITCH_RATE = 1.6;
let padWasDown: boolean[] = [];

/** Reads the first connected gamepad (standard mapping) into input.pad. Call once a frame. */
export function pollGamepad(dt: number) {
  const pads = typeof navigator !== "undefined" && navigator.getGamepads ? navigator.getGamepads() : [];
  const gp = [...pads].find((p) => p && p.connected && p.mapping === "standard") ?? [...pads].find((p) => p?.connected);
  const pad = input.pad;
  if (!gp) {
    Object.assign(pad, { connected: false, x: 0, y: 0, throttle: 0, run: false, jump: false, punch: false });
    padWasDown = [];
    return;
  }
  const btn = (i: number) => gp.buttons[i]?.pressed ?? false;
  const val = (i: number) => gp.buttons[i]?.value ?? 0;
  const pressed = (i: number) => btn(i) && !padWasDown[i];
  const [lx, ly] = deadzone(gp.axes[0] ?? 0, gp.axes[1] ?? 0);
  const [rx, ry] = deadzone(gp.axes[2] ?? 0, gp.axes[3] ?? 0);
  pad.connected = true;
  pad.x = lx;
  pad.y = -ly; // stick up is negative
  pad.throttle = val(7) - val(6);
  pad.run = btn(1) || btn(10);
  pad.jump = btn(0);
  pad.punch = btn(2); // X: shove (P6)
  if (pressed(3)) input.interactQueued = true;
  if (pressed(9)) uiAction("map");
  if (pressed(8)) uiAction("phone");
  if (pressed(15)) uiAction("radio");
  if (rx || ry) turnCamera(-rx * PAD_YAW_RATE * dt, ry * PAD_PITCH_RATE * dt);
  if (btn(4)) zoomBy(Math.exp(dt * 1.2));
  if (btn(5)) zoomBy(Math.exp(-dt * 1.2));
  padWasDown = gp.buttons.map((b) => b.pressed);
}

export function consumeInteract() {
  const v = input.interactQueued;
  input.interactQueued = false;
  return v;
}

/**
 * Drag anywhere on the 3D view (mouse or one finger) to orbit the camera; two fingers pinch to
 * zoom; the mouse wheel zooms.
 */
export function bindCameraDrag(el: HTMLElement) {
  const pointers = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  const spread = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const down = (e: PointerEvent) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) pinch = spread();
  };
  const move = (e: PointerEvent) => {
    const last = pointers.get(e.pointerId);
    if (!last) return;
    const dx = e.clientX - last.x, dy = e.clientY - last.y;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) turnCamera(-dx * 0.006, dy * 0.004);
    else if (pointers.size === 2) {
      const now = spread();
      if (pinch > 0 && now > 0) zoomBy(pinch / now);
      pinch = now;
    }
  };
  const up = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    pinch = 0;
  };
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    zoomBy(Math.exp(e.deltaY * 0.0012));
  };
  el.addEventListener("pointerdown", down);
  el.addEventListener("wheel", wheel, { passive: false });
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
  return () => {
    el.removeEventListener("pointerdown", down);
    el.removeEventListener("wheel", wheel);
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
  };
}

function clamp(v: number) {
  return Math.max(-1, Math.min(1, v));
}
