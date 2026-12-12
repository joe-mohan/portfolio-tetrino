import * as THREE from 'three';
import { Shape, ICONS } from './props.js';
import { stopProp } from './settle.js';

// The lobby's contact signs, on hover, animate like an old platformer's sprite: the sign hops
// and flips round like a coin, then the icon's pixels push out of the panel as chunky 3D voxels,
// a wave running down them row by row, with sparkles twinkling at the corners. Everything moves at
// 12 frames a second and snaps to the pixel grid, so it steps instead of gliding. Off hover the
// sign settles back and the pixels sink flat into the panel again.
//
// The voxels are children of the sign (so they fade and hide with it) and share its material.

const FPS = 12;
const P = 0.11; // a pixel of the icon (as on the sign: props.js contactSign)
const FACE = new THREE.Vector3(0, 1.49, 0.05); // the panel's front, at its centre, in the sign's frame
const OUT = 0.25; // s: settling back
const LIFT = [0, 2, 3, 3, 2, 0]; // the hop, in pixels, a frame at a time
const UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();

/** A hard-edged cube (no rounding: these are pixels), standing on y. */
const cube = (s, w, h, d, c, o) => s.add(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), c, o);

/**
 * One row of the icon as voxels: the background a pixel deep on the panel's face, the artwork
 * standing out of it. Built from z = 0 forwards, so scaling z grows it out of the panel.
 */
function rowGeometry(kind, r) {
  const { bg, px, rows } = ICONS[kind];
  const s = new Shape();
  [...rows[r]].forEach((ch, c) => {
    const art = px[ch];
    const d = art ? P * 2.5 : P;
    cube(s, P, P, d, art ?? bg, { x: (c - 3.5) * P, y: -P / 2, z: d / 2 });
  });
  return s.build();
}

/** A sparkle: a plus of five pixels, warm white. */
function sparkleGeometry() {
  const q = 0.06;
  const s = new Shape();
  for (const [x, y] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) cube(s, q, q, q, x || y ? '#ffe14d' : '#ffffff', { x: x * q, y: y * q - q / 2 });
  return s.build();
}
const SPARKLES = [[-0.62, 0.62], [0.64, 0.5], [0.6, -0.62], [-0.58, -0.5]];

class Sign {
  constructor(mesh, kind, reducedMotion) {
    this.mesh = mesh;
    this.reducedMotion = reducedMotion;
    this.state = 'off'; // off | in | out
    this.t0 = 0;
    this.lastFrame = -1;
    this.home = null;
    const material = mesh.material;
    // Fade with the sign (its group's fade, set on the sign by groups.js)
    const fade = (_r, _s, _c, _g, mat) => {
      if (!mat.uniforms?.uFade) return;
      mat.uniforms.uFade.value = mesh.userData.fade ?? 1;
      mat.uniformsNeedUpdate = true;
    };
    const part = (geom) => {
      const m = new THREE.Mesh(geom, material);
      m.onBeforeRender = fade;
      m.raycast = () => {};
      return m;
    };
    this.root = new THREE.Group();
    this.root.position.copy(FACE).setZ(FACE.z + 0.002);
    this.root.visible = false;
    mesh.add(this.root);
    this.rows = ICONS[kind].rows.map((_, r) => {
      const m = part(rowGeometry(kind, r));
      m.position.y = (3.5 - r) * P;
      this.root.add(m);
      return m;
    });
    const spark = sparkleGeometry();
    this.sparkles = SPARKLES.map(([x, y]) => {
      const m = part(spark);
      m.position.set(x, y, 0.08);
      this.root.add(m);
      return m;
    });
  }

  set(on, now) {
    // Mid-hop the flip can turn the sign edge-on and slip out from under the pointer: let the
    // hop finish before settling back, or it would start over and over
    this.leaving = !on && this.state === 'in' && this.#hopping(now);
    if (this.leaving) return;
    if (on === (this.state === 'in')) return;
    if (!on && this.state === 'off') return;
    if (on && this.state === 'off') {
      // Take the sign from wherever it was placed (and out of any landing squash)
      stopProp(this.mesh);
      this.home = { y: this.mesh.position.y, q: this.mesh.quaternion.clone(), s: this.mesh.scale.clone() };
    }
    this.state = on ? 'in' : 'out';
    this.t0 = now;
    this.root.visible = true;
    this.lastFrame = -1;
  }

