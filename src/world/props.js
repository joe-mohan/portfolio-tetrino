import * as THREE from 'three';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import { rgb } from './rng.js';

// Props for the floor scenes, built from simple primitives. Boxes get softly rounded edges,
// curved parts are smooth-shaded with enough segments to read as round, and organic shapes
// (foliage, clouds) are lumpy displaced spheres. Every factory returns one merged geometry
// (normals, vertex colours, aBary so the watercolour look can pool pigment on hard creases).
// Props face +z, stand on y = 0 and are centred on x/z unless noted; wall props have their
// back at z = 0.

export const GOLD = '#e0a526';
export const SILVER = '#b4bcc6';
export const BRONZE = '#b8733a';

const UP = new THREE.Vector3(0, 1, 0);
const clampSeg = (seg) => (seg <= 4 ? seg : Math.min(24, Math.max(12, seg * 2)));

export class Shape {
  parts = [];

  add(geom, colour, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, faceted = false, gloss = 0 } = {}) {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
      new THREE.Vector3(sx, sy, sz),
    );
    geom.applyMatrix4(m);
    this.parts.push({ geom, colour, faceted, gloss });
    return this;
  }
  /**
   * A smooth surface from a function of (u, v) in 0..1 (nu x nv quads) to [x, y, z], or
   * [x, y, z, colour, gloss] to paint it per vertex (then pass c = null). With `ring`, v wraps round.
   */
  surface(nu, nv, fn, c, { ring = true, ...o } = {}) {
    const pos = [];
    const col = [];
    const gl = [];
    for (let i = 0; i <= nu; i++) {
      for (let j = 0; j <= nv; j++) {
        const [x, y, z, vc, vg] = fn(i / nu, ring ? (j % nv) / nv : j / nv);
        pos.push(x, y, z);
        if (c === null) {
          col.push(...rgb(vc));
          gl.push(vg ?? o.gloss ?? 0);
        }
      }
    }
    const idx = [];
    const at = (i, j) => i * (nv + 1) + j;
    for (let i = 0; i < nu; i++) {
      // Wound so the outside faces out when v runs anticlockwise seen from +z
      for (let j = 0; j < nv; j++) idx.push(at(i, j), at(i + 1, j + 1), at(i + 1, j), at(i, j), at(i, j + 1), at(i + 1, j + 1));
    }
    let g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (c === null) {
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setAttribute('aGloss', new THREE.Float32BufferAttribute(gl, 1));
    }
    g.setIndex(idx);
    if (ring) g = mergeVertices(g, 1e-5); // weld the seam so it shades smoothly across
    g.computeVertexNormals();
    return this.add(g, c, o);
  }
  /** Box standing on its base, edges softly rounded (tiny boxes stay sharp). */
  box(w, h, d, c, o) {
    const m = Math.min(w, h, d);
    const g = m >= 0.1 ? new RoundedBoxGeometry(w, h, d, 1, Math.min(0.035, m * 0.18)) : new THREE.BoxGeometry(w, h, d);
    return this.add(g.translate(0, h / 2, 0), c, o);
  }
  /** Cylinder / frustum standing on its base. Low counts (4 or less) stay faceted on purpose. */
  cyl(rTop, rBottom, h, seg, c, o) {
    return this.add(new THREE.CylinderGeometry(rTop, rBottom, h, clampSeg(seg)).translate(0, h / 2, 0), c, { faceted: seg <= 4, ...o });
  }
  cone(r, h, seg, c, o) {
    return this.add(new THREE.ConeGeometry(r, h, clampSeg(seg)).translate(0, h / 2, 0), c, { faceted: seg <= 4, ...o });
  }
  /** Smooth ball, centred on its position. (`detail` is kept for old call sites.) */
  ball(r, _detail, c, o) {
    const w = r < 0.07 ? 8 : r < 0.2 ? 12 : 18;
    return this.add(new THREE.SphereGeometry(r, w, Math.round(w * 0.67)), c, o);
  }
  /** Part of a sphere: a cap from the top down to `theta` radians (hair, domes). */
  cap(r, theta, c, o) {
    return this.add(new THREE.SphereGeometry(r, 16, 8, 0, Math.PI * 2, 0, theta), c, o);
  }
  /** Lumpy organic ball (foliage, clouds): a sphere pushed in and out by smooth noise. */
  blob(r, c, { rough = 0.22, seed = 1, ...o } = {}) {
    let g = new THREE.IcosahedronGeometry(r, 2);
    g.deleteAttribute('normal');
    g.deleteAttribute('uv');
    g = mergeVertices(g);
    const p = g.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      const n =
        Math.sin(v.x * 3.1 + seed) * Math.sin(v.y * 2.7 + seed * 1.7) * Math.sin(v.z * 3.3 + seed * 0.6) +
        0.5 * Math.sin(v.x * 7.3 + seed * 2.1) * Math.sin(v.y * 6.1 - seed) * Math.sin(v.z * 6.9 + seed * 1.3);
      v.multiplyScalar(r * (1 + rough * n));
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    return this.add(g, c, o);
  }
  /**
   * A side profile (points [z, y], drawn as a THREE.Shape by `draw`) extruded across x, `w`
   * wide and centred, with rounded edges. Smooth where the profile curves, crisp at corners.
   */
  profile(draw, w, c, { bevel = 0.06, ...o } = {}) {
    const shape = new THREE.Shape();
    draw(shape);
    let g = new THREE.ExtrudeGeometry(shape, { depth: w - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 16 });
    g.rotateY(-Math.PI / 2).translate(w / 2 - bevel, 0, 0);
    g.deleteAttribute('uv');
    g = toCreasedNormals(g, 0.6);
    return this.add(g, c, o);
  }
  /** Revolved profile: points are [radius, height] from the bottom up. */
  lathe(points, seg, c, o) {
    return this.add(new THREE.LatheGeometry(points.map(([r, h]) => new THREE.Vector2(r, h)), seg), c, o);
  }
  /** A rounded limb from point a to point b, radius ra at a and rb at b, with a ball joint at b. */
  limb(a, b, ra, rb, c, { joint = true } = {}) {
    const A = new THREE.Vector3(...a);
    const B = new THREE.Vector3(...b);
    const dir = B.clone().sub(A);
    const len = dir.length();
    const g = new THREE.CylinderGeometry(rb, ra, len, 12, 1, true).translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()));
    g.translate(A.x, A.y, A.z);
    this.parts.push({ geom: g, colour: c, faceted: false });
    if (joint) this.ball(rb, 0, c, { x: B.x, y: B.y, z: B.z });
    return this;
  }

  build() {
    const glossy = this.parts.some((p) => p.gloss > 0);
    const geoms = this.parts.map(({ geom, colour, faceted, gloss }) => {
      let g = geom.index ? geom.toNonIndexed() : geom;
      if (g.attributes.uv) g.deleteAttribute('uv');
      if (g.attributes.uv1) g.deleteAttribute('uv1');
      if (faceted || !g.attributes.normal) g.computeVertexNormals(); // non-indexed: flat facets
      const n = g.attributes.position.count;
      if (colour !== null) {
        const [r, gr, b] = rgb(colour);
        const j = 1 + (Math.random() - 0.5) * 0.06; // slight variation per part, like mixed paint
        const col = new Float32Array(n * 3);
        const rgbJ = [r * j, gr * j, b * j].map((v) => Math.min(1, v));
        for (let i = 0; i < n; i++) col.set(rgbJ, i * 3);
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      }
      // How shiny each part is (only stored for shapes with something glossy: the gloss material)
      if (glossy && !g.attributes.aGloss) g.setAttribute('aGloss', new THREE.BufferAttribute(new Float32Array(n).fill(gloss), 1));
      if (!glossy && g.attributes.aGloss) g.deleteAttribute('aGloss');
      return g;
    });
    const merged = mergeGeometries(geoms);
    addBary(merged);
    return merged;
  }
}

/**
 * Barycentric coords per triangle; edges between nearly coplanar triangles (under about 35
 * degrees, so smooth curves count) are switched off, leaving only real creases.
 */
