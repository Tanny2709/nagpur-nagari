# ADR 0005: citygen's projection and polygon library

11 Dec 2026 · Accepted

## Context

citygen turns OSM latitude and longitude into flat metres, then merges, cuts and triangulates road and footpath shapes. Both steps decide whether roads land within the 2 m the plan requires, and whether the build is reliable.

## Decision 1: a local transverse Mercator centred on the Zero Mile Stone

Projection: `+proj=tmerc` with its origin at the Zero Mile Stone (21.1497877 N, 79.0806859 E) and scale factor 1, instead of UTM zone 44N.

- Game coordinates are metres from the Zero Mile Stone with no offset to subtract, so numbers stay small (float precision in the GPU and physics).
- Scale error is under 1 part in a million across the Phase 1 area, against about 1 in 11,000 for UTM 44N (its central meridian, 81° E, is about 199 km east of Nagpur). A test checks distances against an ellipsoidal (Vincenty) distance: within 5 cm across the Phase 1 box.
- Cost: the projection string is ours, not a standard EPSG code. It is written into every tile manifest, so the data can always be converted back.

## Decision 2: js-angusj-clipper for polygon operations

Polygon union, difference, intersection and offset use **js-angusj-clipper** 1.3.1 (MIT): Angus Johnson's C++ Clipper 1 compiled to WebAssembly. ADR 0003 named Clipper2; the JavaScript port of it that we tried, clipper2-js 1.2.4, failed on real Nagpur data in six ways:

1. it moved its input points in place, so one union grew the carriageway from 247,000 to 634,000 m²;
2. it offset closed polygons by the wrong amount (a 10 m square grown by 1 m: 122 m², not 143 m²);
3. it offset open lines by half the distance asked;
4. `RectClipPaths` crashed;
5. `PolyTree` results came back empty;
6. its scanline set re-sorted on every insert (builds went from 6 s to 45 s), and it looped forever on some junctions.

Clipper 1 is a decade older and widely used; its C++ code is the same that most GIS tools depend on. Polygons are integer centimetres. All Clipper calls go through `tools/citygen/src/geom/poly.ts`, so the library can be swapped again (for example for an official Clipper2 WebAssembly build) without touching the rest of citygen.

## Consequences

- citygen loads a WebAssembly module at start-up (top-level await in `poly.ts`). It is a build-time tool, so nothing reaches players.
- Unit tests pin the behaviour we rely on: exact buffer widths, exact offsets, holes kept, inputs never changed, no road/footpath overlap and a triangulation that covers each tile's surface exactly once on the real M1 data.
