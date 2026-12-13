import * as THREE from 'three';
import { NOISE, HAZE, FOG, ACCENT } from './glsl.js';
import { RING, BLOCK, KERB } from '../surroundings.js';

// The world round the tower, for the roof: a street grid running out to the horizon (with traffic
// and street lights after dark), a city built from tetrominoes (each building's footprint is one
// piece, and its lit windows come on a tetromino at a time), a downtown of towers, a broadcast
// mast, then fields and two ranges of mountains lost in the haze. All of it is three draw calls
// plus the ground, and none of it casts shadows.

const GRID = BLOCK; // street spacing; streets run along x = RING + GRID k, and the same in z (surroundings.js)
const NEAR = 100; // the camera's side of this box stays clear of the city's buildings
const CITY = 1060; // the city's edge; beyond it fields, with a highway every 200
const SPRAWL = 420; // low-rise out to here; then only the downtowns, far off
const CELL = 6; // a city building's footprint cell (a tetromino of 4 of them)
const CAM = new THREE.Vector2(52, 52); // where the roof shot looks from (world.js), roughly
const VIEW = Math.atan2(-1, -1); // and the way it looks

// Tetrominoes as cells in a 4 x 4 grid
const SHAPES = [
  [[0, 0], [1, 0], [2, 0], [3, 0]],
  [[0, 0], [1, 0], [0, 1], [1, 1]],
  [[0, 0], [1, 0], [2, 0], [1, 1]],
  [[1, 0], [2, 0], [0, 1], [1, 1]],
  [[0, 0], [1, 0], [1, 1], [2, 1]],
  [[0, 0], [1, 0], [2, 0], [2, 1]],
  [[0, 0], [1, 0], [2, 0], [0, 1]],
];

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The neighbourhood's footprints (building.js, cells of 2) as world rects, with a margin. */
function footprints(blocks, margin) {
  return blocks.map((b) => [b.x0 * 2 - margin, b.z0 * 2 - margin, (b.x0 + b.w) * 2 + margin, (b.z0 + b.d) * 2 + margin]);
}
const hits = (rects, x0, z0, x1, z1) => rects.some(([a0, b0, a1, b1]) => x0 < a1 && a0 < x1 && z0 < b1 && b0 < z1);

// ---------------------------------------------------------------- the ground

