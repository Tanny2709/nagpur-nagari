# v2 plan: single-player Nagpur open world

11 Dec 2026. It builds on [v1-audit.md](v1-audit.md).

**Status: approved on 11 Dec 2026, with every recommendation in the decisions table (D1–D9) accepted.** D1 was settled on 11 Dec 2026 by ADR 0004: Overture Maps buildings for footprints, Google Open Buildings 2.5D for heights. D9 means the Phase 1 box is lat 21.125–21.170, lon 79.030–79.095.

## The short version

- **The goal:** a Nagpurian who drives from Zero Mile to Futala Lake recognises the route, with realistic left-hand Indian traffic and crowds around them. It's single-player, ships as static files with no backend, and runs at 30 fps on a mid-range Android phone.
- **The stack stays:** Three.js with React Three Fiber, Rapier and Zustand, which is what v1 already uses. What changes is that a new offline pipeline (`tools/citygen`) builds the city ahead of time, so the browser just downloads ready-made 3D tiles.
- **The estimate:** about **33 to 45 engineer-weeks**, plus **35 to 50 artist-weeks** of 3D art that can happen at the same time. The code is the smaller problem. The bottleneck is art: vehicles, people, the facade kit and the landmark models (see risk R2 and decision D2).
- **What "GTA V-level" can mean here.** On laptops at High or Ultra, we can match the *feel*: the camera, the handling, animation blending, how dense and busy the streets are, and the lighting. On a Mali-G57 phone at 30 fps, nobody's browser game matches GTA V's *visual detail*. Medium on mobile will look clearly simpler: shorter view distance, fewer people and cars, and baked lighting.
- **I need 9 decisions from you before M1** (listed below). Three of them can't easily be undone later: the extra building-footprint data source, how we get art, and deleting the backend code.

## Decisions for you

| # | Decision | My recommendation | Why it matters |
|---|---|---|---|
| D1 | **Extra source for building footprints.** OSM is missing many Nagpur buildings (R1) | Add a second footprint dataset where OSM has gaps, once we've checked its licence. Candidates: Google Open Buildings, Microsoft Global ML Building Footprints, Overture Maps buildings. Each has its own licence and attribution terms (TODO-VERIFY before use) | Without it, whole blocks of real streets are empty. Changing data sources later means rebuilding the city and redoing hero placement |
| D2 | **Where the art comes from.** 3D models of people, vehicles, facades and landmarks | Use CC0 libraries (Poly Haven, ambientCG, Quaternius, Kenney) for textures, generic props and base animation. **Commission or make in Blender** everything specific to India: autos, Indian scooters and bikes, Indian clothing, the facade kit and the heroes. Mixamo uses Adobe's own royalty-free licence, which isn't CC0 or CC-BY, so the brief's licence rule excludes it unless you allow it | Free libraries don't have autos, sarees or Nagpur shopfronts. The answer decides whether M2 to M5 look the way the brief describes |
| D3 | **Delete the backend code** (`server/`, `services/platform/`, `shared/`, docker-compose) | Commit v1 as it is, tag it `v1`, then delete. Git history keeps it | The brief says remove it from the client path. Deleting it entirely keeps the repo honest about what it is now |
| D4 | **Repo layout and package manager** | Switch to pnpm and move `client/` to `apps/game/`, as the brief describes. Use `pnpm citygen --area phase1` | Cheap now, annoying later |
| D5 | **Language for citygen** | TypeScript (Node 22). The game and the pipeline then share types for the lane graph and tiles, and the best tool for glTF compression (glTF Transform, for meshopt and KTX2) is a JavaScript library. Python has better GIS libraries, but we'd have to keep two sets of types in sync | Hard to switch once the pipeline is large |
| D6 | **Name on the title screen** | Keep "Nagpur Nagari" as the working title, set in one config value, until you pick the public name | It appears on the title screen, loading screen and credits |
| D7 | **Google Photorealistic 3D Tiles backdrop** | Leave it out of this plan. It's paid per use, and its terms ban caching, which conflicts with offline tile caching. We can revisit after M6 behind a flag | Paid API |
| D9 | **Phase 1 bounding box** | Widen it to **lat 21.125–21.170, lon 79.030–79.095**, which takes in Deekshabhoomi and the whole of Futala Lake (about 4.4 × 6.7 km). Or keep the box and move Deekshabhoomi to Phase 2 | The brief's box leaves out one M6 landmark and cuts through another (TODO-VERIFY 1) |
| D8 | **How we commit** | All work goes straight onto `main`, with no feature branches (changed at your request on 11 Dec 2026). Small commits, and a review stop at the end of each milestone. Optional `m1`, `m2`… tags mark approved milestones | Keeps history simple for a solo project |

