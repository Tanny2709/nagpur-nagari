// Plays the pre-rendered voice clips (public/audio/voices/<id>.m4a) positionally through the game's
// 3D audio, so the Marathi comes out clear, placed in the world, mixed under nothing, and able to be
// recorded — unlike the browser's text-to-speech. Falls back to the synth only if a clip won't load.
//
// Ambient (street) voices route through the street sub-bus so they're muted automatically while
// the player is in a station or riding the Metro (Phase 3.0). Priority voices (announcements,
// shopkeeper calls you walked up to) go straight to master so they're never accidentally silenced.

import { audio, audioActive, isStreetMuted, streetAudio } from "./audio";
import { speak as synthSpeak } from "./voices";
import type { VoiceLine } from "./voiceLines";

const cache = new Map<string, Promise<AudioBuffer | undefined>>();

function load(ctx: AudioContext, id: string): Promise<AudioBuffer | undefined> {
  let p = cache.get(id);
  if (!p) {
    p = fetch(`/audio/voices/${id}.m4a`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("no clip"))))
      .then((b) => ctx.decodeAudioData(b))
      .catch(() => undefined);
    cache.set(id, p);
  }
  return p;
}

/** At most this many ambient (non-priority) lines overlapping, so a crowd doesn't become a din. */
const MAX_AMBIENT = 2;
let ambient = 0;

/**
 * Say a line at (x, y, z). `priority` (a shopkeeper you walked up to, the storyteller, an
 * announcement) always plays; ambient passer-by lines are capped and muted while off-street.
 * Men get a lower pitch (the clip voice is female).
 */
export function playLine(line: VoiceLine, x: number, y: number, z: number, priority = false) {
  if (!audioActive()) return;
  // Drop ambient (street) voices while in station or riding — the street bus would silence them
  // anyway, but skip spawning the node at all so nothing queues up to burst when unmuted.
  if (!priority && isStreetMuted()) return;
  if (!priority && ambient >= MAX_AMBIENT) return;

  // Priority voices go straight to master; ambient voices through the street sub-bus.
  const route = priority ? audio() : streetAudio() && { ctx: streetAudio()!.ctx, master: streetAudio()!.bus };
  if (!route) return;
  const { ctx, master } = route;

  if (!priority) ambient++;
  load(ctx, line.id).then((buf) => {
    if (!buf || !audioActive()) {
      if (!priority) ambient = Math.max(0, ambient - 1);
      if (!buf) synthSpeak(x, y, z, line.voice, Math.min(8, Math.max(2, Math.round(line.text.length / 6))));
      return;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = line.voice === "man" ? 0.84 : 1.0;
    const g = ctx.createGain();
    g.gain.value = priority ? 1.25 : 1.0;
    const pan = new PannerNode(ctx, { panningModel: "equalpower", distanceModel: "inverse", refDistance: 7, rolloffFactor: 1.1, maxDistance: 60, positionX: x, positionY: y, positionZ: z });
    src.connect(g).connect(pan).connect(master);
    src.start();
    src.onended = () => {
      g.disconnect();
      pan.disconnect();
      if (!priority) ambient = Math.max(0, ambient - 1);
    };
  });
}
