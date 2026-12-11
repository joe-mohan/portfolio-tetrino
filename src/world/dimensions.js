import * as THREE from 'three';

// Architectural dimensions drawn over the scene, in pencil: an overall height up the tower's left
// corner (ground to the top of what's built; below ground, the basement's depth), a level datum
// (▽ FFL) at the floor in view, and that floor's clear height beside it. They're an SVG overlay:
// 3D points projected through the camera every drawn frame, so the lines stay crisp at any zoom
// and cost next to nothing. Values are in metres (one scene unit is a metre: people are 1.75).
// The world tweens `state` (top, ffl) as the tower builds, so the figures count up and down.

const OFF = 2.2; // how far the dimension lines stand off the facades
const TICK = 5; // half-length of the 45-degree tick marks (CSS px)
const _v = new THREE.Vector3();

export class Dimensions {
  /** svg: an <svg> over the canvas (main.js); world: for its camera, size and layout. */
  constructor(svg, world) {
    this.svg = svg;
    this.world = world;
    this.state = { top: 0, ffl: 0, show: 0, storey: 0 }; // show: 0..1 opacity of the floor marks
  }

  #p(x, y, z) {
    const { w, h } = this.world.size;
    _v.set(x, y, z).project(this.world.camera);
    return { x: ((_v.x + 1) / 2) * w, y: ((1 - _v.y) / 2) * h, behind: _v.z > 1 };
  }

  /** A dimension line from a to b (screen points) with ticks and a figure along it. */
  #dim(a, b, label, side = -1) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 4) return '';
    const ux = dx / len;
    const uy = dy / len;
    // Ticks: the line's direction turned 45 degrees
    const tx = ((ux - uy) / Math.SQRT2) * TICK;
    const ty = ((uy + ux) / Math.SQRT2) * TICK;
    const tick = (p) => `<line x1="${p.x - tx}" y1="${p.y - ty}" x2="${p.x + tx}" y2="${p.y + ty}" class="tick"/>`;
    // Figure: at the middle of the part that's on screen, written along the line, to one side
    const { h } = this.world.size;
    const visible = (p) => Math.max(14, Math.min(h - 14, p.y));
    const my = (visible(a) + visible(b)) / 2;
    const k = Math.abs(dy) > 1e-3 ? (my - a.y) / dy : 0.5;
    const mx = a.x + dx * k + side * -uy * 9;
    const myy = my + side * ux * 9;
    let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (angle > 90) angle -= 180;
    if (angle < -90) angle += 180;
    return (
      `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>` +
      tick(a) +
      tick(b) +
      `<text x="${mx}" y="${myy}" transform="rotate(${angle} ${mx} ${myy})" text-anchor="middle" dominant-baseline="middle">${label}</text>`
    );
  }

  /** Redraws the overlay for the current camera. */
  draw() {
    const { w, h } = this.world.size;
    const { W } = this.world.layout;
    const half = W / 2; // the tower's faces are at +-7
    const { top, ffl, show, storey } = this.state;
    const s = [];
    // Overall height, up the left corner (x = -7, z = +7), standing off the facade
    const zx = half + OFF;
    const g0 = this.#p(-half, 0, zx);
    const g1 = this.#p(-half, top, zx);
    if (!g0.behind && !g1.behind) {
      for (const y of [0, top]) {
        const e0 = this.#p(-half, y, half + 0.4);
        const e1 = this.#p(-half, y, zx + 0.6);
        s.push(`<line x1="${e0.x}" y1="${e0.y}" x2="${e1.x}" y2="${e1.y}" class="ext"/>`);
      }
      s.push(this.#dim(g0, g1, `${top < 0 ? '−' : ''}${Math.abs(top).toFixed(2)}`));
    }
    // The floor in view: level datum and clear height, on the right corner (x = +7, z = -7)
    if (show > 0.01) {
      const xr = half + OFF;
      const l0 = this.#p(half + 0.4, ffl, -half);
      const l1 = this.#p(xr + 1.4, ffl, -half);
      const mark = this.#p(xr, ffl, -half);
      const sign = ffl < 0 ? '−' : '+';
      const tri = `${mark.x - 5},${mark.y - 8} ${mark.x + 5},${mark.y - 8} ${mark.x},${mark.y}`;
      const datum =
        `<line x1="${l0.x}" y1="${l0.y}" x2="${l1.x}" y2="${l1.y}" class="ext"/>` +
        `<polygon points="${tri}"/>` +
        `<text x="${mark.x}" y="${mark.y - 15}" text-anchor="middle">FFL ${sign}${Math.abs(ffl).toFixed(2)}</text>`; // above the mark, clear of the lift
      const c0 = this.#p(xr - 0.9, ffl, -half);
      const c1 = this.#p(xr - 0.9, ffl + storey, -half);
      s.push(`<g opacity="${show}">${datum}${this.#dim(c0, c1, storey.toFixed(2), 1)}</g>`);
    }
    this.svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    this.svg.innerHTML = s.join('');
  }
}