function addBary(g) {
  const pos = g.attributes.position.array;
  const n = pos.length / 3;
  const bary = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) bary[i * 3 + (i % 3)] = 1;

  // Weld vertices by quantised position (numeric keys: much faster than strings)
  const ids = new Int32Array(n);
  const weld = new Map();
  for (let i = 0; i < n; i++) {
    const k = Math.round(pos[i * 3] * 1000) * 73856093 + Math.round(pos[i * 3 + 1] * 1000) * 19349663 + Math.round(pos[i * 3 + 2] * 1000) * 83492791;
    let id = weld.get(k);
    if (id === undefined) weld.set(k, (id = weld.size));
    ids[i] = id;
  }
  // Face normals
  const tris = n / 3;
  const nrm = new Float32Array(tris * 3);
  for (let t = 0; t < tris; t++) {
    const a = t * 9;
    const ux = pos[a + 3] - pos[a], uy = pos[a + 4] - pos[a + 1], uz = pos[a + 5] - pos[a + 2];
    const vx = pos[a + 6] - pos[a], vy = pos[a + 7] - pos[a + 1], vz = pos[a + 8] - pos[a + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const l = Math.hypot(cx, cy, cz) || 1;
    nrm[t * 3] = cx / l;
    nrm[t * 3 + 1] = cy / l;
    nrm[t * 3 + 2] = cz / l;
  }
  // Pair up triangles across each edge; switch the edge off where they are nearly coplanar
  const open = new Map(); // edge key -> t * 3 + k of the first triangle seen
  const W = weld.size + 1;
  for (let t = 0; t < tris; t++) {
    for (let k = 0; k < 3; k++) {
      const a1 = ids[t * 3 + ((k + 1) % 3)];
      const a2 = ids[t * 3 + ((k + 2) % 3)];
      const ek = a1 < a2 ? a1 * W + a2 : a2 * W + a1;
      const other = open.get(ek);
      if (other === undefined) {
        open.set(ek, t * 3 + k);
        continue;
      }
      open.delete(ek);
      const t2 = (other / 3) | 0;
      const k2 = other % 3;
      if (nrm[t * 3] * nrm[t2 * 3] + nrm[t * 3 + 1] * nrm[t2 * 3 + 1] + nrm[t * 3 + 2] * nrm[t2 * 3 + 2] < 0.82) continue;
      for (let j = 0; j < 3; j++) {
        bary[(t * 3 + j) * 3 + k] += 1;
        bary[(t2 * 3 + j) * 3 + k2] += 1;
      }
    }
  }
  g.setAttribute('aBary', new THREE.BufferAttribute(bary, 3));
}

const cache = new Map();
const memo = (name, fn) => (...args) => {
  const k = name + JSON.stringify(args);
  if (!cache.has(k)) cache.set(k, fn(...args));
  return cache.get(k);
};
/** Marks a prop factory as wall-mounted (geometry.userData.wall), so exhibit.js can leave it out. */
const wallProp = (fn) => (...args) => {
  const g = fn(...args);
  g.userData.wall = true;
  return g;
};

// ---------- People and nature ----------

/**
 * A human figure with real proportions (about 1.75 tall, head 1/7.5 of the height): jointed
 * limbs, shaped torso, hands and shoes, no facial features (like an architect's scale figure).
 * pose: 'stand' | 'armsUp' | 'mocap'. Mirrors left/right with `lean`.
 */
function figure(s, { shirt, skin, hair, legs, shoes = '#3a3632', style = 'short', hat = null, hatColour = '#f4f1ea', apron = null, pose = 'stand', sleeves = 'long', stride = 0.06 }) {
  // Legs: hip -> knee -> ankle, one foot a little forward (contrapposto)
  for (const side of [-1, 1]) {
    const fwd = side > 0 ? stride : -stride * 0.4;
    const spread = pose === 'mocap' ? 0.07 : 0;
    const hip = [side * 0.088, 0.9, 0];
    const knee = [side * (0.092 + spread * 0.5), 0.49, fwd * 0.6 + 0.012];
    const ankle = [side * (0.09 + spread), 0.09, fwd];
    s.limb(hip, knee, 0.078, 0.056, legs);
    s.limb(knee, ankle, 0.054, 0.038, legs, { joint: false });
    s.box(0.085, 0.06, 0.22, shoes, { x: ankle[0], y: 0, z: ankle[2] + 0.045 });
    s.ball(0.045, 0, shoes, { x: ankle[0], y: 0.045, z: ankle[2] + 0.12, sy: 0.6 });
  }
  // Pelvis and torso: a revolved profile, flattened front to back
  s.ball(0.155, 0, legs, { y: 0.92, sy: 0.55, sz: 0.68 });
  s.lathe([[0.15, 0], [0.152, 0.08], [0.138, 0.2], [0.152, 0.32], [0.172, 0.42], [0.17, 0.5], [0.13, 0.555], [0.06, 0.585], [0.04, 0.59]], 16, shirt, { y: 0.88, sz: 0.62 });
  if (apron) {
    s.box(0.3, 0.62, 0.025, apron, { y: 0.42, z: 0.105 });
    s.box(0.22, 0.3, 0.025, apron, { y: 1.04, z: 0.1, rx: -0.05 });
  }
  // Arms: shoulder -> elbow -> wrist, then the hand
  const arms = {
    stand: (side) => [[side * 0.19, 1.4, -0.005], [side * 0.235, 1.12, -0.03], [side * 0.245, 0.86, 0.04]],
    armsUp: (side) => [[side * 0.19, 1.41, 0], [side * 0.32, 1.66, 0.02], [side * 0.38, 1.94, 0.05]],
    mocap: (side) => (side < 0 ? [[-0.19, 1.41, 0], [-0.45, 1.5, 0.02], [-0.7, 1.62, 0.08]] : [[0.19, 1.4, 0], [0.27, 1.15, 0.08], [0.3, 0.95, 0.3]]),
  }[pose];
  for (const side of [-1, 1]) {
    const [sh, el, wr] = arms(side);
    s.ball(0.062, 0, shirt, { x: sh[0], y: sh[1], z: sh[2] });
    s.limb(sh, el, 0.058, 0.046, shirt);
    s.limb(el, wr, 0.044, 0.034, sleeves === 'short' ? skin : shirt, { joint: false });
    const d = new THREE.Vector3(...wr).sub(new THREE.Vector3(...el)).normalize();
    s.ball(0.042, 0, skin, { x: wr[0] + d.x * 0.06, y: wr[1] + d.y * 0.06, z: wr[2] + d.z * 0.06, sx: 0.7, sy: 1.3 });
  }
  // Neck and head (with a hint of a nose so you can tell which way it faces)
  s.cyl(0.044, 0.05, 0.11, 10, skin, { y: 1.44 });
  s.ball(0.102, 0, skin, { y: 1.62, z: 0.005, sy: 1.18, sz: 1.05 });
  s.ball(0.02, 0, skin, { y: 1.6, z: 0.105, sy: 1.4 });
  if (!hat) {
    s.cap(0.112, 1.55, hair, { y: 1.635, z: -0.012, rx: -0.38, sy: 1.12 });
    if (style === 'long') s.lathe([[0.1, 0], [0.12, 0.12], [0.115, 0.26], [0.085, 0.3]], 14, hair, { y: 1.36, z: -0.04, sz: 0.62 });
    if (style === 'bun') s.ball(0.06, 0, hair, { y: 1.75, z: -0.1 });
  }
  if (hat === 'helmet') {
    s.ball(0.138, 0, hatColour, { y: 1.64, sy: 1.08 });
    s.box(0.2, 0.07, 0.06, '#2f3a4a', { y: 1.6, z: 0.105 });
  }
  if (hat === 'toque') {
    s.cyl(0.11, 0.105, 0.17, 12, '#fbfaf6', { y: 1.69 });
    s.blob(0.14, '#fbfaf6', { y: 1.9, sy: 0.62, rough: 0.12, seed: 3 });
  }
}

export const person = memo('person', ({ shirt = '#e4572e', skin = '#e0b48a', hair = '#3b2a20', legs = '#3d4a5c', armsUp = false, hat = null, hatColour = '#f4f1ea', apron = null, style = 'short' } = {}) => {
  const s = new Shape();
  figure(s, { shirt, skin, hair, legs, hat, hatColour, apron, style, pose: armsUp ? 'armsUp' : 'stand', sleeves: style === 'long' ? 'short' : 'long' });
  return s.build();
});

export const tree = memo('tree', (h = 1) => {
  const s = new Shape();
  s.cyl(0.08 * h, 0.17 * h, 1.7 * h, 8, '#7a5a3c');
  s.limb([0, 1.2 * h, 0], [0.45 * h, 1.85 * h, 0.1 * h], 0.07 * h, 0.04 * h, '#7a5a3c', { joint: false });
  s.blob(0.95 * h, '#6f9f55', { y: 2.0 * h, sy: 0.85, seed: 1 });
  s.blob(0.7 * h, '#86b463', { y: 2.55 * h, x: 0.2 * h, z: 0.1 * h, sy: 0.85, seed: 2 });
  s.blob(0.6 * h, '#7aa95c', { y: 2.15 * h, x: 0.65 * h, z: -0.2 * h, sy: 0.8, seed: 3 });
  s.blob(0.55 * h, '#93bf6c', { y: 2.3 * h, x: -0.55 * h, z: 0.25 * h, sy: 0.8, seed: 4 });
  return s.build();
});

export const bush = memo('bush', (c = '#6f9f55') => {
  const s = new Shape();
  s.blob(0.55, c, { y: 0.38, sy: 0.75, seed: 5 });
  s.blob(0.42, '#88b866', { x: 0.45, y: 0.3, z: 0.1, sy: 0.75, seed: 6 });
  s.blob(0.36, '#7aa95c', { x: -0.38, y: 0.26, z: 0.15, sy: 0.75, seed: 7 });
  return s.build();
});

