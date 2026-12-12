import * as THREE from 'three';
import { tileCached as tile } from './tiler.js'; // layouts repeat, so tilings are reused
import * as P from './props.js';
import { scenes, groundScene } from './scenes.js';
import { sceneApi } from './stage.js';
import { buildSurroundings, lot, BLOCK } from './surroundings.js';
import { propItem } from './groups.js';
import { seeded, pick } from './rng.js';

export const FLOOR_H = 5; // one cube of slab + four of wall
export const FOOTPRINT = 14; // cells; x and z run from -7 to 6
const MIN = -FOOTPRINT / 2;
const MAX = FOOTPRINT / 2 - 1;
const WALL_H = 4;
const ACCENT_SHARE = 0.4; // share of each floor's top-course pieces washed in the brand colour
const CONTEXT = true; // tetromino neighbourhood and a watercolour sky behind the tower

// The four wall faces of a floor. Each is tiled as its own 2D grid (u along the wall, v up).
// Corners belong to exactly one face. Windows are 2 x 2 holes in rows 1-2. The back walls are
// only seen from inside, so they get one window each by the front corner and stay free for props.
const FACES = [
  { front: true, len: 14, axis: 'z', windows: [2, 6, 10], cell: (u, y) => [MIN + u, y, MAX], pane: (u, y) => [[MIN + u + 1, y, MAX + 0.5], 0] },
  { front: true, len: 13, axis: 'x', windows: [2, 6, 10], cell: (u, y) => [MAX, y, MIN + u], pane: (u, y) => [[MAX + 0.5, y, MIN + u + 1], Math.PI / 2] },
  { front: false, len: 13, axis: 'z', windows: [10], cell: (u, y) => [MIN + u, y, MIN], pane: (u, y) => [[MIN + u + 1, y, MIN + 0.5], 0] },
  { front: false, len: 12, axis: 'x', windows: [9], cell: (u, y) => [MIN, y, MIN + 1 + u], pane: (u, y) => [[MIN + 0.5, y, MIN + 2 + u], Math.PI / 2] },
];

const tone = (rand) => (rand() < 0.3 ? 1 : 0);

const slabTiles = (rand) => tile(FOOTPRINT, FOOTPRINT, undefined, rand);

/**
 * Builds the tower: tetromino pieces into `ctx.pieces`, watercolour scenes into `ctx.root`.
 * `floorDefs` are { scene, underground, shots } from the top floor down; underground ones come last.
 * Groups: `roof`, and for floor i: `f{i}-front` (camera-facing walls) and `f{i}-rest`.
 */
export function buildTower(ctx, floorDefs) {
  const { pieces } = ctx;
  const N = floorDefs.filter((d) => !d.underground).length; // floors above ground
  const rand = seeded(42);

  groundScene(sceneApi(ctx, 0, 'static'), sceneApi(ctx, 0, 'ground-cut'));
  buildGround(ctx);
  const blocks = CONTEXT ? buildContext(ctx) : [];
  buildSurroundings(ctx, blocks);

  const floors = floorDefs.map(({ scene: key, underground, shots = null, logo = null }, i) => {
    const scene = scenes[key];
    if (!scene) throw new Error(`No scene called "${key}" in scenes.js`);
    const baseY = (N - 1 - i) * FLOOR_H;
    const wallY = baseY + 1;
    const rest = `f${i}-rest`;
    const front = `f${i}-front`;
    const lobby = i === N - 1;
    // Underground floors come after the lobby, so baseY comes out negative.

    // Slab
    for (const cells of slabTiles(rand)) {
      pieces.add(cells.map(([u, v]) => [MIN + u, baseY, MIN + v]), rest, { axis: 'y', tone: tone(rand) });
    }

    // Walls, with windows (and a door on the lobby's front)
    FACES.forEach((face, fi) => {
      const holes = underground ? [] : face.windows.map((u0) => ({ u0, v0: 1 }));
      if (lobby && fi === 0) holes[1].v0 = 0; // front door
      const blocked = (u, v) => holes.some((h) => u >= h.u0 && u < h.u0 + 2 && v >= h.v0 && v < h.v0 + 2);
      const group = face.front ? front : rest;
      for (const cells of tile(face.len, WALL_H, blocked, rand)) {
        const topCourse = cells.some(([, v]) => v === WALL_H - 1);
        const tint = topCourse && rand() < ACCENT_SHARE ? scene.accent : null;
        pieces.add(cells.map(([u, v]) => face.cell(u, wallY + v)), group, { axis: face.axis, tone: tone(rand), tint });
      }
      for (const h of holes) {
        const [pos, rotY] = face.pane(h.u0, wallY + h.v0 + 1);
        pieces.addPane(pos, rotY, group);
      }
    });

    // The floor's scene is built by exhibit.js, from this record
    return { key, baseY, underground, lobby, scene, wallY, rest, shots, logo, accent: scene.accent };
  });

  const roofY = N * FLOOR_H;
  const crane = buildRoof(ctx, roofY, rand);
  const craneTop = crane.top;
  return { W: FOOTPRINT, FLOOR_H, totalH: craneTop, floors, crane, blocks };
}

