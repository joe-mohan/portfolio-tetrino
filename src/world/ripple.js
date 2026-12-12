import * as THREE from 'three';

// Wall ripple (desktop, with a mouse): the tower's outside wall pieces near the pointer ease out
// a little towards you, each on its own spring, and wobble back as the pointer moves on, like
// pressing along a soft model. Only the two outside walls that face the camera take part.
// Click a bulging piece and it's pulled out: it pops out of the wall, tumbles away and is gone for
// the rest of the visit (a reload brings it back). Glass can't be pulled, but once half the frame
// round a window has gone, its pane pops out too.

const LIFT = 0.22; // cells a piece right under the pointer moves out
const RADIUS = 2.2; // cells: how far round the pointer pieces feel it (a Gaussian's width)
const STIFF = 170; // spring stiffness (1/s^2)
const DAMP = 11; // spring damping (1/s): under critical, so pieces overshoot and wobble back
const REST = 1e-3;
const BULGING = 0.04; // cells out before a piece counts as bulging (and can be pulled out)
const POP = 1.4; // cells it pops out when pulled
const POP_TIME = 0.15; // seconds
const FALL = 40; // cells / s^2 as it tumbles away
const TURN_EVERY = 0.16; // seconds per quarter turn as it falls
const GONE_AFTER = 1.1; // seconds until it's hidden (well out of view by then)
const LOOSE = 0.5; // share of the cells round a window that must be gone before its pane pops out
const _pos = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _one = new THREE.Vector3(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0);

export class Ripple {
  /**
   * pieces: the PieceSystem. half: half the tower's width (the outside walls' centres sit half a
   * cell inside it).
   */
  constructor(pieces, half) {
    this.pieces = pieces;
    this.point = null;
    this.last = 0;
    this.walls = [];
    this.byRecord = new Map();
    for (const r of pieces.records) {
      if ((r.kind ?? 0) !== 0 || r.axis.y !== 0) continue; // the tower's walls only (not slabs)
      const along = r.axis.x ? r.centre.x * Math.sign(r.axis.x) : r.centre.z * Math.sign(r.axis.z);
      if (along < half - 1) continue; // the two front outside walls (+x, +z) and their panes
      const normal = r.axis.clone().multiplyScalar(Math.sign(r.axis.x || r.axis.z));
      const w = { r, normal, d: 0, v: 0, gone: null, panes: new Set() };
      this.walls.push(w);
      this.byRecord.set(r, w);
    }
    this.#framePanes();
  }

  /** The point on the tower's outside wall under the pointer (world coords), or null. */
  setPointer(point) {
    this.point = point ? (this.point ?? new THREE.Vector3()).copy(point) : null;
  }