const GROUND = /* glsl */ `
#define GRID ${GRID.toFixed(1)}
#define NEAR ${NEAR.toFixed(1)}
#define CITY ${CITY.toFixed(1)}
#define HALF 3.0
#define WALK ${KERB.toFixed(2)}
#define RING ${RING.toFixed(1)}
uniform float uLamps;
uniform float uTime;
uniform float uWet;

// Is the grid street at c (running along the other axis) drawn at 'along'? All of them in the
// city (the neighbourhood stands inside the blocks), then only highways out in the country.
bool gridOn(float c, float along) {
  if (max(abs(c), abs(along)) < CITY) return true;
  return abs(mod(c - RING, 200.0)) < 1.0;
}
// Nearest street along one axis: returns (distance, along, position)
vec3 street(vec2 p, int axis) {
  float x = axis == 0 ? p.x : p.y;
  float along = axis == 0 ? p.y : p.x;
  float c = floor((x - RING) / GRID + 0.5) * GRID + RING;
  return gridOn(c, along) ? vec3(abs(x - c), along, c) : vec3(1e6, along, c);
}
float sH1(vec2 p) { return sHash12(p); }

// Traffic in one lane: returns (body, light) and the car's colour
vec2 traffic(float s, float along, float pos, float dir, out vec3 paint) {
  float lane = s * dir; // > 0: this lane
  float lat = abs(lane - 1.45);
  float t = along * dir + uTime * (5.0 + 2.0 * sH1(vec2(pos, dir)));
  float cell = floor(t / 11.0);
  float loc = t - cell * 11.0;
  float h = sH1(vec2(cell, pos * 1.7 + dir));
  paint = mix(vec3(0.5, 0.05, 0.04), vec3(0.05, 0.12, 0.35), step(0.5, fract(h * 13.0)));
  paint = mix(paint, vec3(0.6), step(0.75, fract(h * 29.0)));
  if (h < 0.6 || lane <= 0.0) return vec2(0.0);
  float body = step(lat, 0.75) * step(0.0, loc) * step(loc, 4.0);
  float head = step(lat, 0.7) * smoothstep(4.6, 4.0, loc) * step(3.7, loc);
  float tail = step(lat, 0.7) * step(0.0, loc) * step(loc, 0.25);
  float pool = exp(-pow((loc - 6.5) * 0.45, 2.0) - lat * lat * 1.2) * 0.25; // headlights on the road
  return vec2(body, head * 4.0 + pool - tail * 3.0); // negative: tail lights (red)
}

void groundSurface(vec2 p, vec3 w, out vec3 alb, out float rough, out vec3 emit) {
  emit = vec3(0.0);
  float box = max(abs(p.x), abs(p.y));
  vec3 sx = street(p, 0);
  vec3 sz = street(p, 1);
  float px = length(fwidth(p)); // world units per pixel: fades out detail that would shimmer
  float detail = 1.0 - smoothstep(0.4, 1.6, px);
  float grain = sFbm2(p * 0.35);
  float nearest = min(sx.x, sz.x);
  float night = uLamps;

  if (nearest < HALF) {
    // Carriageway
    alb = vec3(0.045, 0.047, 0.05) * (0.85 + 0.3 * grain);
    rough = 0.55;
    bool junction = sx.x < HALF && sz.x < HALF;
    vec3 st = sx.x < sz.x ? sx : sz;
    float s = sx.x < sz.x ? (p.x - sx.z) : (p.y - sz.z);
    if (!junction) {
      float dash = step(abs(s), 0.09) * step(fract(st.y / 4.0), 0.55);
      float edge = step(abs(abs(s) - 2.75), 0.06);
      alb = mix(alb, vec3(0.55, 0.5, 0.35), (dash + edge) * detail);
      // Traffic both ways
      vec3 paintA, paintB;
      vec2 a = traffic(s, st.y, st.z, 1.0, paintA);
      vec2 b = traffic(s, st.y, st.z, -1.0, paintB);
      vec2 tr = a + b;
      vec3 paint = a.x > 0.0 ? paintA : paintB;
      alb = mix(alb, paint, min(tr.x, 1.0) * detail);
      float lit = 0.25 + 1.2 * night;
      emit += (max(tr.y, 0.0) * vec3(1.0, 0.85, 0.6) + max(-tr.y, 0.0) * vec3(1.0, 0.05, 0.02)) * lit * detail;
      // Far off, the lanes become a soft stream of light
      emit += vec3(0.9, 0.6, 0.35) * 0.08 * lit * (1.0 - detail) * step(abs(s), 2.4);
    }
  } else if (nearest < WALK) {
    alb = vec3(0.13, 0.125, 0.12) * (0.85 + 0.3 * grain);
    rough = 0.75;
  } else if (box < 17.0) {
    alb = vec3(0.16, 0.15, 0.14) * (0.85 + 0.3 * grain); // the plaza
    rough = 0.7;
  } else if (box < CITY) {
    // City lots: concrete, and a park now and then
    vec2 blk = floor((p + 20.0) / GRID);
    float park = step(0.86, sH1(blk + 0.31)) * step(NEAR, box);
    alb = mix(vec3(0.07, 0.068, 0.065), vec3(0.03, 0.06, 0.02), park) * (0.75 + 0.5 * grain);
    rough = mix(0.8, 0.95, park);
  } else {
    // Fields, in a patchwork, then the lights of the villages after dark
    vec2 f = floor(p / 70.0 + sFbm2(p * 0.004) * 1.5);
    float k = sH1(f);
    alb = mix(vec3(0.05, 0.07, 0.025), vec3(0.11, 0.09, 0.04), k) * (0.75 + 0.5 * grain);
    alb = mix(alb, vec3(0.03, 0.05, 0.02), step(0.8, k));
    rough = 0.95;
    vec2 g = floor(p / 9.0);
    float town = smoothstep(0.55, 0.8, sFbm2(p * 0.006));
    float spot = step(1.0 - 0.25 * town, sH1(g + 0.7)) * step(length(fract(p / 9.0) - 0.5), 0.12);
    emit += vec3(1.0, 0.6, 0.3) * night * mix(spot * 6.0, town * 0.03, 1.0 - detail);
  }
  // Street lights: a pool of light on the road every 15 along both sides
  float lampD = 1e6;
  for (int a = 0; a < 2; a++) {
    vec3 st = a == 0 ? sx : sz;
    float s = abs((a == 0 ? p.x : p.y) - st.z);
    if (st.x > WALK + 1.0) continue;
    float l = st.y - floor(st.y / 15.0 + 0.5) * 15.0;
    lampD = min(lampD, l * l + pow(s - HALF - 0.6, 2.0));
  }
  emit += vec3(1.0, 0.62, 0.3) * night * (exp(-lampD * 0.12) * 0.35 + step(lampD, 0.09) * 8.0 * detail);
  // Wet after the rain: darker and glossier
  alb *= mix(1.0, 0.55, uWet);
  rough = mix(rough, 0.1, uWet * 0.8);
}
`;

