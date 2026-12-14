import './style.css';
import { floors, easterEggs, contact } from './floors.js';
import { Navigator } from './navigator.js';
import { accents } from './world/accents.js';
import { createSketch } from './sketch.js';
// The 3D world (three.js and everything built on it) loads after the page has painted: see Start.

const canvas = document.querySelector('.scene');
const panelsEl = document.getElementById('panels');
const lift = document.querySelector('.lift');
const liftList = lift.querySelector('.lift-floors');
const liftCurrent = lift.querySelector('.lift-current');
const liftArrow = lift.querySelector('.lift-arrow');
const [upBtn, downBtn] = lift.querySelectorAll('.lift-step');
const announcer = document.getElementById('announcer');
const toast = document.getElementById('toast');
const wide = window.matchMedia('(min-width: 860px)');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const themeColor = document.querySelector('meta[name="theme-color"]');
themeColor.dataset.paper = themeColor.content;

// ---------- Render panels and lift buttons from data ----------
function el(tag, attrs = {}, text) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text != null) node.textContent = text;
  return node;
}

const panels = floors.map((f, i) => {
  const section = el('section', { class: 'panel', id: `panel-${f.id}`, 'aria-labelledby': `title-${f.id}` });
  section.hidden = true;
  const accent = accents[f.scene];
  if (accent) section.style.setProperty('--accent', accent);
  if (f.intro) {
    if (f.kicker) section.append(el('p', { class: 'kicker' }, f.kicker));
  } else {
    // Header strip like a drawing's title block: floor name, and the level as the sheet number
    const head = el('header', { class: 'panel-head' });
    head.append(el('p', { class: 'kicker' }, f.kicker ?? ''), el('span', { class: 'sheet', 'aria-hidden': 'true' }, f.lift));
    section.append(head);
  }
  section.append(el(f.intro ? 'h1' : 'h2', { id: `title-${f.id}`, tabindex: '-1' }, f.title));
  for (const p of f.body ?? []) section.append(el('p', {}, p));
  if (f.tags?.length) {
    const ul = el('ul', { class: 'tags', 'aria-label': 'Highlights' });
    for (const t of f.tags) ul.append(el('li', {}, t));
    section.append(ul);
  }
  if (f.links?.length) {
    const div = el('div', { class: 'links' });
    for (const l of f.links) {
      const mail = l.href.startsWith('mailto:');
      div.append(el('a', mail ? { href: l.href } : { href: l.href, target: '_blank', rel: 'noopener' }, mail ? `${l.label} ✉` : `${l.label} ↗`));
    }
    section.append(div);
  }
  // Phones show a compact panel; "More" opens the body text and tags (hidden on desktop)
  if (!f.intro && (f.body?.length || f.tags?.length)) {
    let row = section.querySelector('.links');
    if (!row) {
      row = el('div', { class: 'links' });
      section.append(row);
    }
    const more = el('button', { type: 'button', class: 'more', 'aria-expanded': 'false', 'aria-controls': section.id }, 'More +');
    more.addEventListener('click', () => {
      moreOpen = !section.classList.contains('is-open');
      setOpen(section, moreOpen);
    });
    row.append(more);
  }
  if (f.titleBlock) {
    section.classList.add('panel--title');
    const dl = el('dl', { class: 'title-block' });
    dl.replaceChildren(...f.titleBlock.map(([k, v]) => {
      const row = el('div');
      row.append(el('dt', {}, k), el('dd', {}, v));
      return row;
    }));
    section.append(dl);
  }
  if (f.hint) section.append(el('p', { class: 'hint' }, f.hint));
  panelsEl.append(section);
  return section;
});

const floorButtons = floors.map((f, i) => {
  const li = el('li', { class: f.lobby ? 'is-ground' : f.underground ? 'is-below' : '' });
  const btn = el('button', { type: 'button', class: 'floor-btn' });
  const accent = accents[f.scene];
  if (accent) btn.style.setProperty('--accent', accent);
  btn.append(el('span', { class: 'num', 'aria-hidden': 'true' }, f.lift), el('span', { class: 'name' }, f.label));
  btn.addEventListener('click', () => goTo(i));
  li.append(btn);
  liftList.append(li);
  return btn;
});
upBtn.addEventListener('click', () => goTo(current - 1));
downBtn.addEventListener('click', () => goTo(current + 1));

