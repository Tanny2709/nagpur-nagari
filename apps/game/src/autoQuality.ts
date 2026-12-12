// Picks a graphics preset for this device the first time (and whenever Settings is set to
// Auto), then keeps watch: if the frame rate stays low in play, it steps down a preset.
//
// The rules are rough guesses from GPU names and the little a browser says about memory and
// cores; the governor is what keeps a wrong guess from sticking. TODO-VERIFY against the three
// real devices in docs/perf-report.md.

import type { Quality } from "./save";

export interface DeviceInfo {
  touch: boolean;
  /** navigator.deviceMemory (GB, rounded down and capped at 8 by browsers), if given. */
  memoryGB?: number;
  cores?: number;
  /** The WebGL renderer string (unmasked where the browser allows), lower-cased. */
  gpu?: string;
}

/** Phone and integrated GPUs too weak for Medium. */
const WEAK_GPU = /mali-4|mali-t[0-9]|mali-g(31|51|52|57)|adreno \(tm\) [2-5]\d\d|adreno [2-5]\d\d|powervr|sgx|swiftshader|llvmpipe|software|intel.*hd graphics [2-5]\d\d\b|intel.*gma/;
/** Desktop GPUs that manage High. */
const STRONG_GPU = /nvidia|geforce|rtx|gtx|radeon (rx|pro)|apple m\d|apple gpu|intel.*(iris xe|arc)/;

export function pickQuality(d: DeviceInfo): Quality {
  const gpu = d.gpu ?? "";
  if (WEAK_GPU.test(gpu)) return "low";
  if (d.touch) {
    if ((d.memoryGB !== undefined && d.memoryGB < 4) || (d.cores !== undefined && d.cores < 6)) return "low";
    return "medium";
  }
  if (STRONG_GPU.test(gpu)) return "high";
  if (d.memoryGB !== undefined && d.memoryGB <= 4) return "medium";
  // Unknown desktop GPU: Medium, and the governor won't go up, so lean towards High only when sure.
  return gpu ? "medium" : "high";
}

let cached: DeviceInfo | undefined;

export function deviceInfo(): DeviceInfo {
  if (cached) return cached;
  const nav = typeof navigator === "undefined" ? undefined : (navigator as Navigator & { deviceMemory?: number });
  const touch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  let gpu: string | undefined;
  try {
    const gl = typeof document === "undefined" ? null : document.createElement("canvas").getContext("webgl");
    if (gl) {
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)).toLowerCase();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  } catch {
    gpu = undefined;
  }
  cached = { touch, memoryGB: nav?.deviceMemory, cores: nav?.hardwareConcurrency, gpu };
  return cached;
}

const ORDER: Quality[] = ["low", "medium", "high"];
/** Below this many fps, averaged over WINDOW_S seconds of play, step down. */
export const LOW_FPS = 24;
const WINDOW_S = 8;
/** After a change, wait this long (s) for the new preset to settle before judging it. */
const SETTLE_S = 15;

/** Fed one fps reading a second while playing; says when to step down a preset. */
export class FpsGovernor {
  private readings: number[] = [];
  private settle = SETTLE_S;

  sample(fps: number, quality: Quality): Quality | undefined {
    if (this.settle > 0) {
      this.settle--;
      return undefined;
    }
    this.readings.push(fps);
    if (this.readings.length > WINDOW_S) this.readings.shift();
    if (this.readings.length < WINDOW_S) return undefined;
    const avg = this.readings.reduce((a, b) => a + b, 0) / this.readings.length;
    const i = ORDER.indexOf(quality);
    if (avg >= LOW_FPS || i <= 0) return undefined;
    this.readings = [];
    this.settle = SETTLE_S;
    return ORDER[i - 1];
  }

  /** Loading, paused or in the background: those seconds don't count. */
  pause() {
    this.readings = [];
  }
}