/**
 * Ground for the basement: an invisible paper cap at y = 0 that hides the basement from above,
 * and the soil section faces that appear when the front of the site is cut away (uCut).
 */
function buildGround({ root, materials }) {
  const cap = new THREE.Mesh(new THREE.PlaneGeometry(140, 140).rotateX(-Math.PI / 2), materials.cap);
  cap.position.y = -0.002;
  cap.renderOrder = -1;
  root.add(cap);

  const R = 18; // reach of the section faces (they fade out raggedly before this)
  const D = 6.5; // depth of the section
  const back = new THREE.PlaneGeometry(R + 7, D).translate((R - 7) / 2, -D / 2, -7); // z = -7, faces +z
  const side = new THREE.PlaneGeometry(R + 7, D).rotateY(Math.PI / 2).translate(-7, -D / 2, (R - 7) / 2); // x = -7, faces +x
  const bottom = new THREE.PlaneGeometry(R + 7, R + 7).rotateX(-Math.PI / 2).translate((R - 7) / 2, -D, (R - 7) / 2);
  for (const g of [back, side, bottom]) {
    const m = new THREE.Mesh(g, materials.soil);
    m.raycast = () => {};
    root.add(m);
  }
}

/**
 * The neighbourhood: hollow blocks tiled with tetrominoes like the tower, behind and beside it
 * (never in front, so they can't hide it, and clear of the basement cutaway). They fade into the
 * paper with distance (ink shader). Plus a watercolour sky wash.
 * Sizes keep every face a multiple of 4 cells: even width and depth, height a multiple of 4.
 * Returns the buildings ({ x0, z0, w, d, h } in cells), for the rooftop plant (surroundings.js).
 */
