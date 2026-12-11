// Keyboard, mouse-drag camera and touch input, collected into one mutable object
// that the game loop reads every frame (no React re-renders).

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
};

const typing = () => {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
};

window.addEventListener("keydown", (e) => {
  if (typing()) return;
  input.keys.add(e.code);
  if (e.code === "KeyE" && !e.repeat) input.interactQueued = true;
  if (e.code === "Space") e.preventDefault();
});
window.addEventListener("keyup", (e) => input.keys.delete(e.code));
window.addEventListener("blur", () => input.keys.clear());

export function readMove() {
  const k = input.keys;
  const forward = clamp((k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0) + input.joyY);
  const right = clamp((k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) - (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0) + input.joyX);
  return {
    forward,
    right,
    run: k.has("ShiftLeft") || k.has("ShiftRight") || input.touchRun,
    jump: k.has("Space") || input.touchJump,
  };
}

export function consumeInteract() {
  const v = input.interactQueued;
  input.interactQueued = false;
  return v;
}

/** Drag anywhere on the 3D view (mouse or one finger) to orbit the camera. */
export function bindCameraDrag(el: HTMLElement) {
  let last: { id: number; x: number; y: number } | undefined;
  const down = (e: PointerEvent) => {
    last = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  const move = (e: PointerEvent) => {
    if (!last || e.pointerId !== last.id) return;
    input.camYaw -= (e.clientX - last.x) * 0.006;
    input.camPitch = Math.min(1.2, Math.max(-0.1, input.camPitch + (e.clientY - last.y) * 0.004));
    last = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  const up = (e: PointerEvent) => {
    if (last?.id === e.pointerId) last = undefined;
  };
  el.addEventListener("pointerdown", down);
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
  return () => {
    el.removeEventListener("pointerdown", down);
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
  };
}

function clamp(v: number) {
  return Math.max(-1, Math.min(1, v));
}
