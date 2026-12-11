// GLSL for the two looks: ink drawing (building) and watercolour (scenes and washes).
// Colours are handled in sRGB throughout, the way paint and paper would mix.

// Noise comes from a small tiling texture (materials.js): R = 4-octave fbm with a lattice of
// 8 cells across the texture, G = single-octave value noise with 64 cells across. Sampling it is
// much cheaper than computing fbm per pixel, which matters on phones.
const NOISE = /* glsl */ `
uniform sampler2D uNoise;
float fbm(vec2 p) { return texture2D(uNoise, p * 0.125).r; }
float vnoise(vec2 p) { return texture2D(uNoise, p * 0.015625).g; }
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
`;

// Lighting styles (lighting.js). uLightOn 0 keeps the flat watercolour look and skips all of it.
const LIGHT = /* glsl */ `
uniform float uLightOn;
uniform float uShadowOn;
uniform sampler2D uShadowMap;
uniform mat4 uShadowMat;
uniform float uShadowSoft;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uSkyCol;
uniform vec3 uGroundCol;
uniform vec3 uRimCol;
uniform float uRim;
uniform float uSat;
uniform float uAo;
uniform float uBuild;
uniform float uLamp;
uniform float uExposure;
uniform float uFocusY;
uniform vec3 uLitPaper;
const vec2 POISSON[8] = vec2[8](
  vec2(-0.613, 0.617), vec2(0.17, -0.04), vec2(-0.299, -0.792), vec2(0.645, 0.493),
  vec2(-0.651, -0.118), vec2(0.421, -0.617), vec2(-0.036, 0.944), vec2(0.943, -0.112)
);
// 1 = lit, 0 = in shadow. Soft edges from 8 rotated taps (the rotation is per pixel, which
// leaves a fine grain in the penumbra rather than banding).
float shadowAt(vec3 w, vec3 n) {
  if (uShadowOn < 0.5) return 1.0;
  // Only the tower, from the current floor up, takes prop shadows: elsewhere they'd arrive
  // through walls that don't cast (on the neighbours, or the floors below)
  if (max(abs(w.x), abs(w.z)) > 8.0 || w.y < uFocusY - 1.2) return 1.0;
  vec4 s = uShadowMat * vec4(w + n * 0.04 + uSunDir * 0.02, 1.0);
  vec3 c = s.xyz / s.w;
  if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return 1.0;
  float a = hash12(gl_FragCoord.xy) * 6.2832;
  mat2 R = mat2(cos(a), sin(a), -sin(a), cos(a));
  float lit = 0.0;
  for (int i = 0; i < 8; i++) lit += step(c.z - 0.0008, texture2D(uShadowMap, c.xy + R * POISSON[i] * uShadowSoft).r);
  return lit / 8.0;
}
// Night: a warm pool of lamplight inside the current floor only.
float lampPool(vec3 w) {
  float r = length(w.xz);
  float inFloor = smoothstep(uFocusY - 0.4, uFocusY - 0.1, w.y) * (1.0 - smoothstep(uFocusY + 3.9, uFocusY + 4.2, w.y));
  return smoothstep(10.5, 2.0, r) * inFloor;
}
vec3 lightDir(vec3 w) {
  if (uLamp < 0.5) return uSunDir;
  return normalize(vec3(0.0, uFocusY + 3.6, 0.0) - w + uSunDir * 0.5);
}
// Fill from the sky and ground, plus the key light where it reaches.
vec3 lightAt(vec3 n, vec3 w, float sh) {
  vec3 hemi = mix(uGroundCol, uSkyCol, n.y * 0.5 + 0.5);
  float d = max(dot(n, lightDir(w)), 0.0) * sh;
  if (uLamp > 0.5) d *= lampPool(w) * 1.25;
  return (hemi + uSunCol * d) * uExposure;
}
`;

