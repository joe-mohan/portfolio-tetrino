import * as THREE from 'three';

// Lightning: now and then a bolt forks down out of the cloud, far off behind the tower or (now
// and then) onto the crane. Each strike is two pulses at most, a strike and a restrike, and
// strikes are at least STRIKE_GAP apart (photosensitivity: well under three flashes a second).
// Between strikes, sheet lightning flickers faintly inside the cloud. The bolt is a ribbon of
// HDR white that blooms; the flash lights the scene (a directional light), the sky and the rain.

const STRIKE_GAP = [5, 12]; // seconds between strikes
const SHEET_GAP = [1.5, 4];
const PULSES = [
  [0, 1],
  [0.14, 0.65],
]; // [delay s, strength]
const DECAY = 0.07; // s

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _side = new THREE.Vector3();
const _view = new THREE.Vector3();
const rand = (a, b) => a + Math.random() * (b - a);

/** A forked path from `from` to `to`: midpoint displacement, plus branches. Returns polylines. */
function boltPaths(from, to) {
  const jag = (a, b, depth, rough) => {
    let pts = [a.clone(), b.clone()];
    let amp = a.distanceTo(b) * rough;
    for (let d = 0; d < depth; d++) {
      const next = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        const m = pts[i - 1].clone().lerp(pts[i], 0.5);
        m.x += rand(-amp, amp);
        m.z += rand(-amp, amp);
        m.y += rand(-amp, amp) * 0.3;
        next.push(m, pts[i]);
      }
      pts = next;
      amp *= 0.55;
    }
    return pts;
  };
  const main = jag(from, to, 7, 0.14);
  const paths = [{ pts: main, w: 1 }];
  const branches = 3 + Math.floor(Math.random() * 4);
  for (let k = 0; k < branches; k++) {
    const i = Math.floor(rand(0.1, 0.7) * main.length);
    const start = main[i];
    const len = from.distanceTo(to) * rand(0.15, 0.35);
    const end = start.clone().add(new THREE.Vector3(rand(-1, 1) * len * 0.6, -len, rand(-1, 1) * len * 0.6));
    paths.push({ pts: jag(start, end, 5, 0.18), w: 0.45 });
  }
  return paths;
}

export class Lightning {
  /** target: where a strike on the crane lands (its jib's tip). */
  constructor(scene, { target, enabled = true }) {
    this.enabled = enabled;
    this.target = target;
    this.flash = 0; // 0..1 now
    this.sheet = 0;
    this.flashDir = new THREE.Vector3(0, 1, 0); // from the camera towards the strike
    this.sheetDir = new THREE.Vector3(0, 1, 0);
    this.shake = 0; // thunder: how much the camera shakes now
    this.strikes = [];
    this.next = rand(...STRIKE_GAP);
    this.nextSheet = rand(...SHEET_GAP);
    this.sheetT = -10;

    this.material = new THREE.MeshBasicMaterial({
      color: new THREE.Color(9, 10, 14), // HDR: blooms
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.bolt = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.bolt.frustumCulled = false;
    this.bolt.visible = false;
    this.bolt.raycast = () => {};
    scene.add(this.bolt);
    // The flash's light on the scene, from the strike's direction
    this.light = new THREE.DirectionalLight(0xcfdcff, 0);
    scene.add(this.light, this.light.target);
  }

  /** A strike now (t seconds): onto the crane, or somewhere far off behind the tower. */
  strike(t, camera, { crane = Math.random() < 0.25 } = {}) {
    let from;
    let to;
    _view.set(0, 0, 0).sub(camera.position).setY(0).normalize(); // into the picture
    if (crane) {
      to = this.target.clone();
      from = to.clone().add(new THREE.Vector3(rand(-25, 25), 110, rand(-25, 25)));
    } else {
      const dist = rand(150, 260);
      const across = new THREE.Vector3(-_view.z, 0, _view.x).multiplyScalar(rand(-0.6, 0.6) * dist);
      to = _view.clone().multiplyScalar(dist).add(across);
      from = to.clone().add(new THREE.Vector3(rand(-40, 40), rand(120, 150), rand(-40, 40)));
    }
    this.#build(boltPaths(from, to), camera);
    const near = camera.position.distanceTo(to);
    this.strikes.push({ t0: t, power: crane ? 1 : rand(0.55, 0.9), thunder: t + Math.min(2.5, near / 250), shook: false });
    this.flashDir.copy(from).lerp(to, 0.25).sub(camera.position).normalize();
    this.light.position.copy(from);
    this.light.target.position.copy(to);
  }

  /** Builds the bolt as ribbons facing the camera, wider when nearer (so it holds a few pixels). */
  #build(paths, camera) {
    const pos = [];
    for (const { pts, w } of paths) {
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        const width = w * Math.max(0.25, camera.position.distanceTo(a) * 0.004);
        _side.copy(b).sub(a).cross(_a.copy(camera.position).sub(a)).normalize().multiplyScalar(width / 2);
        const a0 = _a.copy(a).sub(_side).toArray();
        const a1 = _b.copy(a).add(_side).toArray();
        const b0 = b.clone().sub(_side).toArray();
        const b1 = b.clone().add(_side).toArray();
        pos.push(...a0, ...a1, ...b1, ...a0, ...b1, ...b0);
      }
    }
    this.bolt.geometry.dispose();
    this.bolt.geometry = new THREE.BufferGeometry();
    this.bolt.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  }

  /** Moves on to time t. */
  update(t, camera) {
    if (this.enabled && t >= this.next) {
      this.strike(t, camera);
      this.next = t + rand(...STRIKE_GAP);
    }
    if (this.enabled && t >= this.nextSheet) {
      this.sheetT = t;
      this.sheetDir.set(rand(-1, 1), rand(0.15, 0.5), rand(-1, 1)).normalize();
      if (this.sheetDir.dot(_view.set(0, 0, 0).sub(camera.position).normalize()) < 0) this.sheetDir.x *= -1;
      this.nextSheet = t + rand(...SHEET_GAP);
    }
    // Sheet lightning: a soft flicker in the cloud
    const ds = t - this.sheetT;
    this.sheet = ds >= 0 && ds < 0.6 ? 0.35 * Math.sin((ds / 0.6) * Math.PI) * (0.7 + 0.3 * Math.sin(ds * 60)) : 0;

    let flash = 0;
    this.shake *= 0.9;
    this.strikes = this.strikes.filter((s) => t - s.t0 < 3);
    for (const s of this.strikes) {
      for (const [delay, k] of PULSES) {
        const dt = t - s.t0 - delay;
        if (dt >= 0) flash = Math.max(flash, s.power * k * Math.exp(-dt / DECAY));
      }
      if (!s.shook && t >= s.thunder) {
        s.shook = true;
        this.shake = Math.max(this.shake, s.power * 0.18);
      }
    }
    this.flash = flash;
    this.bolt.visible = flash > 0.04;
    this.material.opacity = Math.min(1, flash * 1.6);
    this.light.intensity = flash * 7;
  }

  dispose() {
    this.bolt.geometry.dispose();
    this.material.dispose();
  }
}
