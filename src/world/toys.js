import * as THREE from 'three';
import { settleProp, stopProp } from './settle.js';

// Physics toys: small things on the floors that react when clicked (on top of the easter-egg
// toasts in main.js). The kitchen's pan tosses what's in it, the Riot floor's coin piles topple
// and restack, and the squirrel bounds off to hide behind the other plant (and back).
//
// Each toy is a job ticked every frame until it's done; nothing runs while they're still. They
// move the props' own transforms and put them back exactly, and finish() snaps everything home
// when the visit moves to another floor (whose props then fade or drop like any other).

const G = 14; // units / s^2: a little floaty, like the rest of the drawing
const UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();

/** Where a prop was built: position, rotation and scale, kept the first time it's played with. */
function home(o) {
  if (!o.userData.home) stopProp(o); // not mid-settle, or it'd keep the squash as its shape
  return (o.userData.home ??= { p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() });
}
function putHome(o) {
  const h = home(o);
  o.position.copy(h.p);
  o.quaternion.copy(h.q);
  o.scale.copy(h.s);
}
const ease = (k) => 1 - (1 - k) ** 3;

export class Toys {
  constructor(props, { reducedMotion = false } = {}) {
    this.props = props;
    this.reducedMotion = reducedMotion;
    this.jobs = new Map(); // key -> { step(now) -> done?, end() }
    this.now = 0;
  }

  /** The prop under a click was `obj`: plays its toy, if it has one. Returns true if it did. */
  poke(obj) {
    if (!obj || this.reducedMotion) return false;
    const { tag, pile } = obj.userData;
    if (tag === 'pan') return this.#toss();
    if (tag === 'coins' && pile) return this.#topple(pile);
    if (tag === 'squirrel' && obj.userData.hops) return this.#hop(obj);
    return false;
  }

  /** The visit is leaving the floor: everything back where it was built, now. */
  finish() {
    for (const job of this.jobs.values()) job.end();
    this.jobs.clear();
  }

  /** Moves every toy on; true if anything moved (the world then redraws). */
  tick(now) {
    this.now = now;
    if (!this.jobs.size) return false;
    for (const [key, job] of this.jobs) {
      if (job.step(now)) {
        job.end();
        this.jobs.delete(key);
      }
    }
    return true;
  }

