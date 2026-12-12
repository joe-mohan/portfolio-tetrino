import gsap from "gsap";
import { settleProp, stopProp } from "./settle.js";

// Animation groups. Everything that appears or disappears together (a floor's front walls,
// the rest of a floor, the roof) is a group with a `progress` from 0 (built) to 1 (gone).
// GSAP tweens `progress`; update() turns it into per-item motion with a stagger.
//
// Items are plain objects: { top, sweep, early, apply(t) }.
//   top    height used for ordering: high items leave first and come back last
//   sweep  screen-x position, so each row clears across the screen like a wipe
//   early  props: leave at the very start, come back at the very end

const SPREAD = 0.6; // share of a group's animation spent staggering (0 = all at once)

export class Groups {
  map = new Map();

  add(name, item) {
    item.group = name;
    let g = this.map.get(name);
    if (!g) {
      g = { name, items: [], progress: 0, dirty: false, top: -Infinity };
      this.map.set(name, g);
    }
    g.items.push(item);
  }

  group(name) {
    return this.map.get(name);
  }

  /** Call once after all items are added. */
  prepare() {
    for (const g of this.map.values()) {
      const main = g.items.filter((i) => !i.early);
      const tops = main.map((i) => i.top);
      const sweeps = main.map((i) => i.sweep);
      const t0 = Math.min(...tops);
      const t1 = Math.max(...tops);
      const s0 = Math.min(...sweeps);
      const s1 = Math.max(...sweeps);
      g.top = Math.max(...g.items.map((i) => i.top));
      g.bottom = main.length ? t0 : g.top; // lowest row of pieces
      // Rows always land bottom-up (and clear top-down): the delay is set by the row, and the
      // sweep across the screen plus a little jitter stay smaller than the gap between rows.
      const levels = new Set(tops).size;
      const gap = 0.82 / Math.max(1, levels - 1);
      const sweepW = Math.min(0.08, gap * 0.6);
      const jitterW = Math.min(0.02, gap * 0.2);
      for (const item of g.items) {
        if (item.early) {
          item.delay = Math.random() * 0.15;
        } else {
          const h = (item.top - t0) / (t1 - t0 || 1);
          const s = (item.sweep - s0) / (s1 - s0 || 1);
          item.delay = (1 - h) * 0.82 + s * sweepW + Math.random() * jitterW;
        }
      }
    }
  }

  /** Applies dirty groups; returns true if anything moved. */
  update(force = false) {
    let changed = false;
    for (const g of this.map.values()) {
      if (!g.dirty && !force) continue;
      changed = true;
      g.dirty = false;
      for (const item of g.items) {
        const t = Math.min(
          1,
          Math.max(0, (g.progress - item.delay * SPREAD) / (1 - SPREAD))
        );
        item.apply(t, g.progress);
      }
    }
    return changed;
  }
}

/**
 * Set by the world. requestRender: asks for a redraw while a prop animates outside a group
 * transition. arriving / leaving: the group of the floor being opened / closed by the current
 * move: its props drop in or lift out like the pieces (every other floor's props just fade,
 * so nothing falls through a floor it doesn't belong to). reducedMotion: fades only.
 */
export const hooks = {
  requestRender: () => {},
  arriving: null,
  leaving: null,
  reducedMotion: false,
};

const RISE = 14; // cells a prop falls from, like the pieces (enough to start out of frame)
const FALL = 0.45; // seconds to fall all the way (constant speed, a cell at a time)
const LIFT = 0.3; // seconds to lift out
// When an arriving floor's props start to drop, as the group's progress (1 = gone, 0 = built).
// Rows land bottom-up, so the slab (the lowest row) is always down by about 0.49 (see prepare():
// its delay is at most 0.92, times SPREAD). Props then fall while the walls are still building.
const DROP_AT = 0.47;

/**
 * Wraps a prop so it appears once its floor has finished building and goes as soon as it starts
 * to clear. On the floor you're arriving at it drops straight down a cell at a time; on the floor
 * you're leaving it lifts straight up; anywhere else it fades. The fade value goes into
 * obj.userData.fade, which stage.js passes to the shader as the object draws.
 * drop: false for things that only fade (floor washes). delay: when it drops, in seconds after
 * its floor lands (stage.js staggers these across the room).
 */
export function propItem(obj, { early = true, drop = true, delay = 0, settle = false } = {}) {
  const state = { fade: 1, h: 0 }; // h: height above its place, 0..1 of RISE
  const y0 = obj.position.y;
  let target = null; // null until the first update: then it snaps, no animation on page load
  let lastProgress = null;
  const set = (f) => {
    state.fade = f;
    obj.traverse((c) => (c.userData.fade = f));
    obj.visible = f > 0.001;
    obj.userData.hidden = f < 0.05;
  };
  const place = (h) => {
    state.h = h;
    obj.position.y = y0 + Math.round(h * RISE); // whole cells, like the pieces
    for (const c of obj.children) c.visible = h === 0; // its painted shadow only once landed
  };
  const item = {
    early,
    top: obj.position.y,
    sweep: obj.position.x - obj.position.z,
    apply(t, progress = t) {
      // Shown once the floor is fully built; on the floor you're arriving at, as soon as its slab
      // is down (while building, i.e. progress falling), so props drop in alongside the walls
      const building = lastProgress !== null && progress < lastProgress;
      lastProgress = progress;
      const dropping = drop && !hooks.reducedMotion && hooks.arriving === item.group && building;
      const next = (dropping ? progress <= DROP_AT : t <= 0) ? 1 : 0;
      if (next === target) return;
      const first = target === null;
      target = next;
      gsap.killTweensOf(state);
      stopProp(obj);
      if (first) {
        place(0);
        return set(next);
      }
      const moving = drop && !hooks.reducedMotion;
      const redraw = () => hooks.requestRender();
      if (moving && next === 1 && hooks.arriving === item.group) {
        set(1);
        place(1);
        gsap.to(state, {
          h: 0,
          duration: FALL,
          delay,
          ease: "none",
          onUpdate: () => (place(state.h), redraw()),
          onComplete: () => settle && settleProp(obj), // lands with a little squash and sway
        });
      } else if (
        moving &&
        next === 0 &&
        hooks.leaving === item.group &&
        state.fade > 0.5
      ) {
        gsap.to(state, {
          h: 1,
          duration: LIFT,
          delay: delay * 0.3,
          ease: "none",
          onUpdate: () => (place(state.h), redraw()),
          onComplete: () => (set(0), place(0), redraw()),
        });
      } else {
        place(0);
        gsap.to(state, {
          fade: next,
          duration: next ? 0.6 : 0.25,
          ease: "power1.inOut",
          onUpdate: () => (set(state.fade), redraw()),
        });
      }
    },
  };
  return item;
}