export const plant = memo('plant', (tall = false) => {
  const s = new Shape();
  s.lathe([[0, 0], [0.2, 0], [0.24, 0.05], [0.29, 0.4], [0.31, 0.45], [0.28, 0.45], [0.26, 0.42], [0, 0.42]], 16, '#c4704a');
  if (tall) {
    s.limb([0, 0.4, 0], [0.05, 1.3, 0], 0.04, 0.03, '#6b5a3c', { joint: false });
    s.blob(0.42, '#5d9b4f', { y: 1.5, sy: 1.15, seed: 8 });
    s.blob(0.32, '#79b562', { y: 1.95, x: 0.1, seed: 9 });
    s.blob(0.26, '#5d9b4f', { y: 1.2, x: -0.25, z: 0.1, seed: 10 });
  } else {
    s.blob(0.36, '#5d9b4f', { y: 0.75, sy: 1.05, seed: 11 });
    s.blob(0.26, '#79b562', { y: 1.05, x: 0.1, seed: 12 });
  }
  return s.build();
});

export const squirrel = memo('squirrel', () => {
  const s = new Shape();
  s.ball(0.28, 0, '#9a5b2e', { y: 0.32, sy: 1.2 });
  s.ball(0.19, 0, '#a8683a', { y: 0.72, z: 0.12 });
  s.cone(0.06, 0.16, 4, '#7a4522', { x: -0.09, y: 0.84, z: 0.08 });
  s.cone(0.06, 0.16, 4, '#7a4522', { x: 0.09, y: 0.84, z: 0.08 });
  s.ball(0.04, 0, '#2a2622', { y: 0.72, z: 0.31 });
  s.ball(0.21, 0, '#b8763f', { y: 0.35, z: -0.32 });
  s.ball(0.23, 0, '#b8763f', { y: 0.68, z: -0.46 });
  s.ball(0.2, 0, '#c4844a', { y: 0.98, z: -0.36 });
  return s.build();
});

// ---------- Awards and rewards ----------

export const trophy = memo('trophy', (metal = GOLD) => {
  const s = new Shape();
  s.box(0.38, 0.14, 0.38, '#4b3a2e');
  s.cyl(0.05, 0.08, 0.22, 6, metal, { y: 0.14 });
  s.cyl(0.24, 0.09, 0.34, 7, metal, { y: 0.36 });
  s.box(0.07, 0.18, 0.06, metal, { x: -0.27, y: 0.48 });
  s.box(0.07, 0.18, 0.06, metal, { x: 0.27, y: 0.48 });
  return s.build();
});

/** Three steps: 2nd at x = -1.3 (0.8 high), 1st at 0 (1.2 high), 3rd at 1.3 (0.5 high). */
export const podium = memo('podium', () => {
  const s = new Shape();
  s.box(1.3, 1.2, 1.3, '#efe9df');
  s.box(1.3, 0.8, 1.3, '#e4ddd1', { x: -1.3 });
  s.box(1.3, 0.5, 1.3, '#e4ddd1', { x: 1.3 });
  return s.build();
});

export const chest = memo('chest', () => {
  const s = new Shape();
  s.box(0.9, 0.5, 0.6, '#8b5a2b');
  s.box(0.94, 0.24, 0.64, '#a26c37', { y: 0.5 });
  s.box(0.12, 0.76, 0.66, GOLD);
  s.box(0.16, 0.16, 0.05, GOLD, { y: 0.42, z: 0.33 });
  return s.build();
});

export const coins = memo('coins', () => {
  const s = new Shape();
  for (let i = 0; i < 5; i++) s.cyl(0.14, 0.14, 0.05, 7, GOLD, { y: i * 0.055, x: (i % 2) * 0.02 });
  for (let i = 0; i < 2; i++) s.cyl(0.14, 0.14, 0.05, 7, GOLD, { x: 0.32, y: i * 0.055, z: 0.1 });
  s.cyl(0.14, 0.14, 0.05, 7, GOLD, { x: -0.25, z: 0.22 });
  return s.build();
});

/** Wall-mounted challenge progress bars, 6 long. */
export const progressBars = wallProp(memo('progressBars', (fill, fracs) => {
  const s = new Shape();
  const len = 6;
  fracs.forEach((f, i) => {
    const y = 1.0 + i * 0.75;
    s.box(len, 0.3, 0.06, '#5a5d6b', { y, z: 0.03 });
    s.box(len * f, 0.34, 0.1, fill, { x: -len / 2 + (len * f) / 2, y: y - 0.02, z: 0.05 });
  });
  return s.build();
}));

/** Wall-mounted hanging banner. */
export const banner = wallProp(memo('banner', (c) => {
  const s = new Shape();
  s.box(1.0, 1.9, 0.06, c, { y: 1.3, z: 0.03 });
  s.box(1.08, 0.12, 0.08, GOLD, { y: 3.15, z: 0.04 });
  s.box(0.6, 0.6, 0.07, '#f4f1ea', { y: 2.2, z: 0.04, rz: Math.PI / 4 });
  return s.build();
}));

/** Padlock on a plinth: sign-in, i.e. OAuth. */
export const padlock = memo('padlock', () => {
  const s = new Shape();
  s.cyl(0.4, 0.45, 0.9, 6, '#e8e2d6');
  s.box(0.7, 0.6, 0.35, GOLD, { y: 0.9 });
  s.add(new THREE.TorusGeometry(0.22, 0.07, 4, 8, Math.PI), SILVER, { y: 1.5 });
  s.box(0.1, 0.18, 0.04, '#3a2e22', { y: 1.08, z: 0.18 });
  return s.build();
});

// ---------- Esports ----------

/** Stage, w wide and d deep; its back edge is at z = 0. */
export const stage = memo('stage', (w, d, lights) => {
  const s = new Shape();
  s.box(w, 0.5, d, '#4a4266', { z: d / 2 });
  lights.forEach((c, i) => {
    const x = -w / 2 + 0.6 + (i * (w - 1.2)) / (lights.length - 1);
    s.box(0.5, 0.1, 0.06, c, { x, y: 0.2, z: d + 0.03 });
  });
  return s.build();
});

/** Wall-mounted big screen showing a match: two health bars and two fighters. */
export const bigScreen = wallProp(memo('bigScreen', (w, h, left, right) => {
  const s = new Shape();
  s.box(w, h, 0.1, '#2b2738', { z: 0.05 });
  s.box(w - 0.25, h - 0.25, 0.12, '#3e5c8a', { y: 0.125, z: 0.06 });
  const bw = (w - 0.8) / 2;
  s.box(bw, 0.16, 0.14, left, { x: -bw / 2 - 0.15, y: h - 0.5, z: 0.06 });
  s.box(bw * 0.6, 0.16, 0.14, right, { x: 0.15 + bw * 0.3, y: h - 0.5, z: 0.06 });
  s.box(0.35, 0.9, 0.14, left, { x: -0.8, y: 0.35, z: 0.06 });
  s.box(0.35, 0.8, 0.14, right, { x: 0.8, y: 0.35, z: 0.06, rz: 0.15 });
  return s.build();
}));

export const cabinet = memo('cabinet', (screen, marquee) => {
  const s = new Shape();
  s.box(0.8, 1.75, 0.7, '#2d2a40');
  s.box(0.84, 0.28, 0.74, marquee, { y: 1.75 });
  s.box(0.62, 0.46, 0.05, screen, { y: 1.12, z: 0.36, rx: -0.15 });
  s.box(0.84, 0.12, 0.4, '#3d3858', { y: 0.92, z: 0.45 });
  s.box(0.06, 0.14, 0.06, '#e4572e', { x: -0.2, y: 1.04, z: 0.5 });
  s.cyl(0.05, 0.05, 0.04, 6, '#f2d94e', { x: 0.1, y: 1.04, z: 0.5 });
  s.cyl(0.05, 0.05, 0.04, 6, '#2ccfe0', { x: 0.25, y: 1.04, z: 0.45 });
  return s.build();
});

/** Where a cabinet's display sits, in the cabinet's own frame (4:3, leaned back). */
export function cabinetScreen() {
  const rx = -0.15;
  const up = 0.23; // centre of the display, up from its base at y = 1.12
  const out = 0.025 + 0.006; // just proud of the glass
  return { w: 0.56, h: 0.42, rx, y: 1.12 + up * Math.cos(rx) - out * Math.sin(rx), z: 0.36 + up * Math.sin(rx) + out * Math.cos(rx) };
}

export const lightPole = memo('lightPole', (c) => {
  const s = new Shape();
  s.cyl(0.06, 0.09, 3.2, 5, '#5b5870');
  s.box(0.36, 0.3, 0.36, '#3a364c', { y: 3.2 });
  s.cone(0.22, 0.25, 6, c, { y: 2.95, rx: Math.PI });
  return s.build();
});

export const ballotBox = memo('ballotBox', (accent) => {
  const s = new Shape();
  s.box(0.8, 0.75, 0.6, '#f4f1ea');
  s.box(0.82, 0.12, 0.62, accent, { y: 0.55 });
  s.box(0.5, 0.03, 0.08, '#333', { y: 0.75 });
  s.box(0.3, 0.38, 0.02, '#ffffff', { y: 0.72, z: 0.02, rz: 0.2 });
  s.box(0.3, 0.38, 0.02, '#fff3c4', { y: 0.74, x: 0.1, z: -0.03, rz: -0.15 });
  return s.build();
});

