// Pencil sketch of the tower, shown on the paper while the 3D world loads (see main.js, Start).
// A three-quarter (isometric) view like the camera's: one storey per floor from the lobby up,
// windows, a door, and the crane on the roof. Lines overshoot their corners like an architect's
// sketch and draw themselves in, ground first; with reduce motion they are simply there.

const NS = 'http://www.w3.org/2000/svg';
const UNIT = 100; // viewBox units per tower width
const STOREY = 0.36; // storey height, in tower widths

/** Small seeded random, so the sketch wobbles the same way every visit. */
function seeded(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

// Isometric projection of a point in tower space (x, z across the footprint 0..1, y up)
const iso = (x, y, z) => [(x - z) * 0.866 * UNIT, ((x + z) * 0.5 - y) * UNIT];

/**
 * Builds the sketch for a tower of `storeys` floors (the lobby included).
 * Returns { el, place(rect), hide() }: place() fits it to the part of the screen the tower will
 * fill, hide() fades it out and removes it.
 */
export function createSketch(storeys) {
  const rand = seeded(7);
  const H = storeys * STOREY;
  const lines = []; // { a, b, cls, over }: segments in tower space, drawn in this order

  const seg = (a, b, cls = 'line', over = 1) => lines.push({ a, b, cls, over });

  // Ground lines first, running well past the corners
  seg([1, 0, 1], [-0.6, 0, 1], 'line', 3);
  seg([1, 0, 1], [1, 0, -0.6], 'line', 3);
  // The three visible corners, then the roof outline
  seg([0, 0, 1], [0, H, 1]);
  seg([1, 0, 1], [1, H, 1]);
  seg([1, 0, 0], [1, H, 0]);
  seg([0, H, 1], [1, H, 1]);
  seg([1, H, 1], [1, H, 0]);
  seg([1, H, 0], [0, H, 0]);
  seg([0, H, 0], [0, H, 1]);
  // Slabs, from the ground up
  for (let i = 1; i < storeys; i++) {
    const y = i * STOREY;
    seg([0, y, 1], [1, y, 1], 'line light', 0.5);
    seg([1, y, 1], [1, y, 0], 'line light', 0.5);
  }
  // Windows on both faces (a door on the ground floor's left face)
  const face = (u, v, z) => (z ? [u, v, 1] : [1, v, 1 - u]); // z: the left face (z = 1), else the right (x = 1)
  const box = (u0, u1, v0, v1, left) => {
    seg(face(u0, v0, left), face(u1, v0, left), 'line light', 0);
    seg(face(u1, v0, left), face(u1, v1, left), 'line light', 0);
    seg(face(u1, v1, left), face(u0, v1, left), 'line light', 0);
    seg(face(u0, v1, left), face(u0, v0, left), 'line light', 0);
  };
  for (let i = 0; i < storeys; i++) {
    const y = i * STOREY;
    for (const left of [true, false]) {
      if (i === 0 && left) {
        box(0.38, 0.62, y, y + STOREY * 0.7, left);
        continue;
      }
      box(0.16, 0.42, y + STOREY * 0.3, y + STOREY * 0.75, left);
      box(0.58, 0.84, y + STOREY * 0.3, y + STOREY * 0.75, left);
    }
  }
  // Crane: mast, jib and counter-jib, ties and the hook
  const m = 0.3;
  const top = H + 1.15;
  const jib = H + 0.95;
  seg([m, H, m], [m, top, m]);
  seg([-0.25, jib, m], [1.55, jib, m]);
  seg([m, top, m], [1.55, jib, m], 'line light', 0);
  seg([m, top, m], [-0.25, jib, m], 'line light', 0);
  seg([1.3, jib, m], [1.3, jib - 0.45, m], 'line light', 0);

  // Project, wobble and overshoot
  const pts = lines.map(({ a, b, cls, over }) => {
    let [x1, y1] = iso(...a);
    let [x2, y2] = iso(...b);
    const len = Math.hypot(x2 - x1, y2 - y1) || 1;
    const ux = (x2 - x1) / len;
    const uy = (y2 - y1) / len;
    const e1 = over * (2 + rand() * 5);
    const e2 = over * (2 + rand() * 5);
    const j = () => (rand() - 0.5) * 1.2;
    return { cls, x1: x1 - ux * e1 + j(), y1: y1 - uy * e1 + j(), x2: x2 + ux * e2 + j(), y2: y2 + uy * e2 + j() };
  });

  const xs = pts.flatMap((p) => [p.x1, p.x2]);
  const ys = pts.flatMap((p) => [p.y1, p.y2]);
  const pad = 6;
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  const w = Math.max(...xs) - minX + pad;
  const h = Math.max(...ys) - minY + pad;

  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `${minX.toFixed(1)} ${minY.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`);
  const step = 1.8 / pts.length; // the whole drawing takes about two seconds
  pts.forEach((p, i) => {
    const line = document.createElementNS(NS, 'line');
    for (const k of ['x1', 'y1', 'x2', 'y2']) line.setAttribute(k, p[k].toFixed(1));
    line.setAttribute('class', p.cls);
    line.setAttribute('pathLength', '1');
    line.style.animationDelay = `${(i * step).toFixed(3)}s`;
    svg.append(line);
  });

  const el = document.createElement('div');
  el.className = 'sketch';
  el.setAttribute('aria-hidden', 'true');
  const caption = document.createElement('p');
  caption.className = 'sketch-caption';
  caption.textContent = 'Drawing the tower…';
  el.append(svg, caption);

  // Only show it if loading takes a moment, so a fast load doesn't flash it
  const showTimer = setTimeout(() => el.classList.add('is-shown'), 300);

  return {
    el,
    place(rect) {
      Object.assign(el.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px` });
    },
    hide() {
      clearTimeout(showTimer);
      if (!el.classList.contains('is-shown')) return el.remove();
      el.classList.remove('is-shown');
      el.addEventListener('transitionend', () => el.remove(), { once: true });
      setTimeout(() => el.remove(), 1000); // in case no transition runs (reduce motion)
    },
  };
}
