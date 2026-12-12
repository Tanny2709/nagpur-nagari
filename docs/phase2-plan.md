# Phase 2 plan — a living, connected Nagpur

Phase 1 (M0–M8) built the world and the things to do. Phase 2 makes it a **whole, connected,
lived-in city**: nothing breaks at the seams, the map reaches from Civil Lines down Wardha Road to
the airport, hundreds of real food places and shops you can walk into, people who sound like
Nagpur, the Metro as real transport, and street interactions. This plan turns your brief into
milestones we can build and review one at a time.

> Status: **built (12 Dec 2026), in review.** All milestones P1–P8 are implemented and on `main`,
> plus a P5b round (voices + Vidarbha shopkeeper call-outs) and a visible Metro entrance you asked
> for. Street interactions are non-lethal with guardrails; the Metro supports both riding and
> fast-travel; the area runs the full corridor to the airport and railway station. Still open:
> the TODO-VERIFY items (fares, food menus, the Marathi phrase list), deeper building LOD and
> driving-feel tuning on the big area, and real-device perf numbers.

## What you asked for → where it lives

| Your ask | Milestone |
| --- | --- |
| Driving is laggy / not smooth | **P1** Smooth driving & streaming |
| Roads/bridges broken, bad connectivity | **P1** Connectivity repair |
| Some shops are below foot level | **P1** Grounding fix |
| Extend to Wardha Road, up to the airport | **P2** Area to the airport |
| Metro + roads more accessible; ride the Metro by buying a ticket with coins to every station | **P3** Metro as transport |
| 200–300 famous food places; stores we can buy from | **P4** Food & shops you can enter |
| People talking Nagpur/Marathi slang | **P5** People who sound like Nagpur |
| Beat people on the road like GTA; snatch a car/vehicle from anyone | **P6** Street interactions (needs your decision) |
| Make it look more realistic | **P7** Realism pass |
| A full end-to-end city with all connectivity | Carried through all of them; **P8** integration & device test |

## Rules that still hold (from the v2 brief)

- **Performance targets:** 30 fps on a mid-range Android at Medium, 60 fps on a laptop. First
  download under 25 MB. These gate every milestone — a bigger, busier city must not break them.
- **Real city, invented brands.** Shops and food places sit at their real spots but get invented
  names (as today). We don’t scrape Google, and we only use CC0/CC-BY/ODbL or assets we make.
- **Places of worship are treated respectfully** (Deekshabhoomi, temples, mosques, churches,
  gurudwaras). This shapes P5 and P6.
- **Left-hand traffic.** OSM credit stays visible.
- Commit straight to `main`; stop for your review after each milestone.

---

## P1 — Smooth driving, repaired connectivity, grounded buildings

The “fix what’s broken” milestone. Do this first; the bigger area in P2 only makes these worse if
left alone.

**Smooth driving & streaming (the lag).** Profile a drive Zero Mile → Deekshabhoomi and find where
frames hitch. Likely causes and fixes:
- Tile streaming: building a tile’s meshes/colliders on the main thread causes a stutter as you
  cross tile lines. Spread cooking over more frames, cook colliders off the critical path, and/or
  pre-warm tiles further ahead along the direction of travel (we already lead the stream by speed).
- Physics: keep the near-collider budget tight; verify the step stays ~1 ms at speed.
- Garbage: hunt per-frame allocations in the drive loop (vectors, arrays) and reuse them.
- Target: a steady 60 fps drive on the laptop, 30 on a mid phone, with no hitch worse than 50 ms
  crossing tiles (measured by the `?bench` route extended to a long drive).

**Connectivity repair (roads & bridges).** Audit the lane graph for breaks:
- Bridges/flyovers that don’t meet the ground road at the ramp (OSM tags only the spanned part;
  `tools/citygen/src/roads/network.ts` walks ramps down — extend/soften this so decks always join).
- Junctions where two ways cross but no turn connection was made, so routing and traffic dead-end.
- Add an **automated connectivity check** in citygen: from the Zero Mile node, flood the drive graph
  and report any roads not reachable; fail the build (or warn) above a threshold. This is how we
  guarantee “all connectivity” rather than hoping.