export const statuette = memo('statuette', (c) => {
  const s = new Shape();
  s.cyl(0.35, 0.4, 0.9, 6, '#3a364c');
  s.cyl(0.08, 0.12, 0.5, 5, c, { y: 0.9 });
  s.ball(0.24, 0, c, { y: 1.55 });
  return s.build();
});

// ---------- Studio ----------

export const desk = memo('desk', (screen = '#7cc6ea') => {
  const s = new Shape();
  s.box(1.8, 0.08, 0.85, '#ece6da', { y: 0.72 });
  for (const x of [-0.82, 0.82]) for (const z of [-0.36, 0.36]) s.box(0.06, 0.72, 0.06, '#6b6f78', { x, z });
  s.box(0.06, 0.25, 0.06, '#333', { y: 0.8, z: -0.2 });
  s.box(0.75, 0.45, 0.05, '#2a2a30', { y: 0.95, z: -0.2 });
  s.box(0.66, 0.36, 0.02, screen, { y: 1.0, z: -0.17 });
  s.box(0.45, 0.03, 0.15, '#dddddd', { y: 0.8, z: 0.12 });
  return s.build();
});

export const chair = memo('chair', (c = '#3a3f4a') => {
  const s = new Shape();
  s.cyl(0.25, 0.25, 0.05, 5, '#555');
  s.cyl(0.04, 0.04, 0.42, 5, '#555', { y: 0.05 });
  s.box(0.5, 0.08, 0.5, c, { y: 0.45 });
  s.box(0.5, 0.55, 0.07, c, { y: 0.5, z: -0.24 });
  return s.build();
});

/** Wall-mounted whiteboard with sticky notes. */
export const whiteboard = wallProp(memo('whiteboard', () => {
  const s = new Shape();
  s.box(3.2, 1.7, 0.05, '#f7f7f2', { z: 0.025 });
  s.box(3.2, 0.06, 0.14, '#b9bec6', { z: 0.07 });
  const notes = [[-1.1, 1.1, '#f2d94e'], [-0.6, 1.2, '#ff8fb1'], [-1.0, 0.6, '#8fe388'], [0.2, 1.0, '#f2d94e'], [0.7, 0.5, '#7cc6ea'], [1.1, 1.15, '#ff8fb1']];
  for (const [x, y, c] of notes) s.box(0.32, 0.32, 0.03, c, { x, y, z: 0.065 });
  s.box(1.0, 0.04, 0.02, '#4a6fa5', { x: 0.4, y: 1.45, z: 0.06 });
  s.box(0.6, 0.04, 0.02, '#c0392b', { x: -0.3, y: 0.35, z: 0.06 });
  return s.build();
}));

/** Wall-mounted shelf, back at z = 0. */
export const shelf = wallProp(memo('shelf', () => {
  const s = new Shape();
  s.box(2.6, 0.08, 0.4, '#8a6243', { z: 0.2 });
  s.box(0.5, 0.35, 0.3, '#f4f1ea', { x: 0.8, y: 0.08, z: 0.18 });
  s.box(0.12, 0.42, 0.3, '#4a6fa5', { x: -0.9, y: 0.08, z: 0.18 });
  s.box(0.12, 0.38, 0.3, '#c0392b', { x: -0.76, y: 0.08, z: 0.18 });
  return s.build();
}));

export const beanbag = memo('beanbag', (c) => {
  const s = new Shape();
  s.ball(0.5, 1, c, { y: 0.3, sy: 0.62 });
  return s.build();
});

// ---------- Lobby ----------

/** Wall-mounted lift doors. */
export const liftDoor = memo('liftDoor', () => {
  const s = new Shape();
  s.box(1.7, 2.7, 0.08, '#b9bec6', { z: 0.04 });
  s.box(0.78, 2.45, 0.1, '#dfe3e8', { x: -0.41, z: 0.06 });
  s.box(0.78, 2.45, 0.1, '#dfe3e8', { x: 0.41, z: 0.06 });
  s.box(0.35, 0.14, 0.1, '#f5a524', { y: 2.85, z: 0.05 });
  return s.build();
});

export const reception = memo('reception', (accent) => {
  const s = new Shape();
  s.box(2.8, 1.0, 0.8, '#f2eee6');
  s.box(2.9, 0.08, 0.9, accent, { y: 1.0 });
  s.box(2.82, 0.2, 0.82, accent);
  return s.build();
});

export const sofa = memo('sofa', (c) => {
  const s = new Shape();
  s.box(2.2, 0.42, 0.85, c);
  s.box(2.2, 0.55, 0.22, c, { y: 0.42, z: -0.32 });
  s.box(0.22, 0.3, 0.85, c, { x: -1.0, y: 0.42 });
  s.box(0.22, 0.3, 0.85, c, { x: 1.0, y: 0.42 });
  return s.build();
});

export const coffeeTable = memo('coffeeTable', () => {
  const s = new Shape();
  s.box(0.9, 0.06, 0.6, '#8a5a3c', { y: 0.38 });
  for (const x of [-0.38, 0.38]) for (const z of [-0.24, 0.24]) s.box(0.05, 0.38, 0.05, '#6b4329', { x, z });
  s.box(0.25, 0.04, 0.18, '#f4f1ea', { x: -0.15, y: 0.44, ry: 0.3 });
  return s.build();
});

const FONT = {
  H: ['1.1', '1.1', '111', '1.1', '1.1'],
  E: ['111', '1..', '11.', '1..', '111'],
  L: ['1..', '1..', '1..', '1..', '111'],
  O: ['111', '1.1', '1.1', '1.1', '111'],
};

/** Wall-mounted pixel lettering, centred on x. */
function letters(s, text, c, px, { x = 0, y = 0, z = 0.03 } = {}) {
  const width = (text.length * 4 - 1) * px;
  [...text].forEach((ch, li) => {
    FONT[ch]?.forEach((row, r) => {
      [...row].forEach((on, col) => {
        if (on !== '1') return;
        s.box(px * 0.9, px * 0.9, 0.06, c, { x: x + (li * 4 + col) * px - width / 2 + px / 2, y: y + (4 - r) * px, z });
      });
    });
  });
}

export const word = memo('word', (text, c, px = 0.2) => {
  const s = new Shape();
  letters(s, text, c, px);
  return s.build();
});

// ---------- Contact signs (lobby) ----------

const ICONS = {
  linkedin: {
    bg: '#0a66c2',
    px: { w: '#ffffff' },
    rows: ['........', '.w......', '........', '.w.www..', '.w.w..w.', '.w.w..w.', '.w.w..w.', '........'],
  },
  github: {
    bg: '#24292f',
    px: { w: '#ffffff' },
    rows: ['........', '.w....w.', '.ww..ww.', '.wwwwww.', '.w.ww.w.', '.wwwwww.', '..wwww..', '........'],
  },
  email: {
    bg: '#f4f1ea',
    px: { r: '#c8553d' },
    rows: ['........', 'rrrrrrrr', 'rr....rr', 'r.r..r.r', 'r..rr..r', 'r......r', 'rrrrrrrr', '........'],
  },
};

/** A signpost with a pixel-art icon panel (1 x 1) facing +z, top at about 1.9. */
export const contactSign = memo('contactSign', (kind) => {
  const { bg, px, rows } = ICONS[kind];
  const s = new Shape();
  s.cyl(0.25, 0.3, 0.08, 6, '#8a8f98');
  s.cyl(0.04, 0.04, 0.95, 5, '#6b6f78', { y: 0.08 });
  s.box(1.08, 1.08, 0.08, '#2a2622', { y: 0.95 });
  s.box(1.0, 1.0, 0.1, bg, { y: 0.99 });
  const p = 0.11;
  rows.forEach((row, r) => {
    [...row].forEach((ch, c) => {
      if (!px[ch]) return;
      s.box(p, p, 0.04, px[ch], { x: (c - 3.5) * p, y: 0.99 + 0.5 + 0.44 - (r + 1) * p, z: 0.06 }); // centred on the panel
    });
  });
  return s.build();
});

// ---------- Kitchen ----------

const STEEL = '#c3c8cf';
const STEEL_DARK = '#8a8f98';
export const COPPER = '#c27a45';

/** Range: body, hob and four burners. Centred; the hob top is at y = 0.96. */
export const stove = memo('stove', () => {
  const s = new Shape();
  s.box(2.4, 0.9, 0.9, STEEL);
  s.box(2.44, 0.06, 0.94, '#3a3d44', { y: 0.9 });
  s.box(2.2, 0.36, 0.04, '#9aa1ab', { y: 0.28, z: 0.46 });
  s.box(1.6, 0.05, 0.06, STEEL_DARK, { y: 0.7, z: 0.48 });
  for (const x of [-0.8, -0.27, 0.27, 0.8]) s.cyl(0.16, 0.16, 0.03, 7, '#55585f', { x, y: 0.96 });
  return s.build();
});

/** Wall-mounted extractor hood. */
export const hood = wallProp(memo('hood', () => {
  const s = new Shape();
  s.box(2.6, 0.45, 1.0, STEEL, { z: 0.5 });
  s.box(1.0, 0.95, 0.5, '#b4bac2', { y: 0.45, z: 0.25 });
  return s.build();
}));

