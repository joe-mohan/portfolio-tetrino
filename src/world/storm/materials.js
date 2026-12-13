import * as THREE from 'three';
import { NOISE, HAZE, FOG, ACCENT } from './glsl.js';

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
uniform float uRain;
uniform float uWindows;
uniform float uGlassOn;
${ACCENT}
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
  vec3 sBumped = abs(det) * normal - grad;
  // At grazing angles this can be (near) zero, and normalising zero gives NaN
  if (dot(sBumped, sBumped) > 1e-12) normal = normalize(sBumped);
}
`;

// The surface of a block: albedo, roughness, metalness, glow and height, by what it is
const BLOCK_SURFACE = /* glsl */ `
#include <color_fragment>
float sSeam;     // the groove between blocks: a crisp line, anti-aliased to the pixel
float sBevel;    // its softened edge, for the shading in the groove (no bump: it aliases into dots)
{
  float d = 1.0;
  if (vEdge.x > 0.5) d = min(d, vQuv.x);
  if (vEdge.y > 0.5) d = min(d, 1.0 - vQuv.x);
  if (vEdge.z > 0.5) d = min(d, vQuv.y);
  if (vEdge.w > 0.5) d = min(d, 1.0 - vQuv.y);
  // Never thinner than about a pixel (it would break into dots far off): wider and fainter instead
  float aa = max(fwidth(d), 1e-4);
  float w = max(0.022, aa * 1.1);
  sSeam = (1.0 - smoothstep(w - aa * 0.6, w + aa * 0.6, d)) * (0.022 / w);
  sBevel = 1.0 - smoothstep(0.02, 0.045, d);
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
  // Some buildings carry one of the floors' colours on a few of their pieces, as painted panels
  float sB = sHash12(vec2(vKind, 8.3));
  float sP = sHash13(floor(vInst * 2.0 + 0.5) + 11.7);
  if (sB < 0.55 && sP < 0.13) {
    sAlb = accentPaint(sB * 97.0) * (0.88 + 0.24 * sGrain);
    sRough = 0.5;
  }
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
  sAlb *= 1.0 - 0.12 * streak * (1.0 - sTop);
  sRough = 0.8;
}
sAlb *= 1.0 - 0.7 * sSeam;
// Wet: puddles on top faces (uWet: they dry off slowly after the rain), and while it rains
// (uRain) the walls darken with water trickling down them
float sPud = smoothstep(0.42, 0.62, sFbm3(vec3(vCW.x * 0.45, 0.0, vCW.z * 0.45)));
float sTrickle = smoothstep(0.55, 0.85, sNoise3(vec3((vCW.x + vCW.z) * 5.0, vCW.y * 0.6 + uTime * 2.2, 0.0)));
float sWalls = uRain * (0.3 + 0.7 * sTrickle);
float sWet = mix(sWalls, uWet * (0.55 + 0.45 * sPud) * smoothstep(0.3, 0.9, sPud + uWet * 0.5), sTop);
sAlb *= mix(1.0, 0.45, sWet);
sRough = mix(sRough, 0.06, sWet * mix(0.75, 1.0, sTop));
float sPx = length(fwidth(vCW));
float sH = (sFine - 0.5) * 0.004;
sH += uRain * sTop * sPud * ripples(vCW.xz, uTime) * 0.008 * (1.0 - smoothstep(0.03, 0.1, sPx));
// Windows on the neighbours' walls: one in the middle of each cell (cells are 2 units, on the
// even grid), with room round it so the seams between blocks never run through a window. A whole
// block (a tetromino) is lit or dark, like one flat, so the lights come on in tetromino shapes.
if (vKind > 0.5 && abs(vCN.y) < 0.3) {
  float u = abs(vCN.x) > 0.5 ? vCW.z : vCW.x;
  vec2 g = vec2(u, vCW.y) * 0.5;
  vec2 f = abs(fract(g) - 0.5);
  vec2 aa = fwidth(g);
  vec2 wv = 1.0 - smoothstep(vec2(0.2, 0.22) - aa, vec2(0.2, 0.22) + aa, f);
  float win = wv.x * wv.y;
  // A sill under each window
  float sill = (1.0 - smoothstep(0.26 - aa.x, 0.26 + aa.x, f.x)) * step(fract(g.y), 0.28) * step(0.22, fract(g.y)) * (1.0 - win);
  vec3 id = floor(vInst * 2.0 + 0.5);
  sAlb = mix(sAlb, vec3(0.015), win);
  sAlb = mix(sAlb, sAlb * 1.6, sill);
  sRough = mix(sRough, 0.08, win);
  float lit = step(1.0 - uWindows, sHash13(id + 0.5));
  vec3 lamp = mix(vec3(1.0, 0.55, 0.22), vec3(0.6, 0.75, 1.0), step(0.8, sHash13(id + 7.1)));
  float room = 0.75 + 0.5 * sHash13(vec3(floor(g), vKind)); // each room a little different
  sEmit += win * lit * lamp * (0.6 + 1.4 * sHash13(id + 3.3)) * room;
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
// The frame and the glazing bars, anti-aliased, and never thinner than about a pixel (they'd
// break up): wider and lighter instead
float sFrame;
{
  vec2 aa = max(fwidth(q), vec2(1e-4));
  float edge = min(min(q.x, 1.0 - q.x), min(q.y, 1.0 - q.y));
  float ea = max(aa.x, aa.y);
  float fw = max(0.04, ea * 1.2);
  float frame = (1.0 - smoothstep(fw - ea * 0.6, fw + ea * 0.6, edge)) * min(1.0, 0.04 / fw * 1.5);
  vec2 bw = max(vec2(0.022), aa * 1.2);
  vec2 bar = (1.0 - smoothstep(bw - aa * 0.6, bw + aa * 0.6, abs(q - 0.5))) * min(vec2(1.0), 0.022 / bw * 1.5);
  sFrame = max(frame, max(bar.x, bar.y));
}
float sOn = step(1.0 - uGlassOn, sHash13(sId + 0.37));
vec3 sLamp = mix(vec3(1.0, 0.58, 0.28), vec3(0.7, 0.82, 1.0), step(0.85, sHash13(sId + 5.1)));
// The room behind shows through (storm.js draws the floors' props); lit rooms add a soft glow from
// the ceiling lights, brightest at the top of the pane
float sRoom = 0.05 + 0.5 * smoothstep(0.55, 1.0, q.y);
vec3 sEmit = (1.0 - sFrame) * sOn * sLamp * sRoom * (0.4 + 0.8 * sHash13(sId + 9.2));
float sDrops = sNoise3(vec3(q * vec2(9.0, 2.5) + vec2(0.0, uTime * 0.6), sId.x));
float sRough = mix(0.03 + 0.12 * uRain * smoothstep(0.6, 0.8, sDrops), 0.45, sFrame);
float sMetal = mix(0.0, 0.8, sFrame);
float sH = 0.0;
diffuseColor.rgb = mix(vec3(0.012, 0.015, 0.02), vec3(0.02), sFrame);
diffuseColor.a = mix(0.14, 1.0, sFrame); // clear glass, solid frame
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
    '#include <aomap_fragment>': '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= 1.0 - 0.5 * max(sSeam, sBevel * 0.5);\nreflectedLight.indirectSpecular *= 1.0 - 0.6 * max(sSeam, sBevel * 0.5);',
  });
}

