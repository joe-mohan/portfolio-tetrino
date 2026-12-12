import * as THREE from 'three';
import { NOISE, HAZE, FOG } from './glsl.js';

// Physically lit materials for the storm, as three's MeshStandardMaterial with extra shader code.
// They draw the same instanced pieces as the pencil drawing (pieces.js), reading its per-piece
// attributes: aEdge (which sides of each face are a piece's outline: here, a seam between precast
// blocks), aFx (x: the line-clear flash, y: tone, z: brand-coloured), aTint, aKind (0: the tower,
// n: neighbourhood block n), plus aCine, added by storm.js: rgb paint, w role (1 crane steel,
// 2 the load on the hook, 3 cargo on the deck).

const VERT_HEAD = /* glsl */ `
#include <common>
attribute vec4 aEdge;
attribute vec3 aFx;
attribute vec3 aTint;
attribute float aKind;
attribute vec4 aCine;
varying vec2 vQuv;
varying vec4 vEdge;
varying vec3 vFx;
varying vec3 vTint;
varying float vKind;
varying vec4 vCine;
varying vec3 vCW;
varying vec3 vCN;
varying vec3 vInst;
`;

const VERT_BODY = /* glsl */ `
#include <begin_vertex>
vQuv = uv;
vEdge = aEdge;
vFx = aFx;
vTint = aTint;
vKind = aKind;
vCine = aCine;
#ifdef USE_INSTANCING
  mat4 sM = modelMatrix * instanceMatrix;
#else
  mat4 sM = modelMatrix;
#endif
vCW = (sM * vec4(position, 1.0)).xyz;
vCN = normalize(mat3(sM) * normal);
vInst = sM[3].xyz;
`;

const FRAG_HEAD = /* glsl */ `
#include <common>
uniform float uTime;
uniform float uWet;
uniform float uWindows;
uniform float uGlassOn;
varying vec2 vQuv;
varying vec4 vEdge;
varying vec3 vFx;
varying vec3 vTint;
varying float vKind;
varying vec4 vCine;
varying vec3 vCW;
varying vec3 vCN;
varying vec3 vInst;
${NOISE}
${HAZE}
${FOG}
// Rain landing in puddles: rings spreading from random points (a height, for bump mapping)
float ripples(vec2 p, float t) {
  float h = 0.0;
  for (int k = 0; k < 2; k++) {
    vec2 q = p * 2.2 + float(k) * 7.31;
    vec2 c = floor(q);
    vec2 f = fract(q) - 0.5 - (vec2(sHash12(c), sHash12(c + 3.1)) - 0.5) * 0.5;
    float ph = fract(t * 1.3 + sHash12(c + 9.7));
    float w = length(f) - ph * 0.45;
    h += exp(-w * w * 700.0) * (1.0 - ph);
  }
  return h;
}
`;

// Bump mapping from a height sH, using screen-space derivatives (three's perturbNormalArb)
const BUMP = /* glsl */ `
#include <normal_fragment_maps>
{
  vec3 sx = dFdx(-vViewPosition);
  vec3 sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, normal);
  vec3 r2 = cross(normal, sx);
  float det = dot(sx, r1) * faceDirection;
  vec3 grad = sign(det) * (dFdx(sH) * r1 + dFdy(sH) * r2);
  normal = normalize(abs(det) * normal - grad);
}
`;