// Fog (lighting.js weathers): distance fog into the paper, starting just past the floor in view
// (uFogStart, set from the camera distance). With uFogHeight it thins out above uFogBase. The
// floor in view itself is always clear.
const FOG = /* glsl */ `
uniform float uFog;
uniform float uFogStart;
uniform float uFogHeight;
uniform float uFogBase;
uniform float uFogFocus; // floor surface of the stop in view (the same value as uFocusY)
float fogAmount(vec3 w) {
  if (uFog <= 0.0) return 0.0;
  float d = max(0.0, distance(w, cameraPosition) - uFogStart);
  float f = 1.0 - exp(-d * uFog);
  if (uFogHeight > 0.0) f *= exp(-max(0.0, w.y - uFogBase) / uFogHeight);
  // The floor in view stays clear (even down in the mist): no fog inside its box, easing in
  // over a few units outside it
  vec3 q = abs(w - vec3(0.0, uFogFocus + 1.8, 0.0)) - vec3(7.5, 3.4, 7.5);
  f *= smoothstep(0.0, 6.0, length(max(q, 0.0)));
  return clamp(f, 0.0, 1.0);
}
`;

// The basement cutaway: the ground in front of the back walls (x > -7, z > -7) dissolves as
// uCut goes 0 -> 1, and the soil section appears in the same noisy pattern.
const CUT = /* glsl */ `
float cutNoise(vec2 p) { return fbm(p * 0.3) * 0.8 + 0.1; }
bool cutAway(vec3 w) { return w.x > -7.0 && w.z > -7.0 && cutNoise(w.xz) < uCut; }
`;

// ---------- Ink: tetromino pieces and window panes (instanced) ----------
// Each face is a unit quad; aEdge says which of its four sides get an ink line
// (sides where the piece continues flat get none, so a piece reads as one shape).

export const INK_VERT = /* glsl */ `
attribute vec4 aEdge;
attribute vec3 aFx;     // x: flash (0..1), y: tone variation, z: tint amount
attribute vec3 aTint;   // brand accent colour for tinted pieces
attribute float aKind;  // 0 = tower, n = neighbourhood building n
varying float vKind;
varying vec2 vUv;
varying vec4 vEdge;
varying vec3 vN;
varying vec3 vFx;
varying vec3 vTint;
varying vec3 vW;
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vN = normalize(mat3(m) * normal);
  vUv = uv;
  vEdge = aEdge;
  vFx = aFx;
  vTint = aTint;
  vKind = aKind;
  vec4 wp = m * vec4(position, 1.0);
  vW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const INK_FRAG = /* glsl */ `