## Architecture

```
apps/game/              Vite + React + R3F + Rapier + Zustand, static build
  src/boot/             title screen, settings, credits (small chunk, interactive in under 3 s)
  src/engine/           renderer, quality presets, debug overlay, tile streamer, workers
  src/world/            terrain, roads, buildings, props, day/night, weather
  src/sim/              traffic, pedestrians, signals, Metro: data-oriented, typed arrays
  src/player/           character controller, animation, camera, vehicles
  src/game/             challenges, food, coins, unlocks, save (IndexedDB, localStorage fallback)
  src/ui/               HUD, minimap, pause map, phone
tools/citygen/          OSM + DEM -> lane graph, navmesh, glTF tiles, manifest
  areas.json            bounding boxes per zone
assets-src/             Blender files, source textures (Git LFS)
data/raw/               cached OSM and DEM extracts, by date (gitignored, but each one's hash is recorded)
docs/                   audit, plan, adr/, ASSET_LICENSES.md, TODO-VERIFY.md
```

### Citygen pipeline (offline, repeatable)

1. **Fetch once, then build from the cache.** Clip a dated OSM extract to the area (a Geofabrik India `.pbf`, clipped with `osmium`; Overpass only as a fallback) and download the Copernicus GLO-30 elevation tile that covers Nagpur. Store both in `data/raw/<date>/`. Builds only ever read the cache, so the same input always gives the same city.
2. **Project to UTM zone 44N** with proj4, using local metres from the Zero Mile node. This fixes v1's ~3 m error at the edges of the slice.
3. **Terrain:** resample the elevation data to a 2 m grid and smooth it (30 m satellite elevation data is noisy). Flatten it under the road surfaces, then blend the banks around the lakes and hills.
4. **Road network:** split OSM ways where they share nodes, then read lane counts, widths, one-way, bridge, layer and roundabout tags. Where tags are missing, use the Nagpur defaults from the brief. Junction polygons come from where the neighbouring road edges intersect, and each road is trimmed back to its junction (the same approach as open-source OSM renderers such as Streets GL). Polygon maths uses Clipper2. Markings are separate decal meshes: lanes, zebra crossings, stop lines and divider paint.
5. **Elevated roads:** each `layer` step is 7 m. Pillars every 25 to 30 m, ramps eased to a 5% grade, railings.
6. **Lane graph** (`roadgraph.bin` plus a JSON debug copy): directed lanes, each with its connections, speed limit, signal group and left-hand turn rules. The traffic AI, the minimap and GPS routing all use it.
7. **Buildings:** footprints (OSM, plus D1 where OSM has gaps), heights from tags or area rules, then facade modules picked by a per-building seed. Shopfronts go on market streets. Roof clutter: water tanks, dish antennas, rebar.
8. **Placement rules for props:** street lights every 30 to 35 m, poles with wire curves, trees, parked two-wheelers, stalls, speed breakers near schools and temples (tagged OSM POIs), bus stops (OSM).
9. **Navmesh** per tile (recast-navigation): footpaths, crossings, and road edges where there's no footpath.
10. **Tiling and export:** 250 m tiles, each with 3 LODs plus impostors. Static meshes merged per material, props instanced. glTF compressed with meshopt and KTX2 textures. Simplified collision meshes for Rapier, with concave buildings split into convex pieces rather than wrapped in one hull. `manifest.json` lists tile ids, bounds, LOD URLs and hashes.
11. **Checks that fail the build:** road centrelines within 2 m of OSM, no overlapping triangles inside junctions, per-tile triangle and draw-call budgets, and every asset used has a row in `ASSET_LICENSES.md`.

