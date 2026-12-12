import * as THREE from 'three';
import { rgb } from './rng.js';
import { hooks } from './groups.js';
import { spring, squashAbout, PIECE_SQUASH, SETTLE_TIME } from './settle.js';

// Units: 1 = one cube. A piece is any set of cells matching one of these shapes in any of the
// 24 cube rotations (which covers every tetromino orientation in every wall plane, including
// mirrored S/Z and L/J). 'M' is a single cube, used only if the tiler has to fall back.
const BASE = {
  I: [[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0]],
  O: [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0]],
  T: [[0, 0, 0], [1, 0, 0], [2, 0, 0], [1, 1, 0]],
  S: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [2, 1, 0]],
  L: [[0, 0, 0], [1, 0, 0], [2, 0, 0], [2, 1, 0]],
  M: [[0, 0, 0]],
};

const ROTATIONS = (() => {
  const out = [];
  const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  for (const p of perms) {
    for (let s = 0; s < 8; s++) {
      const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      for (let r = 0; r < 3; r++) m[r][p[r]] = s & (1 << r) ? -1 : 1;
      const det =
        m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
        m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
        m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
      if (det === 1) out.push(m);
    }
  }
  return out;
})();

const mul = (m, c) => [0, 1, 2].map((r) => m[r][0] * c[0] + m[r][1] * c[1] + m[r][2] * c[2]);
const minOf = (cells) => [0, 1, 2].map((k) => Math.min(...cells.map((c) => c[k])));
const keyOf = (cells) => {
  const mn = minOf(cells);
  return cells.map((c) => c.map((v, k) => v - mn[k]).join(',')).sort().join(';');
};

const LOOKUP = new Map();
for (const [name, cells] of Object.entries(BASE)) {
  for (const R of ROTATIONS) {
    const rc = cells.map((c) => mul(R, c));
    const key = keyOf(rc);
    if (!LOOKUP.has(key)) LOOKUP.set(key, { name, R, min: minOf(rc) });
  }
}

// ---------- Geometry ----------

function quad(out, centre, n, u, v, w, h, edge) {
  for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
    for (let k = 0; k < 3; k++) out.pos.push(centre[k] + u[k] * (a - 0.5) * w + v[k] * (b - 0.5) * h);
    out.nor.push(...n);
    out.uv.push(a, b);
    out.edge.push(...edge);
  }
}

function toGeometry(out) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(out.nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(out.uv, 2));
  g.setAttribute('aEdge', new THREE.Float32BufferAttribute(out.edge, 4));
  return g;
}

/** Outer faces of a set of unit cubes (centred on integer coords), with ink-line flags per side. */
function pieceGeometry(cells) {
  const set = new Set(cells.map((c) => c.join(',')));
  const has = (c) => set.has(c.join(','));
  const add = (a, b) => a.map((x, i) => x + b[i]);
  const out = { pos: [], nor: [], uv: [], edge: [] };
  for (const c of cells) {
    for (let ax = 0; ax < 3; ax++) {
      for (const sg of [1, -1]) {
        const n = [0, 0, 0];
        n[ax] = sg;
        if (has(add(c, n))) continue;
        const u = [0, 0, 0];
        u[(ax + 1) % 3] = 1;
        const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
        // Draw a line on a side unless the piece carries on flat past it.
        const side = (d) => {
          const nb = add(c, d);
          return !has(nb) || has(add(nb, n)) ? 1 : 0;
        };
        const neg = (a) => a.map((x) => -x);
        quad(out, add(c, n.map((x) => x / 2)), n, u, v, 1, 1, [side(neg(u)), side(u), side(neg(v)), side(v)]);
      }
    }
  }
  return toGeometry(out);
}

/** A 2 x 2 window pane facing +z, centred on the origin. */
function paneGeometry() {
  const out = { pos: [], nor: [], uv: [], edge: [] };
  quad(out, [0, 0, 0], [0, 0, 1], [1, 0, 0], [0, 1, 0], 2, 2, [1, 1, 1, 1]);
  return toGeometry(out);
}

// ---------- Piece system ----------

