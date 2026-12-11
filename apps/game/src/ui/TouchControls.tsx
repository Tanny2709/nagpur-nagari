import { useRef, useState } from "react";
import { input } from "../input";

const RADIUS = 55;

/** On-screen joystick and buttons, shown only on touch devices. */
export function TouchControls() {
  const [touch] = useState(() => matchMedia("(pointer: coarse)").matches);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [running, setRunning] = useState(false);
  const origin = useRef<{ id: number; x: number; y: number } | undefined>(undefined);

  if (!touch) return null;

  const move = (e: React.PointerEvent) => {
    if (!origin.current || origin.current.id !== e.pointerId) return;
    let dx = e.clientX - origin.current.x;
    let dy = e.clientY - origin.current.y;
    const len = Math.hypot(dx, dy);
    if (len > RADIUS) {
      dx = (dx / len) * RADIUS;
      dy = (dy / len) * RADIUS;
    }
    setKnob({ x: dx, y: dy });
    input.joyX = dx / RADIUS;
    input.joyY = -dy / RADIUS;
  };
  const end = () => {
    origin.current = undefined;
    setKnob({ x: 0, y: 0 });
    input.joyX = 0;
    input.joyY = 0;
  };

  return (
    <div className="touch">
      <div
        className="stick"
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          origin.current = { id: e.pointerId, x: r.left + r.width / 2, y: r.top + r.height / 2 };
          e.currentTarget.setPointerCapture(e.pointerId);
          move(e);
        }}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <div className="knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
      </div>
      <div className="buttons">
        <button
          className={running ? "on" : ""}
          onPointerDown={() => {
            input.touchRun = !running;
            setRunning(!running);
          }}
        >
          Run
        </button>
        <button onPointerDown={() => (input.interactQueued = true)}>🛵</button>
        <button onPointerDown={() => (input.touchJump = true)} onPointerUp={() => (input.touchJump = false)} onPointerCancel={() => (input.touchJump = false)}>
          Jump
        </button>
      </div>
    </div>
  );
}