// Phones: "More" stays open (or closed) as you move between floors, until it's toggled again.
// Floors without a More button (the lobby, the roof) just skip it and keep the choice.
let moreOpen = !wide.matches; // open to start with on phones

function setOpen(section, open) {
  section.classList.toggle('is-open', open);
  const more = section.querySelector('.more');
  if (!more) return;
  more.setAttribute('aria-expanded', String(open));
  more.textContent = open ? 'Less −' : 'More +';
  // The floor slides up into the space left above the opened panel (and back down)
  if (world && !wide.matches) frame({ animate: true });
}

// ---------- 3D world ----------
let world = null; // set once the world has loaded (see Start); everything below copes without it

/** Loads and builds the world after first paint, so the page shows straight away. */
async function startWorld() {
  try {
    const [{ World }, svgs] = await Promise.all([import('./world/world.js'), loadLogoSvgs()]);
    world = new World(canvas, floors.slice(1).map((f) => ({ scene: f.scene, underground: !!f.underground, shots: shotsFor(f), logo: logoFor(f, svgs) })), {
      light: LIGHT,
      blocks: BLOCKS,
      reducedMotion,
      streetView: wide.matches, // desktop starts low and front-on in the lobby
      storm: STORM,
    });
  } catch (err) {
    sketch?.hide();
    sketch = null;
    console.warn('WebGL unavailable, showing the plain page.', err);
    document.documentElement.classList.add('no-webgl');
    panels.forEach((p) => (p.hidden = false));
    return;
  }
  layout();
  world.goTo(current, { instant: true });
  canvas.classList.add('is-ready'); // fades in
  sketch?.hide(); // ...as the pencil sketch fades out
  sketch = null;
  if (new URLSearchParams(location.search).has('debug')) showDebug();
}

// The look: a lighting / weather preset (world/lighting.js) and block colours (world/palettes.js)
const LIGHT = 'mist';
const BLOCKS = 'paper';
// The roof in a storm: the drawing gives way to a physically lit scene at dusk, with rain, lightning
// and wind swinging the crane's load (world/storm/). false keeps the roof a drawing like the rest.
// ?paper in the URL turns it off too, for comparing.
const STORM = !new URLSearchParams(location.search).has('paper');

const logoUrl = (f) => `${import.meta.env.BASE_URL}logos/${f.logo.src}`;

/**
 * A floor's logo (public/logos/; white artwork, or `full` colour) as { url, aspect, full, svg },
 * or null. `svg` is the SVG source (for 3D letters), when the logo is an SVG that loaded.
 */
function logoFor(f, svgs) {
  return f.logo ? { url: logoUrl(f), aspect: f.logo.aspect, full: !!f.logo.full, svg: svgs.get(f.id) ?? null } : null;
}

/** Fetches the SVG logos' source text (small), alongside loading the 3D code. Map of floor id -> text. */
async function loadLogoSvgs() {
  const svgs = new Map();
  await Promise.all(
    floors
      .filter((f) => f.logo?.src.endsWith('.svg') && !f.logo.full)
      .map((f) =>
        fetch(logoUrl(f))
          .then((r) => (r.ok ? r.text() : null))
          .then((t) => t && svgs.set(f.id, t))
          .catch(() => {}),
      ),
  );
  return svgs;
}

/** Screenshot URLs for a floor's site (public/sites/), or null. */
function shotsFor(f) {
  if (!f.site) return null;
  const url = (kind) => `${import.meta.env.BASE_URL}sites/${f.site}-${kind}.webp`;
  const [hero, detail] = f.siteHero === 'scroll' ? ['scroll', 'desktop'] : ['desktop', 'scroll'];
  const pages = f.pages === false ? null : [url('page-1'), url('page-2')];
  return { hero: url(hero), detail: url(detail), mobile: url('mobile'), pages };
}

