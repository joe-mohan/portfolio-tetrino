import * as P from './props.js';
import { seeded, pick } from './rng.js';
import { RED, PURPLE, ORANGE, TEAL, PAPRIKA, RACING, PLAY, SHOOTER, AGENCY } from './accents.js';
import { fightScreen } from './pixelart.js';

// Watercolour dioramas, one per floor. Interior floor space runs from -6 to 6 on x and z.
// The camera looks from +x/+z, so the back walls are at x = -6 and z = -6: put tall things and
// wall props there (rot: 0 for the z = -6 wall, PI/2 for the x = -6 wall) and keep the front low.
// `accent` is the brand colour washed over a few of the floor's facade pieces.

const CYAN = '#2ccfe0';
const PINK = '#ff5c8a';
const HALF = Math.PI / 2;

const SKIN = ['#f2c9a0', '#e0b48a', '#c08a5c', '#8a5a3c', '#5e3d27'];
const HAIR = ['#2a1f1a', '#3b2a20', '#6b4a2f', '#c9a15a', '#1a1a1a', '#8a3b22'];
const SHIRTS = ['#e4572e', '#2ccfe0', '#f2b705', '#7b3fe4', '#ff5c8a', '#4caf50', '#f4f1ea', '#2a6fdb'];
const STYLES = ['short', 'short', 'long', 'bun'];
const LEGS = ['#3d4a5c', '#2a2e38', '#5a4a3a', '#4a5a7a'];

function someone(r, opts = {}) {
  return P.person({ shirt: pick(r, SHIRTS), skin: pick(r, SKIN), hair: pick(r, HAIR), legs: pick(r, LEGS), style: pick(r, STYLES), ...opts });
}

/**
 * A pile of coins on the floor at (x, z), turned by rot: a stack of five, a stack of two and
 * one on its own (the old single coins prop, as separate coins so they can topple: toys.js).
 * Clicking any of them topples the pile (`pile` names it).
 */
function coinPile(a, x, z, rot, pile) {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const at = (dx, dz) => [x + dx * c + dz * s, z - dx * s + dz * c];
  const spots = [
    ...[0, 1, 2, 3, 4].map((i) => [(i % 2) * 0.02, 0, i * 0.055]),
    ...[0, 1].map((i) => [0.32, 0.1, i * 0.055]),
    [-0.25, 0.22, 0],
  ];
  spots.forEach(([dx, dz, y], i) => {
    const [px, pz] = at(dx, dz);
    const m = a.put(P.coin(), px, pz, { y, rot, tag: 'coins', shadow: i === 0 ? 0.4 : 0 });
    m.userData.pile = pile;
  });
}

