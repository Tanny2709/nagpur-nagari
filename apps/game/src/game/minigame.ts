// What a minigame shows over the view (ui/MinigameHud.tsx): its title, a few lines of score, a
// hint for the controls, and a big word now and then ("FOUR!").

import { create } from "zustand";
import { Group, Mesh, BoxGeometry, MeshStandardMaterial } from "three";

export const useMinigameHud = create<{ title?: string; lines: string[]; hint?: string; big?: string }>(() => ({ lines: [] }));

let bigTimer: ReturnType<typeof setTimeout> | undefined;
export function shout(text: string, seconds = 1.6) {
  useMinigameHud.setState({ big: text });
  if (bigTimer) clearTimeout(bigTimer);
  bigTimer = setTimeout(() => useMinigameHud.setState({ big: undefined }), seconds * 1000);
}

export function clearMinigameHud() {
  useMinigameHud.setState({ title: undefined, lines: [], hint: undefined, big: undefined });
}

const box = (w: number, h: number, d: number, y: number, colour: string) => {
  const m = new Mesh(new BoxGeometry(w, h, d), new MeshStandardMaterial({ color: colour, roughness: 0.9 }));
  m.position.y = y + h / 2;
  return m;
};

/** A placeholder person (boxes), standing on y = 0 and facing +z. */
export function figure(shirt: string, trousers = "#2f3640", skin = "#a8744c") {
  const g = new Group();
  g.add(box(0.32, 0.82, 0.2, 0, trousers), box(0.44, 0.58, 0.26, 0.82, shirt), box(0.24, 0.26, 0.24, 1.42, skin));
  return g;
}