/** The window panes. */
export function glassMaterial(uniforms) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.05, metalness: 0, envMapIntensity: 1.6, transparent: true, depthWrite: false });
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

/**
 * The floors' props (people, furniture, the car...): their own vertex colours, lit. Indoors (inside
 * the tower), the sun barely reaches them: the sun's shadows only cover the roof, so the walls
 * wouldn't stop it; instead they take a little of it and an indoor fill (uIndoor, the weather's).
 */
export function propMaterial(uniforms, { indoor = false } = {}) {
  const m = plainMaterial(uniforms, { vertexColors: true, roughness: 0.6, metalness: 0 });
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (s) => {
    base(s);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aGloss;\nvarying float vGloss;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGloss = aGloss;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uIndoor;\nvarying float vGloss;')
      // The props' colours are sRGB (the drawing's shaders paint in sRGB): to linear
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= pow(vColor.rgb, vec3(2.2));')
      // Lacquered parts (aGloss: the car's paint and glass) are smooth and a little metallic
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.12, vGloss);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = 0.35 * vGloss;')
      .replace(
        '#include <aomap_fragment>',
        indoor
          ? `#include <aomap_fragment>
            reflectedLight.directDiffuse *= 0.15;
            reflectedLight.directSpecular *= 0.15;
            // The room's own light, shaded: a soft key from the ceiling lights (above and towards
            // the camera's side), a weaker bounce off the floor, and darker underneath
            {
              vec3 wn = inverseTransformDirection(normal, viewMatrix);
              float key = max(dot(wn, normalize(vec3(0.35, 1.0, 0.6))), 0.0);
              float side = max(dot(wn, normalize(vec3(-0.7, 0.2, 0.3))), 0.0);
              float under = smoothstep(0.0, -0.8, wn.y);
              float shade = 0.08 + 1.25 * key + 0.22 * side - 0.06 * under;
              totalEmissiveRadiance += diffuseColor.rgb * uIndoor * shade;
            }`
          : '#include <aomap_fragment>',
      );
  };
  m.customProgramCacheKey = () => (indoor ? 'storm-prop-in' : 'storm-prop');
  return m;
}

const FLAT_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/** A site screen (screen() in ../materials.js): it glows. Shares the drawing's texture and scroll. */
export function screenMaterial(src) {
  return new THREE.ShaderMaterial({
    uniforms: { map: src.uniforms.map, uReady: src.uniforms.uReady, uWin: src.uniforms.uWin ?? { value: new THREE.Vector2(0, 1) } },
    defines: { ...src.defines },
    vertexShader: FLAT_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform float uReady;
      uniform vec2 uWin;
      varying vec2 vUv;
      void main() {
        vec2 uv = vUv;
      #ifdef SCROLL
        uv.y = 1.0 - uWin.x - (1.0 - vUv.y) * uWin.y;
      #endif
        vec3 c = mix(vec3(0.17, 0.18, 0.2), texture2D(map, uv).rgb, uReady);
        gl_FragColor = vec4(pow(c, vec3(2.2)) * 1.3, 1.0);
      }`,
  });
}

/** A logo (logo() in ../materials.js): the artwork in its colour, cut out. */
export function logoMaterial(src) {
  return new THREE.ShaderMaterial({
    uniforms: { map: src.uniforms.map, uReady: src.uniforms.uReady, uColor: src.uniforms.uColor },
    defines: { ...src.defines },
    vertexShader: FLAT_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform float uReady;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        vec4 t = texture2D(map, vUv);
        float a = t.a * uReady;
        if (a < 0.01) discard;
      #ifdef FULL
        gl_FragColor = vec4(pow(t.rgb, vec3(2.2)) * 0.6, a);
      #else
        gl_FragColor = vec4(pow(uColor, vec3(2.2)) * 0.6, a);
      #endif
      }`,
    transparent: true,
    depthWrite: false,
  });
}
