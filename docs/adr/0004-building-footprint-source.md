# ADR 0004: Extra building footprints and heights (plan D1)

11 Dec 2026 · **Proposed: waiting for your approval.** Nothing below is downloaded or used yet. It's needed in M2 (buildings), not in M1 (roads).

## Problem

OSM has 3,151 buildings across the whole 22 km² Phase 1 box (about 140 per km², when dense central Nagpur has thousands per km²), and only 16 of them have a height. Without another source, real streets look empty and every building height is a guess.

## Options

| Dataset | What it gives us for Nagpur | Licence | Notes |
|---|---|---|---|
| **Overture Maps buildings** | One merged, de-duplicated layer built from OSM, Esri Community Maps, Microsoft ML footprints and Google Open Buildings. Downloadable by bounding box as GeoParquet | **ODbL** (the same licence as OSM). Overture only accepts sources that are ODbL or compatible, such as CC BY 4.0. Each feature records its source, and since Sept 2025 its licence too | The building attribution line lists every source: "© OpenStreetMap contributors, Microsoft, Esri Community Maps contributors, Google Open Buildings" |
| Google Open Buildings (polygons) | Machine-detected footprints across South Asia, India included | Your choice of **CC BY 4.0 or ODbL** | Also feeds into Overture, so using Overture covers it |
| **Google Open Buildings 2.5D Temporal** | A yearly raster (2016–2023) of building presence, count and **height**, with a reported mean height error of 1.5 m (less than one storey). Covers India | Your choice of **CC BY 4.0 or ODbL** | Gives estimated heights for the buildings OSM leaves untagged. It's distributed through Google Earth Engine, so the export method is still to be checked (TODO-VERIFY) |
| Microsoft Global ML Building Footprints | Footprints, including about 110 M for India in its 2024 update. No confirmed height data for India | The repo now says **CDLA Permissive 2.0**. Older copies say ODbL | Also inside Overture. The licence change needs reading from the repo's LICENSE file before any direct use |

## Proposed decision

1. **Footprints: Overture Maps buildings**, filtered to our bounding box and pinned to a dated release in `data/raw/`. It already merges OSM, Google and Microsoft and removes duplicates, and it's under the same ODbL licence we already follow for OSM, so there's no new licence family.
2. **Heights: Google Open Buildings 2.5D Temporal, used under CC BY 4.0**, sampled at each footprint for any building with no height tag. Our area rules (old city 2–3 floors and so on) remain the fallback.
3. **Credits:** add the Overture building attribution line and "Google Open Buildings (CC BY 4.0)" to Credits and to `ASSET_LICENSES.md`.
4. **ODbL share-alike:** our rendered city is a "produced work", which only needs the attribution. If we ever publish the cleaned footprint or road data as a database in its own right, that database has to be under ODbL too. We have no plans to keep it secret, so this costs nothing.

## Still to check before use

- How to export the 2.5D Temporal heights for one bounding box without an ongoing paid service. Earth Engine is free for non-commercial and research use, and a one-off export may be enough. If not, footprint-only plus our rules is the fallback.
- Read the current text on Overture's attribution page and the Microsoft repo's LICENSE file when downloading, and record the exact versions.

## Sources

- [Google Open Buildings 2.5D Temporal](https://sites.research.google/gr/open-buildings/temporal), [Earth Engine catalog entry](https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_Research_open-buildings-temporal_v1)
- [Microsoft GlobalMLBuildingFootprints](https://github.com/microsoft/globalmlbuildingfootprints)
- [Overture buildings guide](https://docs.overturemaps.org/guides/buildings), [Overture attribution](https://docs.overturemaps.org/attribution)