export const pot = memo('pot', (c = STEEL) => {
  const s = new Shape();
  s.cyl(0.26, 0.24, 0.4, 8, c);
  s.cyl(0.28, 0.28, 0.04, 8, STEEL_DARK, { y: 0.4 });
  s.box(0.1, 0.05, 0.06, STEEL_DARK, { x: -0.32, y: 0.32 });
  s.box(0.1, 0.05, 0.06, STEEL_DARK, { x: 0.32, y: 0.32 });
  s.ball(0.12, 0, '#f4f1ea', { y: 0.62, x: 0.05, sy: 1.3 }); // steam
  s.ball(0.09, 0, '#f4f1ea', { y: 0.85, x: -0.04, sy: 1.3 });
  return s.build();
});

/** Frying pan mid-flambé. */
export const pan = memo('pan', () => {
  const s = new Shape();
  s.cyl(0.26, 0.2, 0.08, 8, '#3a3d44');
  s.box(0.45, 0.04, 0.06, '#3a3d44', { x: 0.46, y: 0.05 });
  s.ball(0.15, 0, '#e0a526', { y: 0.08, sy: 0.4 });
  for (const [x, z, h, c] of [[0, 0, 0.55, '#f08a24'], [-0.12, 0.08, 0.38, '#f2d94e'], [0.12, -0.05, 0.42, '#e4572e'], [0.05, 0.12, 0.3, '#f2d94e']]) {
    s.cone(0.09, h, 5, c, { x, y: 0.1, z });
  }
  return s.build();
});

/** The pass: where plates leave the kitchen, under heat lamps. */
export const pass = memo('pass', () => {
  const s = new Shape();
  s.box(3.2, 0.95, 0.8, STEEL);
  s.box(3.3, 0.05, 0.9, '#dfe3e8', { y: 0.95 });
  for (const x of [-1.55, 1.55]) s.box(0.06, 0.95, 0.06, STEEL_DARK, { x, y: 1.0 });
  s.box(3.2, 0.12, 0.3, STEEL_DARK, { y: 1.95 });
  for (const x of [-1, 0, 1]) s.box(0.45, 0.08, 0.22, '#f5a524', { x, y: 1.88 });
  const food = ['#c0392b', '#e0a526', '#8a5a3c', '#e4572e'];
  [-1.15, -0.4, 0.35, 1.1].forEach((x, i) => {
    s.cyl(0.21, 0.16, 0.04, 8, '#fbfaf6', { x, y: 1.0 });
    s.ball(0.1, 0, food[i], { x, y: 1.08, sy: 0.6 });
    s.ball(0.05, 0, '#5d9b4f', { x: x + 0.07, y: 1.12, z: 0.04 });
  });
  return s.build();
});

/** Wall-mounted ticket rail; hangs down from y = 0. */
export const ticketRail = wallProp(memo('ticketRail', () => {
  const s = new Shape();
  s.box(2.4, 0.06, 0.08, STEEL_DARK, { z: 0.04 });
  [-0.9, -0.55, -0.15, 0.3, 0.65].forEach((x, i) => {
    s.box(0.22, 0.34, 0.02, i === 2 ? '#fff3c4' : '#fbfaf6', { x, y: -0.34, z: 0.09, rz: (i % 2 ? 1 : -1) * 0.05 });
  });
  return s.build();
}));

/** Prep table, 2 long along x, with a chopping board, veg and a knife. */
export const prepTable = memo('prepTable', () => {
  const s = new Shape();
  s.box(2.0, 0.05, 0.8, STEEL, { y: 0.88 });
  s.box(1.9, 0.04, 0.7, STEEL_DARK, { y: 0.25 });
  for (const x of [-0.95, 0.95]) for (const z of [-0.35, 0.35]) s.box(0.05, 0.88, 0.05, STEEL_DARK, { x, z });
  s.box(0.7, 0.05, 0.45, '#c9a06a', { x: -0.2, y: 0.93 });
  s.box(0.3, 0.02, 0.05, '#dfe3e8', { x: -0.1, y: 0.98, z: 0.1, ry: 0.4 });
  s.ball(0.11, 0, '#c0392b', { x: 0.45, y: 1.03, z: -0.1 });
  s.ball(0.1, 0, '#d4452f', { x: 0.6, y: 1.02, z: 0.1 });
  s.ball(0.18, 0, '#79b562', { x: 0.75, y: 1.08, z: -0.2 });
  for (const z of [-0.12, 0, 0.12]) s.cone(0.04, 0.32, 5, '#f08a24', { x: -0.35, y: 0.98, z, rz: Math.PI / 2 });
  return s.build();
});

/** Wall-standing shelves of dry goods; back at z = 0. */
export const pantryShelf = memo('pantryShelf', () => {
  const s = new Shape();
  for (const x of [-1.0, 1.0]) s.box(0.06, 2.4, 0.5, STEEL_DARK, { x, z: 0.25 });
  for (const y of [0.3, 1.1, 1.9]) s.box(2.06, 0.05, 0.5, STEEL, { y, z: 0.25 });
  const jars = ['#e0a526', '#c0392b', '#79b562', '#f4f1ea', '#8a5a3c'];
  for (const [i, y] of [[0, 1.15], [1, 1.95]]) {
    for (let k = 0; k < 5; k++) s.cyl(0.11, 0.11, 0.3, 7, jars[(k + i) % 5], { x: -0.75 + k * 0.38, y, z: 0.25 });
  }
  s.ball(0.32, 0, '#d9c9a5', { x: -0.5, y: 0.55, z: 0.25, sy: 0.8 }); // sacks
  s.ball(0.3, 0, '#cbb892', { x: 0.2, y: 0.53, z: 0.25, sy: 0.8 });
  return s.build();
});

/** Wall-mounted walk-in fridge door. */
export const fridgeDoor = wallProp(memo('fridgeDoor', () => {
  const s = new Shape();
  s.box(1.6, 2.7, 0.08, STEEL_DARK, { z: 0.04 });
  s.box(1.4, 2.5, 0.12, '#dfe3e8', { y: 0.05, z: 0.06 });
  s.box(0.08, 0.6, 0.1, STEEL_DARK, { x: 0.5, y: 1.1, z: 0.14 });
  s.box(0.3, 0.2, 0.02, '#7cc6ea', { y: 2.2, z: 0.13 });
  return s.build();
}));

export const produceCrates = memo('produceCrates', () => {
  const s = new Shape();
  s.box(0.65, 0.4, 0.45, '#a8794a');
  s.box(0.65, 0.4, 0.45, '#9a6c40', { y: 0.4, ry: 0.15 });
  for (const [x, z, c] of [[-0.15, -0.08, '#c0392b'], [0.12, 0.06, '#d4452f'], [0.05, -0.12, '#c0392b'], [-0.1, 0.1, '#e4572e']]) {
    s.ball(0.11, 0, c, { x, y: 0.9, z });
  }
  s.box(0.65, 0.4, 0.45, '#a8794a', { x: 0.72 });
  for (const [x, z] of [[0.6, -0.08], [0.85, 0.08], [0.72, 0.02]]) s.ball(0.15, 0, '#79b562', { x, y: 0.5, z });
  return s.build();
});

// ---------- Racing ----------

/**
 * A late-90s Japanese GT coupe (like the silver one on forza.net), about 4.5 long along z, nose
 * towards +z. Unlike the other props it's modelled smooth, as surfaces (Shape.surface): the body
 * is lofted from cross-sections (a rounded section that narrows to the roof, with the wheel
 * arches cut from its underside and the fenders flared over them), the cabin likewise, painted
 * glass and pillars per vertex. Paint, glass, lights and rims are lacquered (the gloss material).
 * About 30k triangles in one mesh, built once.
 */