### Runtime choices

| System | Choice |
|---|---|
| Renderer | WebGL2 `WebGLRenderer` as the baseline. `three/webgpu` behind a flag. The post-processing stack (pmndrs `postprocessing`, N8AO for ambient occlusion) only runs on WebGL2, so on WebGPU those effects stay off or experimental |
| Lighting | Three.js `Sky` with the real sun position for 21.15° N (SunCalc), cascaded shadows on High, AgX tone mapping, height fog, lightmap-style baked AO on Medium |
| Streaming | A worker decodes tiles (meshopt and KTX2 transcoding). Rings of 1 km on mobile and 2 km on desktop, prefetching along the direction of travel and the GPS route. The service worker and IndexedDB cache are versioned by manifest hash |
| Traffic | Vehicles are stored as arrays of numbers (one entry per vehicle), not as objects. Each follows the car in front using a standard driving model (the Intelligent Driver Model). Lane changes follow the rule: change lanes when it gains speed and doesn't force anyone to brake hard. Two-wheelers also get a sideways position so they can filter between cars. Signal phases per Square. Rendering: one instanced mesh per vehicle model, with colour per instance. Cars spawn and despawn in a ring around the player, outside the camera's view, so nothing pops in on screen |
| Pedestrians | Nearby people use DetourCrowd (recast-navigation) with full skinned animation. People further out are drawn with vertex-animation textures, so a whole crowd can be animated in a few draw calls |
| Player | A kinematic character controller with ground raycasts, animation blend states, two-bone foot IK and a spring-arm camera with collision |
| Vehicles | Two-wheelers use our own arcade model (a bicycle model with lean and counter-steer). The auto and the hatchback use Rapier's raycast vehicle controller. Bumps only; no damage |
| Saves | IndexedDB via `idb-keyval`, with a versioned schema and migrations. localStorage as the fallback |
| Tests | Vitest (citygen, traffic, vehicle maths), Playwright (open, Start, ride 30 s), and a budget check in CI |

### First-download budget (25 MB, on Medium)

| Item | Budget |
|---|---|
| JS and WASM (title chunk under 150 KB gzipped, engine and Rapier lazy-loaded) | 3 MB |
| Tiles in the spawn ring around Zero Mile (mixed LODs) | 8 MB |
| People: base meshes, clothing atlas, vertex-animation textures, player | 5 MB |
| Vehicles (about 12 models with LODs) | 4 MB |
| Audio: ambience loops, engine, horns (radio streams in later) | 3 MB |
| UI and fonts (Devanagari subset), spare | 2 MB |

## Milestones

The estimates are for **one full-time engineer working with Claude Code**. The art is a separate track, and the timeline only holds if the art runs alongside the code. If one engineer does all the art too, add the two columns together.