// ?debug: exposes the world in the console (window.world) and shows live stats, for checking
// performance on a real phone. fps only counts while something moves (still views don't draw).
function showDebug() {
  window.world = world;
  const box = el('pre', { style: 'position:fixed;left:8px;bottom:8px;z-index:9;margin:0;padding:6px 8px;font:11px/1.4 ui-monospace,monospace;background:#2a2622;color:#f3efe6;pointer-events:none' });
  document.body.append(box);
  let lastFrames = 0;
  let lastTime = performance.now();
  setInterval(() => {
    const now = performance.now();
    const fps = ((world.frames ?? 0) - lastFrames) / ((now - lastTime) / 1000);
    lastFrames = world.frames ?? 0;
    lastTime = now;
    const r = world.renderer.info.render;
    box.textContent = `fps ${fps.toFixed(0)}  dpr ${world.pixelRatio}\ncalls ${r.calls}  tris ${(r.triangles / 1000).toFixed(0)}k\nbuild ${world.buildMs.toFixed(0)} ms  ready ${readyMs.toFixed(0)} ms`;
  }, 500);
}

function focusRect() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  // Frame against the closed panel, so opening "More" overlays rather than moving the scene
  const open = panelsEl.querySelector('.panel.is-open');
  open?.classList.remove('is-open');
  const p = panelsEl.getBoundingClientRect();
  open?.classList.add('is-open');
  const l = lift.getBoundingClientRect();
  if (wide.matches) return { x: p.right, y: 0, w: Math.max(120, l.left - p.right), h };
  return { x: 0, y: l.bottom, w, h: Math.max(120, p.top - l.bottom) };
}

/** Phones: the space actually left above the panel, open or not (the shot centres in it). */
function visibleRect() {
  const p = panelsEl.getBoundingClientRect();
  const l = lift.getBoundingClientRect();
  return { x: 0, y: l.bottom, w: window.innerWidth, h: Math.max(120, p.top - l.bottom) };
}

/** Frames the world: sized against the closed panel, and on phones centred above the open one. */
function frame({ animate = false } = {}) {
  world.setFocus(focusRect(), { centre: wide.matches ? null : visibleRect(), animate });
}

function layout() {
  sketch?.place(focusRect());
  if (!world) return;
  world.resize(window.innerWidth, window.innerHeight);
  frame();
}
window.addEventListener('resize', layout);

// ---------- Navigation ----------
let current = -1;
let busy = false;

const TITLE = document.title;

// The visit starts in the lobby; scrolling down takes the lift up the tower.
const START = floors.findIndex((f) => f.lobby);

function indexFromHash() {
  const i = floors.findIndex((f) => `#${f.id}` === location.hash);
  return i < 0 ? START : i;
}