export function groundMaterial(U) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCW;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvCW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vCW;\n${NOISE}\n${HAZE}\n${FOG}\n${GROUND}`)
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\nvec3 gAlb; float gRough; vec3 gEmit;\ngroundSurface(vCW.xz, vCW, gAlb, gRough, gEmit);\ndiffuseColor.rgb = gAlb;',
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = gRough;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gEmit;')
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = applyFog(gl_FragColor.rgb, vCW);');
  };
  m.customProgramCacheKey = () => 'storm-ground';
  return m;
}

// ---------------------------------------------------------------- the city

const FACADE = /* glsl */ `
// Facade: windows on a 2 x 2 grid (aligned with the neighbourhood's cells), each well inside
// its cell. Lights come on a tetromino at a time: the cells are grouped 4 x 4, and in each group
// one piece's worth of windows may be lit.
int sMask(int k) {
  if (k == 0) return 0x00F0; // I
  if (k == 1) return 0x0660; // O
  if (k == 2) return 0x0270; // T
  if (k == 3) return 0x0360; // S
  if (k == 4) return 0x0630; // Z
  if (k == 5) return 0x0470; // J
  return 0x0170; // L
}
`;

export function cityMaterial(U) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec2 aCity;\nvarying vec2 vCity;\nvarying vec3 vCW;\nvarying vec3 vCN;',
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        mat4 cM = modelMatrix * instanceMatrix;
        vCW = (cM * vec4(transformed, 1.0)).xyz;
        vCN = normalize(mat3(cM) * objectNormal);
        vCity = aCity;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nuniform float uTime;\nuniform float uWindows;\nuniform float uLamps;\nuniform float uWet;\nvarying vec2 vCity;\nvarying vec3 vCW;\nvarying vec3 vCN;\n${NOISE}\n${HAZE}\n${FOG}\n${ACCENT}\n${FACADE}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 cAlb; float cRough = 0.85; float cMetal = 0.0; vec3 cEmit = vec3(0.0);
        float kind = vCity.x;   // 0: building, 1: steel (spires, the mast), 2: aviation light
        float seed = vCity.y;
        float grain = sNoise3(vCW * 0.7);
        if (kind > 1.5) {
          cAlb = vec3(0.2, 0.0, 0.0);
          float blink = pow(max(0.0, sin(uTime * 2.4 + seed * 40.0)), 6.0);
          cEmit = vec3(1.0, 0.05, 0.02) * (1.5 + 10.0 * uLamps) * (0.2 + 0.8 * blink);
        } else if (kind > 0.5) {
          cAlb = vec3(0.35, 0.36, 0.38) * (0.8 + 0.3 * grain);
          cRough = 0.45; cMetal = 0.7;
          // Red and white bands, like a real mast
          cAlb = mix(cAlb, vec3(0.45, 0.06, 0.04), step(0.5, fract(vCW.y / 24.0)) * step(0.85, seed));
        } else {
          bool glassy = seed < 0.3;
          vec3 conc = mix(vec3(0.3, 0.29, 0.27), vec3(0.22, 0.17, 0.14), fract(seed * 7.3));
          // Now and then a building painted in one of the floors' colours (muted further)
          if (!glassy && fract(seed * 71.0) < 0.07) conc = mix(conc, accentPaint(seed * 131.0), 0.75);
          cAlb = glassy ? vec3(0.05, 0.065, 0.08) : conc * (0.8 + 0.3 * grain);
          cRough = glassy ? 0.2 : 0.85;
          cMetal = glassy ? 0.5 : 0.0;
          if (abs(vCN.y) < 0.5) {
            float u = abs(vCN.x) > 0.5 ? vCW.z : vCW.x;
            vec2 g = vec2(u, vCW.y) * 0.5;
            vec2 f = abs(fract(g) - 0.5);
            vec2 aa = fwidth(g);
            vec2 size = glassy ? vec2(0.42, 0.36) : vec2(0.2, 0.24);
            vec2 wv = 1.0 - smoothstep(size - aa, size + aa, f);
            float win = wv.x * wv.y;
            float area = 4.0 * size.x * size.y;
            float far = smoothstep(0.3, 0.7, max(aa.x, aa.y)); // too small to draw: use the average
            float face = sign(vCN.x) * 3.0 + sign(vCN.z) * 5.0;
            vec2 cell = floor(g);
            vec2 grp = floor(cell / 4.0);
            vec2 loc = cell - grp * 4.0;
            float hg = sHash13(vec3(grp, face + seed * 31.0));
            if (fract(hg * 7.0) > 0.5) loc.x = 3.0 - loc.x;
            if (fract(hg * 13.0) > 0.5) loc.y = 3.0 - loc.y;
            int bit = int(loc.y) * 4 + int(loc.x);
            float on = float((sMask(int(fract(hg * 3.7) * 7.0)) >> bit) & 1);
            on *= step(1.0 - uWindows, sHash13(vec3(grp, face + seed * 17.0 + 0.5)));
            vec3 lamp = mix(vec3(1.0, 0.6, 0.28), vec3(0.65, 0.78, 1.0), step(0.75, fract(hg * 23.0)));
            float near = mix(win, area, far);
            cAlb = mix(cAlb, vec3(0.012, 0.014, 0.018), near * 0.9);
            cRough = mix(cRough, 0.1, near);
            cEmit = lamp * (on * win * (1.0 - far) + far * area * uWindows * 0.25) * 1.6;
            // Shopfronts at street level on some: a fascia in one of the floors' colours over a
            // shop window, lit after dark
            if (!glassy && fract(seed * 53.0) < 0.28 && vCW.y < 2.6) {
              vec3 paint = accentPaint(seed * 211.0);
              float fascia = step(2.0, vCW.y);
              float shopWin = step(0.25, vCW.y) * (1.0 - fascia);
              cAlb = mix(conc * (0.8 + 0.3 * grain), paint, fascia);
              cAlb = mix(cAlb, vec3(0.02), shopWin);
              cRough = mix(0.6, 0.1, shopWin);
              cEmit = vec3(1.0, 0.72, 0.42) * shopWin * (0.12 + 1.1 * uLamps) + paint * fascia * 0.6 * uLamps;
            }
          } else {
            cAlb *= 0.6; // roofs
          }
        }
        cAlb *= mix(1.0, 0.6, uWet * step(0.5, vCN.y));
        diffuseColor.rgb = cAlb;`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = cRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = cMetal;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += cEmit;')
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = applyFog(gl_FragColor.rgb, vCW);');
  };
  m.customProgramCacheKey = () => 'storm-city';
  return m;
}