| # | Milestone | Engineering | Art | Done when (from the brief, plus my notes) |
|---|---|---|---|---|
| M0 | Clean-up | 3 days | Art guide and a list of reference photos to take on site: start now, because art is the long pole | v1 tagged. Backend removed. pnpm and `apps/game/` in place. Title-screen stub. CI runs the type check, Vitest and Playwright |
| M1 | Start screen and real roads, 1 km² around Zero Mile | 4–5 wk | Road materials (asphalt variants, concrete, paint, footpath tiles), 1–2 wk | Title screen with Start / Continue / New game. Roads within 2 m of OSM (an automated test). Proper junctions, footpaths, markings and terrain. The current scooter driving at 30 fps on Medium **on a real Android phone**. **Includes a performance test** with 100 placeholder vehicles on the lane graph, to check the budgets before any art is paid for |
| M2 | Buildings and street dressing, same area | 4–5 wk | Facade kit 4–6 wk, props 2–3 wk, Zero Mile and Variety Square 1–2 wk | Varied buildings, shopfronts with invented signs, lit windows at night, street lights, poles and wires, trees |
| M3 | Living streets | 6–8 wk | About 12 vehicle models 5–7 wk; 8–12 base people with clothing variants and animations 6–8 wk | Left-hand traffic with the Nagpur vehicle mix, signals at the Squares, honking, filtering, buses and autos stopping. Pedestrians on footpaths and crossings, vendors. Nothing pops in on screen |
| M4 | Character and camera | 3–4 wk | Player models and outfits 3–4 wk (shares the M3 people pipeline) | Animation state machine, foot IK, look-at, spring-arm camera, touch, keyboard and gamepad |
| M5 | Vehicles | 3–4 wk | Detailed player vehicles (auto and hatchback with interiors) 2–3 wk, engine recordings | Lean, counter-steer, suspension, sound per RPM and surface. Taking parked vehicles |
| M6 | Phase 1 slice with streaming | 4–5 wk | Futala, Deekshabhoomi (see TODO-VERIFY 1), Metro viaduct and station kit 3–5 wk | Sitabuldi → Dharampeth → Futala → Civil Lines streams without hitches. Metro trains on a timetable |
| M7 | World systems and HUD | 5–6 wk | Ambience recordings, radio tracks (licensed or royalty-free) | Day and night, weather with wet roads, zone audio, radio, minimap, pause map, GPS, phone |
| M8 | Things to do and polish | 4–5 wk | Food and unlockables 2 wk | Food stalls, 5 challenges plus gully cricket and kite flying, coins and unlocks saved locally, auto-picked quality preset, performance report on 3 real devices |
| | **Total** | **33–45 wk** | **35–50 wk** | |

Each milestone ends with a short screen recording and a demo, and I stop for your review before starting the next.

## Risks

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| R1 | **Gaps in OSM data.** v1's 1 km² around Zero Mile has only 250 buildings and almost no height tags. The whole Phase 1 box (about 3.9 × 5.7 km, 22 km²) has **3,151 buildings in OSM** (OSM snapshot of 11 Dec 2026), only about 140 per km². Dense central Nagpur really has thousands per km², so most real buildings are missing from OSM. Only **16 of them (0.5%)** have a height or level count. Of the 2,075 drivable road segments, 3% are tagged with lane counts, 0% with widths, 21% with one-way, 7.5% with a name, and 56 are bridges. Almost all road widths and building heights will come from our default rules, not from the data | Real streets look empty or wrong, and the "I recognise this" test fails | Decision D1. Check the counts in M1 and log gaps in `TODO-VERIFY.md`. Contribute fixes back to OSM |
| R2 | **Art volume** (tens of models, a facade kit, 18+ landmarks at 2 to 5 days each) | The biggest schedule risk. Code without art looks like v1 | Decision D2. Art guide in M0. Procedural variety does a lot of the work (one kit, many seeds). Landmarks go in priority order |
| R3 | **Mobile performance** with traffic, crowds, shadows and post-processing | Misses the 30 fps target | Performance test in M1 before buying art. Budget check in CI. Strict per-tile budgets. Dynamic resolution. Fewer cars and people on Medium |
| R4 | **Junction geometry** is a hard problem (odd angles, missing tags, multi-way Squares) | Broken-looking roads exactly where players notice | Automated checks, a debug view, and small hand-made override files in `tools/citygen/overrides/` for the worst junctions |
| R5 | **Elevation data is noisy** (30 m resolution, buildings raise the surface) | Bumpy roads, wrong hills | Smooth it, flatten under roads, and hand-check the hills against site visits |
| R6 | **CI can't measure real frame time.** Headless Chrome renders in software, so its timings mean nothing | A performance check that gives a false sense of safety | CI fails on draw calls, triangles and memory, which are exact. Frame time is measured on real devices at each milestone |
| R7 | **Licences:** characters, animations, music, elevation data attribution | Takedowns, or rework late in the project | `ASSET_LICENSES.md` checked in CI. Decide D2 now. Radio uses only tracks with written licences |
| R8 | **Places of worship** shown wrongly | Offends the community | Reference photos, a review by local community members before launch, and areas tagged so vehicles and emotes are blocked |
| R9 | **Overpass availability** (it was at capacity during this audit) | Builds that can't be repeated | Builds read only the cached dated extract |
| R10 | **Scope.** Everything in the brief at once | Nothing reaches the quality bar | Milestones are gates: if one misses its "done when", extend it rather than start the next |