uniform vec3 uPaper;
uniform vec3 uInk;
uniform vec3 uPencil;
uniform float uPx;
varying vec2 vUv;
varying vec4 vEdge;
varying vec3 vN;
varying vec3 vFx;
varying vec3 vTint;
varying vec3 vW;
varying float vKind;
${FOG}
uniform vec3 uTowerCol;
uniform vec3 uCityCols[5];
uniform float uCityVary;
${NOISE}
${LIGHT}
// Body colour of a piece: the tower's, or one of the neighbourhood's (by building, with a
// little lightness variation per building)
vec3 bodyColour() {
  if (vKind < 0.5) return uTowerCol;
  int i = int(mod(vKind * 3.0, 5.0)); // * 3 spreads neighbours across the palette
  float j = hash12(vec2(vKind, 7.3)) - 0.5;
  return clamp(uCityCols[i] * (1.0 + uCityVary * j), 0.0, 1.0);
}
float lineDist(vec2 uv, vec2 fw, vec4 e) {
  float d = 1e4;
  if (e.x > 0.5) d = min(d, uv.x / fw.x);
  if (e.y > 0.5) d = min(d, (1.0 - uv.x) / fw.x);
  if (e.z > 0.5) d = min(d, uv.y / fw.y);
  if (e.w > 0.5) d = min(d, (1.0 - uv.y) / fw.y);
  return d;
}
float stroke(float distPx, float widthPx) {
  return 1.0 - smoothstep(widthPx - 0.5, widthPx + 0.5, distPx);
}
void main() {
  vec3 n = normalize(vN);
  vec2 fw = max(fwidth(vUv), vec2(1e-6));
  float wob = vnoise(gl_FragCoord.xy / (7.0 * uPx));
  // The neighbourhood fades into the paper with distance (the tower is well inside 30)
  float fade = smoothstep(22.0, 75.0, length(vW.xz));
  float line = stroke(lineDist(vUv, fw, vEdge), uPx * (0.32 + 0.18 * wob)); // per side; a seam is two sides

#ifdef GLASS
  // Mullion cross and two reflection strokes; output is multiplied over what is behind.
  float mull = min(abs(vUv.x - 0.5) / fw.x, abs(vUv.y - 0.5) / fw.y);
  line = max(line, 0.7 * stroke(mull, 0.25 * uPx));
  float g = fw.x + fw.y;
  float r1 = stroke(abs(vUv.x + vUv.y - 1.2) / g, 0.35 * uPx) * step(0.58, vUv.x) * step(vUv.x, 0.82);
  float r2 = stroke(abs(vUv.x + vUv.y - 1.45) / g, 0.35 * uPx) * step(0.7, vUv.x) * step(vUv.x, 0.88);
  line = max(line, 0.55 * max(r1, r2));
  vec3 face = vec3(0.86, 0.88, 0.9);
#else
  // Axonometric tones: top faces white, left faces light, right faces hatched.
  float tone = 0.88;
  float hatch = 0.0;
  if (n.y > 0.5) tone = 1.0;
  else if (n.z > 0.5) tone = 0.95;
  else if (n.x > 0.5) {
    tone = 0.93;
    float sp = 5.0 * uPx;
    float hd = abs(fract((gl_FragCoord.x + gl_FragCoord.y) / sp) - 0.5) * sp;
    hatch = 0.5 * stroke(hd, 0.22 * uPx);
  }
  tone = mix(tone, 1.0, fade);
  hatch *= 1.0 - fade;
  vec3 body = bodyColour();
  vec3 paper = uPaper;
  vec3 face;
  if (uLightOn > 0.5) {
    // Lit: the faces take the light instead of fixed tones (hatching stays, as drawn shade)
    float pool = uLamp * lampPool(vW);
    paper = mix(uPaper, uLitPaper, pool);
    vec3 L = lightAt(n, vW, shadowAt(vW, n));
    face = paper * body * mix(vec3(mix(tone, 1.0, 0.5)), min(L, vec3(1.15)), uBuild * (1.0 - fade));
    face = mix(face, uPaper, fade);
    face *= 1.0 - 0.04 * vFx.y;
  } else {
    face = mix(paper * body * tone, paper, fade) * (1.0 - 0.04 * vFx.y);
  }
  // Brand accent: a watercolour wash laid over the drawing.
  if (vFx.z > 0.0) {
    float blot = fbm(vW.xz * 0.7 + vW.y * vec2(0.6, -0.4));
    float density = vFx.z * (0.62 + 0.35 * (blot - 0.5));
    face *= mix(vec3(1.0), vTint, clamp(density, 0.0, 1.0));
  }
  // Pencil darkens with the block colour, so lines and hatching still read on dark blocks
  face = mix(face, uPencil * body, hatch);
#endif

  // Line-clear / lock flash: a pencil-grey wash over the piece
  face = mix(face, uPencil, vFx.x * 0.55);
  // Outlines in pencil grey, a little darker while the piece flashes
#ifdef GLASS
  vec3 lineCol = mix(uPencil, uInk, vFx.x * 0.5);
#else
  vec3 lineCol = mix(uPencil * mix(vec3(1.0), body, 0.8), uInk, vFx.x * 0.5);
#endif
  vec3 col = mix(face, lineCol, line * (0.82 + 0.18 * wob) * (1.0 - fade));
#ifdef GLASS
  col = mix(col, vec3(1.0), fogAmount(vW)); // multiplied: fades to no effect
#else
  col = mix(col, uPaper, fogAmount(vW));
#endif
  gl_FragColor = vec4(col, 1.0);
}
`;

// ---------- Watercolour: low-poly props (merged meshes with vertex colours) ----------
// aBary gives the distance to each triangle edge; edges between coplanar triangles are
// pushed out of range so only real facet edges collect pigment.

export const WC_VERT = /* glsl */ `
attribute vec3 aBary;
varying vec3 vColor;
varying vec3 vBary;
varying vec3 vN;
varying vec3 vW;
#ifdef GLOSS
attribute float aGloss;
varying float vGloss;
#endif
void main() {
  mat4 m = modelMatrix;
  vColor = color;
#ifdef GLOSS
  vGloss = aGloss;
#endif
#ifdef USE_INSTANCING
  m = modelMatrix * instanceMatrix; // repeated props (street trees, lamps, cars)
#endif
#ifdef USE_INSTANCING_COLOR
  vColor *= instanceColor;
#endif
  vBary = aBary;
  vec4 wp = m * vec4(position, 1.0);
  vW = wp.xyz;
  vN = normalize(mat3(m) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const WC_FRAG = /* glsl */ `
uniform vec3 uPaper;
uniform float uPx;
uniform float uFade; // 0..1, set per object: dissolves in like paint soaking into the paper
varying vec3 vColor;
varying vec3 vBary;
varying vec3 vN;
varying vec3 vW;
#ifdef GLOSS
varying float vGloss;
#endif
${NOISE}
${LIGHT}
${FOG}
void main() {
  if (uFade < 1.0) {
    float d = 0.65 * vnoise(gl_FragCoord.xy / (4.0 * uPx)) + 0.35 * hash12(floor(gl_FragCoord.xy));
    if (d > uFade) discard;
  }
  vec3 n = normalize(vN);
  float blot = fbm(vW.xz * 0.9 + vW.y * vec2(0.7, -0.5));
  float gran = vnoise(gl_FragCoord.xy / (1.6 * uPx));
  vec3 fw = max(fwidth(vBary), vec3(1e-5));
  vec3 bd = vBary / fw;
  float e = min(min(bd.x, bd.y), bd.z);
  float pool = 1.0 - smoothstep(0.0, 2.5 * uPx, e + (blot - 0.5) * 3.0 * uPx);

  if (uLightOn < 0.5) {
    // Watercolour: pigment density varies and pools on creases, lit by a fixed soft key
    float l = dot(n, normalize(vec3(0.35, 1.0, 0.65)));
    float shade = 0.74 + 0.32 * l;
    vec3 tint = mix(vec3(0.9, 0.93, 1.04), vec3(1.05, 1.0, 0.93), clamp(l * 0.5 + 0.5, 0.0, 1.0));
    float density = 0.8 + 0.32 * (blot - 0.5) + 0.12 * (gran - 0.5) + 0.3 * pool;
    vec3 pig = vColor;
#ifdef MONO
    pig = mix(vec3(0.93, 0.92, 0.89), vec3(dot(vColor, vec3(0.299, 0.587, 0.114))), 0.18);
#endif
    vec3 col = mix(vec3(1.0), pig, clamp(density, 0.0, 1.25)) * shade * tint * uPaper;
    gl_FragColor = vec4(mix(clamp(col, 0.0, 1.0), uPaper, fogAmount(vW)), 1.0);
    return;
  }

  // Painted (gouache-like): solid colour with a little pigment variation, lit and shadowed
  vec3 alb = mix(vec3(dot(vColor, vec3(0.299, 0.587, 0.114))), vColor, uSat);
#ifdef MONO
  // White card model: everything the same off-white, dark colours a touch greyer
  alb = mix(vec3(0.95, 0.94, 0.91), vec3(dot(vColor, vec3(0.299, 0.587, 0.114))), 0.18);
#endif
  alb *= 0.95 + 0.1 * blot + 0.03 * (gran - 0.5);
  alb *= 1.0 - 0.1 * pool; // a faint line of darker pigment on hard edges
  float sh = shadowAt(vW, n);
  vec3 L = lightAt(n, vW, sh);
  // Contact darkening near the floor a prop stands on (floors are every 5 up, surface at 1)
  float h = mod(vW.y - 1.0, 5.0);
  float inside = step(abs(vW.x), 7.2) * step(abs(vW.z), 7.2);
  float ao = mix(1.0, mix(1.0 - uAo, 1.0, smoothstep(0.0, 0.8, h)), inside);
  vec3 V = normalize(cameraPosition - vW);
  float rim = pow(1.0 - max(dot(n, V), 0.0), 3.0) * uRim * (0.35 + 0.65 * sh);
  vec3 col = alb * L * ao + uRimCol * rim;
#ifdef GLOSS
  // Lacquer (the Forza car): reflects a photo studio (bright sky, softbox strips overhead, a
  // horizon line, a dark floor) by Fresnel, plus a tight highlight from the key light
  if (vGloss > 0.0) {
    vec3 R = reflect(-V, n);
    vec3 env = mix(uGroundCol * 0.45, uSkyCol * 1.15, smoothstep(-0.08, 0.2, R.y));
    env += 0.3 * smoothstep(0.12, 0.0, abs(R.y - 0.06)); // horizon
    float strips = smoothstep(0.6, 0.8, R.y) * smoothstep(0.22, 0.12, abs(fract(R.x * 1.2 + 0.5) - 0.5));
    env += 0.5 * strips;
    float fres = 0.05 + 0.95 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
    float spec = pow(max(dot(R, lightDir(vW)), 0.0), 160.0) * sh;
    col = mix(col, env * uExposure, vGloss * (0.12 + 0.75 * fres)) + uSunCol * spec * vGloss * 1.6;
  }
#endif
  // Far props fade into the paper like the neighbourhood blocks, then fog on top
  col = mix(clamp(col, 0.0, 1.0), uPaper, 0.85 * smoothstep(30.0, 80.0, length(vW.xz)));
  gl_FragColor = vec4(mix(col, uPaper, fogAmount(vW)), 1.0);
}
`;

// ---------- Washes: flat glazes multiplied over the drawing (floors, rugs, shadows, ground) ----------

export const WASH_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vW;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const WASH_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uShape;     // 0: rectangle, 1: round blob
uniform float uStrength;
uniform float uPx;
uniform float uCut;
uniform float uFade; // 0..1, set per object
uniform float uBlobs;
varying vec2 vUv;
varying vec3 vW;
${NOISE}
${FOG}
${CUT}
void main() {
#ifdef SHADOW
  if (uBlobs <= 0.0) discard; // the shadow map is on instead
#endif
#ifdef CUT
  if (abs(vW.x) < 7.0 && abs(vW.z) < 7.0) discard; // under the building
  if (cutAway(vW)) discard;
#endif
  float n = fbm((vW.xz + vW.yy * vec2(0.8, -0.6)) * 0.45); // also varies on vertical planes (sky)
  float g = vnoise(gl_FragCoord.xy / (1.6 * uPx));
  float edgePx;
  if (uShape < 0.5) {
    vec2 fw = max(fwidth(vUv), vec2(1e-6));
    vec2 dp = min(vUv, 1.0 - vUv) / fw;
    edgePx = min(dp.x, dp.y) + (n - 0.5) * 8.0 * uPx;
  } else {
    float r = length(vUv - 0.5) * 2.0 + (n - 0.5) * 0.35;
    edgePx = (0.8 - r) / max(fwidth(r), 1e-6);
  }
  float mask = smoothstep(-0.7, 0.7, edgePx);
  float pool = 1.0 - smoothstep(0.0, 5.0 * uPx, edgePx);
  float strength = uStrength;
#ifdef SHADOW
  strength *= uBlobs;
#endif
  float density = uFade * strength * (0.78 + 0.45 * (n - 0.5) + 0.12 * (g - 0.5) + 0.35 * pool) * mask;
  density *= 1.0 - fogAmount(vW);
  gl_FragColor = vec4(mix(vec3(1.0), uColor, clamp(density, 0.0, 1.0)), 1.0);
}
`;

// ---------- Ground cap: invisible paper at y = 0 that hides the basement from above ----------

export const PLAIN_VERT = /* glsl */ `
varying vec3 vW;
varying vec3 vN;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const CAP_FRAG = /* glsl */ `
uniform vec3 uPaper;
uniform float uCut;
varying vec3 vW;
varying vec3 vN;
${NOISE}
${CUT}
void main() {
  if (abs(vW.x) < 7.0 && abs(vW.z) < 7.0) discard; // the building stands here
  if (cutAway(vW)) discard;
  gl_FragColor = vec4(uPaper, 1.0);
}
`;

// ---------- Soil section: hatched earth on the cut faces, like a drawn section ----------

export const SOIL_FRAG = /* glsl */ `
uniform vec3 uPaper;
uniform vec3 uInk;
uniform float uPx;
uniform float uCut;
varying vec3 vW;
varying vec3 vN;
${NOISE}
${CUT}
float stroke(float distPx, float widthPx) {
  return 1.0 - smoothstep(widthPx - 0.5, widthPx + 0.5, distPx);
}
void main() {
  if (cutNoise(vec2(vW.x + vW.z, vW.y * 2.0)) >= uCut) discard;
  float far = max(vW.x, vW.z);
  if (far > 14.0 + (fbm(vec2(vW.x - vW.z, vW.y) * 0.4) - 0.5) * 6.0) discard; // ragged far edge
  vec3 n = normalize(vN);
  float blot = fbm(vW.xz * 0.5 + vW.y * vec2(0.8, -0.6));
  vec3 col = uPaper * mix(vec3(1.0), vec3(0.74, 0.62, 0.48), 0.6 + 0.3 * (blot - 0.5));
  // Earth hatch, plus a sparse stipple of stones
  float sp = 4.0 * uPx;
  float hd = abs(fract((gl_FragCoord.x - gl_FragCoord.y) / sp) - 0.5) * sp;
  col = mix(col, uInk, 0.45 * stroke(hd, 0.3 * uPx));
  vec2 cell = floor(gl_FragCoord.xy / (9.0 * uPx));
  vec2 inCell = fract(gl_FragCoord.xy / (9.0 * uPx)) - 0.5;
  if (hash12(cell) > 0.82) col = mix(col, uInk, 0.7 * stroke(length(inCell) * 9.0 * uPx, 1.1 * uPx));
  // Heavy cut line along the ground surface
  if (abs(n.y) < 0.5) {
    float d = -vW.y / max(fwidth(vW.y), 1e-5);
    col = mix(col, uInk, stroke(d, 1.6 * uPx));
  }
  gl_FragColor = vec4(col, 1.0);
}
`;


// ---------- Shadow map: props drawn from the light, depth only (lighting.js) ----------

export const SHADOW_VERT = /* glsl */ `
void main() {
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}
`;

export const SHADOW_FRAG = /* glsl */ `
uniform float uFade;
uniform float uPx;
${NOISE}
void main() {
  // Fading props cast a matching dissolving shadow
  if (uFade < 1.0 && hash12(floor(gl_FragCoord.xy)) > uFade) discard;
  gl_FragColor = vec4(1.0);
}
`;

// ---------- Screens: site screenshots on displays and in frames (unlit) ----------

export const SCREEN_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vW;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const SCREEN_FRAG = /* glsl */ `
uniform sampler2D map;
uniform float uReady;
uniform float uFade;
uniform float uPx;
varying vec2 vUv;
${NOISE}
uniform vec3 uPaper;
varying vec3 vW;
#ifdef SCROLL
// A window onto a full-page screenshot: x is its top and y its height, as fractions of the page
uniform vec2 uWin;
#endif
${FOG}
void main() {
  if (uFade < 1.0) {
    float d = 0.65 * vnoise(gl_FragCoord.xy / (4.0 * uPx)) + 0.35 * hash12(floor(gl_FragCoord.xy));
    if (d > uFade) discard;
  }
  vec2 uv = vUv;
#ifdef SCROLL
  uv.y = 1.0 - uWin.x - (1.0 - vUv.y) * uWin.y;
#endif
  vec3 c = mix(vec3(0.17, 0.18, 0.2), texture2D(map, uv).rgb, uReady);
#ifdef SCROLL
  // A slim overlay scroll bar down the right edge
  float top = 1.0 - uWin.x;
  float bar = step(0.982, vUv.x) * step(vUv.x, 0.994) * step(vUv.y, top) * step(top - uWin.y, vUv.y) * step(uWin.y, 0.999) * uReady;
  c = mix(c, vec3(0.62), 0.85 * bar);
#endif
  // A faint diagonal sheen, so it reads as glass
  float sheen = smoothstep(0.0, 0.6, vUv.x + vUv.y - 0.9) * (1.0 - smoothstep(0.6, 1.2, vUv.x + vUv.y - 0.9));
  gl_FragColor = vec4(mix(mix(c, vec3(1.0), 0.05 * sheen), uPaper, fogAmount(vW)), 1.0);
}
`;

export const LOGO_FRAG = /* glsl */ `
uniform sampler2D map;
uniform float uReady;
uniform vec3 uColor;
uniform float uFade;
varying vec2 vUv;
varying vec3 vW;
${NOISE}
${FOG}
void main() {
  vec4 t = texture2D(map, vUv);
  float a = t.a * uReady * uFade * (1.0 - fogAmount(vW));
  if (a < 0.01) discard;
#ifdef FULL
  gl_FragColor = vec4(t.rgb, a);
#else
  gl_FragColor = vec4(uColor, a);
#endif
}
`;
