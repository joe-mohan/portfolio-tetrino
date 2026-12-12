import * as THREE from 'three';

// The wind over the roof: a steady breeze blowing left to right across the roof shot, with gusts
// on top. Everything in the storm reads it: the rain's slant, the clouds' drift, the haze in the
// floodlight's beam, and the load on the crane (crane.js), which leans and twists with it.

const HEADING = -Math.PI / 4; // towards +x / -z: left to right across the roof shot

export class Wind {
  /** base: the steady wind (cells / s). gust: how much a gust adds, as a share of base. */
  constructor({ base = 11, gust = 1.1 } = {}) {
    this.base = base;
    this.gustAmp = gust;
    this.vec = new THREE.Vector3(); // air velocity, cells / s (y is always 0)
    this.speed = 0;
    this.gust = 0; // 0..1: how much of a gust is blowing now
    this.turb = 0; // about -1..1: fast swirl, which twists the load on its cable
    this.gusts = [];
    this.nextGust = 2.5;
  }

  /** Moves the wind on to time t (seconds). */
  update(t) {
    if (t >= this.nextGust) {
      this.gusts.push({ t0: t, dur: 2 + Math.random() * 3, amp: (0.5 + Math.random() * 0.7) * this.gustAmp, turn: (Math.random() - 0.5) * 0.7 });
      this.nextGust = t + 3 + Math.random() * 6;
    }
    this.gusts = this.gusts.filter((g) => t - g.t0 < g.dur);
    let g = 0;
    let turn = 0;
    for (const q of this.gusts) {
      const k = Math.sin((Math.PI * (t - q.t0)) / q.dur) ** 2; // swells and dies away
      g += q.amp * k;
      turn += q.turn * k;
    }
    const lull = 0.85 + 0.15 * Math.sin(t * 0.31) * Math.sin(t * 0.17 + 1);
    const flutter = 0.08 * (Math.sin(t * 2.3) + 0.6 * Math.sin(t * 3.7 + 2));
    this.gust = Math.min(1, g);
    this.speed = this.base * (lull + g + flutter);
    const h = HEADING + turn + 0.12 * Math.sin(t * 0.23);
    this.vec.set(Math.cos(h) * this.speed, 0, Math.sin(h) * this.speed);
    this.turb = 0.5 * Math.sin(t * 1.7) + 0.3 * Math.sin(t * 2.9 + 1.3) + 0.5 * g * Math.sin(t * 5.1);
  }
}