export const raceCar = memo('raceCar', (c = '#b4bac2') => {
  const s = new Shape();
  const DARK = '#24272e';
  const GLASS = '#1c2530';
  const R = 0.34; // tyre radius
  const AX = 1.38; // axles at z = +-AX
  const TRACK = 0.76; // wheel centres at x = +-TRACK
  const HALF = 2.25; // half length
  const ARCH = 0.43;
  const SILL = 0.2;

  /** A smooth curve through [z, y] points (Catmull-Rom), sampled at z. */
  const curve = (pts) => (z) => {
    let i = pts.findIndex((p) => p[0] > z) - 1;
    if (i < 0) i = z <= pts[0][0] ? 0 : pts.length - 2;
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const t = Math.min(1, Math.max(0, (z - p1[0]) / (p2[0] - p1[0])));
    const m1 = (p2[1] - p0[1]) / (p2[0] - p0[0] || 1) * (p2[0] - p1[0]);
    const m2 = (p3[1] - p1[1]) / (p3[0] - p1[0] || 1) * (p2[0] - p1[0]);
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p1[1] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[1] + (t3 - t2) * m2;
  };
  // Side view: the body's top line (nose, bonnet, scuttle, beltline, boot) and the cabin's
  const top = curve([[-HALF, 0.72], [-2.15, 0.84], [-1.6, 0.86], [-0.4, 0.85], [0.95, 0.79], [1.7, 0.7], [2.1, 0.6], [HALF, 0.5]]);
  const roof = curve([[-1.62, 0.86], [-1.2, 1.06], [-0.75, 1.24], [-0.2, 1.27], [0.2, 1.24], [0.6, 1.04], [1.0, 0.8]]);
  // The underside: sills, with the arches cut out round the wheels
  const bottom = (z) => {
    let y = SILL + 0.06 * Math.max(0, (Math.abs(z) - 1.95) / 0.3); // kicks up at the bumpers
    for (const zc of [-AX, AX]) {
      const d = z - zc;
      if (Math.abs(d) < ARCH) y = Math.max(y, R + Math.sqrt(ARCH * ARCH - d * d) * 0.98);
    }
    return y;
  };
  // Plan view: half width, rounded off at the nose (softer) and tail, flared over the wheels
  const width = (z) => {
    const t = Math.min(1, Math.abs(z) / HALF);
    const p = z > 0 ? 2.6 : 4.2;
    let w = 0.9 * Math.pow(1 - Math.pow(t, p), 1 / p);
    for (const zc of [-AX, AX]) w += 0.025 * Math.exp(-(((z - zc) / 0.55) ** 2));
    return w;
  };
  // A rounded section (superellipse, exponent e), w wide at the bottom, narrower by tuck at the top
  const section = (w, y0, y1, v, e, tuck) => {
    const a = -Math.PI / 2 + v * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const x = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / e);
    const y = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / e);
    const h = (y + 1) / 2; // 0 at the bottom, 1 at the top
    return [x * w * (1 - tuck * h * h), y0 + h * (y1 - y0), h, Math.abs(x)];
  };
  const along = (u, z0, z1) => z0 + (z1 - z0) * (0.5 - 0.5 * Math.cos(Math.PI * u)); // denser at the ends

  // Body
  s.surface(120, 72, (u, v) => {
    const z = along(u, -HALF, HALF);
    const [x, y] = section(width(z), bottom(z), top(z), v, 3.6, 0.2);
    return [x, y, z];
  }, c, { gloss: 1 });
  // Cabin: glass, with the roof, A-, B- and C-pillars in body colour
  const Z0 = -1.62;
  const Z1 = 1.0;
  s.surface(64, 64, (u, v) => {
    const z = along(u, Z0, Z1);
    const k = Math.min(1, Math.abs((z - (Z0 + Z1) / 2) / ((Z1 - Z0) / 2)));
    const w = 0.68 * Math.pow(1 - Math.pow(k, 6), 1 / 6);
    const y0 = top(z) - 0.03;
    const [x, y, h, side] = section(w, y0, Math.max(y0, roof(z)), v, 3, 0.32);
    const panel =
      (h > 0.72 && z > -0.95 && z < 0.12) || // roof, down to the side windows' top edge
      (side > 0.8 && side < 0.9 && h > 0.45) || // pillars round the screens
      (side >= 0.9 && ((z > -0.52 && z < -0.38) || z < -1.0)) || // B- and C-pillars
      h < 0.12; // window line
    return [x, y, z, panel ? c : GLASS, panel ? 1 : 0.45];
  }, null, { gloss: 1 });

  // Tall wing on two uprights, with end plates
  s.profile((sh) => {
    sh.moveTo(-2.18, 1.14);
    sh.quadraticCurveTo(-1.98, 1.21, -1.74, 1.18);
    sh.lineTo(-1.75, 1.14);
    sh.quadraticCurveTo(-1.98, 1.15, -2.18, 1.1);
  }, 1.62, c, { bevel: 0.02, gloss: 1 });
  for (const x of [-0.6, 0.6]) s.box(0.05, 0.32, 0.12, c, { x, y: 0.84, z: -1.97, gloss: 1 });
  for (const x of [-0.82, 0.82]) s.box(0.025, 0.13, 0.42, c, { x, y: 1.06, z: -1.95, gloss: 1 });

  // Where the body's surface is at (x, y) in plan, front or back: for lights on the curved ends
  const endZ = (x, front) => {
    const p = front ? 2.6 : 4.2;
    const t = Math.pow(Math.max(0, 1 - Math.pow(Math.min(1, Math.abs(x) / 0.9), p)), 1 / p);
    return (front ? 1 : -1) * HALF * t;
  };
  const slope = (x, front) => Math.atan2(endZ(x + 0.01, front) - endZ(x - 0.01, front), 0.02);
  // Four round tail lights in a dark band, and the number plate
  for (const x of [-0.6, -0.33, 0.33, 0.6]) {
    const z = endZ(x, false) + 0.02;
    s.cyl(0.085, 0.09, 0.04, 20, '#b3261e', { x, y: 0.64, z, rx: -Math.PI / 2, gloss: 1 });
    s.cyl(0.035, 0.035, 0.05, 12, '#ffcfc4', { x, y: 0.64, z, rx: -Math.PI / 2, gloss: 1 });
  }
  s.box(0.5, 0.13, 0.02, '#f4f1ea', { y: 0.38, z: -HALF - 0.01 });
  s.cyl(0.05, 0.05, 0.14, 12, '#8f959d', { x: 0.45, y: 0.27, z: -HALF + 0.06, rx: -Math.PI / 2 }); // exhaust
  // Nose: angular headlights following the curve, a slim grille, the intake and plate
  for (const x of [-0.58, 0.58]) {
    const z = endZ(x, true) - 0.1;
    s.box(0.34, 0.08, 0.1, '#eef1f4', { x, y: 0.5, z, ry: -slope(x, true), gloss: 1 });
  }
  s.box(0.5, 0.06, 0.04, DARK, { y: 0.5, z: HALF - 0.005 });
  s.box(0.9, 0.13, 0.04, DARK, { y: 0.28, z: HALF - 0.04 });
  s.box(0.46, 0.11, 0.02, '#f4f1ea', { y: 0.29, z: HALF + 0.005 });
  // Mirrors
  for (const x of [-1, 1]) {
    s.box(0.1, 0.04, 0.06, c, { x: x * 0.7, y: 0.83, z: 0.8, gloss: 1 });
    s.ball(0.06, 0, c, { x: x * 0.79, y: 0.88, z: 0.78, sx: 1.2, sz: 0.7, gloss: 1 });
  }
  // Wheels: rounded tyre, dished rim with six spokes, brake disc and calliper
  const tyre = [[0.22, -0.14], [0.29, -0.15], [0.33, -0.13], [R, -0.08], [R, 0.08], [0.33, 0.13], [0.29, 0.15], [0.22, 0.14]];
  for (const x of [-TRACK, TRACK]) {
    const out = Math.sign(x);
    for (const z of [-AX, AX]) {
      // (a cylinder turned on its side runs from x - h to x: `ax` centres one on x)
      const ax = (h, dx = 0) => ({ x: x + dx + h / 2, y: R, z, rz: Math.PI / 2 });
      s.lathe(tyre, 32, '#1f2024', { x, y: R, z, rz: Math.PI / 2 });
      s.cyl(0.225, 0.225, 0.24, 32, '#a9aeb5', { ...ax(0.24), gloss: 0.6 }); // barrel
      s.cyl(0.15, 0.15, 0.02, 24, '#6c7178', ax(0.02, -out * 0.06)); // disc
      s.box(0.05, 0.1, 0.09, '#c0392b', { x: x - out * 0.04, y: R + 0.1, z: z - 0.07 }); // calliper
      for (let k = 0; k < 6; k++) {
        s.box(0.025, 0.2, 0.045, '#dfe3e8', { x: x + out * 0.12, y: R, z, rx: (k * Math.PI) / 3, gloss: 0.8 });
      }
      s.cyl(0.05, 0.05, 0.27, 12, '#dfe3e8', { ...ax(0.27), gloss: 0.8 }); // hub
    }
  }
  return s.build();
});

export const tyreStack = memo('tyreStack', (n = 4) => {
  const s = new Shape();
  for (let i = 0; i < n; i++) {
    s.cyl(0.42, 0.42, 0.28, 8, '#2a2a30', { y: i * 0.29 });
    s.cyl(0.22, 0.22, 0.3, 8, '#55585f', { y: i * 0.29 - 0.01 });
  }
  return s.build();
});

export const toolChest = memo('toolChest', (c) => {
  const s = new Shape();
  s.box(1.2, 1.0, 0.6, c);
  for (const y of [0.25, 0.5, 0.75]) s.box(1.1, 0.03, 0.02, '#2a2e38', { y, z: 0.31 });
  s.box(1.24, 0.06, 0.64, '#55585f', { y: 1.0 });
  s.box(0.3, 0.08, 0.1, '#c3c8cf', { x: -0.3, y: 1.06 });
  return s.build();
});

export const trafficCone = memo('trafficCone', () => {
  const s = new Shape();
  s.box(0.4, 0.05, 0.4, '#e4572e');
  s.cone(0.16, 0.55, 6, '#f08a24', { y: 0.05 });
  s.cyl(0.09, 0.12, 0.08, 6, '#f4f1ea', { y: 0.28 });
  return s.build();
});

