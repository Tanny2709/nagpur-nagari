# Metro 2.0 plan — a real station journey

Turn the Metro from "press E → menu → glide" into a journey that feels like taking the Nagpur
Metro: ride an escalator up into a concourse with a ticket counter and a couple of shops, go up
again to the platform, board a train you can see from outside as it runs, hear each stop announced
in Marathi, and ride down the escalator at the far end. Plus: show the real (system) time in game.

> Status: **approved (12 Dec 2026).** Decisions: **(1)** the world runs on **real system time**;
> **(2)** the station is **fully walkable** (ride the escalators, walk the concourse); **(3)** the
> ride **auto-cycles all three camera views** (forward, external, window). Building now, milestone by
> milestone.

## Where we are today (what this builds on)
- A station already has a **concourse box under the deck, piers, a platform, a roof, and stair +
  escalator + entrance-canopy geometry** (`world/metro/Metro.tsx`).
- `E` within 30 m opens the **ticket window** (`ui/MetroView.tsx`); you pick a destination and
  **Ride** (the camera runs the track, stopping at each station — `game/MetroRide.tsx`) or
  **Fast-travel**. Fares are by distance (`game/metroTransport.ts`).
- Real **trains** already run the lines on a timetable (`world/metro/track.ts`, `Metro.tsx`), with a
  3-coach model.
- Voice lines are **pre-rendered clips played in 3-D** (`world/voiceClips.ts`, `voiceLines.ts`,
  `tools/voices/render.mjs`) — the same pipeline will make the station announcements.

## The journey (target)
```
street ─(escalator up, animated)─▶ CONCOURSE ─(escalator up)─▶ PLATFORM ─(board)─▶ RIDE ─▶ dest PLATFORM ─(escalator down)─▶ street
                                   ├ ticket counter                         ├ external + window + forward views
                                   └ 1–2 shops / eatery                     └ "पुढील स्थानक …" 2–3 s before each stop
```

## Milestones

### MT1 — Escalators and the concourse
- **Escalator ride (animated).** `E` at a station entrance steps you onto an escalator that carries
  you up to the concourse: the player stands, the steps move, the camera follows, ~4 s, input
  frozen, **Skip** to jump to the top. Built as a short scripted move along the escalator's incline
  (we already have the geometry; add moving-step visuals and carry the player up it).
- **Concourse interior.** Dress the existing under-deck hall: floor, pillars, lighting, a big
  **"<Station> Metro"** sign, a route map board, benches, ticket gates. It reads as a real concourse.
- **Ticket counter.** A booth; `E` opens the fare window (reuse `MetroView`), themed as a counter.
- **Up to the platform.** A second escalator at the far end of the concourse; `E` rides it up to the
  platform (animated, skippable).
- Review gate: walk in off the street, ride up, stand in a believable concourse, buy a ticket.

### MT2 — Shops in the concourse, and boarding
- **Concourse shops/eatery.** Place 1–2 interaction points (reuse `shopsData`/food) — a kiosk and a
  snack stall — so you can grab a chai or a bite before the train.
- **Platform + boarding.** Platform-edge markings, the line colour, seating, the next-train time on
  a sign (from the timetable). The train pulls in (or is waiting); `E` **boards** → the ride starts.
- Review gate: buy a snack, wait on the platform, board the train.

### MT3 — The ride: views, the train, and announcements
- **See the train from outside.** During a ride, show your **3-coach train** and cycle the camera
  between: the **forward on-deck** view (today's), an **external tracking/side** shot of the train
  running through the city, and a **window** view from inside a coach. It switches every ~8–12 s and
  around stations, so it looks cinematic and alive.
- **Station announcements.** 2–3 s before each stop: a soft **chime** + a spoken
  **"पुढील स्थानक: <station>"** (next station) in Marathi, plus an on-screen caption; a short
  **"<station> — दरवाजे उघडत आहेत"** (doors opening) on arrival. Announcements are pre-rendered
  clips: one "next station / पुढील स्थानक" bed plus one clip per station name (24), via the existing
  render script.
- **Exit.** At the destination you step off onto the platform and ride the escalator **down** to the
  street (animated), instead of teleporting.
- Review gate: a full ride with changing views and a Marathi announcement before each stop.

### MT4 — Real-life clock
- Show the **real system time** in the HUD (and on station clocks/signs).
- See decision 1 for whether the game world's day/night runs on real time too.

## Decisions needed (pick before I start)

1. **The clock.** You said "show the time wrt our system time, more like real life." Two ways:
   - **A. World runs on real time** — the in-game clock *is* your system clock, so day/night, lights
     and the radio raga match real life (it's morning in game when it's morning for you). The current
     fast day→night cycle (a full day every ~24 min) goes away.
     *(my recommendation if you want "real life")*
   - **B. Keep the fast game clock, show real time too** — the world keeps its quick day/night cycle
     for variety, and the HUD also shows your real system time.
2. **How interactive is the station?**
   - **A. Walk it** — you ride the escalators (animated) and then *walk* the concourse to the ticket
     counter / shops / platform yourself. Most immersive, more to build (interior layout + a little
     navigation).
   - **B. Guided** — the escalator rides are short animations and the concourse is a quick themed
     screen with the counter and shops as buttons; less walking, faster to build, still shows the
     escalator animations. *(my recommendation to get it in sooner, then deepen later)*

## Risks / notes
- **Performance:** station interiors + the visible train add draw calls; built within the budget,
  LOD'd, and only while you're in/at a station.
- **Scope:** MT1–MT3 is a sizeable feature; I'd build and show each milestone for review.
- **Announcement audio** reuses the placeholder TTS (same licence note as the other voice clips).
- TODO-VERIFY: real Nagpur Metro announcement wording and fares.
