
// The five free tetrominoes; mirrors and rotations are generated below (19 fixed orientations).
const BASE = [
  [[0, 0], [1, 0], [2, 0], [3, 0]], // I
  [[0, 0], [1, 0], [0, 1], [1, 1]], // O
  [[0, 0], [1, 0], [2, 0], [1, 1]], // T
  [[0, 0], [1, 0], [1, 1], [2, 1]], // S / Z
  [[0, 0], [1, 0], [2, 0], [2, 1]], // L / J
];

function normalise(cells) {
  const mu = Math.min(...cells.map((c) => c[0]));
  const mv = Math.min(...cells.map((c) => c[1]));
  // Sorted in scan order (row by row), so cells[0] is the cell the tiler anchors on.
  return cells.map(([u, v]) => [u - mu, v - mv]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

const ORIENTATIONS = (() => {
  const seen = new Map();
  for (const shape of BASE) {
    for (const flip of [1, -1]) {
      let cur = shape.map(([u, v]) => [u * flip, v]);
      for (let r = 0; r < 4; r++) {
        cur = cur.map(([u, v]) => [-v, u]);
        const n = normalise(cur);
        seen.set(n.join(';'), n);
      }
    }
  }
  return [...seen.values()];
})();

const cache = new Map();

/**
 * Like tile(), but layouts repeat (same size, same holes), so each is tiled at most `variants`
 * times and then reused, mirrored left-right and/or top-bottom where the holes allow.
 * Much faster to build, still varied to look at.
 */
export function tileCached(w, h, blocked = () => false, rand = Math.random, variants = 2) {
  let mask = '';
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) mask += blocked(u, v) ? '1' : '0';
  const key = `${w}x${h}:${mask}`;
  let entry = cache.get(key);
  if (!entry) {
    const at = (u, v) => mask[v * w + u];
    const flips = [[0, 0], [1, 0], [0, 1], [1, 1]].filter(([fu, fv]) => {
      for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) if (at(u, v) !== at(fu ? w - 1 - u : u, fv ? h - 1 - v : v)) return false;
      return true;
    });
    entry = { tilings: [], flips };
    cache.set(key, entry);
  }
  if (entry.tilings.length < variants) entry.tilings.push(tile(w, h, blocked, rand));
  const base = entry.tilings[Math.floor(rand() * entry.tilings.length)];
  const [fu, fv] = entry.flips[Math.floor(rand() * entry.flips.length)];
  return base.map((cells) => cells.map(([u, v]) => [fu ? w - 1 - u : u, fv ? h - 1 - v : v]));
}

/**
 * Tiles a w x h grid with tetrominoes, skipping cells where blocked(u, v) is true.
 * Returns a list of pieces, each a list of four [u, v] cells. Seeded, so the result is stable.
 * If no full tiling is found, leftover cells come back as single-cell pieces.
 */
export function tile(w, h, blocked = () => false, rand = Math.random) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const result = tryTile(w, h, blocked, rand, 40000);
    if (result) return result;
  }
  console.warn(`tile(${w}x${h}): no full tiling found, filling gaps with single cells`);
  const grid = makeGrid(w, h, blocked);
  const pieces = [];
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] === 0) pieces.push([[i % w, Math.floor(i / w)]]);
  }
  return pieces;
}

function makeGrid(w, h, blocked) {
  const grid = new Int8Array(w * h);
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) if (blocked(u, v)) grid[v * w + u] = -1;
  return grid;
}

// Each orientation as offsets from its first cell in scan order (so dv >= 0), flattened for speed.
const OFFSETS = ORIENTATIONS.map((o) => o.map(([u, v]) => [u - o[0][0], v - o[0][1]]));
const STEPS = [1, 2, 3, 4, 5, 6, 7, 8, 9]; // all coprime with 19 orientations: each visits every one

function tryTile(w, h, blocked, rand, budget) {
  const grid = makeGrid(w, h, blocked);
  const pieces = [];
  const n = OFFSETS.length;

  function fits(o, u0, v0) {
    for (let k = 0; k < 4; k++) {
      const u = u0 + o[k][0];
      const v = v0 + o[k][1];
      if (u < 0 || u >= w || v >= h || grid[v * w + u] !== 0) return false;
    }
    return true;
  }
  function mark(o, u0, v0, value) {
    for (let k = 0; k < 4; k++) grid[(v0 + o[k][1]) * w + u0 + o[k][0]] = value;
  }

  function solve(from) {
    let i = from;
    while (i < grid.length && grid[i] !== 0) i++;
    if (i === grid.length) return true;
    if (--budget < 0) return false;
    const u0 = i % w;
    const v0 = (i - u0) / w;
    // Random order without allocating: a random start and a random stride through all 19
    const start = Math.floor(rand() * n);
    const step = STEPS[Math.floor(rand() * STEPS.length)];
    for (let k = 0; k < n; k++) {
      const o = OFFSETS[(start + k * step) % n];
      if (!fits(o, u0, v0)) continue;
      mark(o, u0, v0, 1);
      pieces.push(o.map(([du, dv]) => [u0 + du, v0 + dv]));
      if (solve(i + 1)) return true;
      pieces.pop();
      mark(o, u0, v0, 0);
      if (budget < 0) return false;
    }
    return false;
  }

  return solve(0) ? pieces : null;
}