/** Wall-mounted chequered banner. */
export const chequered = wallProp(memo('chequered', (cols = 12, rows = 3, px = 0.3) => {
  const s = new Shape();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      s.box(px, px, 0.05, (r + c) % 2 ? '#2a2622' : '#f4f1ea', { x: (c - cols / 2 + 0.5) * px, y: r * px, z: 0.03 });
    }
  }
  return s.build();
}));

/** Wall-mounted timing board: rows of lap times as bars. */
export const timingBoard = wallProp(memo('timingBoard', (accent) => {
  const s = new Shape();
  s.box(2.6, 1.6, 0.1, '#2b2738', { z: 0.05 });
  [0.95, 0.8, 0.7, 0.62, 0.5].forEach((f, i) => {
    const y = 1.3 - i * 0.26;
    s.box(0.18, 0.14, 0.12, i === 0 ? accent : '#f4f1ea', { x: -1.05, y, z: 0.06 });
    s.box(1.9 * f, 0.1, 0.12, i === 0 ? accent : '#7cc6ea', { x: -0.85 + (1.9 * f) / 2, y: y + 0.02, z: 0.06 });
  });
  return s.build();
}));

/** A camera on a tripod: photo mode. */
export const tripodCamera = memo('tripodCamera', () => {
  const s = new Shape();
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    s.cyl(0.025, 0.03, 1.35, 4, '#2a2e38', { x: Math.cos(a) * 0.22, z: Math.sin(a) * 0.22, rx: Math.sin(a) * 0.17, rz: -Math.cos(a) * 0.17 });
  }
  s.box(0.4, 0.28, 0.22, '#2a2e38', { y: 1.3 });
  s.cyl(0.09, 0.11, 0.22, 7, '#55585f', { y: 1.44, z: 0.2, rx: Math.PI / 2 });
  return s.build();
});

// ---------- Family games studio ----------

/** A pile of plain toy blocks (smooth, no studs) in bright colours. */
export const toyBlocks = memo('toyBlocks', () => {
  const s = new Shape();
  const pile = [
    [0, 0, 0, '#e4572e'], [0.42, 0, 0.05, '#2a6fdb'], [0.84, 0, -0.04, '#f2b705'],
    [0.2, 0.4, 0, '#4caf50'], [0.62, 0.4, 0.02, '#e4572e'], [0.42, 0.8, 0, '#7b3fe4'],
    [-0.5, 0, 0.5, '#f2b705'], [1.3, 0, 0.6, '#ff5c8a'],
  ];
  for (const [x, y, z, c] of pile) s.box(0.4, 0.4, 0.4, c, { x, y, z, ry: (x * 7) % 0.3 });
  return s.build();
});

export const toyShelf = wallProp(memo('toyShelf', () => {
  const s = new Shape();
  s.box(2.2, 2.0, 0.05, '#e9e4da', { z: 0.025 }); // back
  for (const x of [-1.08, 1.08]) s.box(0.05, 2.0, 0.45, '#e9e4da', { x, z: 0.225 });
  for (const y of [0, 0.65, 1.3, 1.95]) s.box(2.2, 0.05, 0.45, '#d6cfc2', { y, z: 0.225 });
  const toys = [
    [-0.7, 0.1, '#e4572e', 'box'], [0, 0.1, '#2a6fdb', 'ball'], [0.7, 0.1, '#f2b705', 'box'],
    [-0.6, 0.72, '#4caf50', 'ball'], [0.1, 0.72, '#ff5c8a', 'box'], [0.65, 0.72, '#7b3fe4', 'ball'],
    [-0.3, 1.37, '#f2b705', 'ball'], [0.5, 1.37, '#2ccfe0', 'box'],
  ];
  for (const [x, y, c, kind] of toys) {
    if (kind === 'box') s.box(0.4, 0.4, 0.3, c, { x, y, z: 0.25 });
    else s.ball(0.2, 0, c, { x, y: y + 0.2, z: 0.25 });
  }
  return s.build();
}));

/** Low TV unit with a games console and two controllers. */
export const tvUnit = memo('tvUnit', () => {
  const s = new Shape();
  s.box(2.4, 0.5, 0.5, '#8a6243');
  s.box(0.5, 0.08, 0.35, '#2a2e38', { x: -0.6, y: 0.5 });
  for (const x of [0.3, 0.7]) s.box(0.22, 0.06, 0.14, '#2a2e38', { x, y: 0.5, z: 0.05, ry: x });
  return s.build();
});

// ---------- Shooter studio ----------

/** Desk with a gaming PC: dark monitor, glowing tower. */
export const gamingDesk = memo('gamingDesk', (glow) => {
  const s = new Shape();
  s.box(1.6, 0.06, 0.75, '#2a2e38', { y: 0.72 });
  for (const x of [-0.75, 0.75]) s.box(0.06, 0.72, 0.7, '#3a3d44', { x });
  s.box(0.8, 0.45, 0.05, '#1d1f26', { y: 0.95, z: -0.2 });
  s.box(0.72, 0.37, 0.02, '#3e5c8a', { y: 0.99, z: -0.17 });
  s.box(0.06, 0.22, 0.06, '#333', { y: 0.78, z: -0.2 });
  s.box(0.25, 0.5, 0.5, '#1d1f26', { x: 0.62, y: 0.78 });
  s.box(0.02, 0.4, 0.3, glow, { x: 0.5, y: 0.83 });
  s.box(0.5, 0.03, 0.16, '#55585f', { y: 0.76, z: 0.12 });
  return s.build();
});

/** Actor in a motion-capture suit with markers, mid-pose. */
export const mocapActor = memo('mocapActor', () => {
  const s = new Shape();
  const suit = '#2a2e38';
  figure(s, { shirt: suit, skin: suit, hair: suit, legs: suit, shoes: '#1d1f26', pose: 'mocap', stride: 0.12 });
  for (const [x, y, z] of [[0, 1.79, 0.02], [-0.19, 1.45, 0.06], [0.19, 1.45, 0.06], [0, 1.15, 0.11], [-0.45, 1.55, 0.06], [-0.72, 1.66, 0.1], [0.27, 1.19, 0.12], [0.31, 0.99, 0.35], [-0.1, 0.52, 0.07], [0.1, 0.52, 0.12], [0, 0.95, 0.1]]) {
    s.ball(0.03, 0, '#f4f1ea', { x, y, z });
  }
  return s.build();
});

// ---------- Agency ----------

/** Wall-mounted case-study wall: framed tiles in each client's colour. */
export const caseWall = wallProp(memo('caseWall', (colours) => {
  const s = new Shape();
  const cols = Math.ceil(colours.length / 2);
  colours.forEach((c, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = (col - (cols - 1) / 2) * 1.15;
    const y = 1.55 - row * 0.85;
    s.box(1.0, 0.7, 0.05, '#2a2622', { x, y, z: 0.025 });
    s.box(0.9, 0.6, 0.06, c, { x, y: y + 0.05, z: 0.03 });
    s.box(0.5, 0.06, 0.07, '#f4f1ea', { x: x - 0.15, y: y + 0.12, z: 0.035 });
  });
  return s.build();
}));

/** Coffee bar: counter, machine, cups. */
export const coffeeBar = memo('coffeeBar', () => {
  const s = new Shape();
  s.box(2.0, 1.0, 0.7, '#3a3d44');
  s.box(2.1, 0.06, 0.8, '#d6b48c', { y: 1.0 });
  s.box(0.6, 0.55, 0.45, '#c3c8cf', { x: -0.5, y: 1.06 });
  s.box(0.5, 0.1, 0.1, '#2a2e38', { x: -0.5, y: 1.3, z: 0.26 });
  for (const x of [0.2, 0.45, 0.7]) s.cyl(0.07, 0.06, 0.14, 6, '#f4f1ea', { x, y: 1.06, z: 0.1 });
  return s.build();
});

/** Server rack with status lights: hosting and platforms. */
export const serverRack = memo('serverRack', () => {
  const s = new Shape();
  s.box(0.8, 2.3, 0.8, '#2a2e38');
  for (let i = 0; i < 7; i++) {
    s.box(0.68, 0.22, 0.04, '#3e4452', { y: 0.2 + i * 0.29, z: 0.4 });
    s.box(0.06, 0.06, 0.05, i % 3 ? '#4caf50' : '#2ccfe0', { x: 0.24, y: 0.28 + i * 0.29, z: 0.42 });
  }
  return s.build();
});

// ---------- Sky (roof finale) ----------

/** A tetromino in the sky (watercolour), made of unit cubes. */
export const skyPiece = memo('skyPiece', (cells, c) => {
  const s = new Shape();
  for (const [x, y] of cells) s.box(0.96, 0.96, 0.96, c, { x, y: y - 0.48 });
  return s.build();
});

export const cloud = memo('cloud', (w = 1) => {
  const s = new Shape();
  const puffs = [[0, 0, 1.4], [1.5, -0.2, 1.1], [-1.5, -0.3, 1.0], [0.6, 0.7, 1.0], [-0.7, 0.5, 0.9], [2.6, -0.5, 0.7]];
  puffs.forEach(([x, y, r], i) => s.blob(r * w, y < 0 ? '#e3e9f0' : '#f4f6f8', { x: x * w, y: y * w, sy: 0.8, rough: 0.12, seed: i + 1 }));
  return s.build();
});