**Grounding fix (shops under foot level).** Buildings sit on the *lowest* ground under their
footprint (`buildings.ts` ~line 553), so on a slope the uphill side — and its shopfront and sign —
sinks below the footpath. Fix: ground each building (and its shop sign/door) to the footpath level
at its street-facing edge, and raise the terrain/footpath to meet it, so no shop sits below grade.
Add a check that flags footprints whose base is more than ~0.3 m below the nearest footpath.

**Review gate:** a smooth drive across town, no visibly broken roads/bridges on a fixed tour, no
sunken shops, connectivity check green.

## P2 — Extend the area to the airport (Wardha Road corridor)

Grow Phase 1 south down Wardha Road past the airport and east to the railway station.

- New bounds (from OSM, read 12 Dec 2026): **south to ~21.08** (past the Airport / Khapri Metro end),
  **east to ~79.105** (Nagpur Junction railway station, Agrasen Square). Wardha Road itself runs from
  ~21.132 down to ~21.088 in OSM. The raw data for this is **already fetched** (`data/raw/phase1/2026-12-12/`),
  and the citygen stack-overflow bug that blocked the big build is **already fixed** on `main`.
- This roughly adds a long southern corridor (~4–5 km²), so it lands **after P1’s perf work**. Expect
  ~45–50k buildings and the download/tile budget to grow; we keep it in check with streaming (only
  ~75 tiles ever loaded) and, if needed, lower building detail far from the player.
- Landmarks to verify in the new area (TODO-VERIFY against OSM, don’t invent): Dr. Babasaheb
  Ambedkar International Airport, Khapri/Airport Metro stations, Ajni, the railway station.
- **Decided: the full corridor** — Wardha Road south to the airport *and* east to the railway
  station. It’s big for a phone, so this leans hard on P1’s streaming/perf work and on reducing
  building detail far from the player (distant LOD); if a phone still can’t hold 30 fps, the
  Auto-quality governor steps it down, and we can cap the far draw distance on Low.

**Review gate:** drive Zero Mile → airport with no break, budgets and fps still met, `docs/perf-report.md`
re-run.

## P3 — The Metro as real transport

Make the Metro something you use, and make stations/roads easy to reach.

- **Buy a ticket with coins** at any station (walk into the station, a fare screen opens, pay from
  your coin balance; fare by distance/zones, TODO-VERIFY Nagpur Metro fare bands — otherwise an
  invented simple fare).
- **Travel to any station** on the network we have (Orange + Aqua lines, ~30+ stations incl. Airport,
  Khapri, Sitabuldi interchange, Kasturchand Park). **Decided: both ways** —
  - **Ride it:** board the timetabled train we already run, sit through the trip (camera in the
    coach), step off at your stop — with a **skip** button that fast-forwards to arrival.
  - **Fast-travel:** or just pick a destination on the fare screen, pay, and a quick loading hop
    puts you there. Kinder to phones and quicker when you don’t want the ride.
- **Accessibility:** ensure every station has a walkable path from the street and a nearby place to
  park; make stations show on the minimap/phone and as GPS destinations (most already do).

**Review gate:** buy a ticket, get to a station across the map, step out there.

## P4 — Food places and shops you can enter and buy from

- **200–300 food places** at their real locations. The data already has **1,615 restaurant/eatery/café
  POIs** from Overture Places in the fetched area; we filter to the highest-confidence ~250, spread
  across the map, each with an **invented name** and a **cuisine/type** (restaurant, tapri, dhaba,
  café, sweet shop, juice centre…). They join the food diary and give energy like the street stalls.
- **Stores you can buy from.** Turn a share of the existing shopfronts into **enterable/interactable
  shops**: walk up, a counter opens, spend coins on items that do something — food (energy), clothes
  (reuse the M8 shop wardrobe), scooter parts/paint, phone top-ups, etc. Keep it lightweight (a
  counter UI, not full interiors) for the first cut; real interiors are a later polish.
- Keep brands invented; keep the trades real (chemist, sweets, electronics…), as today.

**Review gate:** find ~250 food spots across the city, buy food at several, buy an item from a store.

## P5 — People who sound like Nagpur

- NPCs occasionally **speak**: short lines in Nagpuri/Vidarbha Marathi and Hindi, shown as a speech
  bubble (and optionally light synthesised vowel “mumble”, since we have no voice recordings and
  won’t use any without your say-so).
