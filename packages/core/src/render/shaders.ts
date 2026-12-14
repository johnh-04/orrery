/**
 * GLSL for the bodies. All lighting is in linear HDR: the Sun is the only light source, its
 * irradiance falls with the inverse square of the distance, and exposure / ACES tone mapping are
 * applied at the end of the post-processing chain. World space is camera-relative ICRF in km.
 */

export const MAX_OCCLUDERS = 6;

export const NOISE = /* glsl */ `
float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash31(i), hash31(i + vec3(1,0,0)), u.x),
                 mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), u.x), u.y),
             mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), u.x),
                 mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), u.x), u.y), u.z);
}
float fbm(vec3 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 6; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return s;
}
// impact craters: cells with a random centre and radius; bowl floor + raised rim
float craters(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  float h = 0.0;
  for (int x = -1; x <= 1; x++)
  for (int y = -1; y <= 1; y++)
  for (int z = -1; z <= 1; z++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 o = vec3(hash31(i + g), hash31(i + g + 17.0), hash31(i + g + 31.0));
    if (hash31(i + g + 3.0) < 0.45) continue;
    float r = 0.18 + 0.25 * hash31(i + g + 5.0);
    float d = length(g + o - f) / r;
    if (d < 1.25) h += d < 0.85 ? -0.5 * (1.0 - d * d / 0.7225) : 0.45 * (1.0 - abs(d - 1.0) / 0.25);
  }
  return h;
}
float ridged(vec3 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * (1.0 - abs(vnoise(p) * 2.0 - 1.0)); p = p * 2.1 + 3.7; a *= 0.5; }
  return s;
}
`;

/** Soft eclipse: fraction of the solar disc hidden by spherical occluders (penumbra + umbra). */
export const SHADOWS = /* glsl */ `
uniform vec4 uOcc[${MAX_OCCLUDERS}];
uniform int uOccCount;
uniform vec3 uSunPos;
uniform float uSunRadius;
uniform vec4 uRing;        // inner, outer, enabled, style
uniform vec3 uRingNormal;
uniform vec3 uRingCenter;
uniform sampler2D uRingTex;
uniform float uHasRingTex;
uniform float uRingScale; // display km per true km (visual scale)

float angBetween(vec3 a, vec3 b) { return atan(length(cross(a, b)), dot(a, b)); }

// anti-aliasing width (km) for ring edges: the ring shader sets it from the pixel footprint
float gRingAA = 150.0;
float band(float R, float a, float b) {
  return smoothstep(a - gRingAA, a + gRingAA, R) * (1.0 - smoothstep(b - gRingAA, b + gRingAA, R));
}
float ringDensity(float r, float style) {
  // radial optical-depth profiles (procedural fallback), r normalised 0..1 across the ring span
  if (style < 0.5) {
    // Saturn: D (faint), C, B (dense), Cassini Division, A with Encke gap, F ring
    float R = mix(66900.0, 140300.0, r);
    float d = 0.0;
    d += 0.05 * band(R, 66900.0, 74500.0);
    d += 0.22 * band(R, 74658.0, 92000.0);
    d += 0.92 * band(R, 92000.0, 117580.0) * (0.85 + 0.15 * sin(R * 0.00045));
    d += 0.12 * band(R, 117580.0, 122170.0);
    d += 0.62 * band(R, 122170.0, 136775.0) * (1.0 - 0.95 * band(R, 133400.0, 133730.0));
    d += 0.5 * smoothstep(139900.0, 140180.0, R) * (1.0 - smoothstep(140180.0, 140400.0, R));
    return clamp(d, 0.0, 1.0);
  } else if (style < 1.5) {
    // Uranus: narrow dark rings, ε the widest
    float R = mix(38000.0, 51600.0, r);
    float d = 0.0;
    float rings[9] = float[9](41837.0, 42234.0, 42570.0, 44718.0, 45661.0, 47175.0, 47627.0, 48300.0, 51149.0);
    for (int i = 0; i < 9; i++) { float w = i == 8 ? 60.0 : 6.0; d += 0.7 * (1.0 - smoothstep(w * 0.5, w, abs(R - rings[i]))); }
    return clamp(d, 0.0, 0.9);
  }
  // Neptune: Galle (broad faint), Le Verrier, Lassell, Arago, Adams (with arcs)
  float R = mix(40900.0, 63000.0, r);
  float d = 0.0;
  d += 0.05 * band(R, 40900.0, 42900.0);
  d += 0.25 * (1.0 - smoothstep(30.0, 60.0, abs(R - 53200.0)));
  d += 0.04 * band(R, 53200.0, 57200.0);
  d += 0.3 * (1.0 - smoothstep(20.0, 50.0, abs(R - 62932.0)));
  return clamp(d, 0.0, 0.6);
}

float ringOpacityAt(float rKm) {
  float t = (rKm - uRing.x) / (uRing.y - uRing.x);
  if (t < 0.0 || t > 1.0) return 0.0;
  if (uHasRingTex > 0.5) return texture2D(uRingTex, vec2(t, 0.5)).a;
  return ringDensity(t, uRing.w);
}

float sunVisibility(vec3 P) {
  vec3 toSun = uSunPos - P;
  float dS = length(toSun);
  vec3 sDir = toSun / dS;
  float rs = asin(min(1.0, uSunRadius / dS));
  float vis = 1.0;
  for (int i = 0; i < ${MAX_OCCLUDERS}; i++) {
    if (i >= uOccCount) break;
    vec3 toO = uOcc[i].xyz - P;
    float dO = length(toO);
    if (dO > dS || dot(toO, sDir) <= 0.0) continue;
    float ro = asin(min(1.0, uOcc[i].w / dO));
    float sep = angBetween(toO / dO, sDir);
    float full = min(1.0, (ro * ro) / (rs * rs));
    float lo = abs(ro - rs), hi = ro + rs;
    float cover = sep <= lo ? full : (sep >= hi ? 0.0 : full * (1.0 - smoothstep(lo, hi, sep)));
    vis *= 1.0 - cover;
  }
  // shadow of a ring system
  if (uRing.z > 0.5) {
    float den = dot(sDir, uRingNormal);
    if (abs(den) > 1e-5) {
      float t = dot(uRingCenter - P, uRingNormal) / den;
      if (t > 0.0) {
        vec3 hit = P + sDir * t;
        vis *= 1.0 - 0.9 * ringOpacityAt(length(hit - uRingCenter) / uRingScale);
      }
    }
  }
  return vis;
}
`;