export const scenes = {
  riot: {
    accent: RED,
    build(a) {
      const r = seeded(5);
      a.floor('#d9cfc3');
      a.rug(-0.9, -2.5, 0.9, 6, RED, 0.8);
      // Challenge progress on the left wall, banners on the right wall
      a.put(P.progressBars(RED, [0.8, 0.55, 0.3]), -6, -0.5, { rot: HALF });
      for (const x of [-3.6, 3.6]) a.put(P.banner(RED), x, -6);
      // Podium and trophies
      a.put(P.podium(), 0, -3.4, { shadow: 2.2 });
      a.put(P.trophy(P.GOLD), 0, -3.4, { y: 1.2, s: 1.3 });
      a.put(P.trophy(P.SILVER), -1.3, -3.4, { y: 0.8 });
      a.put(P.trophy(P.BRONZE), 1.3, -3.4, { y: 0.5 });
      // Players celebrating
      a.put(someone(r, { armsUp: true }), -2.4, -1.4, { rot: 0.5, shadow: 0.5 });
      a.put(someone(r, { armsUp: true }), 2.5, -1.2, { rot: -0.4, shadow: 0.5 });
      a.put(someone(r), -1.6, 1.4, { rot: Math.PI - 0.3, shadow: 0.5 });
      a.put(someone(r), 1.9, 2.4, { rot: Math.PI + 0.4, shadow: 0.5 });
      a.put(someone(r, { armsUp: true }), -3.8, 2.6, { rot: 0.9, shadow: 0.5 });
      // Rewards: chests and coins
      a.put(P.chest(), -4.6, 4.4, { rot: 0.4, shadow: 0.7 });
      a.put(P.chest(), 4.4, -4.6, { rot: -0.3, shadow: 0.7 });
      coinPile(a, -3.3, 4.9, 0, 'coins-a');
      coinPile(a, 3.4, 3.8, 1.2, 'coins-b');
      // Riot Account sign-in
      a.put(P.padlock(), 4.2, 0.8, { shadow: 0.6 });
      a.put(P.plant(true), -5.2, -5.2, { shadow: 0.5 });
    },
  },

  evo: {
    accent: PURPLE,
    build(a) {
      const r = seeded(7);
      a.floor('#cbc3de');
      a.put(P.stage(12, 3, [CYAN, PINK, CYAN, PINK, CYAN, PINK]), 0, -6);
      a.put(P.bigScreen(6, 2.3, CYAN, PINK), 0, -6, { y: 1.1 });
      for (const x of [-5.4, 5.4]) a.put(P.lightPole(x < 0 ? CYAN : PINK), x, -3.5, { y: 0.5 });
      // Players at the cabinets, facing them
      const S = P.cabinetScreen();
      for (const [i, x, screen] of [[0, -2.2, CYAN], [1, 2.2, PINK]]) {
        const cab = a.put(P.cabinet(screen, PURPLE), x, -5.6, { y: 0.5 });
        const fight = fightScreen(i);
        a.screen(fight.texture, S.w, S.h, x, -5.6 + S.z, { y: 0.5 + S.y, rx: S.rx, follow: cab });
        a.live((t) => fight.update(t)); // the bout plays while this floor is in view
        a.put(someone(r), x, -4.3, { y: 0.5, rot: Math.PI });
      }
      // Crowd
      for (let x = -5; x <= 3.5; x += 1.15) {
        for (let z = -0.6; z <= 5; z += 1.15) {
          if (r() < 0.3) continue;
          const jx = (r() - 0.5) * 0.4;
          const jz = (r() - 0.5) * 0.4;
          a.put(someone(r, { armsUp: r() < 0.3 }), x + jx, z + jz, { rot: Math.PI + (r() - 0.5) * 0.8, shadow: 0.45 });
        }
      }
      // Evo Awards: community voting
      a.put(P.ballotBox(PURPLE), 4.9, 0.5, { rot: -0.5, shadow: 0.6 });
      a.put(P.statuette(P.GOLD), 4.8, -1.6, { shadow: 0.5 });
    },
  },

  studio: {
    accent: ORANGE,
    build(a) {
      const r = seeded(9);
      a.floor('#d8b58c');
      a.rug(1.6, -1.2, 5, 2.4, '#e8a35a', 0.6);
      a.put(P.whiteboard(), -2.2, -6, { y: 1.1 });
      a.put(P.shelf(), -6, 2.6, { rot: HALF, y: 1.8 });
      a.put(P.trophy(P.GOLD), -5.75, 2.6, { y: 1.88, s: 0.8 }); // Awwwards honourable mention
      // Desks
      for (const [x, z] of [[-3.6, -2.8], [-0.6, -2.8], [-3.6, 0.8], [-0.6, 0.8]]) {
        a.put(P.desk(r() < 0.5 ? '#7cc6ea' : '#f5b971'), x, z, { shadow: 1 });
        a.put(P.chair(), x, z + 0.75, { rot: Math.PI + (r() - 0.5) * 0.6, shadow: 0.35 });
      }
      // A chat by the beanbags
      a.put(someone(r), 2.6, 0.2, { rot: 1.2, shadow: 0.5 });
      a.put(someone(r), 3.8, 1.0, { rot: -2.0, shadow: 0.5 });
      a.put(P.beanbag(ORANGE), 3.9, -0.6, { shadow: 0.6 });
      a.put(P.beanbag('#4a6fa5'), 2.4, 1.8, { shadow: 0.6 });
      // Plants, and the squirrel hiding behind one
      a.put(P.plant(true), 4.6, -4.9, { shadow: 0.6 });
      const sq = a.put(P.squirrel(), 3.7, -4.3, { rot: 0.9, tag: 'squirrel', s: 1.1, shadow: 0.4 });
      // Click it and it bounds off to hide behind the other plant, clear of the people and
      // beanbags (toys.js); click again and it comes back
      sq.userData.hops = [[5.1, -2.6], [5.2, -0.4], [5.1, 1.8], [4.5, 3.7]];
      sq.userData.hideRot = -2.4; // tucked behind the plant, facing out
      a.put(P.plant(), 4.8, 4.6, { shadow: 0.45 });
    },
  },

  lobby: {
    accent: TEAL,
    build(a) {
      const r = seeded(3);
      a.floor('#ded8cc');
      a.rug(-5.8, 1.4, -2.4, 5.4, TEAL, 0.55);
      a.rug(-1, 3, 1, 6, '#b9b2a5', 0.6); // entrance mat
      a.put(P.word('HELLO', TEAL, 0.24), -1, -6, { y: 1.6 });
      for (const z of [-3.6, -0.8]) a.put(P.liftDoor(), -6, z, { rot: HALF });
      a.put(P.reception(TEAL), 1.2, -3.4, { shadow: 1.5 });
      a.put(someone(r), 1.2, -4.4, { shadow: 0.5 });
      a.put(P.sofa(TEAL), -5.4, 3.4, { rot: HALF, shadow: 1.2 });
      a.put(P.coffeeTable(), -3.6, 3.4, { rot: HALF, shadow: 0.6 });
      a.put(someone(r), 1.8, 1.6, { rot: Math.PI - 0.5, shadow: 0.5 });
      a.put(P.plant(true), 5, -5, { shadow: 0.6 });
      a.put(P.plant(), -5.2, -5.2, { shadow: 0.45 });
      // Contact signs by the entrance: click to open (links in floors.js `contact`)
      [['linkedin', 2.4], ['github', 3.6]].forEach(([kind, x], i) => {
        a.put(P.contactSign(kind), x, 4.3 - i * 0.35, { rot: 0.35, tag: kind, shadow: 0.4 });
      });
    },
  },
};