/** Lays out the city as boxes: [x, z, w, d, h, y0, kind, seed]. */
function layoutCity(rects, small) {
  const r = rng(77);
  const boxes = [];
  const add = (x, z, w, d, h, y0 = 0, kind = 0, seed = r()) => boxes.push([x, z, w, d, h, y0, kind, seed]);
  const at = (ang, dist) => new THREE.Vector2(CAM.x + Math.cos(VIEW + ang) * dist, CAM.y + Math.sin(VIEW + ang) * dist);
  const downtown = [at(-0.28, 820), at(0.3, 980)];
  const reach = small ? 300 : SPRAWL;
  const n = Math.floor((CITY - 20) / GRID);
  const light = (x, y, z, s = 0.9) => add(x, z, s, s, s, y, 2);

  for (let i = -n; i <= n; i++) {
    for (let j = -n; j <= n; j++) {
      const bx = i * GRID;
      const bz = j * GRID;
      const box = Math.max(Math.abs(bx), Math.abs(bz));
      if (box < GRID) continue; // the tower's own block
      if (bx + bz > -10 && box < NEAR + 20) continue; // between the camera and the tower
      let gloom = 0;
      for (const p of downtown) gloom = Math.max(gloom, Math.exp(-((bx - p.x) ** 2 + (bz - p.y) ** 2) / (2 * 90 * 90)));
      if (box > reach && gloom < 0.12) continue;
      if (r() < 0.2) continue; // a square or a car park
      // Fill a 4 x 4 grid of cells with tetrominoes; each one is a building
      const used = new Set();
      const tries = box < NEAR + 60 ? 3 : 5 + Math.round(gloom * 3);
      for (let t = 0; t < tries; t++) {
        const shape = SHAPES[Math.floor(r() * SHAPES.length)];
        const rot = Math.floor(r() * 4);
        let cells = shape.map(([x, y]) => {
          for (let k = 0; k < rot; k++) [x, y] = [y, -x];
          return [x, y];
        });
        const mx = Math.min(...cells.map((c) => c[0]));
        const my = Math.min(...cells.map((c) => c[1]));
        const span = Math.max(...cells.map((c) => c[0] - mx));
        const spanY = Math.max(...cells.map((c) => c[1] - my));
        const ox = Math.floor(r() * (4 - span));
        const oy = Math.floor(r() * (4 - spanY));
        cells = cells.map(([x, y]) => [x - mx + ox, y - my + oy]);
        if (cells.some(([x, y]) => used.has(x * 4 + y))) continue;
        const world = cells.map(([x, y]) => [bx - 12 + x * CELL + CELL / 2, bz - 12 + y * CELL + CELL / 2]);
        if (world.some(([x, z]) => hits(rects, x - CELL / 2, z - CELL / 2, x + CELL / 2, z + CELL / 2))) continue;
        cells.forEach(([x, y]) => used.add(x * 4 + y));
        // Heights: low out here, rising into the downtowns; keep the near ones low
        // Heights: low-rise below the camera's eye line (the tower stays the tallest thing near),
        // rising into the downtowns on the skyline
        const out = THREE.MathUtils.smoothstep(box, NEAR, SPRAWL);
        let h = 2 * Math.floor(2 + r() * (3 + 6 * out) + r() * r() * 5 * out);
        h += 2 * Math.floor((gloom * (34 + r() * 62)) / 2);
        const seed = gloom > 0.5 && r() < 0.6 ? r() * 0.3 : r(); // downtown: mostly glass
        for (const [x, z] of world) add(x, z, CELL, CELL, h, 0, 0, seed);
        // The tall ones get a crown and a spire, with a light on top
        if (h > 52) {
          const [x, z] = world[Math.floor(r() * 4)];
          const ch = 2 * Math.floor(4 + r() * 8);
          add(x, z, 4, 4, ch, h, 0, seed);
          const sh = 6 + r() * 14;
          add(x, z, 0.5, 0.5, sh, h + ch, 1, r() * 0.8);
          light(x, h + ch + sh, z);
        }
      }
    }
  }

  // A broadcast mast on the skyline: banded steel, a pod, aviation lights up its length
  const m = at(0.2, 900);
  [m.x, m.y] = [Math.round(m.x / 2) * 2, Math.round(m.y / 2) * 2];
  add(m.x, m.y, 6, 6, 4, 0, 1, 0.9);
  add(m.x, m.y, 2.6, 2.6, 100, 4, 1, 0.9);
  add(m.x, m.y, 1.8, 1.8, 20, 104, 1, 0.9);
  add(m.x, m.y, 9, 9, 2, 80, 1, 0.2);
  add(m.x, m.y, 7, 7, 5, 82, 1, 0.2);
  add(m.x, m.y, 0.6, 0.6, 30, 124, 1, 0.9);
  for (const y of [40, 74, 124, 154]) light(m.x, y, m.y, 1.4);
  return boxes;
}

