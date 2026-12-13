// Game-wide constants. Working title until the public name is picked (v2-plan D6).

export const GAME_TITLE = { first: "Nagpur", second: "Nagari" } as const;
export const GAME_NAME = `${GAME_TITLE.first} ${GAME_TITLE.second}`;

/**
 * citygen areas (apps/game/public/city/<area>), in order of preference: the first one that's
 * been built is loaded. Phase 1 (M6) is generated locally (`pnpm citygen --area phase1`), not
 * kept in git; M1 is. `?area=m1` picks one.
 */
export const CITY_AREAS = ["phase1", "m1"] as const;

/**
 * Spawn on the footpath beside the Zero Mile Stone (metres from it; +x east, -z north), with the
 * scooter parked at the kerb of the northbound carriageway, facing along it (bearing 9°, read
 * from roadgraph.json). heading: 0 = +z (south), PI = -z (north).
 */
export const SPAWN = { x: 5.4, y: 3, z: 14 } as const;
export const SCOOTER_PARK = { x: 7.0, z: 14, heading: Math.PI - (9 * Math.PI) / 180 } as const;

/** Top speeds in metres per second. */
export const SPEED = {
  walk: 3.2,
  /** Sprint (Shift or Run button): noticeably faster than a jog. */
  run: 9.0,
} as const;

export type MoveMode = "walk" | "drive";

/** A vehicle named in prompts: "ride the scooter", "drive the car". */
export interface VehicleLabel {
  verb: "ride" | "drive";
  noun: string;
  own?: boolean;
}

export const OSM_CREDIT = "Map data © OpenStreetMap contributors";

/** Building footprints and heights (plan D1, ADR 0004). */
export const BUILDINGS_CREDIT =
  "Buildings: Overture Maps Foundation (ODbL), from © OpenStreetMap contributors, Esri Community Maps contributors, Microsoft Global ML Building Footprints and Google Open Buildings. Heights: Google Open Buildings 2.5D Temporal (CC BY 4.0)";

/** Tree cover and built-up land (ESA's requested wording, esa-worldcover.org). */
export const LANDCOVER_CREDIT =
  "Land cover: © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium (CC BY 4.0)";

// TODO-VERIFY (plan open item 8): Overture's preferred wording for Places.
export const PLACES_CREDIT =
  "Shop locations and trades: Overture Maps Foundation Places (CDLA-Permissive-2.0; includes Foursquare OS Places, Apache-2.0, and AllThePlaces, CC0). Shop names on signs are invented";

// TODO-VERIFY (plan open item 8): exact attribution wording required by the Copernicus DEM licence.
export const ELEVATION_CREDIT =
  "Terrain produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved";
