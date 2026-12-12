import * as P from './props.js';
import { sceneApi } from './stage.js';
import { seeded, pick } from './rng.js';

// The area around the tower: a square ring of streets around the plaza (lanes, a centre line left
// as bare paper, pavements), rows of street trees and lamps and parked cars on the far sides, and
// plant and tanks on the neighbours' roofs. Repeated props are instanced (one draw call per kind) and none of it
// casts shadows, so it stays cheap. Streets in front of the tower (x > -7 and z > -7) dissolve
// with the basement cutaway like the rest of the ground there.

// The street grid: centre lines at x, z = RING + k * BLOCK. The drawing shows the ring round the
// plaza; the roof's storm (storm/city.js) runs the whole grid out to the horizon, so the
// neighbourhood stands inside the blocks (lots(), used by building.js), clear of every street.
export const RING = 20; // distance of the streets' centre lines from the tower's axis
export const BLOCK = 40; // street spacing
const LANE = 2.85; // width of each lane; a 0.3 gap between them is the centre line
const WALK = 1.6; // pavement width
export const KERB = 0.15 + LANE + WALK; // from a street's centre line to the back of its pavement

/** The buildable span [lo, hi] of the block centred at k * BLOCK along one axis. */
export const lot = (k) => [k * BLOCK - (BLOCK / 2 - KERB) + 1, k * BLOCK + (BLOCK / 2 - KERB) - 1];
const REACH = 27; // how far the streets run (the neighbourhood starts beyond about 34)
const CARS = ['#c0392b', '#2a6fdb', '#f2b705', '#e9e6df', '#3a3d44', '#4caf50', '#8a9199'];

const front = (x, z) => x > -7 && z > -7; // inside the basement cutaway's quadrant

/**
 * ctx: the build context; blocks: the neighbourhood buildings from buildContext() in building.js
 * ({ x0, z0, w, d, h } in cells of 2 units).
 */
export function buildSurroundings(ctx, blocks) {
  const keep = sceneApi(ctx, 0, 'static');
  const cut = sceneApi(ctx, 0, 'ground-cut');
  const r = seeded(51);
  streets(keep, cut);
  streetProps(keep, cut, r);
  rooftops(sceneApi(ctx, 0, 'context'), blocks, r);
}

/** A rectangle of wash from (x0, z0) to (x1, z1), cut away in front if it reaches there. */
function patch(keep, cut, x0, z0, x1, z1, colour, strength) {
  const api = front(Math.max(x0, x1), Math.max(z0, z1)) ? cut : keep;
  api.rug(x0, z0, x1, z1, colour, strength, { cut: api === cut });
}

function streets(keep, cut) {
  const asphalt = '#a7a49e';
  const pavement = '#dad6ce';
  for (const side of [-1, 1]) {
    const c = side * RING;
    // Streets along x (z = +-20): full length
    patch(keep, cut, -REACH, c + 0.15, REACH, c + 0.15 + LANE, asphalt, 0.75);
    patch(keep, cut, -REACH, c - 0.15 - LANE, REACH, c - 0.15, asphalt, 0.75);
    patch(keep, cut, -REACH, c + 3, REACH, c + 3 + WALK, pavement, 0.45);
    patch(keep, cut, -REACH, c - 3 - WALK, REACH, c - 3, pavement, 0.45);
    // Streets along z (x = +-20): in pieces between the crossings, so no wash lies on another
    for (const [z0, z1] of [[-REACH, -RING - 3], [-RING + 3, RING - 3], [RING + 3, REACH]]) {
      patch(keep, cut, c + 0.15, z0, c + 0.15 + LANE, z1, asphalt, 0.75);
      patch(keep, cut, c - 0.15 - LANE, z0, c - 0.15, z1, asphalt, 0.75);
      const w0 = z0 === -REACH ? z0 : z0 + WALK;
      const w1 = z1 === REACH ? z1 : z1 - WALK;
      patch(keep, cut, c + 3, w0, c + 3 + WALK, w1, pavement, 0.45);
      patch(keep, cut, c - 3 - WALK, w0, c - 3, w1, pavement, 0.45);
    }
  }
}