// Racing: a pit garage with the car in photo mode.
scenes.forza = {
  accent: RACING,
  build(a) {
    const r = seeded(17);
    a.floor('#c9ccd1');
    // Bay lines
    a.rug(-3.4, -2.6, -3.15, 3.6, RACING, 0.9);
    a.rug(2.15, -2.6, 2.4, 3.6, RACING, 0.9);
    a.rug(-3.4, -2.85, 2.4, -2.6, RACING, 0.9);
    a.put(P.raceCar(), -0.5, 0.4, { rot: 0.35, tag: 'car', shadow: 2.4 });
    a.put(P.timingBoard(RACING), -2.4, -6, { y: 1.3 });
    a.put(P.chequered(10, 3, 0.3), 2.8, -6, { y: 2.6 });
    a.put(P.toolChest('#e4572e'), -5.5, -3.6, { rot: HALF, shadow: 0.7 });
    a.put(P.tyreStack(4), -5.1, 3.9, { shadow: 0.6 });
    a.put(P.tyreStack(3), -4.2, 4.7, { shadow: 0.6 });
    a.put(P.tyreStack(5), 4.7, -4.8, { shadow: 0.6 });
    a.put(P.tripodCamera(), 3.6, 3.4, { rot: -2.4, shadow: 0.4 });
    a.put(someone(r, { hat: 'helmet', hatColour: RACING, shirt: '#2a6fdb', legs: '#2a6fdb' }), 2.9, -1.4, { rot: -0.9, shadow: 0.5 });
    a.put(someone(r, { shirt: '#3a3d44', legs: '#3a3d44' }), -2.4, -3.8, { rot: 0.6, shadow: 0.5 });
    for (const [x, z] of [[4.6, 1], [5.1, 2.3], [4.3, 5]]) a.put(P.trafficCone(), x, z, { rot: r() * 3, shadow: 0.3 });
  },
};

