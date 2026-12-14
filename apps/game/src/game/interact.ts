// Interactables registry (plan §"Metro stations: a real station" and §"Shops").
//
// Every object in the world that the player can act on is registered here:
//   • Metro ticket counters, TVMs, security scanner, fare gates
//   • Shop counters, stall carts
//   • Cricket and kite spots
//   • Station entrance canopies
//
// The focus system raycasts from the player's eye point each frame, finds the nearest
// interactable within reach, and publishes it to useFocus so the HUD can show the verb.
//
// Replacing the floating pillar pool in StationView.tsx with this registry is tracked under
// the Metro station rebuild (plan §"Changes in the code").

import { create } from "zustand";
import { Vector3, type Object3D } from "three";

// ---------------------------------------------------------------------------
// Registry type
// ---------------------------------------------------------------------------

export interface Interactable {
  /** Stable key — used to deduplicate and to track focus changes. */
  id: string;
  /** The 3D object whose world position is used for distance and angle checks. */
  object3D: Object3D;
  /** Maximum distance from the player's eye at which this can be focused (m). */
  reach: number;
  /** Half-angle of the aim cone (radians). Items outside this cone are ignored even if near. */
  aimCone: number;
  /** Short imperative phrase shown in the HUD: "Buy ticket", "Enter shop", "Start cricket". */
  verb: string;
  /** Whether this interactable is currently usable (e.g. the Metro fare gate is locked when
   *  the player has no ticket). Called once per tick, so keep it cheap. */
  enabled: () => boolean;
  /** Called when the player presses E (or the gamepad interact button). */
  act: () => void;
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

const registry = new Map<string, Interactable>();

/**
 * Add an interactable. Returns a cleanup function that removes it.
 * Typical use: call in a React `useEffect` and return the cleanup.
 *
 * ```ts
 * useEffect(() => registerInteractable({ id: 'gate-0', ... }), []);
 * ```
 */
export function registerInteractable(item: Interactable): () => void {
  registry.set(item.id, item);
  return () => registry.delete(item.id);
}

/** All currently registered interactables (for debug / testing). */
export function allInteractables(): Interactable[] {
  return [...registry.values()];
}

// ---------------------------------------------------------------------------
// Focus store
// ---------------------------------------------------------------------------

interface FocusState {
  focused: Interactable | null;
}

export const useFocus = create<FocusState>(() => ({ focused: null }));

// ---------------------------------------------------------------------------
// Focus tick (called from InteractFocus.tsx every frame)
// ---------------------------------------------------------------------------

const _pos = new Vector3();
const _toItem = new Vector3();

/**
 * Find the best interactable for the player to act on this frame.
 *
 * @param eyePos   World-space position of the player's eye (~1.6 m above feet).
 * @param camDir   Unit vector of the camera's forward direction.
 * @param maxReach Global cap on reach (can tighten per-item reach further).
 */
export function tickFocus(eyePos: Vector3, camDir: Vector3, maxReach = 8): void {
  let best: Interactable | null = null;
  let bestScore = Infinity;

  for (const item of registry.values()) {
    if (!item.enabled()) continue;
    item.object3D.getWorldPosition(_pos);

    const dist = eyePos.distanceTo(_pos);
    if (dist > Math.min(item.reach, maxReach)) continue;

    _toItem.subVectors(_pos, eyePos);
    if (_toItem.lengthSq() < 0.01) {
      // Player is essentially inside the object — always in cone.
    } else {
      _toItem.normalize();
      const dot = _toItem.dot(camDir);
      if (dot < Math.cos(item.aimCone)) continue;
    }

    // Score: closer and more centred-on wins. Items we're not quite facing are penalised.
    const dot = _toItem.dot(camDir);
    const score = dist * (1.3 - dot * 0.5);
    if (score < bestScore) {
      bestScore = score;
      best = item;
    }
  }

  const prev = useFocus.getState().focused;
  if (best?.id !== prev?.id) useFocus.setState({ focused: best });
}