async function goTo(target, { instant = false } = {}) {
  const i = Math.max(0, Math.min(floors.length - 1, target));
  if (i === current || (busy && !instant)) return;
  const prev = current;
  current = i;
  busy = true;

  // Panels
  const hadFocus = prev >= 0 && panels[prev].contains(document.activeElement);
  if (prev >= 0) {
    panels[prev].hidden = true;
    setOpen(panels[prev], false);
  }
  const panel = panels[i];
  if (panel.querySelector('.more')) setOpen(panel, moreOpen);
  panel.hidden = false;
  if (world && !wide.matches) frame({ animate: true }); // phone panels differ in height
  if (!world) sketch?.place(focusRect());
  panelsEl.scrollTop = 0;
  if (!instant && !reducedMotion) {
    panel.classList.remove('is-entering');
    void panel.offsetWidth; // restart the animation
    panel.classList.add('is-entering');
  }
  if (hadFocus) panel.querySelector('h1, h2').focus();

  // Lift
  floorButtons.forEach((b, j) => b.setAttribute('aria-current', j === i ? 'true' : 'false'));
  // On phones the floor buttons scroll sideways: keep the current one in view
  if (liftList.scrollWidth > liftList.clientWidth) {
    const b = floorButtons[i].parentElement;
    liftList.scrollTo({ left: b.offsetLeft - (liftList.clientWidth - b.offsetWidth) / 2, behavior: instant ? 'auto' : 'smooth' });
  }
  upBtn.disabled = i === 0;
  downBtn.disabled = i === floors.length - 1;
  liftCurrent.textContent = floors[i].lift;
  liftArrow.textContent = prev < 0 || prev === i ? '' : i > prev ? '▼' : '▲';
  if (prev >= 0) announcer.textContent = `${floors[i].label}: ${floors[i].title}`;

  const url = i === START ? location.pathname + location.search : `#${floors[i].id}`;
  history.replaceState(null, '', url);
  document.title = i === START ? TITLE : `${floors[i].label} · ${TITLE}`;
  // The storm on the roof: a hook for styling (style.css) and the browser's bar colour
  const storm = STORM && i === 0;
  document.documentElement.classList.toggle('is-storm', storm);
  themeColor.content = storm ? '#12161c' : themeColor.dataset.paper;

  wake();
  if (world) await world.goTo(i, { instant });
  liftArrow.textContent = '';
  busy = false;
}

// ---------- On the roof, hide the UI after a while left alone ----------
const IDLE = 15000;
let idleTimer = 0;
function wake() {
  clearTimeout(idleTimer);
  document.documentElement.classList.remove('ui-idle');
  if (floors[current]?.roof) idleTimer = setTimeout(() => document.documentElement.classList.add('ui-idle'), IDLE);
}
for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
  window.addEventListener(type, wake, { passive: true, capture: true });
}

// Only floor links (or no hash) move the lift: other hashes, like the skip link's, don't
window.addEventListener('hashchange', () => {
  if (!location.hash || floors.some((f) => `#${f.id}` === location.hash)) goTo(indexFromHash());
});

// Skip link: straight to the current floor's heading
document.querySelector('.skip-link').addEventListener('click', (e) => {
  e.preventDefault();
  panels[current]?.querySelector('h1, h2')?.focus();
});

new Navigator({
  // Scrolling down (+1) goes up the tower, i.e. towards the roof at index 0.
  step: (d) => goTo(current - d),
  jump: (where) => goTo(where === 'first' ? START : 0),
  isBusy: () => busy,
  isZoomed: () => !!world?.zoomed || !!world?.craneBusy, // (or swinging the crane's hook)
  scrollerSelector: '.panels',
});

// ---------- Crane (roof): drag the piece on the hook to swing it ----------
// Registered before the orbit handlers, so a press on the hook's piece is the crane's alone.
let dragged = false;
{
  let hold = null; // { id, x, y, moved }
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !world || hold || !world.craneGrab(e.clientX, e.clientY)) return;
    e.stopImmediatePropagation();
    hold = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add('is-dragging');
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!hold || e.pointerId !== hold.id) return;
    e.stopImmediatePropagation();
    if (Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 6) hold.moved = true;
    world.craneDrag(e.clientX, e.clientY);
  });
  const end = (e) => {
    if (!hold || e.pointerId !== hold.id) return;
    e.stopImmediatePropagation();
    world.craneRelease();
    dragged = true; // not a click on a prop underneath
    hold = null;
    canvas.classList.remove('is-dragging');
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
}