  #hopping(now) {
    return !this.reducedMotion && (now - this.t0) * FPS < LIFT.length + 2;
  }

  /** Puts the sign back as it was, at once. */
  finish() {
    this.leaving = false;
    if (this.state !== 'off') this.#restore();
  }

  #restore() {
    const { mesh, home } = this;
    mesh.position.y = home.y;
    mesh.quaternion.copy(home.q);
    mesh.scale.copy(home.s);
    this.state = 'off';
    this.root.visible = false;
  }

  /** Advances; true if the picture changed. */
  tick(now) {
    if (this.state === 'off') return false;
    if (this.leaving && !this.#hopping(now)) this.set(false, now);
    const frame = Math.floor((now - this.t0) * FPS);
    if (frame === this.lastFrame) return false;
    this.lastFrame = frame;
    const { mesh, home } = this;
    const still = this.reducedMotion;

    if (this.state === 'out') {
      // The pixels sink back, top row first, and the sign settles
      const k = Math.min(1, frame / (OUT * FPS));
      this.rows.forEach((m, r) => (m.scale.z = Math.max(0.01, Math.min(m.scale.z, 1 - k * 1.6 + r * 0.08))));
      for (const s of this.sparkles) s.visible = false;
      mesh.position.y = home.y;
      mesh.quaternion.copy(home.q);
      mesh.scale.copy(home.s);
      if (k >= 1) this.#restore();
      return true;
    }

    // In: a hop with a coin flip, in whole frames
    const hopFrames = still ? 0 : LIFT.length;
    const hopping = frame < hopFrames;
    mesh.position.y = home.y + (hopping ? LIFT[frame] * (P / 2) : 0);
    const flip = hopping ? Math.round((frame / hopFrames) * 8) * (Math.PI / 4) : 0; // eighth turns
    // ...then a stepped sway while the pointer stays on it
    const after = frame - hopFrames;
    const sway = !hopping && !still ? Math.round(Math.sin(after * 0.35) * 2) * 0.06 : 0;
    mesh.quaternion.copy(home.q).multiply(_q.setFromAxisAngle(UP, flip + sway));
    // A squash as it lands
    const squash = !still && (frame === hopFrames || frame === hopFrames + 1) ? 0.92 : 1;
    mesh.scale.set(home.s.x * (2 - squash), home.s.y * squash, home.s.z);

    // The icon's pixels push out of the panel a row at a time, then a wave runs down them
    this.rows.forEach((m, r) => {
      const out = still ? 1 : Math.min(1, Math.max(0.01, (frame - r * 0.5) / 3));
      const wave = !hopping && !still && (((after - r) % 14) + 14) % 14 < 2 ? 1.6 : 1;
      m.scale.z = out * wave;
    });
    // Sparkles at the corners, each on its own beat: dot, plus, big plus
    this.sparkles.forEach((m, i) => {
      const beat = (frame + i * 3) % 12;
      const size = [0, 0.5, 1, 1.4, 1, 0.5, 0, 0, 0, 0, 0, 0][beat];
      m.visible = !hopping && !still && size > 0;
      m.scale.setScalar(size || 1);
    });
    return true;
  }
}

export class Signs {
  /** props: every placed prop; the signs are the ones tagged with a contact (ICONS). */
  constructor(props, { reducedMotion = false } = {}) {
    this.signs = new Map();
    for (const mesh of props) {
      const kind = mesh.userData.tag;
      if (ICONS[kind] && !this.signs.has(kind)) this.signs.set(kind, new Sign(mesh, kind, reducedMotion));
    }
    this.now = 0;
  }

  /** The pointer is over this tag (or nothing): its sign animates, the others settle back. */
  hover(tag) {
    for (const [kind, sign] of this.signs) sign.set(kind === tag, this.now);
  }

  /** The visit is leaving the floor: the signs back as they were, now. */
  finish() {
    for (const sign of this.signs.values()) sign.finish();
  }

  /** Moves them on; true if anything changed. */
  tick(now) {
    this.now = now;
    let changed = false;
    for (const sign of this.signs.values()) if (sign.tick(now)) changed = true;
    return changed;
  }
}