function streetProps(keep, cut, r) {
  const trees = [];
  const lamps = [];
  const inner = RING - 3 - WALK / 2; // the pavement on the plaza side
  for (let t = -14; t <= 14; t += 4.5) {
    for (const side of [-1, 1]) {
      // Rows along the four sides; leave the entrance path (x = 0, z > 0) clear
      const rows = [
        { x: side * inner, z: t, rot: side < 0 ? -Math.PI / 2 : Math.PI / 2 },
        { x: t, z: side * inner, rot: side < 0 ? Math.PI : 0 },
      ];
      for (const row of rows) {
        if (row.z > 0 && Math.abs(row.x) < 3) continue;
        trees.push({ x: row.x, z: row.z, rot: r() * 6, s: 0.85 + r() * 0.3 });
        // A lamp between this tree and the next, arm over the road
        const along = row.x === t ? [2.25, 0] : [0, 2.25];
        if (t + 2.25 <= 14) lamps.push({ x: row.x + along[0], z: row.z + along[1], rot: row.rot });
      }
    }
  }
  // Parked cars along the outer kerbs
  const cars = [];
  for (const side of [-1, 1]) {
    const kerb = side * (RING + 0.15 + LANE - 1.1);
    for (let i = 0; i < 4; i++) {
      const t = -22 + i * 11 + (r() - 0.5) * 4;
      cars.push({ x: kerb, z: t, rot: r() < 0.5 ? 0 : Math.PI, colour: pick(r, CARS) });
      cars.push({ x: t + 2, z: kerb, rot: r() < 0.5 ? Math.PI / 2 : -Math.PI / 2, colour: pick(r, CARS) });
    }
  }
  // Only on the far sides: the camera looks in across the near ones (x > 9 or z > 9), where
  // trees and lamps would stand between it and the tower
  const far = (p) => p.x < 9 && p.z < 9;
  for (const [geom, list, tint] of [[P.streetTree(), trees, false], [P.streetLamp(), lamps, false], [P.car(), cars, true]]) {
    const back = list.filter((p) => far(p) && !front(p.x, p.z));
    const fwd = list.filter((p) => far(p) && front(p.x, p.z));
    const made = [back.length && keep.many(geom, back, { tint }), fwd.length && cut.many(geom, fwd, { tint })];
    // The roof's storm leaves the parked cars out: its streets have their own traffic (storm/city.js)
    if (list === cars) for (const m of made) if (m) m.userData.notInStorm = true;
  }
}

/** Plant on the neighbours' roofs: air-conditioning units, water tanks and aerials. */
function rooftops(a, blocks, r) {
  const units = [];
  const tanks = [];
  const masts = [];
  const S = 2;
  for (const b of blocks) {
    const top = (b.h + 1) * S;
    const inside = (m) => [(b.x0 + m + r() * (b.w - 2 * m)) * S, (b.z0 + m + r() * (b.d - 2 * m)) * S];
    const n = 1 + Math.floor(r() * 2);
    for (let i = 0; i < n; i++) {
      const [x, z] = inside(1);
      units.push({ x, z, y: top, rot: Math.floor(r() * 4) * (Math.PI / 2) });
    }
    if (r() < 0.4) {
      const [x, z] = inside(1.2);
      tanks.push({ x, z, y: top, rot: r() * 6 });
    }
    if (r() < 0.35) {
      const [x, z] = inside(0.8);
      masts.push({ x, z, y: top, rot: r() * 6 });
    }
  }
  if (units.length) a.many(P.roofUnit(), units);
  if (tanks.length) a.many(P.waterTower(), tanks);
  if (masts.length) a.many(P.antenna(), masts);
}