## TODO-VERIFY (needs checking on openstreetmap.org or on site)

These are the things I'm not sure about. I won't guess.

1. **The Phase 1 box needs adjusting (decision D9).** Checked against OSM on 11 Dec 2026:
   - Inside: Zero Mile (21.1498, 79.0807), Variety Square (21.1435, 79.0810), Sitabuldi Fort (21.1484, 79.0841), Tekdi Ganesh Mandir (21.1482, 79.0870), Nagpur Junction station (21.1523, 79.0885), Vidhan Bhavan (21.1516, 79.0796), Japanese Garden Square (21.1613, 79.0665), Seminary Hills (21.1685, 79.0625), Law College Square (21.1468, 79.0619), Shankar Nagar Square (21.1362, 79.0616), Maharajbagh Road (around 21.14, 79.073).
   - **Deekshabhoomi is outside** (21.1282, 79.0669), about 750 m south of the box's southern edge, but M6 needs it.
   - **Futala Lake sits on the western edge**: the lake's centre is at 79.0408 and Futala Square at 79.0408, against an edge at 79.040, so the box cuts through the lake.
   - Ambazari Lake (21.1287, 79.0457) is outside, which is expected for Phase 2.
   - **Poddareshwar Ram Mandir** (Shri Poddareshwar Ram Temple): **21.1531553 N, 79.0918591 E**, from the place pin of a Google Maps link the owner supplied on 11 Dec 2026 (coordinates only; nothing else taken from Google). That is about 1.16 km east and 370 m north of Zero Mile: outside the M1 square, inside the Phase 1 box, so it's built with Phase 1. It isn't in OSM under that name; worth adding.
2. Where the Wardha Road double-decker (road plus Metro) runs, relative to the Phase 1 box. It may only arrive with Phase 2.
3. Which Metro line sections and stations fall inside Phase 1. The Sitabuldi interchange is close to Zero Mile, so the viaduct may be visible in M1's area.
4. Which Squares in Phase 1 have working signals, traffic islands or roundabouts, and the rough signal timings.
5. The Zero Mile Stone's real layout: the number and placement of the horse statues, its colours and the railing. v1's blockout guessed four horses at the corners.
6. Variety Square's layout and the hoardings around it.
7. Whether the Ramjhula railway over-bridge falls inside M1's 1 km area.
8. The exact attribution wording for the Copernicus DEM, for whichever building dataset D1 picks, and for Overture Maps Places (our line names Overture with its source licences; check Overture's attribution page).
9. **Shop data quality.** Shop positions and trades come from Overture Maps Places (approved by the owner on 11 Dec 2026). Its listings come from Meta, Microsoft and Foursquare and are sometimes stale or misplaced, and a few are clearly wrong (a Bangladeshi restaurant geocoded into Sitabuldi). We drop places under 0.5 confidence and anything marked closed. Spot-check a few streets on the ground.