// Family games: a playful studio with a couch co-op session in progress.
scenes.ttgames = {
  accent: PLAY,
  build(a) {
    const r = seeded(19);
    a.floor('#e8dcc8');
    a.rug(-3.6, -3.2, 1.6, 1.2, '#7cc6ea', 0.55);
    a.put(P.bigScreen(5, 2.2, '#4caf50', RACING), -1, -6, { y: 0.9 });
    a.put(P.tvUnit(), -1, -5.65, { shadow: 0.9 });
    a.put(P.sofa('#e4572e'), -1, -1.8, { rot: Math.PI, shadow: 1.2 });
    a.put(someone(r), -2.3, -0.4, { rot: Math.PI + 0.2, shadow: 0.5 });
    a.put(someone(r, { armsUp: true }), -0.9, -0.5, { rot: Math.PI, s: 0.65, shadow: 0.35 });
    a.put(someone(r), 0.3, -0.3, { rot: Math.PI - 0.2, s: 0.75, shadow: 0.4 });
    a.put(P.toyShelf(), -6, 2.4, { rot: HALF, shadow: 0.8 });
    a.put(P.toyBlocks(), 1.8, 3.4, { rot: 0.4, tag: 'blocks', shadow: 0.9 });
    a.put(P.statuette(P.GOLD), 4.7, -4.7, { shadow: 0.5 }); // BAFTA
    a.put(P.desk('#f5b971'), 3.4, -1.8, { shadow: 1 });
    a.put(P.chair(), 3.4, -1.05, { rot: Math.PI, shadow: 0.35 });
    a.put(someone(r), 4.4, -0.9, { rot: -2.2, shadow: 0.5 });
    a.put(P.beanbag('#3fa34d'), 4.3, 3.2, { shadow: 0.6 });
    a.put(P.beanbag('#ff5c8a'), 3.6, 4.6, { shadow: 0.6 });
    a.put(P.plant(true), -5.2, -5.2, { shadow: 0.5 });
  },
};

// Online shooter studio launch: a playtest LAN and a motion-capture stage.
scenes.ttk = {
  accent: SHOOTER,
  build(a) {
    const r = seeded(29);
    a.floor('#c3c6cc');
    a.put(P.bigScreen(5.5, 2.3, SHOOTER, '#f4f1ea'), -0.6, -6, { y: 1.0 });
    // Mocap stage with cameras and an actor in a marker suit
    a.rug(-5.6, -4.6, -1.8, -1.0, '#3a3d44', 0.6);
    for (const [x, z] of [[-5.5, -4.5], [-1.9, -4.5], [-5.5, -1.1], [-1.9, -1.1]]) a.put(P.lightPole('#e4572e'), x, z, { s: 0.8 });
    a.put(P.mocapActor(), -3.7, -2.8, { rot: 0.5, shadow: 0.5 });
    // Playtest LAN
    for (const [x, z] of [[0.6, 0.4], [2.6, 0.4], [0.6, 2.8], [2.6, 2.8]]) {
      a.put(P.gamingDesk(SHOOTER), x, z, { shadow: 1 });
      a.put(someone(r), x, z + 0.75, { rot: Math.PI, shadow: 0.45 });
    }
    a.put(someone(r, { armsUp: true }), 4.6, 1.6, { rot: -2.3, shadow: 0.5 });
    a.put(P.serverRack(), 5.3, -5.3, { shadow: 0.7 });
    a.put(P.plant(true), -5.2, 5, { shadow: 0.5 });
  },
};

// The agency: where every floor above was built.
scenes.agency = {
  accent: AGENCY,
  build(a) {
    const r = seeded(23);
    a.floor('#dcd6cc');
    a.rug(3.2, 1.2, 5.8, 4.4, '#b9b2a5', 0.6);
    // Case-study wall in each floor's colour
    a.put(P.caseWall([RED, PURPLE, ORANGE, RACING, PLAY, SHOOTER]), -0.6, -6, { y: 0.75 });
    for (const [x, z] of [[-2.2, -1.6], [0.9, -1.6], [-2.2, 1.8], [0.9, 1.8]]) {
      a.put(P.desk(r() < 0.5 ? '#7cc6ea' : '#f5b971'), x, z, { shadow: 1 });
      a.put(P.chair(), x, z + 0.75, { rot: Math.PI + (r() - 0.5) * 0.6, shadow: 0.35 });
    }
    a.put(someone(r), -2.2, -0.5, { rot: Math.PI, shadow: 0.5 });
    a.put(someone(r), 0.9, 2.9, { rot: Math.PI, shadow: 0.5 });
    // Stand-up at the whiteboard
    a.put(P.whiteboard(), -6, 0.2, { rot: HALF, y: 1.1 });
    a.put(someone(r), -4.6, -0.6, { rot: -HALF - 0.3, shadow: 0.5 });
    a.put(someone(r), -4.5, 1.0, { rot: -HALF + 0.3, shadow: 0.5 });
    a.put(P.serverRack(), -5.4, -5.2, { shadow: 0.7 });
    a.put(P.coffeeBar(), 4.1, -4.8, { tag: 'coffee', shadow: 1 });
    a.put(someone(r), 3.6, -3.5, { rot: Math.PI, shadow: 0.5 });
    a.put(P.sofa(AGENCY), 4.9, 2.8, { rot: -HALF, shadow: 1.1 });
    a.put(P.plant(true), 1.8, -5.3, { shadow: 0.5 });
    a.put(P.plant(), 5.2, 5.2, { shadow: 0.45 });
  },
};