- The phrases must be **real and respectful** — I’ll research common, friendly Nagpur/Marathi
  expressions and greetings and list them for your approval before they go in (marked TODO-VERIFY;
  nothing offensive, nothing tied to a real person or community slur). Examples of the *kind* of
  thing (to be verified, not final): everyday greetings, “chala”, “kay re”, orange/santra banter,
  cricket talk. You’ll sign off the word list.
- Chatter fits the place and time (market streets busier, quiet at night, respectful silence near
  places of worship).

**Review gate:** you approve the phrase list; NPCs speak believable, friendly lines in the right
places.

## P6 — Street interactions (needs your decision — see below)

You asked for GTA-style **fighting people** and **snatching vehicles**. This reverses the original
brief (“no guns, no combat, no crime missions”). **Decided: non-lethal with guardrails.**

- **Melee:** a punch/push/kick so you can knock NPCs down; they stumble, get up, run off, or react.
  **Non-lethal, cartoonish, no blood, no weapons, generic NPCs only.** **Disabled near places of
  worship** and around children.
- **Carjacking:** walk up to an occupied stopped/slow vehicle, pull the driver out, drive off. The
  ex-driver reacts (stumbles clear, runs, flags another). Reuses the existing drive system.
- **Consequences:** a light “heat”/police response so it isn’t consequence-free — police NPCs or
  autos give chase, you lose some coins if caught. Keeps it a game, not a nasty simulator.
- This changes the game’s rating and the README’s “no combat/crime” line; we update both and keep it
  tasteful in a real city.

**Review gate:** you approve the tone; you can shove an NPC and take a car, with the agreed limits.

## P7 — Realism pass

Make it look and feel more real, within the low-poly/static-CDN budget:

- **Driving feel:** tune suspension, grip, weight, camera, and collision response so vehicles feel
  planted; better brake/handbrake, reversing, and bumping over kerbs (built in P1).
- **Visuals:** better building/facade variety and materials, shopfront detail, nicer trees and
  lighting, shadows where affordable, a touch of ambient occlusion, cleaner road markings.
- **Crowd & traffic life:** denser where it should be (markets, Sitabuldi), thinner elsewhere; parked
  vehicles and vendors that read as real.
- All measured against the perf budget — realism never below 30 fps on a mid phone.

**Review gate:** a before/after tour; budgets still met.

## P8 — Full end-to-end city & device test

- The **connectivity check** (P1) extended network-wide: every road reachable, every Metro station
  reachable on foot and by train, no dead map regions.
- One long **e2e drive + ride + walk** test touching the far corners (airport, Futala, railway
  station, Deekshabhoomi).
- Re-run `?bench` and fill `docs/perf-report.md` on real devices.

**Review gate:** the whole city is traversable and holds its frame rate; final Phase 2 review.

---

## Decisions made (12 Dec 2026)

1. **Street interactions (P6):** **non-lethal with guardrails** — melee that knocks NPCs down,
   carjacking by pulling drivers out, light police heat; no weapons/blood, off near places of worship.
2. **Metro (P3):** **both** — ride the train (with a skip) *and* fast-travel between stations.
3. **Area (P2):** **full corridor** — Wardha Road to the airport and east to the railway station.

## Risks

- **Performance vs. ambition.** A bigger, busier, lived-in city fights the 30 fps phone target. P1’s
  smoothing work and aggressive LOD/streaming are what make the rest affordable.
- **Download size.** More places, NPCs and detail push the <25 MB first-load; we keep the city
  streamed and lazy, and watch the budget each milestone.
- **Tone in a real city.** Combat/crime set in a faithful Nagpur with real places of worship needs
  the guardrails in P6; I’ll keep it tasteful and let you set the line.
- **Data we won’t invent.** Fares, exact landmark names and the Marathi phrase list are TODO-VERIFY —
  researched and shown to you, never made up.

## Suggested order

P1 (fixes) → P2 (area) → P3 (Metro) → P4 (food/shops) → P5 (people) → P6 (interactions, on your
go) → P7 (realism) → P8 (integration). P6 can move earlier or later depending on your answer.
