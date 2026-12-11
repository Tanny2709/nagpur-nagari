// Building facades drawn in the shader from the _FACADE attribute citygen writes on walls
// (tools/citygen/src/buildings.ts): x = bays along the wall / 256, y = storeys above ground / 64,
// z = per-building seed, w = (kind * 128 + sign + 0.05 + 0.9 * s) / 512: kind 0 plain, 1 shopfront
// wall, 2 place of worship; sign 0 for any board, else 1 + the atlas cell of a real shop's trade
// (signs.ts); s runs 0-1 across that shop's stretch of wall, for one board over its whole width.
//
// Floor bands, windows with sunshades (chajjas) and grilles, shop openings with rolling shutters
// and sign boards with invented shop names from a canvas atlas (signs.ts). At night (cityNight)
// about 45 % of windows light up, open shops glow and sign boards are lit. Nothing to download
// or license.

export const FACADE_VERTEX_DECL = /* glsl */ `
attribute vec4 _facade;
varying vec4 vFacade;
varying vec3 vCityNormal;`;

export const FACADE_VERTEX = /* glsl */ `
vFacade = _facade;
vCityNormal = mat3(modelMatrix) * objectNormal;`;

export const FACADE_FRAGMENT_DECL = /* glsl */ `
varying vec4 vFacade;
varying vec3 vCityNormal;
uniform sampler2D citySigns;
/** 0 by day, 1 at night (sky.ts): lit windows, shops and signs. */
uniform float cityNight;
`;

