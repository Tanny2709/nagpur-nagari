// Building facades drawn in the shader from the _FACADE attribute citygen writes on walls
// (tools/citygen/src/buildings.ts): x = bays along the wall / 256, y = storeys above ground / 64,
// z = per-building seed, w = kind / 4 (0 plain, 1 shopfront wall, 2 place of worship).
//
// Floor bands, windows with sunshades (chajjas) and grilles, shop openings with rolling shutters
// and blank sign boards. No textures: nothing to download or license. Sign boards carry no text
// yet; invented shop names come with the shopfront pass.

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
vec3 citySign(float r) {
  // Board colours common on Nagpur shop streets: red, yellow, blue, green, white, saffron.
  if (r < 0.2) return vec3(0.72, 0.12, 0.1);
  if (r < 0.38) return vec3(0.93, 0.76, 0.12);
  if (r < 0.54) return vec3(0.12, 0.3, 0.62);
  if (r < 0.68) return vec3(0.15, 0.5, 0.25);
  if (r < 0.84) return vec3(0.92, 0.91, 0.86);
  return vec3(0.93, 0.5, 0.12);
}`;

/** Runs after <color_fragment>: rewrites diffuseColor.rgb and sets float cityRough. */
export const FACADE_FRAGMENT = /* glsl */ `
float cityRough = 1.0;
{
  float u = vFacade.x * 256.0;
  float v = vFacade.y * 64.0;
  float seed = vFacade.z;
  float kind = floor(vFacade.w * 4.0 + 0.5);
  vec3 wall = diffuseColor.rgb;
  vec3 col = wall;
  bool isWall = abs(normalize(vCityNormal).y) < 0.5;
  if (isWall) {
    float storey = floor(v), fv = fract(v), bay = floor(u), fu = fract(u);
    float r = cityHash(vec2(bay, storey) + seed * 131.0);
    float r2 = cityHash(vec2(storey + 7.0, seed * 71.0));
    // What a bay averages to from far away, where the detail would shimmer.
    vec3 avg = wall;
    // A slab line at each floor.
    col *= 1.0 - 0.2 * (1.0 - smoothstep(0.0, 0.06, fv)) * step(0.5, v);
    if (kind > 1.5) {
      // Places of worship: plain walls with a darker plinth, nothing else.
      col *= 1.0 - 0.15 * step(v, 0.1);
      avg = col;
    } else if (kind > 0.5 && v > 0.0 && storey < 0.5) {
      // Ground-floor shop: an opening per bay, open or shuttered, and a sign board above.
      float inBay = step(0.05, fu) * step(fu, 0.95);
      if (fv > 0.75 && fv < 0.95) {
        col = citySign(cityHash(vec2(bay, seed * 53.0)));
        cityRough = 0.6;
      } else if (fv < 0.72 && inBay > 0.5) {
        if (r < 0.65) {
          // Open shop: a dark interior lit from the back.
          col = vec3(0.14, 0.12, 0.1) + vec3(0.3, 0.24, 0.15) * smoothstep(0.0, 0.7, fv) * (0.4 + 0.6 * r2);
        } else {
          float rib = step(0.5, fract(v * 28.0));
          col = vec3(0.5, 0.51, 0.5) * (0.86 + 0.1 * rib);
          cityRough = 0.55;
        }
      }
      avg = mix(wall, vec3(0.35, 0.3, 0.25), 0.55);
    } else if (v > 0.0) {
      // A window in the middle of each bay; about one bay in nine is blank wall.
      bool window = r > 0.11 && fu > 0.26 && fu < 0.74 && fv > 0.3 && fv < 0.78;
      bool glass = fu > 0.29 && fu < 0.71 && fv > 0.33 && fv < 0.75;
      if (window && glass) {
        col = mix(vec3(0.1, 0.12, 0.14), vec3(0.3, 0.34, 0.38), r2 * 0.6 + 0.2 * smoothstep(0.33, 0.75, fv));
        cityRough = 0.25;
        // Steel grilles on about four windows in ten.
        if (r < 0.5 && fract((fu - 0.29) / 0.42 * 6.0) > 0.82) { col = vec3(0.22, 0.22, 0.21); cityRough = 0.6; }
      } else if (window) {
        col = wall * 1.12; // frame
      }
      // Sunshade (chajja) above the window, with its shadow beneath.
      if (r > 0.11 && fu > 0.2 && fu < 0.8) {
        if (fv > 0.8 && fv < 0.86) col = wall * 1.08;
        else if (fv > 0.78 && fv <= 0.8) col *= 0.6;
      }
      avg = mix(wall, vec3(0.16, 0.18, 0.2), 0.2);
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
  } else {
    #ifdef CITY_DETAIL
    col *= 0.85 + 0.22 * cityFbm(vCityPos.xz / 4.0);
    #endif
  }
  diffuseColor.rgb = col;
}`;