// The surface of a block: albedo, roughness, metalness, glow and height, by what it is
const BLOCK_SURFACE = /* glsl */ `
#include <color_fragment>
float sSeam;
{
  float d = 1.0;
  if (vEdge.x > 0.5) d = min(d, vQuv.x);
  if (vEdge.y > 0.5) d = min(d, 1.0 - vQuv.x);
  if (vEdge.z > 0.5) d = min(d, vQuv.y);
  if (vEdge.w > 0.5) d = min(d, 1.0 - vQuv.y);
  sSeam = 1.0 - smoothstep(0.012, 0.06, d);
}
float sTop = smoothstep(0.6, 0.95, vCN.y);
float sGrain = sFbm3(vCW * 1.7);
float sFine = sNoise3(vCW * 9.0);
vec3 sAlb;
float sRough;
float sMetal = 0.0;
vec3 sEmit = vec3(0.0);
int sRole = int(vCine.w + 0.5);
if (vKind > 0.5) {
  // Neighbourhood blocks: darker, cooler concrete and brick
  float k = sHash12(vec2(vKind, 3.1));
  sAlb = mix(vec3(0.11, 0.115, 0.12), vec3(0.26, 0.2, 0.16), k) * (0.8 + 0.4 * sGrain);
  sRough = 0.85;
} else if (sRole == 1) {
  // Crane: safety-yellow paint, grimy where the rain runs off
  sAlb = vec3(0.78, 0.42, 0.015) * (0.85 + 0.3 * sGrain);
  float grime = smoothstep(0.5, 0.8, sFbm3(vCW * vec3(3.0, 0.5, 3.0)));
  sAlb = mix(sAlb, vec3(0.06, 0.045, 0.03), grime * 0.55);
  sRough = 0.38 + grime * 0.3;
  sMetal = 0.2;
} else if (sRole >= 2) {
  sAlb = vCine.rgb * (0.85 + 0.3 * sGrain);
  sRough = sRole == 2 ? 0.32 : 0.5;
} else if (vFx.z > 0.5) {
  // The brand-coloured top courses, as painted panels
  sAlb = pow(vTint, vec3(2.2)) * 0.8 * (0.9 + 0.2 * sGrain);
  sRough = 0.42;
} else {
  // Precast concrete, streaked with dirt below the top courses
  sAlb = vec3(0.44, 0.42, 0.385) * (0.78 + 0.4 * sGrain) * (vFx.y > 0.5 ? 0.9 : 1.0);
  float streak = smoothstep(0.45, 0.85, sNoise3(vec3((vCW.x + vCW.z) * 2.5, vCW.y * 0.12, 0.0)));
  sAlb *= 1.0 - 0.35 * streak * (1.0 - sTop);
  sRough = 0.8;
}
sAlb *= 1.0 - 0.6 * sSeam;
// Wet: puddles on top faces, water trickling down the sides
float sPud = smoothstep(0.42, 0.62, sFbm3(vec3(vCW.x * 0.45, 0.0, vCW.z * 0.45)));
float sTrickle = smoothstep(0.55, 0.85, sNoise3(vec3((vCW.x + vCW.z) * 5.0, vCW.y * 0.6 + uTime * 2.2, 0.0)));
float sWet = uWet * mix(0.3 + 0.7 * sTrickle, 0.55 + 0.45 * sPud, sTop);
sAlb *= mix(1.0, 0.45, sWet);
sRough = mix(sRough, 0.06, sWet * mix(0.75, 1.0, sTop));
float sPx = length(fwidth(vCW));
float sH = -sSeam * 0.035 + (sFine - 0.5) * 0.004;
sH += uWet * sTop * sPud * ripples(vCW.xz, uTime) * 0.008 * (1.0 - smoothstep(0.03, 0.1, sPx));
// Lit windows on the neighbours' walls
if (vKind > 0.5 && abs(vCN.y) < 0.3) {
  float u = abs(vCN.x) > 0.5 ? vCW.z : vCW.x;
  vec2 g = vec2(u / 1.1, vCW.y / 1.4);
  vec2 f = abs(fract(g) - 0.5);
  float win = (1.0 - step(0.3, f.x)) * (1.0 - step(0.26, f.y));
  vec3 id = vec3(floor(g), floor(vKind * 7.0 + sign(vCN.x) * 3.0 + sign(vCN.z) * 5.0));
  sAlb = mix(sAlb, vec3(0.015), win);
  sRough = mix(sRough, 0.08, win);
  vec3 lamp = mix(vec3(1.0, 0.55, 0.22), vec3(0.6, 0.75, 1.0), step(0.8, sHash13(id + 7.1)));
  sEmit += win * step(1.0 - uWindows, sHash13(id + 0.5)) * lamp * (0.6 + 1.8 * sHash13(id + 3.3));
}
// A piece locking into place flashes, like a weld
sEmit += vec3(0.75, 0.88, 1.0) * vFx.x * 5.0;
diffuseColor.rgb = sAlb;
`;

