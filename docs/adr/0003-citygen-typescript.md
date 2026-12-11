# ADR 0003: Write citygen in TypeScript

11 Dec 2026 · Accepted

## Context

The city pipeline (OSM and elevation data in, lane graph, navmesh and glTF tiles out) could be written in Python, which has better GIS libraries (shapely, rasterio, osmnx), or in TypeScript.

## Decision

TypeScript on Node 22.

- The game and the pipeline share types for the lane graph, tile manifest and tile format, so the two can't drift apart.
- glTF Transform, the best tool for meshopt and KTX2 compression, is a JavaScript library.
- The GIS gaps are covered by proj4 (projection), Clipper (polygon operations; see ADR 0005), earcut (triangulation), geotiff.js (elevation data) and osmium-tool (clipping the OSM extract, run as a command).

## Consequences

Some geometry routines that Python gets from shapely will have to be written and unit-tested by us. If one becomes a real bottleneck, a single Python step can be called from the pipeline without changing this decision.