function buildContext(ctx) {
  const { root, materials, pieces } = ctx;
  const rand = seeded(7);
  const placed = [];
  let tries = 0;
  const S = 2; // neighbourhood cells are 2 x 2 x 2
  // Two blocks with a furnished corner room, placed in the gaps either side of the tower as seen
  // from the opening camera (s: across the screen, b: away from the viewer)
  for (const [sx, bx] of [[-21, 30], [20, 32]]) {
    const cx = (sx - bx) / Math.SQRT2;
    const cz = (-sx - bx) / Math.SQRT2;
    const w = 6;
    const d = 6;
    placed.push({ x0: Math.round(cx / S - w / 2), z0: Math.round(cz / S - d / 2), w, d, h: 8, room: true });
  }
  // The rest stand inside the street blocks (surroundings.js), so the streets run on between them
  while (placed.length < 20 && tries++ < 2000) {
    const w = 4 + 2 * Math.floor(rand() * 2); // in cells: 8 or 12 units
    const d = 4 + 2 * Math.floor(rand() * 2);
    const h = 4 * (1 + Math.floor(rand() * 2)); // 8 or 16 units: well below the tower
    // A block near the tower, and a spot in it (in cells, on the even grid)
    const [i, j] = [Math.floor(rand() * 5) - 2, Math.floor(rand() * 5) - 2];
    if (!i && !j) continue; // the tower's own block
    const spot = (k, size) => {
      const [lo, hi] = lot(k).map((v) => v / S);
      const a0 = Math.ceil(lo);
      const a1 = Math.floor(hi) - size;
      return a1 < a0 ? null : a0 + Math.floor(rand() * (a1 - a0 + 1));
    };
    const x0 = spot(i, w);
    const z0 = spot(j, d);
    if (x0 === null || z0 === null) continue;
    const [cx, cz] = [(x0 + w / 2) * S, (z0 + d / 2) * S];
    // Behind and beside the tower, never in the arc the camera looks from (+x/+z)
    const ang = (THREE.MathUtils.radToDeg(Math.atan2(cz, cx)) + 360) % 360;
    const dist = Math.hypot(cx, cz);
    if (ang < 105 || dist < 34 || dist > 80) continue;
    if (cx + cz > -6) continue;
    if (!((x0 + w) * S < -8 || (z0 + d) * S < -8)) continue; // clear of the cutaway quadrant
    if (placed.some((p) => x0 < p.x0 + p.w + 1 && p.x0 < x0 + w + 1 && z0 < p.z0 + p.d + 1 && p.z0 < z0 + d + 1)) continue;
    placed.push({ x0, z0, w, d, h });
  }
  // The rooms' blocks were placed by hand: check they're clear of the streets too
  for (const p of placed.filter((q) => q.room)) {
    const inLot = (a0, size) => {
      const k = Math.round(((a0 + size / 2) * S) / BLOCK);
      const [lo, hi] = lot(k);
      return a0 * S >= lo && (a0 + size) * S <= hi;
    };
    if (!inLot(p.x0, p.w) || !inLot(p.z0, p.d)) console.warn('neighbourhood: a room block stands on a street', p);
  }
  const rooms = placed.filter((p) => p.room);
  placed.forEach((b, bi) => {
    const { x0, z0, w, d, h } = b;
    const x1 = x0 + w - 1;
    const z1 = z0 + d - 1;
    const room = rooms.indexOf(b); // -1, or which room to furnish
    const v0 = h - 3; // the room's two rows of cells, under the top row
    const inRoom = (v) => room >= 0 && v >= v0 && v < v0 + 2;
    const faces = [
      // Camera-facing faces lose a 2 x 2 block at the shared corner (x1, z1)
      { len: w, axis: 'z', cell: (u, y) => [x0 + u, y, z1], open: (u, v) => inRoom(v) && u >= w - 2 },
      { len: d - 1, axis: 'x', cell: (u, y) => [x1, y, z0 + u], open: (u, v) => inRoom(v) && u >= d - 3 },
      { len: w - 1, axis: 'z', cell: (u, y) => [x0 + u, y, z0], open: () => false },
      { len: d - 2, axis: 'x', cell: (u, y) => [x0, y, z0 + 1 + u], open: () => false },
    ];
    const add = (cells, axis) => pieces.add(cells, 'context', { axis, tone: tone(rand), scale: S, kind: bi + 1 });
    for (const f of faces) {
      for (const cells of tile(f.len, h, f.open, rand)) add(cells.map(([u, v]) => f.cell(u, v)), f.axis);
    }
    for (const cells of tile(w, d, undefined, rand)) add(cells.map(([u, v]) => [x0 + u, h, z0 + v]), 'y');
    if (room < 0) return;

    // Floor and ceiling inside, so the room reads as a room
    for (const y of [v0 - 1, v0 + 2]) {
      for (const cells of tile(w - 2, d - 2, undefined, rand)) add(cells.map(([u, v]) => [x0 + 1 + u, y, z0 + 1 + v]), 'y');
    }
    // Furniture, placed back from the open corner (cx, cz)
    const a = sceneApi(ctx, v0 * S, 'context');
    const cx = x1 * S;
    const cz = z1 * S;
    const r = seeded(31 + room);
    const someone = (o = {}) => P.person({ shirt: pick(r, ['#e4572e', '#2a6fdb', '#4caf50', '#f2b705']), skin: pick(r, ['#f2c9a0', '#c08a5c', '#8a5a3c']), hair: pick(r, ['#2a1f1a', '#6b4a2f', '#c9a15a']), ...o });
    if (room === 0) {
      // A small office: someone working late
      a.rug(cx - 3.8, cz - 3.8, cx - 0.2, cz - 0.2, '#d6b48c', 0.6);
      a.put(P.desk('#f5b971'), cx - 2, cz - 2.9, { shadow: 0.8 });
      a.put(P.chair(), cx - 2, cz - 2.1, { rot: Math.PI, shadow: 0.3 });
      a.put(someone(), cx - 1.9, cz - 1.5, { rot: Math.PI, shadow: 0.4 });
      a.put(P.plant(true), cx - 3.4, cz - 0.8, { shadow: 0.4 });
    } else {
      // A living room: someone watching the game
      a.rug(cx - 3.8, cz - 3.8, cx - 0.2, cz - 0.2, '#7cc6ea', 0.5);
      a.put(P.sofa('#e4572e'), cx - 2.2, cz - 3.1, { s: 0.9, shadow: 0.9 });
      a.put(P.coffeeTable(), cx - 2.2, cz - 1.9, { shadow: 0.4 });
      a.put(someone({ armsUp: true }), cx - 0.9, cz - 1.0, { rot: -2.4, shadow: 0.4 });
      a.put(P.beanbag('#f2b705'), cx - 3.3, cz - 0.9, { shadow: 0.4 });
    }
  });
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(150, 80).rotateY(Math.PI / 4), materials.wash('#c4d8ea', 'blob', 0.5));
  sky.position.set(-48, 28, -48);
  sky.raycast = () => {};
  root.add(sky);
  return placed;
}

