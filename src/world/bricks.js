import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Units: 1 = one stud width. Heights follow classic brick proportions.
export const BRICK_H = 1.2;
export const PLATE_H = 0.4;
const HEIGHTS = { brick: BRICK_H, plate: PLATE_H };

// How much of a group's animation is spent staggering bricks (0 = all at once, 1 = fully sequential).
const SPREAD = 0.6;

function brickGeometry(h) {
  // Slightly undersized body so seams between bricks read as lines.
  const body = new THREE.BoxGeometry(0.96, h - 0.04, 0.96);
  const stud = new THREE.CylinderGeometry(0.28, 0.28, 0.16, 10);
  stud.translate(0, h / 2 - 0.02 + 0.08, 0);
  return mergeGeometries([body, stud]);
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

/**
 * Collects bricks into named groups, then renders them as one InstancedMesh per brick type.
 * Each group has a `progress` value (0 = assembled, 1 = removed) that drives a staggered
 * fly-away animation. Tween `progress`, set `dirty = true`, and call update() each frame.
 */
export class BrickSystem {
  records = [];
  groups = new Map();
  meshes = [];

  add(type, x, y, z, color, { group = 'static', tag = null, jitter = 0 } = {}) {
    const c = new THREE.Color(color);
    if (jitter) c.offsetHSL(0, 0, (Math.random() - 0.5) * jitter);
    const rec = {
      type,
      base: new THREE.Vector3(x + 0.5, y + HEIGHTS[type] / 2, z + 0.5),
      color: c,
      tag,
      mesh: null,
      index: -1,
      delay: 0,
      dir: new THREE.Vector3(),
      spin: new THREE.Vector3(),
      hidden: false,
    };
    let g = this.groups.get(group);
    if (!g) {
      g = { name: group, bricks: [], progress: 0, dirty: false };
      this.groups.set(group, g);
    }
    g.bricks.push(rec);
    this.records.push(rec);
    return rec;
  }

  group(name) {
    return this.groups.get(name);
  }

  build(material) {
    const root = new THREE.Group();
    for (const [type, h] of Object.entries(HEIGHTS)) {
      const list = this.records.filter((r) => r.type === type);
      if (!list.length) continue;
      const mesh = new THREE.InstancedMesh(brickGeometry(h), material, list.length);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false; // bricks fly outside the original bounds
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      list.forEach((r, i) => {
        r.mesh = mesh;
        r.index = i;
        mesh.setColorAt(i, r.color);
      });
      mesh.userData.records = list;
      this.meshes.push(mesh);
      root.add(mesh);
    }
    for (const g of this.groups.values()) prepareGroup(g);
    for (const r of this.records) writeBrick(r, 0);
    for (const m of this.meshes) {
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor.needsUpdate = true;
    }
    return root;
  }

  update() {
    const touched = new Set();
    for (const g of this.groups.values()) {
      if (!g.dirty) continue;
      g.dirty = false;
      for (const r of g.bricks) {
        const t = THREE.MathUtils.clamp((g.progress - r.delay * SPREAD) / (1 - SPREAD), 0, 1);
        writeBrick(r, t);
        touched.add(r.mesh);
      }
    }
    for (const m of touched) m.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    for (const m of this.meshes) {
      m.geometry.dispose();
      m.dispose();
    }
  }
}

function prepareGroup(g) {
  let minY = Infinity;
  let maxY = -Infinity;
  const centre = new THREE.Vector3();
  for (const r of g.bricks) {
    minY = Math.min(minY, r.base.y);
    maxY = Math.max(maxY, r.base.y);
    centre.add(r.base);
  }
  centre.divideScalar(g.bricks.length || 1);
  const span = maxY - minY || 1;
  g.top = maxY;

  for (const r of g.bricks) {
    // Top bricks leave first (and, reversed, bottom bricks return first: it builds up).
    const h = (r.base.y - minY) / span;
    r.delay = (1 - h) * 0.7 + Math.random() * 0.3;

    const out = new THREE.Vector3(r.base.x - centre.x, 0, r.base.z - centre.z);
    if (out.lengthSq() < 0.01) out.set(Math.random() - 0.5, 0, Math.random() - 0.5);
    out.normalize().multiplyScalar(4 + Math.random() * 6);
    out.y = 6 + Math.random() * 8;
    r.dir.copy(out);
    r.spin.set((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4);
  }
}

function writeBrick(r, t) {
  const e = t * t; // ease-in on the way out, ease-out on the way back
  _p.copy(r.base).addScaledVector(r.dir, e);
  _e.set(r.spin.x * e, r.spin.y * e, r.spin.z * e);
  _q.setFromEuler(_e);
  const s = t < 0.6 ? 1 : Math.max(0, 1 - (t - 0.6) / 0.4);
  _s.setScalar(Math.max(s, 1e-5)); // never exactly 0: keeps matrices invertible for raycasting
  r.hidden = t >= 1;
  _m.compose(_p, _q, _s);
  r.mesh.setMatrixAt(r.index, _m);
}