/** Runs after <color_fragment>: rewrites diffuseColor.rgb and sets float cityRough. */
export const FACADE_FRAGMENT = /* glsl */ `
float cityRough = 1.0;
vec3 cityGlow = vec3(0.0);
{
  float u = vFacade.x * 256.0;
  float v = vFacade.y * 64.0;
  float seed = vFacade.z;
  float code = floor(vFacade.w * 512.0);
  float kind = floor(code / 128.0);
  float signCode = code - kind * 128.0;
  // A real shop's width in bays, from how fast u and s change on screen (they change together
  // along a wall). Taken here, outside any branch, where derivatives are well defined.
  float runS = clamp((fract(vFacade.w * 512.0) - 0.05) / 0.9, 0.0, 1.0);
  float gradS = length(vec2(dFdx(runS), dFdy(runS)));
  float runLen = gradS > 1e-6 ? length(vec2(dFdx(u), dFdy(u))) / gradS : 1.0;
  runLen = max(1.0, floor(runLen + 0.5));
  vec3 wall = diffuseColor.rgb;
  vec3 col = wall;
  bool isWall = abs(normalize(vCityNormal).y) < 0.5;
  if (isWall) {
    float storey = floor(v), fv = fract(v), bay = floor(u), fu = fract(u);
    float r = cityHash(vec2(bay, storey) + seed * 131.0);
    float r2 = cityHash(vec2(storey + 7.0, seed * 71.0));
    // What a bay averages to from far away, where the detail would shimmer.
    vec3 avg = wall;
    vec3 avgGlow = vec3(0.0);
    // Lit rooms at night: warm bulbs, and the cool white tube lights common in Indian homes.
    vec3 lamp = cityHash(vec2(bay * 3.1 + storey, seed * 17.0)) < 0.4 ? vec3(0.85, 0.95, 1.0) : vec3(1.0, 0.72, 0.4);
    bool lit = cityHash(vec2(bay + storey * 13.0, seed * 29.0)) < 0.45;
    // A slab line at each floor.
    col *= 1.0 - 0.2 * (1.0 - smoothstep(0.0, 0.06, fv)) * step(0.5, v);
    if (kind > 1.5) {
      // Places of worship: plain walls with a darker plinth, nothing else.
      col *= 1.0 - 0.15 * step(v, 0.1);
      avg = col;
    } else if (kind > 0.5 && v > 0.0 && storey < 0.5) {
      // Ground-floor shop: an opening per bay, open or shuttered, and a sign board above.
      float inBay = step(0.05, fu) * step(fu, 0.95);
      bool isReal = signCode > 0.5;
      if (isReal) {
        // A real shop opens or shutters as one.
        r = cityHash(vec2(floor(u - runS * runLen + 0.5), seed * 7.0)) * 0.8;
      }
      if (fv > 0.75 && fv < 0.95) {
        // A real shop: one board across its frontage, its name once in the middle. Other
        // shopfronts: a board per bay from any of the atlas's 4 x 16 cells.
        float idx = isReal ? signCode - 1.0 : floor(cityHash(vec2(bay, seed * 53.0)) * 64.0);
        vec2 cell = vec2(mod(idx, 4.0), floor(idx / 4.0));
        vec2 suv = vec2(clamp((fu - 0.03) / 0.94, 0.0, 1.0), (fv - 0.75) / 0.2);
        if (isReal) {
          float x = runS * runLen;
          float tw = min(runLen, 1.3) * 0.94;
          float tx = (x - (runLen - tw) * 0.5) / tw;
          // Beyond the lettering: the board's own colour, from its left margin.
          suv.x = tx < 0.0 || tx > 1.0 ? 0.012 : tx;
        }
        col = texture2D(citySigns, vec2((cell.x + suv.x) / 4.0, 1.0 - (cell.y + 1.0 - suv.y) / 16.0)).rgb;
        cityGlow = col * 0.55 * cityNight; // boards lit from above
        cityRough = 0.6;
      } else if (fv < 0.72 && inBay > 0.5) {
        if (r < 0.65) {
          // Open shop: a dark interior lit from the back.
          col = vec3(0.14, 0.12, 0.1) + vec3(0.3, 0.24, 0.15) * smoothstep(0.0, 0.7, fv) * (0.4 + 0.6 * r2);
          cityGlow = vec3(1.0, 0.85, 0.6) * (0.5 + 0.5 * smoothstep(0.0, 0.7, fv)) * cityNight;
        } else {
          float rib = step(0.5, fract(v * 28.0));
          col = vec3(0.5, 0.51, 0.5) * (0.86 + 0.1 * rib);
          cityRough = 0.55;
        }
      }
      avg = mix(wall, vec3(0.35, 0.3, 0.25), 0.55);
      avgGlow = vec3(0.45, 0.36, 0.25) * cityNight;
    } else if (v > 0.0) {
      // A window in the middle of each bay; about one bay in nine is blank wall.
      bool window = r > 0.11 && fu > 0.26 && fu < 0.74 && fv > 0.3 && fv < 0.78;
      bool glass = fu > 0.29 && fu < 0.71 && fv > 0.33 && fv < 0.75;
      if (window && glass) {
        col = mix(vec3(0.1, 0.12, 0.14), vec3(0.3, 0.34, 0.38), r2 * 0.6 + 0.2 * smoothstep(0.33, 0.75, fv));
        cityRough = 0.25;
        // Steel grilles on about four windows in ten.
        if (lit) cityGlow = lamp * (0.75 + 0.25 * r2) * cityNight;
        if (r < 0.5 && fract((fu - 0.29) / 0.42 * 6.0) > 0.82) { col = vec3(0.22, 0.22, 0.21); cityRough = 0.6; cityGlow *= 0.15; }
      } else if (window) {
        col = wall * 1.12; // frame
      }
      // Sunshade (chajja) above the window, with its shadow beneath.
      if (r > 0.11 && fu > 0.2 && fu < 0.8) {
        if (fv > 0.8 && fv < 0.86) col = wall * 1.08;
        else if (fv > 0.78 && fv <= 0.8) col *= 0.6;
      }
      avg = mix(wall, vec3(0.16, 0.18, 0.2), 0.2);
      // About 45 % of windows lit, each a fifth of the bay's area.
      avgGlow = vec3(0.9, 0.75, 0.55) * 0.08 * cityNight;
    }
    #ifdef CITY_DETAIL
    {
      // Monsoon streaks running down from the parapet, dust near the ground.
      float streak = cityFbm(vec2(u * 2.2, v * 0.6 + seed * 40.0));
      col *= 1.0 - 0.16 * smoothstep(0.45, 0.8, streak) - 0.12 * (1.0 - smoothstep(0.0, 0.5, v));
      avg *= 1.0 - 0.08;
    }
    #endif
    float far = clamp((max(fwidth(u) * 2.0, fwidth(v)) - 0.1) * 6.0, 0.0, 1.0);
    col = mix(col, avg, far);
    cityGlow = mix(cityGlow, avgGlow, far);
  } else {
    #ifdef CITY_DETAIL
    col *= 0.85 + 0.22 * cityFbm(vCityPos.xz / 4.0);
    #endif
  }
  diffuseColor.rgb = col;
  totalEmissiveRadiance += cityGlow;
}`;
