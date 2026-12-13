// GLSL shared by the storm's shaders: noise, the colour of the haze in a direction (the sky near
// the horizon, and the fog), and height fog. Uniform names match `uniforms()` in storm.js.

export const NOISE = /* glsl */ `
float sHash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float sHash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
float sNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(sHash12(i), sHash12(i + vec2(1.0, 0.0)), u.x), mix(sHash12(i + vec2(0.0, 1.0)), sHash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float sNoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float a = sHash13(i);
  float b = sHash13(i + vec3(1.0, 0.0, 0.0));
  float c = sHash13(i + vec3(0.0, 1.0, 0.0));
  float d = sHash13(i + vec3(1.0, 1.0, 0.0));
  float e = sHash13(i + vec3(0.0, 0.0, 1.0));
  float f1 = sHash13(i + vec3(1.0, 0.0, 1.0));
  float g = sHash13(i + vec3(0.0, 1.0, 1.0));
  float h = sHash13(i + vec3(1.0, 1.0, 1.0));
  return mix(mix(mix(a, b, u.x), mix(c, d, u.x), u.y), mix(mix(e, f1, u.x), mix(g, h, u.x), u.y), u.z);
}
float sFbm2(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    s += a * sNoise2(p);
    p = p * 2.02 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return s;
}
float sFbm3(vec3 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * sNoise3(p);
    p = p * 2.03 + vec3(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return s;
}
`;

/** The haze: what the sky looks like near the horizon in direction d. Used by the sky and the fog. */
export const HAZE = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uHorizon;
uniform vec3 uSunGlow;
uniform float uFlash;
uniform vec3 uFlashDir;
vec3 hazeColor(vec3 d) {
  float s = max(dot(d, uSunDir), 0.0);
  vec3 c = uHorizon + uSunGlow * (pow(s, 10.0) * 0.35 + pow(s, 60.0) * 0.9);
  c += vec3(0.55, 0.65, 1.0) * uFlash * (0.06 + 0.5 * pow(max(dot(d, uFlashDir), 0.0), 6.0));
  return c;
}
`;

/** Height fog: thick near the ground, thinner up at the roof. Needs HAZE. */
export const FOG = /* glsl */ `
uniform float uFogDensity;
uniform float uFogFall;
vec3 applyFog(vec3 col, vec3 w) {
  vec3 v = w - cameraPosition;
  float d = length(v);
  float hf = exp(-max(w.y, 0.0) * uFogFall);
  float k = 1.0 - exp(-d * uFogDensity * (0.3 + 0.7 * hf));
  return mix(col, hazeColor(v / d), k);
}
`;

/**
 * Replaces NaN/Inf with black. Checked on the float's bits, because GPUs compiling with fast math
 * (Metal under ANGLE, notably) may optimise isnan()/isinf() away. One bad pixel matters: bloom's
 * blur would smear it into a big black block.
 */
export const FINITE = /* glsl */ `
float sFinite(float x) { return (floatBitsToUint(x) & 0x7f800000u) == 0x7f800000u ? 0.0 : x; }
vec3 sFinite(vec3 c) { return vec3(sFinite(c.r), sFinite(c.g), sFinite(c.b)); }
`;

/** How many floor colours the accents pick from (uAccents, set by storm.js). */
export const ACCENTS = 8;

/**
 * Accent paint: floor colour i, muted a little (a touch greyer and darker), so the city carries
 * the tower's colours without competing with it.
 */
export const ACCENT = /* glsl */ `
uniform vec3 uAccents[${ACCENTS}];
vec3 accentPaint(float i) {
  vec3 c = uAccents[int(mod(floor(i), ${ACCENTS}.0))];
  return mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 0.78) * 0.72;
}
`;
