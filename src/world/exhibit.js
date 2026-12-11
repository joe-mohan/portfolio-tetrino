import * as P from './props.js';
import { sceneApi } from './stage.js';

// How the floors are dressed (the "Exhibit" look): each floor's own scene from scenes.js as a
// white architectural model, with its wall-mounted props taken down so the walls can show the
// site (framed screenshots) and its logo, plus a side table with a laptop and phone showing it.
// Floors without a site (the lobby and the kitchen) just get their scene as a white model.
//
// A floor here is { key, scene, wallY, rest, shots, logo, accent }: `scene` is its entry in
// scenes.js, `shots` the site screenshots ({ hero, detail, mobile, pages } image URLs, or null; pages are
// the two full-page captures, or null).

const BACK = -6; // the back walls' inner faces: z = -6 and x = -6
const DOWN_LEFT = Math.PI / 2; // rotation for props on the x = -6 wall

/**
 * A screen fixed to a prop (`follow`, the prop's mesh): L is where the display sits in the
 * prop's own frame ({ w, h, rx, y, z }, from P.laptopScreen / P.phoneScreen); the prop is at
 * (x, z), turned rot.
 */
function attach(a, follow, url, x, z, rot, L, y = 0, scroll = null) {
  a.screen(url, L.w, L.h, x + L.z * Math.sin(rot), z + L.z * Math.cos(rot), { y: y + L.y, rot, rx: L.rx, follow, scroll });
}

/**
 * A framed print on a back wall. wall: 'back' (z = -6) or 'left' (x = -6); at: along the wall.
 * scroll: url is a full-page screenshot to scroll through ({ delay }, see stage.js screen()).
 */
function print(a, url, w, h, wall, at, bottom, scroll = null) {
  const rot = wall === 'back' ? 0 : DOWN_LEFT;
  const [x, z] = wall === 'back' ? [at, BACK] : [BACK, at];
  const follow = a.put(P.frame(w, h), x, z, { y: bottom, rot, cast: false });
  const out = 0.075; // in front of the mount
  a.screen(url, w, h, wall === 'back' ? x : x + out, wall === 'back' ? z + out : z, { y: bottom + (h + 0.22) / 2, rot, follow, scroll });
}

/**
 * The floor's logo on the back wall (centred on x, bottom at y): solid 3D letters in its brand
 * colour if it's an SVG, otherwise the image on a sign panel; its brand banner if it has no logo.
 * size: the logo's longest side.
 */
function sign(a, f, x, y, size = 1.9) {
  if (!f.logo) return a.put(P.banner(f.accent), x, BACK, { keep: true, cast: false });
  const { url, aspect, full, svg } = f.logo;
  if (svg) {
    const h = Math.min(1.5, (size * 1.15) / Math.max(1, aspect));
    return a.put(P.logo3d(svg, f.accent, size * 1.15, h, 0.14), x, BACK, { y: y + 0.25, keep: true, cast: false });
  }
  const w = aspect >= 1 ? size : size * aspect;
  const h = w / aspect;
  const pad = 0.28;
  // White logos go on a dark panel; full-colour ones on a light one
  const follow = a.put(P.signPanel(w + pad * 2, h + pad * 2, f.accent, full ? '#f7f5f0' : '#1f1d1b'), x, BACK, { y, keep: true, cast: false });
  a.logo(url, aspect, w, x, BACK + 0.09, { y: y + pad + h / 2 + 0.03, full, follow });
}

/**
 * An SVG logo as free-standing 3D letters on a low plinth, turned to the camera (at { x, z, y,
 * rot, size }: size is the longest side).
 */
function standingLogo(a, f, { x, z, y = 0, rot = Math.PI / 4, size = 2.6 }) {
  const { svg, aspect } = f.logo;
  const w = aspect >= 1 ? size : size * aspect * 1.1;
  const h = Math.min(1.6, w / aspect);
  const depth = 0.3;
  a.put(P.plinth(w + 0.5, 0.22, 0.8), x, z, { y, rot, shadow: (w + 0.5) * 0.6 });
  // The letters' back is at their local z = 0: shift back by half their depth to centre them
  const bx = x - Math.sin(rot) * depth * 0.5;
  const bz = z - Math.cos(rot) * depth * 0.5;
  a.put(P.logo3d(svg, f.accent, w, h, depth), bx, bz, { y: y + 0.22, rot, keep: true });
}