// ---------- Orbit: drag to look around; pinch to zoom (touch) ----------
// Mouse: drag in any direction. Touch: sideways only, since vertical swipes change floors.
// Two fingers pinch to zoom and pan; while zoomed in, one finger pans and swipes don't change
// floors (pinch back out, or use the lift). Moving floors resets the zoom.
{
  let drag = null;
  const touches = new Map(); // pointerId -> { x, y }
  let pinch = null; // { dist, x, y }: the last two-finger spread and midpoint
  const twoFinger = () => {
    const [a, b] = [...touches.values()];
    return { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !world) return;
    if (e.pointerType === 'touch') {
      if (e.isPrimary) {
        // The first finger of a new gesture: forget any finger whose lift was never reported
        touches.clear();
        pinch = null;
      }
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      canvas.setPointerCapture(e.pointerId);
      if (touches.size === 2) {
        drag = null; // a second finger: from now on it's a pinch
        pinch = twoFinger();
        dragged = true; // not a tap
        return;
      }
      if (touches.size > 2) return;
    }
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse', moved: false };
    dragged = false;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && world) {
      if (touches.size !== 2) return;
      const now = twoFinger();
      world.zoomAt(now.dist / pinch.dist, now.x, now.y, now.x - pinch.x, now.y - pinch.y);
      pinch = now;
      return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    const pan = drag.touch && world.zoomed;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 6) return;
      if (drag.touch && !pan && Math.abs(dy) > Math.abs(dx)) {
        drag = null; // a vertical swipe: leave it to the floor navigation
        return;
      }
      drag.moved = dragged = true;
      canvas.setPointerCapture(e.pointerId);
      canvas.classList.add('is-dragging');
    }
    if (pan) world.zoomAt(1, e.clientX, e.clientY, dx, dy);
    else world.orbitBy(dx, drag.touch ? 0 : dy);
    drag.x = e.clientX;
    drag.y = e.clientY;
  });
  const end = (e) => {
    touches.delete(e.pointerId);
    if (pinch && touches.size < 2) {
      pinch = null;
      // Pinched nearly all the way out: snap back to the shot, so one finger turns the tower again
      // (rather than panning a view that's barely zoomed)
      if (world.lens.z < 1.15) {
        world.resetZoom();
        if (touches.size) drag = null; // the finger left behind waits to be lifted
        return;
      }
      // The finger left behind carries on as a pan, from where it is now
      const [[id, t] = []] = touches;
      if (id != null) drag = { id, x: t.x, y: t.y, touch: true, moved: true };
      return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    canvas.classList.remove('is-dragging');
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
}

// ---------- Easter eggs: click a tagged prop ----------
let toastTimer;
function showToast(text) {
  toast.textContent = text;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 4500);
}

{
  let pending = null;
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || !world) return;
    const first = !pending;
    pending = e;
    if (!first) return;
    requestAnimationFrame(() => {
      if (world.craneAt(pending.clientX, pending.clientY)) {
        world.hoverSign(null);
        canvas.style.cursor = 'grab';
        canvas.title = 'Drag to swing it';
        pending = null;
        return;
      }
      const tag = world.pick(pending.clientX, pending.clientY);
      canvas.style.cursor = (tag && (easterEggs[tag] || contact[tag] || tag === 'coins')) ? 'pointer' : '';
      canvas.title = contact[tag]?.label ?? '';
      world.hoverSign(contact[tag] ? tag : null); // the sign's pixel sprite pops out
      pending = null;
    });
  });
  canvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'mouse' || !world) return;
    world.hoverSign(null);
  });
  canvas.addEventListener('click', (e) => {
    if (dragged || !world) return; // the end of a drag, not a click
    const tag = world.pick(e.clientX, e.clientY);
    if (tag && contact[tag]) {
      const { href } = contact[tag];
      if (href.startsWith('mailto:')) location.href = href;
      else window.open(href, '_blank', 'noopener');
    } else if (tag) {
      if (easterEggs[tag]) showToast(easterEggs[tag]);
      world.poke(); // its physics toy, if it has one (toys.js)
    }
  });
}

// ---------- Start ----------
// Show the page first (panel, lift, paper), then load and build the world once it has painted.
const t0 = performance.now();
let readyMs = 0;
// A pencil sketch of the tower holds its place on the paper while the world loads
let sketch = createSketch(START);
canvas.before(sketch.el);
goTo(indexFromHash(), { instant: true });
sketch?.place(focusRect());
requestAnimationFrame(() =>
  setTimeout(async () => {
    await startWorld();
    readyMs = performance.now() - t0;
  }, 0),
);
