// Real voices for the Marathi lines (Phase 2): the browser's built-in text-to-speech (Web Speech
// API) speaks the actual sentence with the device's own neural voice — Marathi if the device has
// one, else Hindi, else whatever Indian/English voice there is. No API key, no network, no
// recordings to license. Where there's no usable voice at all, we fall back to the synthesised
// voice (voices.ts) so there's still something.
//
// Web Speech isn't positional, so we fade the volume with distance from the listener (the camera).

import { audioActive, listenerPos } from "./audio";
import { speak as synthSpeak, type Voice } from "./voices";
import { toast } from "../game/progress";

let voices: SpeechSynthesisVoice[] = [];
const hasTTS = typeof window !== "undefined" && "speechSynthesis" in window;

function refresh() {
  if (hasTTS) voices = window.speechSynthesis.getVoices();
}
if (hasTTS) {
  refresh();
  window.speechSynthesis.addEventListener("voiceschanged", refresh);
}

/** Marathi, else Hindi — those are the voices that actually read the Devanagari script. (Other
 * voices would mangle it, so we'd rather fall back to the synth than hand them the text.) */
function pickVoice(): SpeechSynthesisVoice | undefined {
  if (!voices.length) refresh();
  const by = (pre: string) => voices.find((v) => v.lang.toLowerCase().replace("_", "-").startsWith(pre));
  return by("mr") ?? by("hi");
}

/** True if the device has a Marathi or Hindi voice (so it can really speak the lines). */
export function hasIndicVoice(): boolean {
  if (!hasTTS) return false;
  if (!voices.length) refresh();
  return voices.some((v) => /^(mr|hi)/i.test(v.lang.replace("_", "-")));
}

/** Beyond this (m) a voice isn't worth speaking. */
const MAX_DIST_M = 45;

let announced = false;
/** The first time we have to fall back (no Marathi/Hindi voice), tell the player once how to get real speech. */
function announceOnce() {
  if (announced) return;
  announced = true;
  toast(hasTTS ? "No Hindi/Marathi voice on this device — add one in your OS speech settings to hear the dialogue spoken." : "This browser has no speech voices; using a synthesised tone.", 7);
}

/**
 * Say `text` at (x, y, z) in the given voice. Uses the device TTS (fading with distance); falls
 * back to the synthesised voice if there's no speech voice. `priority` lets a close, important
 * speaker (the storyteller, a shopkeeper you walked up to) cut in; ambient chatter waits its turn.
 */
export function say(text: string, voice: Voice, x: number, y: number, z: number, priority = false) {
  if (!audioActive()) return;
  const d = Math.hypot(x - listenerPos.x, z - listenerPos.z);
  if (d > MAX_DIST_M) return;
  const v = hasTTS ? pickVoice() : undefined;
  if (!v) {
    announceOnce();
    synthSpeak(x, y, z, voice, Math.min(8, Math.max(2, Math.round(text.length / 6))));
    return;
  }
  // Ambient lines don't pile up; a priority speaker clears the queue so it's heard now.
  if (priority) window.speechSynthesis.cancel();
  else if (window.speechSynthesis.speaking || window.speechSynthesis.pending) return;
  const u = new SpeechSynthesisUtterance(text);
  u.voice = v;
  u.lang = v.lang;
  u.volume = Math.max(0.05, Math.min(1, 1 - (d / MAX_DIST_M) ** 1.3));
  u.rate = 0.98 + Math.random() * 0.1;
  u.pitch = voice === "woman" ? 1.2 + Math.random() * 0.15 : 0.8 + Math.random() * 0.1;
  try {
    window.speechSynthesis.speak(u);
  } catch {
    synthSpeak(x, y, z, voice, Math.min(8, Math.max(2, Math.round(text.length / 6))));
  }
}
