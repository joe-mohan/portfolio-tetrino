import * as THREE from 'three';

// Low-res pixel art for the Evo arcade cabinets: two players in a versus match on a loop, drawn into an
// 80 x 60 canvas (4:3, like the cabinets' screens) and shown with hard nearest-neighbour pixels.
// Everything is drawn with rectangles: two stages (a temple at dusk, a neon street at night),
// two martial artists in a handful of poses, outlined like sprites, and a HUD with health bars,
// a round timer and a K.O. Both cabinets show the same match in sync; at the end of each round the
// winner's screen says YOU WIN and the other YOU LOSE. The bout is a fixed script (FIGHT) played at 10 frames a second; the
// world only animates it while its floor is in view (world.js, `live`), and with reduced motion
// the screen holds its first frame.

const W = 80;
const H = 60;
const FLOOR = 54; // where the fighters stand
const FPS = 10;
const INK = '#1a1424';

// A 3 x 5 pixel font, just the characters used
const GLYPHS = {
  0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111',
  4: '101101111001001', 5: '111100111001111', 6: '111100111101111', 7: '111001001001001',
  8: '111101111101111', 9: '111101111001111', P: '111101111100100', K: '101101110101101',
  O: '111101101101111', '.': '000000000000010', Y: '101101010010010', U: '101101101101111',
  W: '101101111111101', I: '111010010010111', N: '110101101101101', L: '100100100100111',
  S: '111100111001111', E: '111100111100111', R: '110101110101101', D: '110101101101110',
  F: '111100110100100', G: '111100101101111', H: '101101111101101', T: '111010010010010',
};

function text(g, str, x, y, colour, { scale = 1, shadow = INK } = {}) {
  for (const [d, col] of [[scale, shadow], [0, colour]]) {
    g.fillStyle = col;
    [...str].forEach((ch, i) => {
      const bits = GLYPHS[ch];
      if (!bits) return;
      for (let k = 0; k < 15; k++) {
        if (bits[k] === '1') g.fillRect(x + (i * 4 + (k % 3)) * scale + d, y + Math.floor(k / 3) * scale + d, scale, scale);
      }
    });
  }
}

/**
 * A fighter facing right, drawn into its own 32 x 32 canvas with the feet centred at (14, 30).
 * pose: stance, walk, punch, kick, push (throwing an energy ball), block, hit, jump, ko.
 * f: the frame within the pose (stance bobs, walk steps). Cached per palette, pose and frame.
 */