// Window panes: dark reflective glass with a lit room behind (some lights off), and a frame
const GLASS_SURFACE = /* glsl */ `
#include <color_fragment>
vec3 sId = floor(vInst * 2.0);
vec2 q = vQuv;
float sFrame = max(step(min(min(q.x, 1.0 - q.x), min(q.y, 1.0 - q.y)), 0.035), max(step(abs(q.x - 0.5), 0.018), step(abs(q.y - 0.5), 0.018)));
float sOn = step(1.0 - uGlassOn, sHash13(sId + 0.37));
vec3 sLamp = mix(vec3(1.0, 0.58, 0.28), vec3(0.7, 0.82, 1.0), step(0.85, sHash13(sId + 5.1)));
float sRoom = 0.3 + 0.9 * smoothstep(0.6, 1.0, q.y) + 0.25 * sNoise2(q * 3.0 + sId.xy);
vec3 sEmit = (1.0 - sFrame) * sOn * sLamp * sRoom * (0.5 + 1.3 * sHash13(sId + 9.2));
float sDrops = sNoise3(vec3(q * vec2(9.0, 2.5) + vec2(0.0, uTime * 0.6), sId.x));
float sRough = mix(0.03 + 0.12 * uWet * smoothstep(0.6, 0.8, sDrops), 0.45, sFrame);
float sMetal = mix(0.0, 0.8, sFrame);
float sH = 0.0;
diffuseColor.rgb = mix(vec3(0.012, 0.015, 0.02), vec3(0.035), sFrame);
`;

const FINISH = {
  '#include <roughnessmap_fragment>': '#include <roughnessmap_fragment>\nroughnessFactor = sRough;',
  '#include <metalnessmap_fragment>': '#include <metalnessmap_fragment>\nmetalnessFactor = sMetal;',
  '#include <normal_fragment_maps>': BUMP,
  '#include <emissivemap_fragment>': '#include <emissivemap_fragment>\ntotalEmissiveRadiance += sEmit;',
  '#include <fog_fragment>': 'gl_FragColor.rgb = applyFog(gl_FragColor.rgb, vCW);',
};

function patch(material, uniforms, key, surface, extra = {}) {
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', VERT_HEAD).replace('#include <begin_vertex>', VERT_BODY);
    let f = s.fragmentShader.replace('#include <common>', FRAG_HEAD).replace('#include <color_fragment>', surface);
    for (const [from, to] of Object.entries({ ...FINISH, ...extra })) f = f.replace(from, to);
    s.fragmentShader = f;
  };
  material.customProgramCacheKey = () => key;
  return material;
}

/** The tetromino blocks: concrete, painted steel and coloured panels. */
export function blockMaterial(uniforms) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 });
  // Seams hold dirt and miss the sky: less ambient light in them
  return patch(m, uniforms, 'storm-block', BLOCK_SURFACE, {
    '#include <aomap_fragment>': '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= 1.0 - 0.5 * sSeam;\nreflectedLight.indirectSpecular *= 1.0 - 0.6 * sSeam;',
  });
}

/** The window panes. */
export function glassMaterial(uniforms) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.05, metalness: 0, envMapIntensity: 1.6 });
  return patch(m, uniforms, 'storm-glass', GLASS_SURFACE);
}

/** Anything else (steel, the ground): a plain standard material, with the storm's fog. */
export function plainMaterial(uniforms, params) {
  const m = new THREE.MeshStandardMaterial(params);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCW;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvCW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vCW;\n${NOISE}\n${HAZE}\n${FOG}`)
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = applyFog(gl_FragColor.rgb, vCW);');
  };
  m.customProgramCacheKey = () => 'storm-plain';
  return m;
}
