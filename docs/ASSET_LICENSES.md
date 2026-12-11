# Asset licences

Every third-party asset in the game gets a row here **before** it's merged. We only use CC0, CC-BY (with the credit below and in the in-game Credits), and assets we made or paid for. Mixamo and other "royalty-free" licences that aren't CC0 or CC-BY need explicit approval first (v2-plan D2).

## Data

| Data | Source | Licence | Attribution | Used in |
|---|---|---|---|---|
| Roads, buildings, water, parks, POIs | [OpenStreetMap](https://www.openstreetmap.org) | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/) | "Map data © OpenStreetMap contributors", shown on the title screen, loading screen, HUD and Credits | Map tiles |
| Building footprints | [Overture Maps](https://docs.overturemaps.org/guides/buildings) buildings theme, release 2026-11-18.0 (merges OSM, Esri Community Maps, Microsoft Global ML Building Footprints and Google Open Buildings) | ODbL 1.0 for the theme; Esri and Google sources CC BY 4.0, Microsoft footprints ODbL ([attribution page](https://docs.overturemaps.org/attribution)) | "Buildings: Overture Maps Foundation (ODbL), from © OpenStreetMap contributors, Esri Community Maps contributors, Microsoft Global ML Building Footprints and Google Open Buildings", in Credits and each tile manifest | Building shapes in map tiles |
| Building heights | [Google Open Buildings 2.5D Temporal](https://sites.research.google/gr/open-buildings/temporal) v1, 2023 layer, read from the public bucket `open-buildings-temporal-data` | CC BY 4.0 (chosen; ODbL also offered) | "Google Open Buildings 2.5D Temporal (CC BY 4.0)", in Credits and each tile manifest | Building heights in map tiles |
| Land cover (tree placement, bazaar streets) | [ESA WorldCover 10 m 2021 v200](https://esa-worldcover.org/en/data-access), read from the [AWS open-data copy](https://registry.opendata.aws/esa-worldcover-vito/) | CC BY 4.0 | "© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium", in Credits and each tile manifest (wording from esa-worldcover.org, read 11 Dec 2026) | Where trees and ground-floor shops go |
| Shop locations and trades | [Overture Maps Places](https://docs.overturemaps.org/guides/places/), release 2026-11-18.0, read with DuckDB from Overture's public S3 copy | CDLA-Permissive-2.0 (Meta, Microsoft and Overture records), Apache-2.0 (Foursquare OS Places), CC0 (AllThePlaces), per record | Line in Credits and each tile manifest (TODO-VERIFY 8 in the plan for exact wording) | Only each place's position, category and confidence are used, to choose which wall gets a shop and which trade its sign shows. **Names are never used**: every sign name is invented (apps/game/src/world/signs.ts) and checked against the real names in the data so none copies a real shop |
| Terrain elevation | [Copernicus DEM GLO-30](https://spacedata.copernicus.eu/collections/copernicus-digital-elevation-model), read from the [AWS open-data copy](https://registry.opendata.aws/copernicus-dem/) | Copernicus DEM licence (free use with attribution) | "Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved", in Credits and each tile manifest. **TODO-VERIFY** exact wording (plan open item 8) | Terrain and road heights in map tiles |

## Models, textures, audio, fonts

| Asset | Source URL | Author | Licence | Used in |
|---|---|---|---|---|
| _no third-party assets yet_ | | | | |

Made by us in code, so nothing to license: the player's body and its animations (primitives and procedural poses, `apps/game/src/player/rig.ts` and `pose.ts`), the scooter, Zero Mile and chai tapri models (primitives), road and ground surface detail and building facades (shaders, `apps/game/src/world/materials.ts` and `facade.ts`), trees and street lights (primitives, `apps/game/src/world/Props.tsx`), and shop sign boards (drawn at load time with the device's own fonts, `apps/game/src/world/signs.ts`; the shop names are invented), placeholder vehicles, people and vendor stalls (primitives, `apps/game/src/world/vehicleModels.ts`, `peopleModels.ts` and `vendorModels.ts`), and vehicle horns (synthesised with WebAudio, `apps/game/src/world/horns.ts`; no recordings).