  #find(fn) {
    return this.props.filter(fn);
  }

  // ---------- Kitchen: toss the pan ----------

  #toss() {
    if (this.jobs.has('pan')) return true;
    const [pan] = this.#find((p) => p.userData.toy === 'pan');
    const [food] = this.#find((p) => p.userData.toy === 'panFood');
    if (!pan || !food) return false;
    const hp = home(pan);
    const hf = home(food);
    // The pan flicks about the axis across its handle (the handle runs along its local x)
    const handle = new THREE.Vector3(1, 0, 0).applyQuaternion(hp.q);
    const flickAxis = new THREE.Vector3().crossVectors(UP, handle).normalize();
    const vy = Math.sqrt(2 * G * 1.1); // up about 1.1
    const flight = (2 * vy) / G;
    const start = this.now;
    this.jobs.set('pan', {
      step: (now) => {
        const s = (now - start) / 1000;
        // Flick: a quick dip and jerk up, then back level
        const f = s < 0.3 ? Math.sin((s / 0.3) * Math.PI * 2) * 0.28 * (1 - s / 0.3) : 0;
        pan.quaternion.copy(hp.q).premultiply(_q.setFromAxisAngle(flickAxis, f));
        // The food leaves just after the jerk, flips once in the air and drops back in
        const t = s - 0.08;
        if (t > 0 && t < flight) {
          food.position.copy(hf.p).setY(hf.p.y + vy * t - 0.5 * G * t * t);
          food.quaternion.copy(hf.q).premultiply(_q.setFromAxisAngle(flickAxis, -Math.PI * 2 * (t / flight)));
        } else if (t >= flight) {
          putHome(food);
          settleProp(food); // lands with a little squash
          return true;
        }
        return false;
      },
      end: () => (putHome(pan), putHome(food)),
    });
    return true;
  }

  // ---------- Riot: topple a coin pile, then restack it ----------

  #topple(pile) {
    if (this.jobs.has(pile)) return true;
    const coins = this.#find((p) => p.userData.pile === pile);
    if (!coins.length) return false;
    const centre = new THREE.Vector3();
    for (const c of coins) centre.add(home(c).p);
    centre.divideScalar(coins.length);
    const floorY = Math.min(...coins.map((c) => home(c).p.y));
    const rand = Math.random;
    // Each coin: thrown out from the pile (the higher, the further), spinning, landing flat
    const flights = coins.map((c, i) => {
      const h = home(c);
      const a = Math.atan2(h.p.z - centre.z, h.p.x - centre.x) + (rand() - 0.5) * 1.6 + (i % 2 ? 0.4 : -0.4);
      const speed = 0.7 + rand() * 0.9 + (h.p.y - floorY) * 4;
      const vy = 1.2 + rand() * 1.4;
      const flight = (vy + Math.sqrt(vy * vy + 2 * G * (h.p.y - floorY))) / G;
      const axis = new THREE.Vector3(rand() - 0.5, 0, rand() - 0.5).normalize();
      const flips = 1 + Math.floor(rand() * 2); // whole half turns, so it lands flat
      const land = new THREE.Vector3(h.p.x + Math.cos(a) * speed * flight, floorY, h.p.z + Math.sin(a) * speed * flight);
      return { c, h, a, speed, vy, flight, axis, flips, land, order: h.p.y };
    });
    const longest = Math.max(...flights.map((f) => f.flight));
    const REST = 1.6; // seconds lying about before they hop back
    const HOP = 0.36; // seconds per coin hopping back into its stack
    const GAP = 0.07; // between one coin's hop and the next
    const back = [...flights].sort((p, q) => p.order - q.order); // bottom of each stack first
    back.forEach((f, i) => (f.backAt = longest + REST + i * GAP));
    const start = this.now;
    this.jobs.set(pile, {
      step: (now) => {
        const s = (now - start) / 1000;
        for (const f of flights) {
          const { c, h } = f;
          if (s < f.flight) {
            c.position.set(h.p.x + Math.cos(f.a) * f.speed * s, h.p.y + f.vy * s - 0.5 * G * s * s, h.p.z + Math.sin(f.a) * f.speed * s);
            c.quaternion.copy(h.q).premultiply(_q.setFromAxisAngle(f.axis, Math.PI * f.flips * (s / f.flight)));
          } else if (s < f.backAt) {
            if (!f.landed) {
              f.landed = true;
              c.position.copy(f.land);
              c.quaternion.copy(h.q); // flat
            }
          } else {
            // Hop back: an arc from where it lies to its place in the stack
            const k = Math.min(1, (s - f.backAt) / HOP);
            _v.lerpVectors(f.land, h.p, ease(k));
            _v.y += Math.sin(k * Math.PI) * 0.45;
            c.position.copy(_v);
          }
        }
        return s >= back[back.length - 1].backAt + HOP;
      },
      end: () => coins.forEach(putHome),
    });
    return true;
  }

  // ---------- Studio: the squirrel bounds off to hide (and back) ----------

  #hop(sq) {
    if (this.jobs.has('squirrel')) return true;
    const h = home(sq);
    const away = !sq.userData.hidden;
    // Its path: from where it is, through the waypoints, to the far plant (or the reverse)
    const there = sq.userData.hops.map(([x, z]) => new THREE.Vector3(x, h.p.y, z));
    const path = away ? [h.p.clone(), ...there] : [...there].reverse().concat(h.p.clone());
    const endRot = away ? sq.userData.hideRot : null; // null: back to how it was built
    const HOP = 0.42; // seconds per hop
    const HIGH = 0.9; // over beanbags, not people
    const start = this.now;
    const scale = h.s.x;
    const face = (from, to) => Math.atan2(to.x - from.x, to.z - from.z); // props face +z
    this.jobs.set('squirrel', {
      step: (now) => {
        const s = (now - start) / 1000;
        const n = path.length - 1;
        const i = Math.min(n - 1, Math.floor(s / HOP));
        const k = Math.min(1, s / HOP - i);
        const a = path[i];
        const b = path[i + 1];
        sq.position.lerpVectors(a, b, k);
        sq.position.y = h.p.y + Math.sin(k * Math.PI) * HIGH;
        sq.rotation.set(0, face(a, b), 0);
        // Squash on take-off and landing, stretch in the air
        const sy = k < 0.12 ? 1 - 0.25 * Math.sin((k / 0.12) * Math.PI) : k > 0.88 ? 1 - 0.25 * Math.sin(((k - 0.88) / 0.12) * Math.PI) : 1 + 0.12 * Math.sin(((k - 0.12) / 0.76) * Math.PI);
        sq.scale.set(scale / Math.sqrt(sy), scale * sy, scale / Math.sqrt(sy));
        if (s < n * HOP) return false;
        sq.userData.hidden = away;
        return true;
      },
      end: () => {
        // Where it ends up (also if the visit moves on mid-hop): behind the far plant, or home
        sq.scale.copy(h.s);
        if (sq.userData.hidden) {
          sq.position.copy(there[there.length - 1]);
          sq.rotation.set(0, endRot ?? sq.userData.hideRot, 0);
        } else {
          sq.position.copy(h.p);
          sq.quaternion.copy(h.q);
        }
      },
    });
    return true;
  }
}
