import * as THREE from 'three';

// Settle: a damped spring played when something lands, so pieces and props feel like they have
// weight. Pieces squash a little and spring back as they lock in; props that drop onto a floor
// squash and sway slightly about their base. Time-based (not tied to the group's progress), and
// only running while something is settling, so a still view still costs nothing.

export const SETTLE_TIME = 0.5; // seconds
export const PIECE_SQUASH = 0.12; // pieces: height lost at the moment of impact
const PROP_SQUASH = 0.08;
const PROP_SWAY = 0.07; // radians

/**
 * The spring at `s` seconds after landing, 0 at rest: starts at 1 (the impact), swings past
 * zero (a little stretch) and dies away by SETTLE_TIME.
 */
export function spring(s) {
  if (s <= 0 || s >= SETTLE_TIME) return 0;
  const p = s / SETTLE_TIME;
  return Math.exp(-4 * p) * Math.cos(2.6 * Math.PI * p) * (1 - p);
}

/** A squash of `amount` (0..1 of the height) about a pivot on the ground, as a matrix to premultiply. */
const _sq = new THREE.Matrix4();
const _tr = new THREE.Matrix4();
export function squashAbout(px, py, pz, amount, out) {
  const sy = 1 - amount;
  const sxz = 1 + amount * 0.35; // a little wider (not all the volume: neighbours sit close)
  out.makeTranslation(px, py, pz);
  out.multiply(_sq.makeScale(sxz, sy, sxz));
  return out.multiply(_tr.makeTranslation(-px, -py, -pz));
}

// ---------- Props ----------

const props = new Map(); // obj -> { start, q0, s0, axis }
const _q = new THREE.Quaternion();
const _axis = new THREE.Vector3();

/** A prop has just landed on its floor: start its settle. */
export function settleProp(obj) {
  const prev = props.get(obj);
  const a = Math.random() * Math.PI * 2;
  props.set(obj, {
    start: performance.now(),
    q0: prev?.q0 ?? obj.quaternion.clone(),
    s0: prev?.s0 ?? obj.scale.clone(),
    axis: new THREE.Vector3(Math.cos(a), 0, Math.sin(a)),
  });
}

/** Stop a prop's settle (it's leaving), putting it back square. */
export function stopProp(obj) {
  const st = props.get(obj);
  if (!st) return;
  obj.quaternion.copy(st.q0);
  obj.scale.copy(st.s0);
  props.delete(obj);
}

/** Moves every settling prop on; true if any moved (the world then redraws). */
export function tickProps(now) {
  if (!props.size) return false;
  for (const [obj, st] of props) {
    const s = (now - st.start) / 1000;
    const k = spring(s);
    // Sway: a quarter of a swing behind the squash, so it rocks as it springs back
    const sway = spring(Math.max(0, s - 0.06)) * PROP_SWAY;
    obj.quaternion.copy(st.q0).premultiply(_q.setFromAxisAngle(_axis.copy(st.axis), sway));
    const sy = 1 - k * PROP_SQUASH;
    obj.scale.set(st.s0.x / Math.sqrt(sy), st.s0.y * sy, st.s0.z / Math.sqrt(sy));
    if (s >= SETTLE_TIME) stopProp(obj);
  }
  return true;
}