/**
 * Roof: slab, parapet and a crane lifting the next piece. Returns what crane.js needs to swing
 * the hook: the top height, the pivot, the cable and its length, and the piece on the hook.
 */
function buildRoof(ctx, roofY, rand) {
  const { pieces, root, groups, materials } = ctx;
  // role: what a piece is, for the roof's storm (storm/materials.js paints the crane's steel yellow)
  const add = (cells, axis, role) => {
    const rec = pieces.add(cells, 'roof', { axis, tone: tone(rand) });
    if (role) rec.role = role;
    return rec;
  };

  for (const cells of slabTiles(rand)) {
    add(cells.map(([u, v]) => [MIN + u, roofY, MIN + v]), 'y');
  }
  const inner = (u, v) => u > 0 && u < FOOTPRINT - 1 && v > 0 && v < FOOTPRINT - 1;
  for (const cells of tile(FOOTPRINT, FOOTPRINT, inner, rand)) {
    add(cells.map(([u, v]) => [MIN + u, roofY + 1, MIN + v]), 'y');
  }

  const deck = roofY + 1;
  const z = -5;
  const line = (n, f) => Array.from({ length: n }, (_, k) => f(k));
  // Mast: three upright I pieces
  for (let k = 0; k < 3; k++) add(line(4, (j) => [-5, deck + k * 4 + j, z]), 'x', 'crane');
  // Jib: three I pieces lying along x, with an O counterweight under its tail
  const jibY = deck + 12;
  for (let k = 0; k < 3; k++) add(line(4, (j) => [-7 + k * 4 + j, jibY, z]), 'z', 'crane');
  add([[-7, jibY - 2, z], [-6, jibY - 2, z], [-7, jibY - 1, z], [-6, jibY - 1, z]], 'z');
  // The piece on the hook (a T, point down), hanging from a cable off the jib's underside. The
  // cable hangs from its pivot so it can swing (crane.js).
  const hookY = deck + 5;
  const hook = add([[2, hookY + 1, z], [3, hookY + 1, z], [4, hookY + 1, z], [3, hookY, z]], 'z', 'load');
  const pivot = new THREE.Vector3(3.5, jibY, z + 0.5);
  const length = jibY - hookY - 2; // to the top of the piece
  const cable = new THREE.Mesh(new THREE.BoxGeometry(0.05, length, 0.05), materials.line);
  cable.geometry.translate(0, -length / 2, 0);
  cable.position.copy(pivot);
  root.add(cable);
  groups.add('roof', propItem(cable));

  // Materials waiting on the deck
  add([[1, deck, 1], [2, deck, 1], [2, deck, 2], [3, deck, 2]], 'y', 'cargo');
  add([[-3, deck, 3], [-2, deck, 3], [-1, deck, 3], [-1, deck, 2]], 'y', 'cargo');
  for (const y of [deck, deck + 1]) add([[3, y, -2], [4, y, -2], [3, y, -1], [4, y, -1]], 'y', 'cargo');

  // deck / jibY: heights; mast: the mast's centre at the deck; jibStart / jibEnd: the jib's ends (x)
  const mast = new THREE.Vector3(-4.5, deck, z + 0.5);
  return { top: jibY + 1, pivot, length, cable, hook, deck, jibY, mast, jibStart: -7, jibEnd: 5 };
}
