import * as THREE from 'three';

// The roof crane's hook: the piece on it swings as a pendulum you can grab and fling (mouse or
// touch), then it sways to a stop.
//
// The bob's horizontal offset d from under the pivot (cells), with gravity pulling it back
// (small-angle, so d'' = -(G / L) d - damping) and the cable keeping it L from the pivot. Runs only
// while it moves, so a still crane costs nothing.

const G = 30; // cells / s^2 (a swing of about 2.6 s on the 5-cell cable)
const DAMP = 0.8; // 1/s: a gentle sway that dies away in about ten seconds
const DAMP_REDUCED = 4; // with reduced motion: settles almost at once
const HOLD_STIFF = 140; // pulling the piece towards the pointer while held
const HOLD_DAMP = 18;
const MAX_SWING = 0.8; // of the cable's length
const GRAB_RADIUS = 1.9; // cells round the piece's centre that count as grabbing it
const REST = 0.02; // cells: below this it stops (too small to see), so it stops redrawing
const DOWN = new THREE.Vector3(0, -1, 0);

const _dir = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _t = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _plane = new THREE.Plane();
const _hit = new THREE.Vector3();

export class Crane {
  /** pieces: the PieceSystem. crane: what building.js buildRoof() returned. */
  constructor(pieces, crane, { reducedMotion = false } = {}) {
    this.pieces = pieces;
    this.c = crane;
    this.damp = reducedMotion ? DAMP_REDUCED : DAMP;
    this.d = new THREE.Vector2(); // bob offset (x, z) from under the pivot
    this.v = new THREE.Vector2();
    this.target = new THREE.Vector2();
    this.held = false;
    this.last = 0;
    this.releasedAt = 0;
  }

  /** True while a grab (or the moment just after it) owns the pointer: swipes mustn't change floors. */
  get busy() {
    return this.held || performance.now() - this.releasedAt < 400;
  }

  /** Draws the cable and the hook piece for the current swing. */
  #draw() {
    const { pivot, length, cable, hook } = this.c;
    const h = Math.sqrt(Math.max(0.01, length * length - this.d.lengthSq()));
    _q.setFromUnitVectors(DOWN, _dir.set(this.d.x, -h, this.d.y).normalize());
    cable.quaternion.copy(_q);
    // The piece hangs rigidly off the cable: where it was built, turned about the pivot
    _m.makeTranslation(pivot.x, pivot.y, pivot.z);
    _m.multiply(_t.makeRotationFromQuaternion(_q));
    _m.multiply(_t.makeTranslation(hook.centre.x - pivot.x, hook.centre.y - pivot.y, hook.centre.z - pivot.z));
    (hook.pose ??= new THREE.Matrix4()).copy(_m);
    this.pieces.write(hook);
  }

  /** True if the ray passes over the piece on the hook (so a press there grabs it). */
  hit(ray) {
    const { hook } = this.c;
    _v.set(0, 0, 0).applyMatrix4(hook.pose ?? _m.makeTranslation(hook.centre.x, hook.centre.y, hook.centre.z));
    return ray.distanceSqToPoint(_v) < GRAB_RADIUS * GRAB_RADIUS;
  }

  grab(ray, camera) {
    if (!this.hit(ray)) return false;
    this.held = true;
    this.drag(ray, camera);
    return true;
  }

  /** While held: pull the piece towards where the pointer is, in the plane facing the camera. */
  drag(ray, camera) {
    if (!this.held) return;
    const { pivot, length } = this.c;
    _v.copy(camera.position).sub(pivot).setY(0).normalize();
    _plane.setFromNormalAndCoplanarPoint(_v, pivot);
    if (!ray.intersectPlane(_plane, _hit)) return;
    _dir.copy(_hit).sub(pivot);
    _dir.y = Math.min(_dir.y, -0.3 * _dir.length()); // can't lift it above the jib
    _dir.normalize().multiplyScalar(length);
    this.target.set(_dir.x, _dir.z);
    const max = MAX_SWING * length;
    if (this.target.length() > max) this.target.setLength(max);
  }

  /** Let go: it swings on with the speed it had. */
  release() {
    if (!this.held) return;
    this.held = false;
    this.releasedAt = performance.now();
  }

  /** The roof is about to clear: the piece hangs straight again, so it clears from its place. */
  hangStill() {
    this.held = false;
    this.d.set(0, 0);
    this.v.set(0, 0);
    this.#draw();
    this.c.hook.pose = null;
    this.pieces.write(this.c.hook);
  }

  /** Moves the swing on; true if it moved (the world then redraws). */
  tick(now, active) {
    const dt = Math.min(1 / 30, this.last ? (now - this.last) / 1000 : 0);
    this.last = now;
    if (!active) return false;
    if (!this.held && this.d.lengthSq() < REST * REST && this.v.lengthSq() < REST * REST) return false;
    const { length } = this.c;
    for (let i = 0; i < 2; i++) {
      const h = dt / 2; // two half steps keep it steady at low frame rates
      if (this.held) {
        this.v.x += (HOLD_STIFF * (this.target.x - this.d.x) - HOLD_DAMP * this.v.x) * h;
        this.v.y += (HOLD_STIFF * (this.target.y - this.d.y) - HOLD_DAMP * this.v.y) * h;
      } else {
        const w = G / length;
        this.v.x += (-w * this.d.x - this.damp * this.v.x) * h;
        this.v.y += (-w * this.d.y - this.damp * this.v.y) * h;
      }
      this.d.addScaledVector(this.v, h);
    }
    const max = MAX_SWING * length;
    if (this.d.length() > max) this.d.setLength(max);
    if (!this.held && this.d.lengthSq() < REST * REST && this.v.lengthSq() < REST * REST) {
      this.d.set(0, 0);
      this.v.set(0, 0);
    }
    this.#draw();
    return true;
  }
}