const sprites = new Map();
function fighter(pal, pose, f = 0) {
  const key = `${pal.gi}${pal.hair}${pose}${f}`;
  if (sprites.has(key)) return sprites.get(key);
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const g = c.getContext('2d');
  const X = 14;
  const Y = 30;
  const r = (col, x, y, w, h) => {
    g.fillStyle = col;
    g.fillRect(X + x, Y + y, w, h);
  };
  if (pose === 'ko') {
    // Flat on the floor, head towards the back
    r(pal.gi, -7, -4, 9, 4);
    r(pal.belt, -1, -4, 1, 4);
    r(pal.gi, 2, -3, 8, 3);
    r(pal.skin, 10, -3, 2, 3);
    r(pal.skin, -12, -5, 5, 5);
    r(pal.hair, -13, -6, 3, 6);
    r(pal.band, -10, -6, 1, 6);
    r(pal.skin, -5, -6, 4, 2);
  } else {
    // Legs
    const legs = {
      stance: [[-4, -10, 3, 5], [-6, -6, 3, 5], [1, -10, 3, 5], [3, -6, 3, 5]],
      walk: f ? [[-3, -10, 3, 5], [-3, -6, 3, 5], [0, -10, 3, 5], [1, -6, 3, 5]] : [[-4, -10, 3, 5], [-5, -6, 3, 5], [1, -10, 3, 5], [2, -6, 3, 5]],
      kick: [[-3, -10, 3, 10], [0, -13, 11, 3]],
      jump: [[-3, -12, 4, 3], [0, -12, 5, 3], [-4, -10, 3, 4], [3, -10, 3, 4]],
    }[pose === 'walk' || pose === 'kick' || pose === 'jump' ? pose : 'stance'];
    for (const l of legs) r(pal.gi, ...l);
    if (pose === 'kick') {
      r(pal.skin, -4, -1, 4, 1);
      r(pal.skin, 11, -14, 2, 4);
    } else if (pose === 'jump') {
      r(pal.skin, -5, -7, 3, 1);
      r(pal.skin, 4, -7, 3, 1);
    } else {
      r(pal.shade, legs[1][0], legs[1][1], 1, 5); // back shin in shadow
      r(pal.skin, legs[1][0] - 2, -1, 4, 1); // feet
      r(pal.skin, legs[3][0] + 1, -1, 4, 1);
    }
    // Upper body, shifted for the pose: lunging in, leaning back, bobbing
    const [ox, oy] = { stance: [0, f], punch: [1, 0], push: [1, 0], kick: [-1, 0], block: [-1, 1], hit: [-2, 0] }[pose] ?? [0, 0];
    const u = (col, x, y, w, h) => r(col, x + ox, y + oy, w, h);
    u(pal.gi, -4, -18, 8, 8);
    u(pal.shade, -4, -18, 2, 8);
    u(pal.skin, 0, -18, 2, 3);
    u(pal.belt, -4, -11, 8, 1);
    u(pal.belt, -3, -10, 1, 3);
    u(pal.skin, -1, -23, 5, 5);
    u(pal.hair, -2, -25, 6, 3);
    u(pal.hair, -2, -23, 2, 3);
    u(pal.band, -2, -23, 6, 1);
    u(pal.band, -4, -23, 2, 1);
    u(pal.band, -5, -22 + (f % 2), 2, 1);
    if (pose === 'hit') u(INK, 1, -21, 3, 1); // eyes screwed shut
    else u(INK, 2, -21, 1, 1);
    // Arms
    if (pose === 'punch') {
      u(pal.gi, 2, -17, 5, 2);
      u(pal.skin, 7, -17, 4, 2);
      u(pal.skin, 10, -18, 3, 3);
      u(pal.gi, -1, -16, 3, 3);
      u(pal.skin, 2, -19, 3, 2);
    } else if (pose === 'push') {
      u(pal.gi, 2, -17, 4, 3);
      u(pal.skin, 6, -17, 4, 2);
      u(pal.skin, 9, -18, 3, 4);
      u(pal.gi, 1, -14, 4, 2);
      u(pal.skin, 5, -14, 4, 2);
    } else if (pose === 'block') {
      u(pal.gi, 2, -17, 3, 3);
      u(pal.skin, 4, -21, 2, 5);
      u(pal.skin, 2, -22, 4, 2);
    } else if (pose === 'hit') {
      u(pal.gi, -6, -18, 3, 2);
      u(pal.skin, -8, -20, 2, 3);
      u(pal.gi, 3, -16, 2, 3);
      u(pal.skin, 4, -13, 2, 2);
    } else {
      u(pal.gi, 2, -17, 3, 3); // guard up
      u(pal.skin, 5, -18, 2, 3);
      u(pal.skin, 6, -20, 3, 3);
      u(pal.gi, -1, -16, 3, 3);
      u(pal.skin, 2, -19, 3, 2);
    }
  }
  // Sprite outline: every empty pixel touching the figure goes dark
  const img = g.getImageData(0, 0, 32, 32);
  const a = (i, j) => (i < 0 || j < 0 || i > 31 || j > 31 ? 0 : img.data[(j * 32 + i) * 4 + 3]);
  g.fillStyle = INK;
  for (let j = 0; j < 32; j++) for (let i = 0; i < 32; i++) if (!a(i, j) && (a(i - 1, j) || a(i + 1, j) || a(i, j - 1) || a(i, j + 1))) g.fillRect(i, j, 1, 1);
  sprites.set(key, c);
  return c;
}

/** Draws a sprite with its feet at (x, FLOOR - up), facing right (dir 1) or left (-1). */
function place(g, sprite, x, dir, up = 0) {
  g.save();
  g.translate(Math.round(x), FLOOR - 30 - Math.round(up));
  if (dir < 0) g.scale(-1, 1);
  g.drawImage(sprite, -14, 0);
  g.restore();
}

/** A ground shadow under a fighter, smaller while they're in the air. */
function groundShadow(g, x, up) {
  const w = Math.max(4, 12 - up / 2);
  g.fillStyle = 'rgba(10, 6, 20, 0.45)';
  g.fillRect(Math.round(x - w / 2), FLOOR, Math.round(w), 1);
}

const WHITE_GI = { gi: '#f4f1ea', shade: '#c9c3d6', skin: '#e0a477', hair: '#3a2a20', band: '#1f9e8f', belt: INK };
const BLUE_GI = { gi: '#2f6fd8', shade: '#1f4a99', skin: '#f0b98a', hair: '#f2c94c', band: '#f2c94c', belt: INK };