export const bird = memo('bird', () => {
  const s = new Shape();
  s.box(0.5, 0.05, 0.08, '#3a3632', { x: -0.22, y: 0.08, rz: 0.35 });
  s.box(0.5, 0.05, 0.08, '#3a3632', { x: 0.22, y: 0.08, rz: -0.35 });
  return s.build();
});

// ---------- Site showcase (exhibit.js) ----------

/**
 * Open laptop, `w` wide (the screen is w x 0.625w). Base at y = 0, hinge at the back edge.
 * Returns geometry; laptopScreen(w) says where its display goes.
 */
export const laptop = memo('laptop', (w = 1, body = '#d5d8dd') => {
  const s = new Shape();
  const d = w * 0.7;
  const t = Math.max(0.03, w * 0.025);
  s.box(w * 1.06, t, d, body, { z: 0 });
  s.box(w * 0.9, t * 0.3, d * 0.45, '#3a3d44', { y: t, z: -d * 0.12 }); // keyboard
  s.box(w * 0.32, t * 0.2, d * 0.22, '#c3c7cd', { y: t, z: d * 0.3 }); // trackpad
  const L = laptopScreen(w);
  s.box(w * 1.06, w * 0.68, t * 0.8, body, { y: t, z: -d / 2, rx: L.rx }); // lid
  return s.build();
});
/** Where a laptop(w)'s display sits, in the laptop's own frame. */
export function laptopScreen(w = 1) {
  const d = w * 0.7;
  const t = Math.max(0.03, w * 0.025);
  const rx = -0.3; // leaned back
  const h = w * 0.625;
  const up = w * 0.34; // centre of the display up the lid
  const out = t * 0.4 + 0.006; // just proud of the lid's face
  return { w, h, rx, y: t + up * Math.cos(rx) - out * Math.sin(rx), z: -d / 2 + up * Math.sin(rx) + out * Math.cos(rx) };
}

/** Phone standing on a little stand, h tall (screen ratio 9:19.5). */
export const phone = memo('phone', (h = 1, body = '#2a2e38') => {
  const s = new Shape();
  const w = h * 0.48;
  s.box(w * 0.8, h * 0.08, w * 0.7, '#d5d8dd', { z: -w * 0.15 }); // stand
  s.box(w, h, h * 0.045, body, { y: h * 0.04, rx: -0.12 });
  return s.build();
});
export function phoneScreen(h = 1) {
  const rx = -0.12;
  const sh = h * 0.92;
  const up = h * 0.5;
  const out = h * 0.0225 + 0.006;
  return { w: h * 0.48 * 0.9, h: sh, rx, y: h * 0.04 + up * Math.cos(rx) - out * Math.sin(rx), z: up * Math.sin(rx) + out * Math.cos(rx) };
}

/** Wall-mounted picture frame with a mount, for a w x h print; back at z = 0, bottom at y = 0. */
export const frame = memo('frame', (w, h, c = '#2a2622') => {
  const s = new Shape();
  s.box(w + 0.22, h + 0.22, 0.06, c, { z: 0.03 });
  s.box(w + 0.1, h + 0.1, 0.065, '#f7f5f0', { y: 0.06, z: 0.035 });
  return s.build();
});

export const plinth = memo('plinth', (w = 1, h = 0.9, d = 1) => {
  const s = new Shape();
  s.box(w, h, d, '#f1eee8');
  return s.build();
});

/** Wall-mounted sign panel, w x h (dark by default) with a bar of brand colour along the bottom. Back at z = 0. */
export const signPanel = memo('signPanel', (w, h, accent, panel = '#1f1d1b') => {
  const s = new Shape();
  s.box(w, h, 0.08, panel, { z: 0.04 });
  s.box(w, 0.1, 0.1, accent, { z: 0.05 });
  return s.build();
});

/**
 * A logo as solid 3D letters, from SVG text: every filled path extruded `depth` deep, scaled to
 * fit maxW x maxH, centred on x, bottom at y = 0, back at z = 0 (wall-mounted, facing +z).
 * Masks and clip paths are dropped (the artwork itself is what's extruded).
 */
export const logo3d = memo('logo3d', (svg, colour, maxW = 2.4, maxH = 1.4, depth = 0.14) => {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  for (const n of [...doc.querySelectorAll('mask, clipPath, defs')]) n.remove();
  for (const n of doc.querySelectorAll('[mask], [clip-path]')) {
    n.removeAttribute('mask');
    n.removeAttribute('clip-path');
  }
  const data = new SVGLoader().parse(new XMLSerializer().serializeToString(doc));
  const shapes = data.paths.flatMap((p) => (p.userData?.style?.fill === 'none' ? [] : SVGLoader.createShapes(p)));
  const g = new THREE.ExtrudeGeometry(shapes, { depth: 1, bevelEnabled: false, curveSegments: 6 });
  g.rotateX(Math.PI); // SVG y runs down: turn it upright (a rotation, so nothing is mirrored)
  g.computeBoundingBox();
  const b = g.boundingBox;
  const sc = Math.min(maxW / (b.max.x - b.min.x), maxH / (b.max.y - b.min.y));
  g.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -b.min.z);
  g.scale(sc, sc, depth / (b.max.z - b.min.z));
  g.deleteAttribute('uv');
  const s = new Shape();
  s.add(g, colour);
  return s.build();
});

// ---------- Streets and rooftops (surroundings.js; drawn instanced, so keep them light) ----------

/** A small hatchback, about 3.6 long along z, nose to +z. White body: tinted per instance. */
export const car = memo('car', () => {
  const s = new Shape();
  const body = (sh) => {
    sh.moveTo(-1.8, 0.22);
    for (const zc of [-1.15, 1.1]) {
      sh.lineTo(zc - 0.42, 0.22);
      sh.absarc(zc, 0.34, 0.42, Math.PI + 0.3, -0.3, true);
    }
    sh.lineTo(1.8, 0.22);
    sh.quadraticCurveTo(1.88, 0.5, 1.75, 0.68);
    sh.lineTo(0.9, 0.78);
    sh.lineTo(-1.75, 0.8);
    sh.lineTo(-1.8, 0.22);
  };
  s.profile(body, 1.7, '#ffffff', { bevel: 0.08 });
  s.profile((sh) => {
    sh.moveTo(-1.55, 0.78);
    sh.lineTo(-1.45, 1.3);
    sh.lineTo(0.2, 1.32);
    sh.lineTo(0.85, 0.78);
  }, 1.45, '#3d4550', { bevel: 0.06 });
  for (const x of [-0.78, 0.78]) for (const z of [-1.15, 1.1]) s.cyl(0.33, 0.33, 0.22, 10, '#2a2a30', { x, y: 0.33, z, rz: Math.PI / 2 });
  return s.build();
});

export const streetLamp = memo('streetLamp', () => {
  const s = new Shape();
  s.cyl(0.07, 0.1, 4.2, 8, '#55585f');
  s.limb([0, 4.1, 0], [0, 4.35, 0.6], 0.05, 0.05, '#55585f', { joint: false });
  s.box(0.3, 0.12, 0.5, '#3a3d44', { y: 4.22, z: 0.75 });
  s.box(0.22, 0.04, 0.4, '#fff3c4', { y: 4.2, z: 0.75 });
  return s.build();
});

/** A lighter tree for rows along the streets (fewer triangles than tree()). */
export const streetTree = memo('streetTree', () => {
  const s = new Shape();
  s.cyl(0.1, 0.15, 1.6, 6, '#7a5a3c');
  s.blob(0.95, '#7aa95c', { y: 2.3, sy: 1.05, seed: 13, rough: 0.18 });
  s.blob(0.6, '#8fbd69', { y: 2.9, x: 0.2, seed: 14, rough: 0.18 });
  return s.build();
});

export const roofUnit = memo('roofUnit', () => {
  const s = new Shape();
  s.box(1.6, 0.9, 1.1, '#dcdad5');
  s.cyl(0.38, 0.38, 0.06, 12, '#9a9893', { x: -0.35, y: 0.9 });
  s.cyl(0.38, 0.38, 0.06, 12, '#9a9893', { x: 0.42, y: 0.9 });
  return s.build();
});

export const waterTower = memo('waterTower', () => {
  const s = new Shape();
  for (const [x, z] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) s.cyl(0.06, 0.06, 1.4, 6, '#6b5a4a', { x, z });
  s.cyl(1.0, 1.0, 1.6, 14, '#b08660', { y: 1.4 });
  s.cone(1.08, 0.6, 14, '#8a6243', { y: 3.0 });
  return s.build();
});

export const antenna = memo('antenna', () => {
  const s = new Shape();
  s.cyl(0.05, 0.08, 3.2, 6, '#8a8f98');
  s.box(0.9, 0.05, 0.05, '#8a8f98', { y: 2.4 });
  s.box(0.6, 0.05, 0.05, '#8a8f98', { y: 2.9 });
  return s.build();
});
