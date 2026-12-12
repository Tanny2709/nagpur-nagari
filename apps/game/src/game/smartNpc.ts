// The one "smart" NPC (Phase 2): a storyteller (गप्पिष्ट काका) who stands near the Zero Mile Stone
// and talks to you in Vidarbha Marathi — endlessly varied lines (marathi.ts), voiced, shown as a
// subtitle at the bottom (not a floating box). Walk up and he keeps chatting; walk off and he stops.

import { create } from "zustand";

/** Where he stands (game x, z), on the footpath near the Zero Mile Stone. */
export const SMART_NPC = { x: 8.5, z: 22, name: "गप्पिष्ट काका" };
/** He talks when you're within this (m). */
export const SMART_RANGE_M = 11;

export const useSmartCaption = create<{ name?: string; text?: string; gloss?: string; until: number }>(() => ({ until: 0 }));
