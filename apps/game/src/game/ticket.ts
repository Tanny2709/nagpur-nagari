// Metro ticket as an in-memory item (plan §"Metro stations: a real station").
// Three kinds: QR paper from counter, mobile QR from phone app, Maha Card stored-value.
// The ticket is kept in the useStation store (stationFlow.ts); no browser persistence needed
// since the journey ends in the same session.

import type { Station } from "./metroTransport";

export type TicketKind = "qr" | "mobile" | "card";

export interface MetroTicket {
  kind: TicketKind;
  from: string;
  to: string;
  fare: number;
  issuedAt: number;
  /** Set when the player taps through the entry gate. */
  usedIn?: string;
  /** Set when the player taps through the exit gate. */
  usedOut?: string;
}

/** Fare in coins: ₹5 per km, minimum ₹10, capped at ₹50. */
export function calcFare(from: Station, to: Station): number {
  const dist = Math.hypot(from.x - to.x, from.z - to.z);
  return Math.min(50, Math.max(10, Math.round(dist / 1000) * 5));
}

export function makeTicket(kind: TicketKind, from: Station, to: Station): MetroTicket {
  return { kind, from: from.name, to: to.name, fare: calcFare(from, to), issuedAt: Date.now() };
}