function buildCityMesh(U, rects, small) {
  const boxes = layoutCity(rects, small);
  const geom = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const mesh = new THREE.InstancedMesh(geom, cityMaterial(U), boxes.length);
  const attr = new Float32Array(boxes.length * 2);
  const mtx = new THREE.Matrix4();
  boxes.forEach(([x, z, w, d, h, y0, kind, seed], i) => {
    mtx.makeScale(w, h, d).setPosition(x, y0, z);
    mesh.setMatrixAt(i, mtx);
    attr[i * 2] = kind;
    attr[i * 2 + 1] = seed;
  });
  geom.setAttribute('aCity', new THREE.InstancedBufferAttribute(attr, 2));
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  return mesh;
}

// ---------------------------------------------------------------- the horizon

function noise1(seed) {
  const r = rng(seed);
  const v = Array.from({ length: 256 }, r);
  return (x) => {
    const i = Math.floor(x);
    const f = x - i;
    const u = f * f * (3 - 2 * f);
    return v[i & 255] * (1 - u) + v[(i + 1) & 255] * u;
  };
}

/** A ring of mountains: radius, height, seed; snow above `snow` (0..1 of the height). */
function range(radius, height, seed, { snow = 2, rock = [0.06, 0.065, 0.07] } = {}) {
  const n = noise1(seed);
  const SEG = 720;
  const ROWS = 10;
  const pos = [];
  const col = [];
  const idx = [];
  for (let i = 0; i <= SEG; i++) {
    const a = (i / SEG) * Math.PI * 2;
    const x = (i / SEG) * 64;
    // Ridged: sharp peaks
    let ridge = 0;
    let amp = 1;
    let fr = 1;
    for (let o = 0; o < 4; o++) {
      ridge += (1 - Math.abs(n(x * fr + o * 17) * 2 - 1)) * amp;
      amp *= 0.5;
      fr *= 2.1;
    }
    const peak = Math.pow(ridge / 1.875, 2.2) * height;
    for (let k = 0; k <= ROWS; k++) {
      const t = k / ROWS; // foot to ridge
      const rr = radius - 260 * (1 - t);
      const jitter = n(x * 9 + k * 3.1) * 0.1 * (1 - t);
      const y = peak * Math.pow(t, 1.6) * (1 - jitter) - 2;
      pos.push(Math.cos(a) * rr, y, Math.sin(a) * rr);
      const s = THREE.MathUtils.smoothstep(y / height, snow, snow + 0.12);
      col.push(...rock.map((c) => c + (0.75 - c) * s));
    }
  }
  for (let i = 0; i < SEG; i++) {
    for (let k = 0; k < ROWS; k++) {
      const a = i * (ROWS + 1) + k;
      const b = a + ROWS + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function horizonMaterial(U) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCW;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvCW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vCW;\n${NOISE}\n${HAZE}\n${FOG}`)
      // A floor on the haze, so even a clear day keeps the mountains soft and blue with distance
      .replace(
        '#include <fog_fragment>',
        `vec3 hv = normalize(vCW - cameraPosition);
        gl_FragColor.rgb = applyFog(gl_FragColor.rgb, vCW);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor(hv), smoothstep(800.0, 2600.0, length(vCW.xz)) * 0.55);`,
      );
  };
  m.customProgramCacheKey = () => 'storm-horizon';
  return m;
}

/**
 * Builds the surroundings into `scene`. layout.blocks: the neighbourhood (building.js).
 * Returns the far distance the camera needs.
 */
export function buildCity(scene, U, layout, { small = false } = {}) {
  const rects = footprints(layout.blocks ?? [], 3);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), groundMaterial(U));
  ground.position.y = -0.05;
  ground.receiveShadow = true;
  ground.raycast = () => {};
  scene.add(ground);

  scene.add(buildCityMesh(U, rects, small));

  const hills = new THREE.Mesh(range(1300, 90, 3, { rock: [0.035, 0.05, 0.03] }), horizonMaterial(U));
  const peaks = new THREE.Mesh(range(2600, 420, 9, { snow: 0.62 }), horizonMaterial(U));
  peaks.rotation.y = 0.7;
  for (const m of [hills, peaks]) {
    m.raycast = () => {};
    m.frustumCulled = false;
    scene.add(m);
  }
  return 3200;
}