const LOGDEPTH_V = /* glsl */ `#include <common>
#include <logdepthbuf_pars_vertex>`;

export const BODY_VERT = /* glsl */ `
${LOGDEPTH_V}
varying vec3 vPosW;
varying vec3 vNormalW;
varying vec3 vBody;
varying vec2 vUv;
void main() {
  vUv = uv;
  vBody = normalize(position);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vPosW = w.xyz;
  vNormalW = normalize(transpose(inverse(mat3(modelMatrix))) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
  #include <logdepthbuf_vertex>
}
`;

export const BODY_FRAG = /* glsl */ `
#include <logdepthbuf_pars_fragment>
uniform sampler2D uDay;
uniform sampler2D uNight;
uniform sampler2D uSpec;
uniform float uHasDay;
uniform float uHasNight;
uniform float uHasSpec;
uniform int uStyle;
uniform vec3 uC1;
uniform vec3 uC2;
uniform vec3 uC3;
uniform float uSeed;
uniform float uIrradiance;  // solar irradiance at the body relative to 1 AU
uniform float uAirless;     // 1 = Lommel–Seeliger regolith scattering, 0 = Lambert
uniform vec3 uShineDir;     // direction to a bright neighbour (earthshine / planetshine)
uniform float uShine;
uniform vec3 uAtmoColor;
uniform float uAtmoStrength;
uniform float uCityLights;
uniform float uFill;       // night-side fill (fraction of daylight): a viewing aid, not physics
varying vec3 vPosW;
varying vec3 vNormalW;
varying vec3 vBody;
varying vec2 vUv;
${NOISE}
${SHADOWS}

// procedural albedo; returns rgb and writes ocean / land masks
vec3 surface(vec3 n, out float ocean, out float land) {
  ocean = 0.0; land = 0.0;
  vec3 p = n * 2.0 + uSeed * 7.31;
  float lat = n.z;
  if (uStyle == 2) { // Earth-like
    float h = fbm(p * 1.6);
    land = smoothstep(0.52, 0.56, h);
    ocean = 1.0 - land;
    vec3 ground = mix(uC2, uC3, smoothstep(0.55, 0.8, fbm(p * 4.0)) + 0.4 * (1.0 - abs(lat)));
    vec3 col = mix(uC1 * (0.7 + 0.3 * h), ground, land);
    float ice = smoothstep(0.78, 0.86, abs(lat) + 0.05 * fbm(p * 6.0));
    return mix(col, vec3(0.92), ice);
  }
  if (uStyle == 3 || uStyle == 4) { // gas / ice giant bands
    float warp = fbm(vec3(n.xy * 3.0, lat * 2.0) + uSeed);
    float freq = uStyle == 3 ? 16.0 + mod(uSeed, 5.0) * 5.0 : 12.0;
    float bands = sin(lat * freq + warp * (uStyle == 3 ? 3.0 : 1.2)) * 0.6 + 0.4 * sin(lat * freq * 2.3 + warp * 5.0);
    vec3 col = mix(uC1, uC2, 0.5 + (uStyle == 3 ? 0.3 : 0.2) * bands);
    col = mix(col, uC3, smoothstep(0.65, 0.95, fbm(vec3(lat * 30.0, n.x * 4.0, n.y * 4.0))) * (uStyle == 3 ? 0.5 : 0.15));
    return col;
  }
  if (uStyle == 5) { // volcanic (Io)
    float spots = smoothstep(0.62, 0.7, fbm(p * 5.0));
    vec3 col = mix(uC1, uC3, fbm(p * 3.0));
    col = mix(col, uC2 * 0.35, spots);
    return col;
  }
  if (uStyle == 6) { // icy with lineae
    float r = ridged(p * 3.0);
    vec3 col = mix(uC3, uC1, fbm(p * 2.0));
    col = mix(col, uC2, smoothstep(0.82, 0.95, r) * 0.6);
    return col;
  }
  if (uStyle == 7) { // Venus cloud deck
    float s = fbm(vec3(lat * 6.0, n.x * 2.0 + fbm(p) * 2.0, n.y * 2.0));
    return mix(uC1, uC3, s) * mix(1.0, 0.85, smoothstep(0.4, 0.7, s));
  }
  if (uStyle == 8) { // Mars
    float dark = smoothstep(0.5, 0.62, fbm(p * 2.5));
    vec3 col = mix(uC1, uC2, dark);
    col = mix(col, uC3, smoothstep(0.6, 0.8, fbm(p * 7.0)) * 0.3);
    float cap = smoothstep(0.9, 0.95, abs(lat) + 0.03 * fbm(p * 8.0));
    return mix(col, vec3(0.95), cap);
  }
  if (uStyle == 9) { // Titan haze
    return mix(uC1, uC3, 0.3 + 0.2 * sin(lat * 6.0) + 0.1 * fbm(p));
  }
  // rocky / cratered / comet: dark lowland "maria", bright highlands, craters at two scales
  float maria = smoothstep(0.42, 0.58, fbm(p * 1.1));
  vec3 col = mix(uC2, uC1, maria);
  float c = craters(p * 6.0) * 0.6 + craters(p * 17.0) * 0.35 + craters(p * 45.0) * 0.2;
  col *= 0.85 + 0.35 * c + 0.15 * (fbm(p * 30.0) - 0.5);
  col = mix(col, uC3, smoothstep(0.4, 0.9, c) * 0.35);
  return max(col, vec3(0.0));
}

void main() {
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(-vPosW);
  vec3 L = normalize(uSunPos - vPosW);
  float ocean, land;
  vec3 albedo;
  if (uHasDay > 0.5) {
    albedo = texture2D(uDay, vUv).rgb;
    ocean = uHasSpec > 0.5 ? texture2D(uSpec, vUv).r : 0.0;
    land = 1.0 - ocean;
  } else {
    albedo = surface(vBody, ocean, land);
  }
  float NdL = dot(N, L);
  float mu0 = max(NdL, 0.0);
  float mu = max(dot(N, V), 1e-3);
  // Lambert vs Lommel–Seeliger (airless regolith: flat-looking full Moon, crisp terminator)
  float lambert = mu0;
  float ls = 2.0 * mu0 / (mu0 + mu);
  float diffuse = mix(lambert, ls * 0.8, uAirless);
  float vis = sunVisibility(vPosW);
  vec3 sun = vec3(1.0, 0.98, 0.95) * uIrradiance;
  vec3 col = albedo * sun * diffuse * vis;

  // specular glint from oceans
  if (ocean > 0.0) {
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 600.0) * 1.0 * ocean;
    col += sun * spec * vis * step(0.0, NdL);
  }
  // earthshine / planetshine on the night side
  col += albedo * uShine * max(dot(N, uShineDir), 0.0) * 0.02;

  // night-side lights
  float night = 1.0 - smoothstep(-0.12, 0.08, NdL);
  // fill: a soft, view-facing light on the unlit side so its features stay readable
  col += albedo * uIrradiance * uFill * (0.35 + 0.65 * mu) * (1.0 - smoothstep(-0.05, 0.25, NdL));
  if (uHasNight > 0.5) {
    col += texture2D(uNight, vUv).rgb * night * 3.0 * (1.0 - ocean * 0.8);
  } else if (uCityLights > 0.5) {
    float cities = smoothstep(0.7, 0.9, fbm(vBody * 90.0)) * smoothstep(0.5, 0.75, fbm(vBody * 7.0)) * land * (1.0 - smoothstep(0.65, 0.75, abs(vBody.z)));
    col += vec3(1.0, 0.72, 0.38) * cities * night * 0.35;
  }

  // atmospheric limb (Fresnel) tint on the disc
  if (uAtmoStrength > 0.0) {
    float fres = pow(1.0 - mu, 3.0);
    float lit = smoothstep(-0.25, 0.35, NdL);
    col += uAtmoColor * fres * lit * uAtmoStrength * uIrradiance * 0.25 * vis;
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

export const CLOUD_FRAG = /* glsl */ `
#include <logdepthbuf_pars_fragment>
uniform sampler2D uClouds;
uniform float uHasClouds;
uniform float uIrradiance;
uniform float uSeed;
uniform float uTime;
varying vec3 vPosW;
varying vec3 vNormalW;
varying vec3 vBody;
varying vec2 vUv;
${NOISE}
${SHADOWS}
void main() {
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vNormalW);
  vec3 L = normalize(uSunPos - vPosW);
  float a;
  if (uHasClouds > 0.5) a = texture2D(uClouds, vUv).r;
  else {
    vec3 p = vBody * 3.0 + vec3(uTime * 0.01, 0.0, uSeed);
    a = smoothstep(0.5, 0.75, fbm(p + fbm(p * 2.0)));
  }
  float diffuse = max(dot(N, L), 0.0);
  float vis = sunVisibility(vPosW);
  vec3 col = vec3(1.0) * uIrradiance * diffuse * vis;
  gl_FragColor = vec4(col * a, a * 0.9);
}
`;

export const ATMO_FRAG = /* glsl */ `
#include <logdepthbuf_pars_fragment>
uniform vec3 uAtmoColor;
uniform float uAtmoStrength;
uniform float uIrradiance;
uniform vec3 uSunPos;
varying vec3 vPosW;
varying vec3 vNormalW;
varying vec3 vBody;
varying vec2 vUv;
void main() {
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(-vPosW);
  vec3 L = normalize(uSunPos - vPosW);
  float rim = pow(1.0 - abs(dot(N, V)), 2.5);
  float lit = smoothstep(-0.35, 0.4, dot(N, L));
  // forward scattering brightens the limb toward the Sun
  float fwd = pow(max(dot(-V, L), 0.0), 6.0) * 2.0;
  vec3 col = uAtmoColor * uAtmoStrength * uIrradiance * 0.45 * rim * (lit + fwd * rim);
  gl_FragColor = vec4(col, 1.0);
}
`;

export const RING_VERT = /* glsl */ `
${LOGDEPTH_V}
varying vec3 vPosW;
varying vec2 vLocal;
void main() {
  vLocal = position.xy; // geometry is built in true km; the mesh scale applies visual scale
  vec4 w = modelMatrix * vec4(position, 1.0);
  vPosW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  #include <logdepthbuf_vertex>
}
`;

export const RING_FRAG = /* glsl */ `
#include <logdepthbuf_pars_fragment>
uniform vec3 uPlanetPos;
uniform float uPlanetRadius;
uniform float uIrradiance;
uniform vec3 uRingColor;
varying vec3 vPosW;
varying vec2 vLocal;
${SHADOWS}
void main() {
  #include <logdepthbuf_fragment>
  // radius per fragment (interpolating a per-vertex length is wrong across the annulus)
  float vR = length(vLocal);
  gRingAA = max(fwidth(vR) * 0.75, 20.0);
  float a = ringOpacityAt(vR);
  if (a <= 0.003) discard;
  vec3 L = normalize(uSunPos - vPosW);
  vec3 V = normalize(-vPosW);
  // planet shadow: ray from the ring particle toward the Sun hits the planet?
  vec3 oc = vPosW - uPlanetPos;
  float b = dot(oc, L);
  float c = dot(oc, oc) - uPlanetRadius * uPlanetRadius;
  float h = b * b - c;
  float shadow = 1.0;
  if (b < 0.0 && h > 0.0) {
    float miss = sqrt(max(dot(oc, oc) - b * b, 0.0));
    shadow = smoothstep(uPlanetRadius * 0.985, uPlanetRadius * 1.0, miss);
  }
  // lit face vs unlit face: the unlit side only sees light diffusing through the ring
  float sunSide = sign(dot(L, uRingNormal));
  float viewSide = sign(dot(V, uRingNormal));
  float through = sunSide == viewSide ? 1.0 : 0.35 * (1.0 - a);
  float phase = 0.6 + 0.4 * pow(max(dot(-V, L), 0.0), 3.0); // forward scattering
  vec3 tex = uHasRingTex > 0.5 ? texture2D(uRingTex, vec2((vR - uRing.x) / (uRing.y - uRing.x), 0.5)).rgb : uRingColor;
  vec3 col = tex * uIrradiance * shadow * through * phase;
  gl_FragColor = vec4(col * a, a);
}
`;

export const SUN_FRAG = /* glsl */ `
#include <logdepthbuf_pars_fragment>
uniform float uTime;
uniform float uRadiance;
varying vec3 vPosW;
varying vec3 vNormalW;
varying vec3 vBody;
varying vec2 vUv;
${NOISE}
void main() {
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(-vPosW);
  float mu = max(dot(N, V), 0.0);
  // limb darkening (quadratic law, visible band)
  float limb = 1.0 - 0.6 * (1.0 - mu) - 0.15 * (1.0 - mu) * (1.0 - mu);
  float gran = 0.85 + 0.15 * fbm(vBody * 60.0 + uTime * 0.02);
  float spots = 1.0 - 0.7 * smoothstep(0.78, 0.82, fbm(vBody * 6.0 + 11.0)) * (1.0 - smoothstep(0.4, 0.6, abs(vBody.z)));
  vec3 col = mix(vec3(1.0, 0.55, 0.25), vec3(1.0, 0.96, 0.9), limb) * limb * gran * spots;
  gl_FragColor = vec4(col * uRadiance, 1.0);
}
`;

export const GLARE_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const GLARE_FRAG = /* glsl */ `
uniform vec2 uCenter;      // NDC of the Sun
uniform float uAspect;
uniform float uSize;       // angular size factor
uniform float uIntensity;
varying vec2 vUv;
void main() {
  vec2 p = (vUv * 2.0 - 1.0) - uCenter;
  p.x *= uAspect;
  float r = length(p) / uSize;
  float halo = exp(-r * 3.0) * 0.6 + exp(-r * 0.6) * 0.12;
  float ang = atan(p.y, p.x);
  float spikes = pow(abs(cos(ang * 3.0)), 60.0) * exp(-r * 0.9) * 0.25;
  vec3 col = vec3(1.0, 0.92, 0.8) * (halo + spikes) * uIntensity;
  gl_FragColor = vec4(col, 1.0);
}
`;