/** Temple courtyard at dusk: banded sky, a low sun, a pagoda and stone paving. */
function dusk(g) {
  const bands = ['#3b2a5c', '#5c3470', '#8a3f74', '#c4566a', '#ec8a5c', '#f6b75e'];
  bands.forEach((col, i) => {
    g.fillStyle = col;
    g.fillRect(0, i * 6, W, 6);
    // Dithered seam into the next band
    g.fillStyle = bands[i + 1] ?? col;
    for (let x = i % 2; x < W; x += 2) g.fillRect(x, i * 6 + 5, 1, 1);
  });
  g.fillStyle = '#ffe08a';
  g.fillRect(55, 26, 10, 6);
  g.fillRect(56, 25, 8, 1);
  g.fillStyle = '#2a1d3a'; // distant hills
  for (let x = 0; x < W; x++) g.fillRect(x, 34 - Math.round(3 * Math.sin(x / 9) + 2 * Math.sin(x / 4)), 1, 10);
  // Pagoda: stacked roofs with upturned eaves
  g.fillStyle = '#1e1530';
  for (const [y, w] of [[18, 10], [23, 14], [28, 18], [33, 22]]) {
    g.fillRect(18 - w / 2, y, w, 2);
    g.fillRect(18 - w / 2 - 1, y - 1, 1, 1);
    g.fillRect(18 + w / 2, y - 1, 1, 1);
    g.fillRect(18 - w / 2 + 3, y + 2, w - 6, 3);
  }
  g.fillRect(17, 14, 2, 4);
  g.fillStyle = '#7a5a8a'; // stone paving in perspective
  g.fillRect(0, 42, W, 18);
  g.fillStyle = '#5e4470';
  for (const y of [45, 49, 54]) g.fillRect(0, y, W, 1);
  for (let i = -8; i <= 8; i++) for (let y = 42; y < H; y += 2) g.fillRect(40 + Math.round(i * 6 * (1 + (y - 42) / 10)), y, 1, 2);
}

/** A city street at night: towers with lit windows, a neon sign and wet tarmac. */
function neon(g) {
  g.fillStyle = '#120f2a';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#1d1840';
  g.fillRect(0, 22, W, 20);
  let s = 7;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let x = 0; x < W; ) {
    const w = 8 + Math.floor(rand() * 8);
    const top = 8 + Math.floor(rand() * 16);
    g.fillStyle = '#241e48';
    g.fillRect(x, top, w - 1, 42 - top);
    for (let y = top + 2; y < 40; y += 3) for (let wx = x + 1; wx < x + w - 2; wx += 2) {
      if (rand() < 0.35) {
        g.fillStyle = rand() < 0.5 ? '#ffd36b' : '#7fe3ff';
        g.fillRect(wx, y, 1, 1);
      }
    }
    x += w;
  }
  // Neon signs
  g.fillStyle = '#ff3fa4';
  g.fillRect(8, 14, 12, 5);
  g.fillStyle = '#ffd1ea';
  g.fillRect(9, 15, 10, 3);
  g.fillStyle = '#29e0ff';
  g.fillRect(60, 10, 3, 14);
  g.fillStyle = '#c9f7ff';
  g.fillRect(61, 11, 1, 12);
  // Wet street with reflections
  g.fillStyle = '#2c2a3e';
  g.fillRect(0, 42, W, 18);
  g.fillStyle = '#3d3a55';
  for (const y of [46, 51, 57]) g.fillRect(0, y, W, 1);
  g.fillStyle = '#ff3fa4';
  for (let y = 44; y < 52; y += 2) g.fillRect(10 + (y % 4), y, 8, 1);
  g.fillStyle = '#29e0ff';
  for (let y = 44; y < 56; y += 2) g.fillRect(60 + (y % 3), y, 2, 1);
}

/** Health bars (0..1), round timer and player tags. */
function hud(g, p1, p2, time) {
  for (const [x, hp, dir] of [[3, p1, 1], [45, p2, -1]]) {
    g.fillStyle = INK;
    g.fillRect(x - 1, 3, 34, 5);
    g.fillStyle = '#d8302a';
    g.fillRect(x, 4, 32, 3);
    const w = Math.max(0, Math.round(32 * hp));
    g.fillStyle = hp < 0.3 ? '#ff9a3c' : '#f2d94e';
    g.fillRect(dir > 0 ? x + 32 - w : x, 4, w, 3);
    g.fillStyle = '#fff6c4';
    g.fillRect(dir > 0 ? x + 32 - w : x, 4, w, 1);
  }
  text(g, String(time).padStart(2, '0'), 37, 3, '#fff6c4');
  text(g, 'P1', 3, 10, '#7fe3ff');
  text(g, 'P2', 70, 10, '#ff8a8a');
}