  /**
   * Which wall cells frame each window, so a pane knows when it's lost its frame. A pane sits in
   * a 2 x 2 hole centred on it; its frame is the (up to) 8 wall cells along the hole's sides
   * (a front door has none below it).
   */
  #framePanes() {
    const owner = new Map(); // "x,y,z" -> the wall holding that cell
    for (const w of this.walls) if (w.r.cells) for (const c of w.r.cells) owner.set(c.join(','), w);
    for (const pane of this.walls) {
      if (pane.r.shape !== 'pane') continue;
      const c = pane.r.centre;
      const alongX = !pane.normal.x; // a window in a z-facing wall runs along x
      const plane = Math.floor(alongX ? c.z : c.x); // the wall's cell layer
      const t0 = Math.round(alongX ? c.x : c.z) - 1; // the hole's first cell along the wall
      const y0 = Math.round(c.y) - 1; // and its bottom row
      const at = (t, y) => owner.get((alongX ? [t, y, plane] : [plane, y, t]).join(','));
      const ring = [[t0 - 1, y0], [t0 - 1, y0 + 1], [t0 + 2, y0], [t0 + 2, y0 + 1], [t0, y0 - 1], [t0 + 1, y0 - 1], [t0, y0 + 2], [t0 + 1, y0 + 2]];
      pane.frame = ring.map(([t, y]) => at(t, y)).filter(Boolean); // one entry per cell
      for (const w of pane.frame) w.panes.add(pane);
    }
  }

  /** After a piece is pulled: any window that's lost enough of its frame loses its pane too. */
  #loosen(w) {
    for (const pane of w.panes) {
      if (pane.gone || pane.r.removed || !pane.frame.length) continue;
      const missing = pane.frame.filter((f) => f.gone || f.r.removed).length;
      if (missing >= pane.frame.length * LOOSE) this.remove(pane.r);
    }
  }

  /** True if this piece (a hit from the world's raycast) is bulging out now, so it can be pulled out. */
  bulging(r) {
    const w = this.byRecord.get(r);
    return !!w && !w.gone && r.shape !== 'pane' && w.d > BULGING;
  }

  /** Pulls a bulging piece out of the wall. */
  remove(r) {
    const w = this.byRecord.get(r);
    if (!w || w.gone) return;
    this.pieces.nudge(r, null);
    // It tumbles about the wall's horizontal (so it rolls away from the wall as it falls)
    const axis = new THREE.Vector3().crossVectors(UP, w.normal).normalize();
    w.gone = { start: this.last, from: w.d, axis, spin: Math.random() < 0.5 ? -1 : 1 };
    w.d = w.v = 0;
    if (r.shape !== 'pane') this.#loosen(w);
  }

  /** A pulled-out piece's flight: pop out, then fall, turning a quarter at a time. */
  #fly(w, now) {
    const { r, gone } = w;
    const s = (now - gone.start) / 1000;
    if (s >= GONE_AFTER) {
      r.removed = true;
      r.pose = null;
      r.flash = undefined;
      w.gone = null;
      this.pieces.write(r);
      return;
    }
    const k = Math.min(1, s / POP_TIME);
    const out = gone.from + (POP - gone.from) * (1 - (1 - k) * (1 - k));
    const f = Math.max(0, s - POP_TIME);
    _pos.copy(r.centre).addScaledVector(w.normal, out + f * 3); // keeps drifting away from the wall
    _pos.y -= 0.5 * FALL * f * f;
    _q.setFromAxisAngle(gone.axis, gone.spin * Math.floor(f / TURN_EVERY) * (Math.PI / 2));
    (r.pose ??= new THREE.Matrix4()).compose(_pos, _q, _one);
    r.flash = s < 0.25 ? 1 - s / 0.25 : 0; // the ink flash, like a piece locking or clearing
    this.pieces.write(r);
  }

  /** Moves the springs on; true if anything moved (the world then redraws). */
  tick(now) {
    const dt = Math.min(1 / 30, this.last ? (now - this.last) / 1000 : 0);
    this.last = now;
    let moved = false;
    for (const w of this.walls) {
      const { r } = w;
      if (w.gone) {
        this.#fly(w, now);
        moved = true;
        continue;
      }
      if (r.removed) continue;
      if (r.t !== 0) {
        // Building or clearing: the piece belongs to its group's animation, not the pointer
        if (w.d || w.v) {
          w.d = w.v = 0;
          this.pieces.nudge(r, null);
        }
        continue;
      }
      const target = this.point ? LIFT * Math.exp(-r.centre.distanceToSquared(this.point) / (RADIUS * RADIUS)) : 0;
      if (Math.abs(w.d - target) < REST && Math.abs(w.v) < REST) {
        // Settled where it should be: nothing to draw (a still pointer costs nothing)
        if (target < REST && (w.d || w.v)) {
          w.d = w.v = 0;
          this.pieces.nudge(r, null);
          moved = true;
        }
        continue;
      }
      // Two half steps keep the spring steady at low frame rates
      for (let i = 0; i < 2; i++) {
        w.v += (STIFF * (target - w.d) - DAMP * w.v) * (dt / 2);
        w.d += w.v * (dt / 2);
      }
      this.pieces.nudge(r, w.normal, w.d);
      moved = true;
    }
    return moved;
  }
}