/** Dresses one floor that has a site. */
function exhibit(a, f) {
  const { hero, detail, mobile, pages } = f.shots;
  const page = pages?.[0];
  // The scene, minus anything mounted on the walls
  f.scene.build({ ...a, put: (geom, x, z, o) => (geom.userData.wall ? null : a.put(geom, x, z, o)) });
  const L = { ...LAYOUTS.default, ...LAYOUTS[f.key] };
  // With full-page screenshots, the two prints scroll through a page each (a still screen just
  // stays put); a few seconds apart so they don't move in step
  if (pages) {
    print(a, pages[0], L.hero.w, L.hero.w * 0.625, 'back', L.hero.x, L.hero.bottom, { delay: 0 });
    print(a, pages[1], 3.2, 2.0, 'left', -1.6, 1.1, { delay: 5.3 });
  } else {
    print(a, hero, L.hero.w, L.hero.w * 0.625, 'back', L.hero.x, L.hero.bottom);
    print(a, detail, 3.2, 2.0, 'left', -1.6, 1.1);
  }
  if (f.logo?.svg && L.stand) standingLogo(a, f, L.stand);
  else sign(a, f, L.sign.x, L.sign.y, L.sign.size);
  // Side table with the laptop and phone
  const t = L.table;
  a.put(P.plinth(1.5, 0.75, 0.7), t.x, t.z, { y: t.y ?? 0, rot: t.rot, shadow: 0.9 });
  const top = (t.y ?? 0) + 0.75;
  const side = (d) => [t.x + Math.cos(t.rot) * d, t.z - Math.sin(t.rot) * d]; // along the table
  const [lx, lz] = side(-0.25);
  const laptop = a.put(P.laptop(0.75), lx, lz, { y: top, rot: t.rot });
  // The laptop scrolls the first page too, behind its print
  attach(a, laptop, page ?? hero, lx, lz, t.rot, P.laptopScreen(0.75), top, page ? { delay: 3.7 } : null);
  const [px, pz] = side(0.5);
  const phone = a.put(P.phone(0.4), px, pz, { y: top, rot: t.rot });
  attach(a, phone, mobile, px, pz, t.rot, P.phoneScreen(0.4), top);
}

// Exhibit layout per floor (scene key), overriding `default` where a scene needs room:
//   hero   the big print on the back wall: centre x, width w, bottom height
//   stand  where an SVG logo stands as 3D letters on the floor: x, z, y (lift), rot, size
//   sign   otherwise, the logo on the back wall: centre x, bottom y, size
//   table  the side table with the laptop and phone: x, z, y (lift), rot (0 faces +z)
const LAYOUTS = {
  forza: { stand: { x: 4.4, z: -2.8, size: 2.6 } }, // right of the car, by the tyre stack
  riot: { stand: { x: 3.9, z: -3.0, size: 3.0 } }, // right of the podium, behind the padlock's line
  ttk: { sign: { x: 1.4, y: 1.75, size: 2.8 } }, // a wide, short logo: bigger, so the letters aren't thin
  default: {
    hero: { x: -2.6, w: 3.6, bottom: 1.05 },
    sign: { x: 1.5, y: 1.6, size: 1.9 },
    table: { x: 1.5, z: -5.4, rot: 0 },
  },
  // Cabinets stand at the back of the stage (x = +-2.2): logo between them, print to the left,
  // and the table out front by the voting booth, turned to the camera
  evo: {
    hero: { x: -4.0, w: 2.6, bottom: 1.55 },
    stand: { x: 0, z: -4.2, y: 0.5, size: 1.6 }, // centre stage, between the cabinets
    sign: { x: 0, y: 2.0, size: 1.3 },
    table: { x: 4.6, z: 3.3, rot: Math.PI / 4 },
  },
  // A tall plant stands at x = 1.8 by the back wall: logo left of it, table under the print
  agency: {
    hero: { x: -3.0, w: 3.2, bottom: 1.05 },
    stand: { x: 3.9, z: -1.2, size: 3.0 }, // between the desks and the coffee bar
    sign: { x: 0.3, y: 1.6, size: 1.9 },
    table: { x: -2.4, z: -5.4, rot: 0 },
  },
};

/** Builds every floor's scene (see the top of this file). */
export function buildScenes(ctx, floors) {
  for (const f of floors) {
    const a = sceneApi(ctx, f.wallY, f.rest, { mono: true });
    if (f.shots) exhibit(a, f);
    else f.scene.build(a);
  }
}