/** An energy ball: a hot core in rings of blue. */
function fireball(g, x, y) {
  const rings = [[5, '#1f4ad8'], [4, '#3f8cff'], [3, '#8fd0ff'], [1.5, '#ffffff']];
  for (const [r, col] of rings) {
    g.fillStyle = col;
    for (let j = -r; j <= r; j++) {
      const half = Math.round(Math.sqrt(r * r - j * j) * 1.3);
      g.fillRect(x - half, y + Math.round(j), half * 2, 1);
    }
  }
  g.fillStyle = '#3f8cff'; // trail
  g.fillRect(x - 11, y - 1, 4, 1);
  g.fillRect(x - 13, y + 1, 5, 1);
}

/** A hit spark: a white-hot star; small and blue when it's blocked. */
function spark(g, x, y, blocked) {
  const col = blocked ? '#8fd0ff' : '#fff6c4';
  const n = blocked ? 2 : 4;
  g.fillStyle = blocked ? '#3f8cff' : '#ff9a3c';
  g.fillRect(x - n, y, n * 2 + 1, 1);
  g.fillRect(x, y - n, 1, n * 2 + 1);
  for (const d of [-1, 1]) for (let k = 1; k < n; k++) g.fillRect(x + d * k, y + d * k, 1, 1), g.fillRect(x + d * k, y - d * k, 1, 1);
  g.fillStyle = col;
  g.fillRect(x - 1, y - 1, 3, 3);
}

// ---------- The bout ----------
//
// The script, in frames (10 a second): who does what when, as [start, end, fighter, pose]
// (fighter 0 starts on the left and faces right; 1 on the right). Moves, jumps and hits are
// listed separately. Anything not listed stands in its stance, bobbing.

const LOOP = 120;
const POSES = [
  [10, 19, 0, 'walk'], [20, 22, 0, 'punch'], [21, 24, 1, 'hit'],
  [28, 33, 1, 'walk'], [34, 36, 1, 'kick'], [33, 37, 0, 'block'],
  [38, 42, 0, 'walk'],
  [43, 47, 0, 'push'],
  [47, 52, 1, 'jump'], [53, 56, 1, 'kick'], [55, 58, 0, 'hit'],
  [63, 66, 0, 'walk'], [67, 69, 0, 'kick'], [68, 70, 1, 'hit'],
  [71, 73, 0, 'punch'], [72, 74, 1, 'hit'],
  [75, 77, 0, 'push'], [77, 80, 1, 'hit'], [81, LOOP, 1, 'ko'],
];
// Steps: [start, end, fighter, dx per frame] (walk forward is towards the other fighter)
const STEPS = [
  [10, 19, 0, 1], [21, 24, 1, -0.7], [28, 33, 1, 1.2], [38, 42, 0, -3], [47, 56, 1, 1.4], [55, 58, 0, -1],
  [63, 66, 0, 1.5], [68, 70, 1, -0.7], [72, 74, 1, -0.7], [77, 81, 1, -2],
];
// Jumps: [start, end, fighter, height]
const JUMPS = [[47, 56, 1, 16], [77, 81, 1, 5]];
// Hits: [frame, fighter hit, damage, blocked]
const HITS = [[21, 1, 0.12], [35, 0, 0.03, true], [55, 0, 0.22], [68, 1, 0.18], [72, 1, 0.2], [77, 1, 0.5]];
// Energy balls: [frame thrown, thrower, last frame, true if it flies past (jumped over)]
const BALLS = [[45, 0, 54, true], [77, 0, 77]];

/** Where everything is at frame t: { x, up, pose, f } per fighter, hp per fighter. */
function frame(t) {
  const fs = [0, 1].map((i) => {
    let x = i === 0 ? 24 : 58;
    const fwd = i === 0 ? 1 : -1;
    for (const [a, b, who, dx] of STEPS) if (who === i && t >= a) x += fwd * dx * (Math.min(t, b) - a + 1);
    let up = 0;
    for (const [a, b, who, h] of JUMPS) if (who === i && t >= a && t <= b) up = h * Math.sin((Math.PI * (t - a + 0.5)) / (b - a + 1));
    let pose = 'stance';
    for (const [a, b, who, p] of POSES) if (who === i && t >= a && t <= b) pose = p;
    return { x, up, pose, f: pose === 'walk' ? t % 2 : Math.floor(t / 4) % 2 };
  });
  // Keep a gap between them
  if (fs[1].x - fs[0].x < 15 && !fs[1].up) fs[1].x = fs[0].x + 15;
  const hp = [1, 1];
  for (const [at, who, dmg] of HITS) if (t >= at) hp[who] -= dmg;
  return { fs, hp };
}