const AXES = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
const _m = new THREE.Matrix4();
const _t = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _sq = new THREE.Matrix4();
const _push = new THREE.Matrix4();
// How far pieces travel (in cells) before vanishing / after spawning; enough to leave the frame.
const RISE_MIN = 14;
const RISE_VARY = 1; // all the same, so a falling piece never overtakes the row below it
const TURN_CLEAR = 3;
const clamp01 =(x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * Collects pieces into animation groups, then draws them with one InstancedMesh per shape.
 * Each piece's animation: flash to ink, then rise straight up a cell at a time, turning in
 * quarter-turn snaps. Backwards it is the build: pieces fall into place and flash as they lock.
 */
export class PieceSystem {
  records = [];
  meshes = [];
  settling = new Set(); // pieces springing after they land (settle.js)

  constructor(groups) {
    this.groups = groups;
  }

  /**
   * cells: integer cell coords [[x, y, z], ...]; cell (x, y, z) fills the cube [x, x+1] etc.
   * axis: the piece's plane normal ('x' | 'y' | 'z'), which it spins around when it flies.
   * tone: small shading variation. tint: optional brand colour washed over the piece.
   * scale: size of a cell (the neighbourhood uses bigger cells so it reads less busy).
   * kind: 0 for the tower, n > 0 for neighbourhood building n (picks its colour, see palettes.js).
   */
  add(cells, group, { axis = 'y', tone = 0, tint = null, scale = 1, kind = 0 } = {}) {
    const hit = LOOKUP.get(keyOf(cells));
    if (!hit) throw new Error(`Not a tetromino: ${JSON.stringify(cells)}`);
    const mn = minOf(cells);
    const R = hit.R;
    const t = [0, 1, 2].map((k) => mn[k] - hit.min[k] + 0.5);
    const base = new THREE.Matrix4().set(
      R[0][0], R[0][1], R[0][2], t[0],
      R[1][0], R[1][1], R[1][2], t[1],
      R[2][0], R[2][1], R[2][2], t[2],
      0, 0, 0, 1,
    );
    if (scale !== 1) base.premultiply(new THREE.Matrix4().makeScale(scale, scale, scale));
    const centre = new THREE.Vector3();
    for (const c of cells) centre.add(new THREE.Vector3(c[0] + 0.5, c[1] + 0.5, c[2] + 0.5));
    centre.divideScalar(cells.length).multiplyScalar(scale);
    const top = (Math.max(...cells.map((c) => c[1])) + 1) * scale;
    const rec = this.#record(hit.name, base, centre, top, AXES[axis], group, tone, tint);
    rec.bottom = Math.min(...cells.map((c) => c[1])) * scale; // squashes about this when it lands
    rec.kind = kind;
    rec.cells = cells.map((c) => [...c]); // for checking (window.world in ?debug)
    return rec;
  }

  /** A window pane centred at `pos`, rotated about y (0 faces +z, PI/2 faces +x). */
  addPane(pos, rotY, group) {
    const base = new THREE.Matrix4().makeRotationY(rotY).setPosition(...pos);
    const centre = new THREE.Vector3(...pos);
    const axis = new THREE.Vector3(0, 0, 1).applyAxisAngle(AXES.y, rotY);
    const rec = this.#record('pane', base, centre, centre.y + 1, axis, group, 0, null);
    rec.bottom = centre.y - 1;
    return rec;
  }

  #record(shape, base, centre, top, axis, group, tone, tint) {
    const rec = {
      shape,
      base,
      centre,
      top,
      sweep: centre.x - centre.z,
      early: false,
      tone,
      tint: tint ? rgb(tint) : null,
      axis,
      // Quarter turns made during the flight: -1, 0, 1 or 2 (0 = falls without turning)
      turns: [-1, 0, 1, 1, 2][Math.floor(Math.random() * 5)],
      rise: RISE_MIN + Math.floor(Math.random() * RISE_VARY),
      mesh: null,
      index: -1,
      hidden: false,
      apply: (tt) => this.#write(rec, tt),
    };
    this.records.push(rec);
    this.groups.add(group, rec);
    return rec;
  }

  #write(r, t) {
    const flash = r.flash ?? smooth(0, 0.12, t) * (1 - smooth(0.3, 0.55, t)); // r.flash: ripple.js
    const m = clamp01((t - 0.2) / 0.8);
    // Like gravity in the game: constant speed, whole cells at a time, straight up or down.
    const cells = Math.floor(m * r.rise + 1e-6);
    // Rotation snaps a quarter turn at a time, spread over the flight.
    const n = Math.abs(r.turns);
    // Turns happen only while at least TURN_CLEAR cells above the landing spot, so a piece is
    // back in its final orientation before it gets near its neighbours.
    const high = clamp01((cells - TURN_CLEAR) / Math.max(1, r.rise - TURN_CLEAR));
    const done = n ? Math.min(n, Math.ceil(high * n)) : 0;
    const s = t >= 1 || r.removed ? 1e-4 : 1; // r.removed: pulled out of the wall (ripple.js), for good // spawn / vanish instantly; never 0, keeps raycasting happy
    _p.copy(r.centre);
    _p.y += cells;
    _q.setFromAxisAngle(r.axis, Math.sign(r.turns) * done * (Math.PI / 2));
    _s.setScalar(s);
    _m.compose(_p, _q, _s);
    _t.makeTranslation(-r.centre.x, -r.centre.y, -r.centre.z);
    _m.multiply(_t).multiply(r.base);
    // A free pose (crane.js: swinging on the hook): its centre moved and turned by r.pose
    if (r.pose && t < 1) _m.copy(r.pose).multiply(_t).multiply(r.base);
    // Landing while building (t falling to the last cell): start its settle; leaving cancels it
    const now = this.now || performance.now(); // the frame's time (tick), so the spring runs on one clock
    if (r.t !== undefined && t < r.t && cells === 0 && r.lift > 0 && !hooks.reducedMotion) {
      r.landed = now;
      this.settling.add(r);
    } else if (t > (r.t ?? 0)) {
      r.landed = 0;
    }
    if (r.push && cells === 0) _m.premultiply(_push.makeTranslation(r.push.x, r.push.y, r.push.z)); // ripple.js
    if (r.landed && cells === 0) {
      const k = spring((now - r.landed) / 1000);
      if (k) _m.premultiply(squashAbout(r.centre.x, r.bottom, r.centre.z, k * PIECE_SQUASH, _sq));
    }
    r.mesh.setMatrixAt(r.index, _m);
    r.mesh.geometry.attributes.aFx.setX(r.index, flash);
    r.mesh.userData.dirty = true;
    r.hidden = t >= 1 || !!r.removed;
    r.t = t;
    r.lift = cells; // cells above its place
  }

  /** Redraws a piece where it is now (after changing its pose). */
  write(r) {
    this.#write(r, r.t ?? 0);
  }

  /** Moves a standing piece `d` cells along `dir` from its place (null: back in place). */
  nudge(r, dir, d = 0) {
    if (dir) (r.push ??= new THREE.Vector3()).copy(dir).multiplyScalar(d);
    else r.push = null;
    this.#write(r, r.t);
  }

  /** Moves settling pieces on; true if any moved (the world then redraws). */
  tick(now) {
    this.now = now;
    if (!this.settling.size) return false;
    for (const r of this.settling) {
      if (!r.landed || now - r.landed > SETTLE_TIME * 1000) {
        r.landed = 0;
        this.settling.delete(r);
      }
      this.#write(r, r.t);
    }
    return true;
  }

  build(materials) {
    const root = new THREE.Group();
    const byShape = new Map();
    for (const r of this.records) {
      if (!byShape.has(r.shape)) byShape.set(r.shape, []);
      byShape.get(r.shape).push(r);
    }
    for (const [shape, list] of byShape) {
      const glass = shape === 'pane';
      const geom = glass ? paneGeometry() : pieceGeometry(BASE[shape]);
      const fx = new Float32Array(list.length * 3);
      const tint = new Float32Array(list.length * 3).fill(1);
      const kind = new Float32Array(list.length);
      list.forEach((r, i) => {
        fx[i * 3 + 1] = r.tone;
        kind[i] = r.kind ?? 0;
        if (r.tint) {
          fx[i * 3 + 2] = 1;
          tint.set(r.tint, i * 3);
        }
      });
      geom.setAttribute('aFx', new THREE.InstancedBufferAttribute(fx, 3).setUsage(THREE.DynamicDrawUsage));
      geom.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 3));
      geom.setAttribute('aKind', new THREE.InstancedBufferAttribute(kind, 1));
      const mesh = new THREE.InstancedMesh(geom, glass ? materials.glass : materials.ink, list.length);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false; // pieces fly outside the original bounds
      mesh.userData.records = list;
      mesh.userData.glass = glass;
      list.forEach((r, i) => {
        r.mesh = mesh;
        r.index = i;
      });
      this.meshes.push(mesh);
      root.add(mesh);
    }
    return root;
  }

  /** Upload the instances that changed this frame. */
  flush() {
    for (const m of this.meshes) {
      if (!m.userData.dirty) continue;
      m.userData.dirty = false;
      m.instanceMatrix.needsUpdate = true;
      m.geometry.attributes.aFx.needsUpdate = true;
    }
  }

  dispose() {
    for (const m of this.meshes) {
      m.geometry.dispose();
      m.dispose();
    }
  }
}
