# GTA-Nagpur build plan

> **Superseded on 11 Dec 2026** by [v2-plan.md](v2-plan.md). v2 is single-player, with no accounts and no servers, so the multiplayer, voice, accounts and backend sections below no longer apply. This file is kept for history.

11 Dec 2026

## Vision and scope

GTA-Nagpur is a free, browser-based 3D open world of Nagpur where friends roam the city on foot or by scooter, meet at real landmarks, eat local food, play mini-games and talk by text or voice. It is a social hangout first and a game second: no gun violence, no crime missions.

**Who it is for:** Nagpur residents and Nagpurians living elsewhere, aged 16+, mostly on mid-range Android phones and laptops. No install, just a link.

**In scope for v1:** one connected map of central Nagpur, walking and two-wheelers, shared multiplayer rooms, proximity chat and voice, food and hangout spots, 3 to 4 mini-games, festival events.

**Out of scope for v1:** the whole metro region, cars with full traffic AI, combat, real-money trading, a native app.

**Name and IP guardrail:** "GTA" is Rockstar Games' trademark, so use GTA-Nagpur only as an internal codename. Pick a public name before launch, for example Orange City Online or Nagpur Nagari. Use no Rockstar logos, fonts, art style copies or music. Real shops and restaurants appear as generic stalls unless the business agrees to be featured.

## Core gameplay

The loop is: spawn at Zero Mile, find friends on the map, ride somewhere together, do something there, earn coins and badges, repeat.

| Feature | What the player does | v1? |
|---|---|---|
| Roaming | Third-person walk, run, jump; minimap with landmarks; fast-travel by Metro stations | Yes |
| Vehicles | Scooter, bike, auto-rickshaw (2 to 3 seats, friends ride along) | Yes |
| Food spots | Sit at a tapri or stall, order tarri poha, Saoji, samosa, santra barfi; eating plays an animation and gives a short buff | Yes |
| Hangouts | Futala Lake promenade, chai tapris, mall food courts: sit-together spots that group nearby players into one chat | Yes |
| Mini-games | Gully cricket, carrom, kite flying, scooter time trials on Ring Road | 3 to 4 in v1 |
| Quests | Light city tours ("visit 5 Sitabuldi spots"), food trails, photo hunts | Yes |
| Avatar | Customise clothes, helmet, scooter colour with earned coins | Yes |
| Events | Ganeshotsav, Marbat procession, Diwali lights, Makar Sankranti kite day, IPL watch party at VCA | After launch |
| Homes | A small flat players decorate and invite friends to | Later |

## Nagpur map and landmarks

v1 covers about 6 x 6 km of central Nagpur, from Ambazari Lake in the west to Itwari in the east, centred on Sitabuldi and Zero Mile. Outer spots (Dragon Palace, Gorewada, VCA Jamtha, airport) join later as separate zones reached by fast-travel.

| Zone | Landmarks to model | What players do there | Phase |
|---|---|---|---|
| Sitabuldi and Zero Mile | Zero Mile Stone, Sitabuldi Fort, Sitabuldi main road market, Variety Square | Spawn point, shopping, street food | 1 |
| Civil Lines | Vidhan Bhavan, Raj Bhavan road, Japanese Garden, Seminary Hills, Telangkhedi garden | Morning rides, parks, photo quests | 1 |
| Dharampeth and Ramdaspeth | Gokulpeth market, Law College Square, Ramdaspeth cafes | Cafes, hangouts, nightlife feel | 1 |
| Lakes | Futala Lake promenade, Ambazari Lake and garden | Sit-together hangout, evening events | 1 |
| Heritage and faith | Deekshabhoomi, Tekdi Ganesh Mandir, Poddareshwar Ram Mandir | Respectful walk-through only, no mini-games | 1 to 2 |
| Old city | Mahal, Itwari, Gandhibagh, Badkas Chowk | Saoji food trail, festival processions | 2 |
| Transport | Nagpur Railway Station, Metro stations and the Wardha Road double-decker viaduct | Fast-travel, scenic rides | 2 |
| Culture and leisure | Maharajbagh, Raman Science Centre, Empress Mall, Eternity Mall | Food courts, quests | 2 |
| Outer zones | Dragon Palace Temple (Kamptee), Gorewada, VCA Stadium Jamtha, airport | Day trips, match watch parties | 3 |