/** Text centred across the screen. */
function banner(g, str, y, colour, shadow, scale = 2) {
  text(g, str, Math.round((W - (str.length * 4 - 1) * scale) / 2), y, colour, { scale, shadow });
}

/**
 * Draws frame t of a round over a stage. flip: the round is mirrored, so the script's aggressor
 * (who wins) is the right-hand player. me: whose cabinet this is (0 left, 1 right), for the
 * WIN / LOSE at the end.
 */
function drawFight(g, stage, pals, t, flip, me) {
  g.drawImage(stage, 0, 0);
  const { fs, hp } = frame(t);
  g.save();
  if (flip) {
    g.translate(W, 0);
    g.scale(-1, 1);
  }
  for (const s of fs) groundShadow(g, s.x, s.up);
  for (const [i, s] of fs.entries()) place(g, fighter(pals[i], s.pose, s.f), s.x, i === 0 ? 1 : -1, s.up);
  for (const [at, who, end, past] of BALLS) {
    if (t < at || t > end) continue;
    const from = fs[who].x + (who === 0 ? 11 : -11);
    const to = past ? (who === 0 ? W + 12 : -12) : fs[1 - who].x + (who === 0 ? -4 : 4);
    const k = end === at ? 1 : (t - at) / (end - at);
    fireball(g, Math.round(from + (to - from) * k), FLOOR - 16);
  }
  for (const [at, who, , blocked] of HITS) {
    if (t < at || t > at + 1) continue;
    const s = fs[who];
    spark(g, Math.round(s.x + (who === 0 ? 4 : -4)), FLOOR - 18 - Math.round(s.up), blocked);
  }
  g.restore();
  const time = 99 - Math.floor(t / FPS) * 3;
  hud(g, flip ? hp[1] : hp[0], flip ? hp[0] : hp[1], time);
  // Announcer: round, fight, K.O., then each cabinet's own result
  const round = flip ? '2' : '1';
  if (t < 6) banner(g, `ROUND ${round}`, 22, '#fff6c4', '#3a2a6a');
  else if (t < 10) banner(g, 'FIGHT', 22, '#ffd23f', '#b3261e');
  else if (t >= 82 && t < 96) {
    if (Math.floor(t / 3) % 2 === 0) banner(g, 'K.O', 20, '#ffd23f', '#b3261e', 3);
  } else if (t >= 96) {
    const won = (flip ? 1 : 0) === me;
    banner(g, won ? 'YOU WIN' : 'YOU LOSE', 22, won ? '#ffd23f' : '#c9c3d6', won ? '#b3261e' : '#2a2140');
  }
}

// One match on a loop, shown on both cabinets at once: round 1 at the temple (left player wins),
// round 2 on the neon street (right player wins). The players keep their colours and sides.
const P1 = WHITE_GI;
const P2 = BLUE_GI;
const ROUNDS = [
  { stage: dusk, flip: false },
  { stage: neon, flip: true },
];

/** A cabinet screen (me: 0 left, 1 right): a canvas texture and update(t), t in seconds. */
class FightScreen {
  constructor(me) {
    this.me = me;
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.g = this.canvas.getContext('2d');
    this.stages = ROUNDS.map(({ stage }) => {
      const c = document.createElement('canvas'); // each backdrop, drawn once
      c.width = W;
      c.height = H;
      stage(c.getContext('2d'));
      return c;
    });
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.magFilter = THREE.NearestFilter;
    this.texture.minFilter = THREE.LinearFilter; // sharp up close, no shimmer far off
    this.texture.generateMipmaps = false;
    this.texture.userData.ready = { value: 1 };
    this.shown = -1;
    this.update(1.2); // a still that reads as a fight (reduced motion holds it)
  }

  /** Moves the match on to time t; true if the picture changed. */
  update(t) {
    const n = LOOP * ROUNDS.length;
    const f = ((Math.floor(t * FPS) % n) + n) % n;
    if (f === this.shown) return false;
    this.shown = f;
    const r = Math.floor(f / LOOP);
    const { flip } = ROUNDS[r];
    drawFight(this.g, this.stages[r], flip ? [P2, P1] : [P1, P2], f % LOOP, flip, this.me);
    this.texture.needsUpdate = true;
    return true;
  }
}

const cache = new Map();

/** Cabinet i's screen (0: player 1 on the left, 1: player 2), made on first use. */
export function fightScreen(i) {
  if (!cache.has(i)) cache.set(i, new FightScreen(i));
  return cache.get(i);
}