// The kitchen years. Listed after the lobby in floors.js, so it is a basement (no windows).
scenes.kitchen = {
  accent: PAPRIKA,
  build(a) {
    const r = seeded(13);
    const whites = { shirt: '#f4f1ea', legs: '#3a3d44', apron: '#e9e4da' };
    a.floor('#d3dad7');
    a.rug(-3.2, -5, 0.2, -3.7, '#5a5d6b', 0.45); // anti-slip mat at the stove
    // The line: range, hood, pots and a pan mid-flambé
    a.put(P.stove(), -1.5, -5.5);
    a.put(P.hood(), -1.5, -6, { y: 2.6 });
    a.put(P.pot(P.COPPER), -2.3, -5.6, { y: 0.96 });
    a.put(P.pot(), -1.25, -5.6, { y: 0.96, s: 0.8 });
    a.put(P.pan(), -0.6, -5.35, { y: 0.96, rot: 0.4, tag: 'pan' }).userData.toy = 'pan';
    a.put(P.panFood(), -0.6, -5.35, { y: 1.02, rot: 0.4, tag: 'pan' }).userData.toy = 'panFood'; // tossed (toys.js)
    a.put(someone(r, { ...whites }), -1.5, -4.4, { rot: Math.PI, shadow: 0.5 });
    // Pantry, walk-in fridge and the ticket rail
    a.put(P.pantryShelf(), 3, -6, { shadow: 0.8 });
    a.put(P.fridgeDoor(), -6, -3.6, { rot: HALF });
    a.put(P.ticketRail(), -6, 1.2, { rot: HALF, y: 2.9 });
    // Prep
    a.put(P.prepTable(), -4.6, 1.2, { rot: HALF, shadow: 1 });
    a.put(someone(r, { ...whites }), -3.5, 1.4, { rot: -HALF, shadow: 0.5 });
    // The pass, with the head chef calling the orders, and a server waiting
    a.put(P.pass(), 1.6, 0.6, { shadow: 1.4 });
    a.put(someone(r, { ...whites, apron: PAPRIKA, hat: 'toque' }), 1.6, -0.4, { shadow: 0.5 });
    a.put(someone(r, { shirt: '#2a2e38', legs: '#2a2e38', apron: '#f4f1ea' }), 2.4, 1.8, { rot: Math.PI, shadow: 0.5 });
    a.put(P.produceCrates(), 4.4, 4.5, { rot: -0.3, shadow: 0.8 });
    a.put(P.produceCrates(), -4.8, 4.6, { rot: 0.5, shadow: 0.8 });
  },
};

/**
 * Landscape around the tower. The door is on the z = +7 face, between x = -1 and 1.
 * `keep` and `cut` are scene APIs; things in front of the back walls go in `cut`.
 */
export function groundScene(keep, cut) {
  const r = seeded(11);
  // Anything in front of the back walls is cut away when the basement is open.
  const at = (x, z) => (x > -7 && z > -7 ? cut : keep);
  const a = { put: (geom, x, z, o) => at(x, z).put(geom, x, z, o) };
  keep.blob(0, 0, 17, '#b9d09a', 0.6, { cut: true });
  cut.rug(-1, 7, 1, 16, '#d9c9a5', 0.7);
  const trees = [[-10, 8, 1.1], [8, -10, 1], [10.5, -4.5, 1.15], [-9.5, -9, 1.25], [-6.5, 10.5, 0.95], [-11.5, 1, 0.9], [1, -11.5, 1.05], [12, -11, 0.85]];
  for (const [x, z, h] of trees) a.put(P.tree(h), x, z, { rot: r() * 6, shadow: 1.4 * h });
  for (const [x, z] of [[-2.4, 8.6], [2.3, 9.3], [-2.6, 11.5], [8.2, 2.5], [8.4, -1.2], [-3, -8.4], [5, -8.2]]) {
    a.put(P.bush(), x, z, { rot: r() * 6, shadow: 0.7 });
  }
  a.put(someone(r), 0.4, 10.5, { rot: Math.PI, shadow: 0.5 });
  a.put(someone(r), -0.4, 13, { rot: Math.PI + 0.2, shadow: 0.5 });
}