Places of worship get extra care: accurate, respectful models, no combat or silly emotes inside, and a review by local community members before launch.

## Social and multiplayer

Each zone runs as several parallel instances of about 60 players. Friends always land in the same instance, and a "join friend" button teleports you to them.

- **Accounts:** phone OTP login (MSG91 or similar) or Google sign-in; guest mode with a nickname for first play.
- **Friends and crews:** friend requests, online status, crews of up to 20 with a crew chat and a crew hangout spot.
- **Text chat:** proximity chat (players within 30 m), crew chat, and direct messages. Hindi, Marathi and English, with emoji and quick phrases ("chal chai pite").
- **Voice chat:** proximity voice that fades with distance, plus a private voice party for friends. Push-to-talk by default.
- **Emotes:** wave, namaste, dance, sit, selfie mode with a shareable screenshot.
- **Private rooms:** a crew can lock an instance for a birthday or a match night.
- **Safety:** profanity filter for Hindi, Marathi and English; block, mute and report on every player; voice off by default for new accounts; rate limits on chat; a moderation dashboard; 16+ age gate.

## Tech stack

Use a web-native 3D engine on the client, a Node realtime server for game state, and Spring Boot for everything that is not the 60-player tick. That keeps the backend in the stack the team already knows.

| Layer | Choice | Why |
|---|---|---|
| 3D client | Three.js with React Three Fiber (or Babylon.js) | Runs in any browser with WebGL2; huge ecosystem; WebGPU later |
| Physics | Rapier (WASM) | Fast vehicle and character physics in the browser |
| UI | React + TypeScript, Zustand for state | Menus, chat, inventory, minimap |
| Assets | glTF 2.0 with Draco or meshopt compression, KTX2 textures | Small downloads; streamed per map tile |
| Realtime server | Colyseus (Node.js, TypeScript) | Rooms, state sync and matchmaking built in |
| Voice | LiveKit (open-source WebRTC SFU) | Spatial voice, scales per room |
| Platform services | Java 17 + Spring Boot | Auth, profiles, friends, crews, inventory, shop, moderation |
| Data | MySQL (players, social, economy), Redis (presence, sessions, leaderboards, pub/sub) | Team already runs both |
| Events | Kafka | Chat logs for moderation, analytics, quest progress |
| Hosting | AWS: S3 + CloudFront for assets, EKS for services and Colyseus pods, Mumbai region | Low latency for Nagpur players |
| Map source | OpenStreetMap (ODbL licence, attribution required) | Free, accurate Nagpur roads and building footprints |
| Tooling | Blender with the Blosm OSM add-on, Vite, GitHub Actions | Map building and CI |

## Architecture

Only movement, chat and voice need live servers; the city itself is static files served from a CDN. Player data lives in MySQL, and Redis tracks who is online in which room so "join friend" can route across server pods.

- **Authoritative server:** Colyseus runs each zone instance as a room at 20 ticks a second and owns positions, so clients cannot teleport or speed-hack.
- **Smooth movement:** your own player moves instantly (client prediction); other players are drawn about 100 ms behind and interpolated.
- **Interest management:** each client gets updates only for players and vehicles within about 150 m, which keeps bandwidth low on mobile data.
- **Vehicles:** the driver's browser simulates the scooter; the server checks speed and position and corrects cheats.
- **Scaling:** add Colyseus pods on EKS as players grow; new instances of a busy zone open automatically past 60 players.

## Map pipeline: OpenStreetMap to a 3D city

Generate the city procedurally from map data, then hand-build only the 30 to 40 landmarks people will recognise. Modelling every building by hand would take years.

1. **Extract:** download the Nagpur area from OpenStreetMap (Geofabrik India extract or an Overpass query on a bounding box): roads, building footprints, heights where tagged, lakes, parks, rail and Metro lines.
2. **Clean:** fix missing building heights with rules by area (old-city houses 2 to 3 floors, Civil Lines bungalows 1 to 2, commercial blocks 4 to 8). Simplify roads into drivable lanes.
3. **Generate:** build roads, footpaths, dividers and generic buildings in Blender (Blosm add-on) or a custom script, using a small kit of Nagpur-style facades: shop shutters, balconies, signboards, water tanks on roofs.
4. **Hero landmarks:** model Zero Mile, Deekshabhoomi, Futala, Sitabuldi Fort and the others by hand from photos you take on site. Budget 2 to 5 days each.
5. **Dress:** add props that make it feel like Nagpur: chai tapris, auto stands, orange carts, neem trees, potholes, cows, hoardings with invented brands.
6. **Tile and export:** cut the city into 250 m tiles with 3 levels of detail each, export to glTF with meshopt and KTX2, and upload to S3.
7. **Stream:** the client loads tiles around the player and drops far ones, so a phone holds only about 1 km around you in memory.
8. **Credit:** show "Map data © OpenStreetMap contributors" on the loading screen and credits page.

## Roadmap

A team of 4 to 5 can reach a public beta in about 26 weeks; these are estimates to revisit after the prototype.

Each gate is a go or no-go check. If one fails, extend that phase instead of adding features. Events, homes and outer zones come after launch.

## Team, cost, money and risks

A lean team of 4 to 5 can reach a public beta in about 6 months. 3D content, not code, is the biggest effort.

**Team:** 1 game/3D web developer (Three.js), 1 backend developer (Spring Boot + Colyseus), 1 or 2 3D artists (Blender), 1 part-time designer for UI and quests, and community moderators from launch.

**Running cost** (rough estimate, beta with up to 500 concurrent players): about ₹40,000 to ₹80,000 a month on AWS for EKS nodes, CloudFront asset traffic and a small LiveKit cluster. Asset traffic is the main cost, so cache aggressively and keep tiles small. These numbers are approximate and need a load test.

**Ways to earn:**

- Cosmetics: outfits, helmets, scooter skins, emotes.
- Local business storefronts: a real Nagpur cafe or sweet shop pays to appear in the city with its own branding and in-game coupons.
- Sponsored festival events and brand quests.
- Season pass with quests and rewards. No loot boxes and no real-money gambling.

| Risk | Impact | Mitigation |
|---|---|---|
| "GTA" trademark | Takedown or legal notice | Codename only; launch under an original name and art style |
| 3D content takes too long | Delayed launch | Procedural city plus a small number of hero landmarks; phase the zones |
| Slow on low-end Android | Players drop off | Target 30 fps on a mid-range phone; LODs, tile streaming, low-quality preset |
| Abuse in chat and voice | Unsafe community, store or legal issues | Filters, reporting, voice off for new users, active moderators |
| Real brands and logos | Trademark complaints | Generic or invented shops unless a business signs up |
| Sensitive places | Community offence | Respectful models, no gameplay inside places of worship, local review |
| OSM licence | Licence breach | Visible attribution; share any OSM fixes back |

## Week 1 next steps

- [ ] Pick the public name and check it on the trademark registry and app stores
- [x] Download the OSM extract for Sitabuldi and Zero Mile (about 1 x 1 km) and generate a rough 3D block (`npm run osm:sitabuldi`; extruded in the browser for now, Blender later)
- [x] Set up the repo: Vite + React Three Fiber + Rapier client, Colyseus server, Spring Boot auth service
- [x] Get one character walking and one scooter driving on the Sitabuldi block in the browser
- [x] Put two browsers in the same Colyseus room and see each other move (scripted in `npm run smoke -w server`; confirm by eye in two windows)
- [ ] Take reference photos of Zero Mile, Sitabuldi Fort and Variety Square
- [ ] Test on a mid-range Android phone and record the frame rate (FPS shows in the HUD; pick "Low (phone)" in the lobby)
