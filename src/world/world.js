import * as THREE from 'three';
import gsap from 'gsap';
import { Groups, hooks } from './groups.js';
import { PieceSystem } from './pieces.js';
import { buildTower } from './building.js';
import { createMaterials, PAPER } from './materials.js';
import { Lighting } from './lighting.js';
import { Weather } from './weather.js';


import { applyBlocks } from './palettes.js';
import { buildScenes } from './exhibit.js';
import { tickProps } from './settle.js';
import { Ripple } from './ripple.js';
import { Crane } from './crane.js';
import { Toys } from './toys.js';
import { Signs } from './signs.js';


// Perspective camera orbiting the tower's axis. Start pose: a three-quarter view from +x/+z.
const FOV = 30; // degrees, vertical. Narrow-ish keeps the drawing feel without distortion.
const START_AZ = Math.PI / 4; // around y, from +x towards +z
// Lobby on desktop: low and nearly front-on to the HELLO wall, like walking up to the building
const STREET_EL = 0.2; // about 11 degrees
const STREET_AZ = 0.6; // turned about 34 degrees towards +z
const START_EL = 0.6; // about 34 degrees above the horizon
// Opening shot on the roof stop: low and close, looking up the tower, cropping its top and base.
// Set HERO_VIEW to false to frame the whole tower from the normal angle instead.
const HERO_VIEW = true;
const HERO_EL = 0.2; // about 11 degrees: low, looking up
const HERO_CROP = 0.7; // share of the tower's height in frame (the base is cropped, the crane kept)
// With the roof's storm: lower and wider, with sky above the crane for the weather
const STORM_EL = 0.1;
const STORM_CROP = 0.62;
const STORM_HEADROOM = 0.14; // share of the tower's height left as sky above the crane
// Orbit limits keep the camera in front of the two walls that open up (+x and +z).
const AZ_LIMIT = 0.7; // +-40 degrees
const EL_MIN = 0.06; // about 6 degrees: street level
const EL_MAX = 1.25; // about 72 degrees: nearly a plan view
const ORBIT_SPEED = 0.006; // radians per CSS px dragged
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// Portrait screens (phones): fit the floor's walls exactly, just inside the screen's sides, rather
// than the rough fit used on wider screens (which leaves a floor small, with paper above and below).
const PORTRAIT_MARGIN = 8; // CSS px between the walls and each side of the screen
const PHONE_CLOSE = 0.32; // phones: floors framed closer than fitting the whole box, so the room fills the width
const PHONE_ROOF_EL = 0.12; // phones' roof shot: a little above the deck, to see onto it
const PHONE_EYE = 1.9; // phones: aim this high above the floor (at the props, not the middle of the room)
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _p = new THREE.Vector3();
// Pinch zoom (touch): a 2D crop of the camera's view, so it costs nothing to draw.
const MAX_ZOOM = 3;

// Dramatic camera: each move between floors picks one of these shots at random (never the same
// twice running). el = elevation, az = turn from the three-quarter view, m = framing margin
// (framing), zoom = camera distance (under 1 is a close-up), dy = aim above / below the floor's
// middle (negative looks at the props), roll = camera tilt in radians.
// Each move goes straight from one shot to the next. Set DRAMATIC_CAMERA to false for the steady view.
const DRAMATIC_CAMERA = true;
const SHOTS = [
  { el: 0.5, az: 0, m: 1.1, roll: 0, zoom: 1.25, dy: 0 }, // three-quarter
  { el: 0.18, az: -0.45, m: 1, roll: 0, zoom: 0.92, dy: -0.6 }, // low close-up from the left
  { el: 0.18, az: 0.45, m: 1, roll: 0, zoom: 0.92, dy: -0.6 }, // low close-up from the right
  { el: 0.1, az: 0.12, m: 1, roll: 0, zoom: 0.85, dy: -0.6 }, // worm's-eye, across the floor
  { el: 0.22, az: -0.22, m: 1, roll: 0.08, zoom: 1.0, dy: -0.4 }, // Dutch tilt, low
  { el: 0.3, az: 0.66, m: 1, roll: -0.05, zoom: 0.96, dy: -0.4 }, // tight side-on corner, slight tilt
];
const _dir = new THREE.Vector3();
/** True if the object and all its parents are visible (another scene variant may be hidden). */
const shown = (o) => {
  for (; o; o = o.parent) if (!o.visible) return false;
  return true;
};
// Transition pacing (seconds): how long a group of pieces takes to clear or build, and the camera move
const PIECE_TIME = 1.1; // one group (a floor's front walls, or its slab and back walls)
const CAMERA_TIME = 1.4;
// A one-floor move (two groups) goes one group after the other so nothing clips. Anything
// bigger is one quick transition: every group moves at once, alongside the camera.

/**
 * The 3D tower. Framework-agnostic: give it a canvas and the floors ({ scene, underground }), then call
 * goTo(step), resize(w, h) and setFocus(rect). Step 0 shows the whole tower;
 * step n opens floor n (counting from the top). orbitBy(dx, dy) for dragging.
 */
export class World {
  constructor(canvas, floorDefs, { reducedMotion = false, streetView = false, light = 'mist', blocks = 'paper', storm = false } = {}) {
    this.streetView = streetView;
    // The roof in a storm (storm/): a physically lit scene the drawing gives way to on the roof.
    // Loaded and built after the first stop shows (#loadStorm); null until then, or if it's off.
    this.stormWanted = storm;
    this.storm = null;
    this.reducedMotion = reducedMotion;
    const t0 = performance.now();
    const pixelRatio = Math.min(window.devicePixelRatio, 2);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setClearColor(PAPER);
    const mark = (k) => (this.timings[k] = Math.round(performance.now() - t0));
    this.timings = {};
    mark('context');

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 600);

    this.materials = createMaterials(pixelRatio);
    const phone = Math.min(window.screen.width, window.screen.height) < 700;
    this.small = phone;
    this.lighting = new Lighting(this.renderer, this.scene, this.materials.uniforms, { small: phone });
    this.weather = new Weather(this.scene, this.materials.uniforms, { small: phone });
    this.setWeather(light);
    applyBlocks(this.materials.uniforms, blocks);
    mark('materials');
    this.groups = new Groups();
    this.pieces = new PieceSystem(this.groups);
    this.props = []; // watercolour props, for picking
    this.live = []; // animations on a floor ({ y, fn }), run while it's in view (stage.js live())
    this.textures = new Map();
    this.pendingTextures = []; // screenshots waiting to load (#pumpTextures)
    this.loadingTextures = 0;
    this.ctx = {
      root: this.scene,
      groups: this.groups,
      pieces: this.pieces,
      materials: this.materials,
      props: this.props,
      live: this.live,
      texture: (url, y) => this.#texture(url, y),
      logo: (url, aspect, y) => this.#logo(url, aspect, y),
    };
    this.layout = buildTower(this.ctx, floorDefs);
    buildScenes(this.ctx, this.layout.floors);
    // Phones aim at each floor's props rather than the middle of its box (see #phoneTarget)
    this.floorCentres = this.layout.floors.map(({ baseY }) => {
      const c = new THREE.Vector2();
      let n = 0;
      for (const p of this.props) {
        if (p.position.y < baseY - 0.01 || p.position.y >= baseY + this.layout.FLOOR_H) continue;
        c.x += p.position.x;
        c.y += p.position.z;
        n++;
      }
      const lim = this.layout.W * 0.3;
      return n ? c.divideScalar(n).clampScalar(-lim, lim) : c;
    });
    mark('tower');
    this.scene.add(this.pieces.build(this.materials));
    this.groups.prepare();
    this.groups.update(true);
    this.pieces.flush();
    this.#precompile();
    this.buildMs = performance.now() - t0;
    mark('pieces');

    this.size = { w: 1, h: 1 };
    this.focus = { x: 0, y: 0, w: 1, h: 1 }; // sizes the shot (clear of the UI)
    this.centre = null; // where it's centred, if not the focus rect's middle (phones: above an opened panel)
    this.view = { y: 0, span: 10, m: 1, w: 10, el: START_EL, az: 0, roll: 0, zoom: 1, dy: 0 };
    this.orbit = { az: 0, el: 0 }; // the viewer's drag, added to the stop's own angle
    this.lens = { z: 1, x: 0, y: 0 }; // the viewer's pinch zoom and pan (CSS px), on top of the shot
    // Walls easing out under a mouse pointer (ripple.js): desktop only, and not with reduced motion
    const mouse = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    this.ripple = mouse && !reducedMotion ? new Ripple(this.pieces, this.layout.W / 2) : null;
    // The roof crane's hook: grab the piece on it and swing it (crane.js)
    this.crane = new Crane(this.pieces, this.layout.crane, { reducedMotion });
    this.roofGroup = this.groups.group('roof');
    // Click toys on the floors: the pan, the coin piles, the squirrel (toys.js)
    this.toys = new Toys(this.props, { reducedMotion });
    // The lobby's contact signs pop a pixel sprite on hover (signs.js)
    this.signs = new Signs(this.props, { reducedMotion });
    this.towerBox = new THREE.Box3(new THREE.Vector3(-this.layout.W / 2, -50, -this.layout.W / 2), new THREE.Vector3(this.layout.W / 2, this.layout.totalH, this.layout.W / 2));
    this.index = -1;
    this.raycaster = new THREE.Raycaster();

    // Draw only when something changed: a transition, the camera, or the roof's sky (which
    // drifts). A still view costs nothing, which saves battery on phones.
    this.needsRender = true;
    this.pixelRatio = pixelRatio;
    hooks.requestRender = () => (this.needsRender = true);
    this.frameTimes = [];
    const clock = new THREE.Clock();
    let last = 0;
    this.renderer.setAnimationLoop((now) => {
      if (this.weather.animated) {
        // Rain and snow keep the picture moving (held still with reduced motion)
        this.weather.update(this.reducedMotion ? 0 : clock.getElapsedTime(), this.view.y);
        if (!this.reducedMotion) this.needsRender = true;
      }
      if (!this.reducedMotion && this.live.length) {
        const y = this.materials.uniforms.uFocusY.value;
        const t = clock.getElapsedTime();
        for (const a of this.live) if (Math.abs(a.y - y) < 1 && a.fn(t)) this.needsRender = true;
      }
      if (this.groups.update()) this.needsRender = true;
      // Pieces and props springing as they land (settle.js)
      if (this.pieces.tick(now)) this.needsRender = true;
      if (tickProps(now)) this.needsRender = true;
      if (this.ripple?.tick(now)) this.needsRender = true;
      if (this.crane.tick(now, this.#craneLive())) this.needsRender = true;
      if (this.toys.tick(now)) this.needsRender = true;
      if (this.signs.tick(now / 1000)) this.needsRender = true;
      // The storm's wind on the crane's load (only while the storm shows)
      const storm = this.storm?.active ? this.storm : null;
      const wind = storm?.windXZ;
      if (wind) this.crane.wind.set(wind.x, wind.z);
      else this.crane.wind.set(0, 0);
      this.crane.swirl = storm ? storm.twist : 0;
      if (storm) {
        storm.update(this.camera, this.view.y);
        if (!this.reducedMotion || gsap.isTweening(storm)) this.needsRender = true;
      }
      this.pieces.flush();
      if (!this.needsRender) {
        last = 0;
        return;
      }
      // Phones: once the storm covers the screen, draw it at its own (lower) frame rate
      if (storm?.small && storm.mix >= 1 && now - (this.stormDrawn ?? 0) < 1000 / storm.fps - 4) return;
      if (storm) this.stormDrawn = now;
      this.needsRender = false;
      // The drawing, unless the storm covers it all; then the storm over it
      if (!storm || storm.mix < 1) {
        this.lighting.render(this.view.y);
        this.renderer.render(this.scene, this.camera);
      }
      if (storm) storm.render();
      this.frames = (this.frames ?? 0) + 1;
      const capped = storm?.small && storm.mix >= 1; // drawn at 30 on purpose: not a slow frame
      if (last && !capped) this.#adaptResolution(now - last);
      last = now;
    });
  }

  /**
   * If continuous animation runs slowly (median frame over ~24 ms), drop the pixel ratio a step,
   * down to 1. Only frames drawn back to back count, so a still view never triggers it.
   */
  #adaptResolution(dt) {
    if (this.pixelRatio <= 1) return;
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 45) return;
    const sorted = this.frameTimes.sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1];
    this.frameTimes = [];
    if (median < 24) return;
    this.pixelRatio = Math.max(1, Math.round(this.pixelRatio * 0.75 * 4) / 4);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.materials.uniforms.uPx.value = this.pixelRatio;
    this.resize(this.size.w, this.size.h);
  }

  /**
   * Loads and builds the roof's storm (storm/), once. Called when the roof is wanted, or soon
   * after the first stop shows, so it's ready by the time anyone gets up there.
   */
  async #loadStorm() {
    if (!this.stormWanted || this.stormLoading) return;
    this.stormLoading = true;
    try {
      const { Storm } = await import('./storm/storm.js');
      const storm = new Storm(this.renderer, { pieces: this.pieces, layout: this.layout, crane: this.crane, root: this.scene, materials: this.materials, small: this.small, reducedMotion: this.reducedMotion });
      storm.setSize(this.size.w, this.size.h, this.pixelRatio);
      await storm.compile(this.camera);
      this.storm = storm;
      if (this.index === 0) storm.enter({ delay: 0.2 }); // already up there: roll it in now
    } catch (err) {
      console.warn('The roof storm could not load; the roof stays a drawing.', err);
    }
  }

  /**
   * A site screenshot as a texture (one per URL). Screens show dark until it arrives. Images don't
   * load straight away: once the first stop is shown they load a few at a time, the floor you're
   * on first, then outwards (#pumpTextures), so they never hold up the page.
   */
  #texture(url, y = 0) {
    if (!this.textures.has(url)) {
      const tex = new THREE.Texture();
      tex.userData.ready = { value: 0 };
      tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      this.textures.set(url, tex);
      const load = (done) =>
        new THREE.ImageLoader().load(
          url,
          (img) => {
            tex.image = img;
            tex.needsUpdate = true;
            this.#ready(tex);
            done();
          },
          undefined,
          done,
        );
      this.pendingTextures.push({ url, y, load });
      this.#pumpTextures();
    } else {
      // Shown on another floor too: load by whichever is nearer
      const p = this.pendingTextures.find((q) => q.url === url);
      if (p) p.y = Math.min(p.y, y);
    }
    return this.textures.get(url);
  }

  #pumpTextures() {
    if (!(this.index >= 0)) return; // not started (index is unset while the constructor builds): the first goTo() starts loading
    const here = this.materials.uniforms.uFocusY.value;
    while (this.loadingTextures < 3 && this.pendingTextures.length) {
      this.pendingTextures.sort((a, b) => Math.abs(a.y - here) - Math.abs(b.y - here));
      const { load } = this.pendingTextures.shift();
      this.loadingTextures++;
      load(() => {
        this.loadingTextures--;
        this.#pumpTextures();
      });
    }
  }

  #ready(tex) {
    tex.userData.ready.value = 1;
    for (const f of tex.userData.onReady ?? []) f(); // e.g. scrolling screens sizing their window
    this.needsRender = true;
  }

  /**
   * A logo (SVG) drawn into a canvas at a fixed size, so any SVG works (some have no width or
   * height of their own). Transparent where the artwork is.
   */
  #logo(url, aspect, y = 0) {
    if (!this.textures.has(url)) {
      const canvas = document.createElement('canvas');
      canvas.width = 1024;
      canvas.height = Math.round(1024 / aspect);
      const tex = new THREE.CanvasTexture(canvas);
      tex.userData.ready = { value: 0 };
      tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      // Loads with the screenshots (#pumpTextures), after the page is up
      const load = (done) => {
        const img = new Image();
        img.onload = () => {
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          tex.needsUpdate = true;
          this.#ready(tex);
          done();
        };
        img.onerror = done;
        img.src = url;
      };
      this.textures.set(url, tex);
      this.pendingTextures.push({ url, y, load });
      this.#pumpTextures();
    }
    return this.textures.get(url);
  }

  /**
   * Compiles every shader now, including those of props that are hidden until their floor is
   * visited (screens, logos), so the first visit doesn't stutter while one compiles.
   */
  #precompile() {
    const hidden = [];
    this.scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
    });
    this.renderer.compile(this.scene, this.camera);
    for (const o of hidden) o.visible = false;
  }

  /** Switches the lighting and weather (a preset name from lighting.js). */
  setWeather(name) {
    const preset = this.lighting.set(name);
    this.weather.set(preset.particles ?? null);
    this.weather.update(0, this.view?.y ?? 0);
    this.needsRender = true;
  }

  /** Height of the floor surface at a step (the roof for step 0): where the light centres. */
  #floorY(step) {
    const { floors, FLOOR_H } = this.layout;
    return step === 0 ? floors[0].baseY + FLOOR_H + 1 : floors[step - 1].baseY + 1;
  }

  get steps() {
    return this.layout.floors.length + 1;
  }

  resize(w, h) {
    if (w !== this.size.w || h !== this.size.h) {
      // e.g. the phone turned: start from the shot. (Not on a resolution drop, which keeps the size.)
      gsap.killTweensOf(this.lens);
      Object.assign(this.lens, { z: 1, x: 0, y: 0 });
    }
    this.size = { w, h };
    this.renderer.setSize(w, h, false);
    this.storm?.setSize(w, h, this.pixelRatio);
    this.#applyCamera();
  }

  /** The screen rectangle (CSS px) the building should be centred in, clear of the UI. */
  setFocus(rect, { centre = null, animate = false } = {}) {
    this.focus = rect;
    // centre: the rect to centre the shot in, if not `rect` (the shot keeps the size `rect` gives
    // it, and slides there: phones' "More" opens the panel over the scene, and the floor moves up)
    const to = centre ?? rect;
    gsap.killTweensOf(this.centreAt ?? {});
    if (!animate || !this.centreAt || this.reducedMotion) {
      this.centreAt = { x: to.x + to.w / 2, y: to.y + to.h / 2 };
      this.#applyCamera();
      return;
    }
    gsap.to(this.centreAt, { x: to.x + to.w / 2, y: to.y + to.h / 2, duration: 0.5, ease: 'power2.inOut', onUpdate: () => this.#applyCamera() });
  }

  #targetsFor(step) {
    const t = { roof: step >= 1 ? 1 : 0 };
    this.layout.floors.forEach((_, i) => {
      t[`f${i}-front`] = step >= i + 1 ? 1 : 0;
      t[`f${i}-rest`] = step > i + 1 ? 1 : 0;
    });
    t['ground-cut'] = this.#isUnderground(step) ? 1 : 0;
    return t;
  }

  #isUnderground(step) {
    return step > 0 && !!this.layout.floors[step - 1].underground;
  }

  /** What to frame: centre height, vertical extent, margin, width, and camera elevation. */
  #viewFor(step) {
    const { W, totalH, floors, FLOOR_H } = this.layout;
    if (step === 0) {
      // Phones end close on the crane and the roof top: the whole tower would be tiny
      if (this.focus.h > this.focus.w * 1.3) {
        const c = this.layout.crane;
        const lo = c.deck - 2.5;
        const hi = c.top + 1;
        return { y: (lo + hi) / 2, span: hi - lo, m: 1, w: 17, el: PHONE_ROOF_EL, az: 0, roll: 0, zoom: 1, dy: 0 };
      }
      if (HERO_VIEW && this.stormWanted) {
        const span = totalH * (STORM_CROP + STORM_HEADROOM);
        return { y: totalH * (1 + STORM_HEADROOM) - span / 2, span, m: 1.02, w: W, el: STORM_EL, az: 0, roll: 0, zoom: 1, dy: 0 };
      }
      if (HERO_VIEW) return { y: totalH * (1 - HERO_CROP / 2), span: totalH * HERO_CROP, m: 1.02, w: W, el: HERO_EL, az: 0, roll: 0, zoom: 1, dy: 0 };
      return { y: totalH / 2, span: totalH, m: 1.08, w: W * Math.SQRT2 * 1.15, el: START_EL, az: 0, roll: 0, zoom: 1, dy: 0 };
    }
    const f = floors[step - 1];
    if (f.lobby && this.streetView) {
      return { y: f.baseY + FLOOR_H / 2, span: FLOOR_H, m: 1, w: W * 0.95, el: STREET_EL, az: STREET_AZ, roll: 0, zoom: 1, dy: 0 };
    }
    return { y: f.baseY + FLOOR_H / 2, span: FLOOR_H, m: 1.15, w: W * Math.SQRT2 * 1.1, el: START_EL, az: 0, roll: 0, zoom: 1, dy: 0 };
  }

  #pickShot() {
    let i;
    do i = Math.floor(Math.random() * SHOTS.length);
    while (i === this.lastShot);
    this.lastShot = i;
    return SHOTS[i];
  }

  /** Drag to look around (CSS px). Limited so the open walls always face the camera. */
  /** Clicked a prop (the last one pick() found): plays its toy, if it has one. */
  poke() {
    return this.toys.poke(this.picked);
  }

  orbitBy(dx, dy) {
    this.orbit.az = clamp(this.orbit.az + dx * ORBIT_SPEED, -AZ_LIMIT - this.view.az, AZ_LIMIT - this.view.az);
    this.orbit.el = clamp(this.orbit.el + dy * ORBIT_SPEED, EL_MIN - this.view.el, EL_MAX - this.view.el);
    this.#applyCamera();
  }

  #applyCamera() {
    const { w: W, h: H } = this.size;
    const f = this.focus;
    const az = clamp(this.view.az + this.orbit.az, -AZ_LIMIT, AZ_LIMIT);
    const el = clamp(this.view.el + this.orbit.el, EL_MIN, EL_MAX);
    // Height on screen of a box `span` tall with a square footprint W wide, seen from elevation el
    const h = (this.view.span * Math.cos(el) + this.layout.W * Math.SQRT2 * Math.sin(el)) * this.view.m;

    // Put the target at the centre of the focus rect (clear of the UI): render the canvas as a
    // window into a larger virtual frame that is centred on the focus rect.
    const cx = this.centreAt?.x ?? f.x + f.w / 2;
    const cy = this.centreAt?.y ?? f.y + f.h / 2;
    const VW = 2 * Math.max(cx, W - cx);
    const VH = 2 * Math.max(cy, H - cy);
    const cam = this.camera;
    cam.aspect = VW / VH;
    // The pinch zoom scales that frame by z and shifts it by (x, y) on screen
    const { z, x: lx, y: ly } = this.lens;
    cam.setViewOffset(VW * z, VH * z, (VW / 2 - cx) * z - lx, (VH / 2 - cy) * z - ly, W, H);
    cam.updateProjectionMatrix();

    // Distance at which the content fills the focus rect (square pixels, so one scale for both axes)
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const focal = VH / (2 * tan); // px per unit at distance 1
    const target = new THREE.Vector3(0, this.view.y + (this.view.dy ?? 0), 0);
    let dist;
    if (this.index > 0 && f.h > f.w * 1.3) {
      this.#phoneTarget(target);
      // Phones (not desktop's taller-than-wide gap); floors only, the roof shows the whole tower.
      // Framed from the shot's own angle, not the viewer's drag, so turning doesn't change the zoom.
      // Shots that pull back (zoom over 1) stay fitted; close-ups still go closer.
      dist = this.#fitFloor(target, START_AZ + this.view.az, this.view.el, focal, f) * Math.min(1, this.view.zoom ?? 1) * PHONE_CLOSE;
    } else {
      dist = Math.max(h / f.h, this.view.w / f.w) * focal * (this.view.zoom ?? 1);
    }
    this.materials.uniforms.uFogStart.value = Math.max(0, dist - 9); // fog starts just past the floor in view

    const a = START_AZ + az;
    _dir.set(Math.cos(el) * Math.cos(a), Math.sin(el), Math.cos(el) * Math.sin(a));
    cam.position.copy(target).addScaledVector(_dir, dist);
    cam.lookAt(target);
    if (this.view.roll) cam.rotateZ(this.view.roll); // Dutch tilt
    this.needsRender = true;
  }

  /**
   * Phones: aim at the floor's props, low in the room, so close in they're what fills the screen
   * (and what a drag turns about). Blended between floors by the camera's height, so moving
   * between them stays smooth.
   */
  #phoneTarget(target) {
    const { floors, FLOOR_H } = this.layout;
    const base = target.y - FLOOR_H / 2; // the floor level the camera is at
    let i = floors.findIndex((fl) => fl.baseY <= base + 1e-3);
    if (i < 0) i = floors.length - 1;
    const above = floors[i - 1];
    const k = above ? THREE.MathUtils.clamp((base - floors[i].baseY) / (above.baseY - floors[i].baseY), 0, 1) : 0;
    const c = above ? this.floorCentres[i].clone().lerp(this.floorCentres[i - 1], k) : this.floorCentres[i];
    target.set(c.x, base + PHONE_EYE, c.y);
  }

  /**
   * The camera distance at which the floor in view (its slab and walls: the box 14 x 5 x 14 at
   * the step's level) fits the focus rect, PORTRAIT_MARGIN px inside its sides, seen from (a, el).
   * Exact for perspective: a point p (from the target) lands |p.right| * focal / (dist - p.dir) px
   * off centre, so each corner needs dist >= p.dir + |p.right| * focal / half-width (and the same
   * for height).
   */
  #fitFloor(target, a, el, focal, f) {
    const { W, floors, FLOOR_H } = this.layout;
    const { baseY } = floors[this.index - 1];
    _dir.set(Math.cos(el) * Math.cos(a), Math.sin(el), Math.cos(el) * Math.sin(a)); // target -> camera
    _right.set(0, 1, 0).cross(_dir).normalize();
    _up.copy(_dir).cross(_right);
    const halfW = Math.max(40, f.w / 2 - PORTRAIT_MARGIN);
    const halfH = Math.max(40, f.h / 2 - PORTRAIT_MARGIN);
    let dist = 0;
    for (const x of [-W / 2, W / 2])
      for (const y of [baseY, baseY + FLOOR_H])
        for (const z of [-W / 2, W / 2]) {
          _p.set(x, y, z).sub(target);
          const depth = _p.dot(_dir);
          dist = Math.max(dist, depth + (Math.abs(_p.dot(_right)) * focal) / halfW, depth + (Math.abs(_p.dot(_up)) * focal) / halfH);
        }
    return dist;
  }

  /** True while the viewer has pinched in (not while it eases back out: drags turn the tower then). */
  get zoomed() {
    return this.lens.z > 1.01 && !gsap.isTweening(this.lens);
  }

  /** Pinch zoom: scale by `factor` about the screen point (x, y), CSS px, then pan by (dx, dy). */
  zoomAt(factor, x, y, dx = 0, dy = 0) {
    gsap.killTweensOf(this.lens);
    const { z, x: tx, y: ty } = this.lens;
    const nz = clamp(z * factor, 1, MAX_ZOOM);
    // Keep the point under the fingers under them: screen = z * unzoomed + shift
    this.#setLens(nz, x - (nz * (x - tx)) / z + dx, y - (nz * (y - ty)) / z + dy);
  }

  /** Back to the shot as composed. */
  resetZoom({ instant = false } = {}) {
    gsap.killTweensOf(this.lens);
    if (instant || this.reducedMotion) return this.#setLens(1, 0, 0);
    gsap.to(this.lens, { z: 1, x: 0, y: 0, duration: 0.5, ease: 'power2.out', onUpdate: () => this.#applyCamera() });
  }

  #setLens(z, x, y) {
    const { w, h } = this.size;
    // The zoomed view always covers the canvas: no panning past its edges
    Object.assign(this.lens, { z, x: clamp(x, (1 - z) * w, 0), y: clamp(y, (1 - z) * h, 0) });
    this.#applyCamera();
  }

  /** Animate to a step. Resolves when the bricks and camera have settled. */
  goTo(step, { instant = false } = {}) {
    const first = this.index < 0;
    const prev = this.index;
    this.index = step;
    const now = instant || first || this.reducedMotion;
    const promises = [];

    // The floor being opened drops its props in; the one being closed lifts them out (groups.js)
    if (prev === 0 && step !== 0) this.crane.hangStill(); // the roof clears from how it was built
    if (step !== prev) this.toys.finish(); // toys back in place before their floor goes
    if (step !== prev) this.signs.finish();
    hooks.arriving = !now && step > 0 && step !== prev ? `f${step - 1}-rest` : null;
    hooks.leaving = !now && prev > 0 && step !== prev ? `f${prev - 1}-rest` : null;
    hooks.reducedMotion = this.reducedMotion;

    // The storm: start loading it soon after the first stop (at once if that's the roof)
    if (first && this.stormWanted) {
      const load = () => this.#loadStorm();
      if (step === 0) load();
      else if (window.requestIdleCallback) requestIdleCallback(load, { timeout: 4000 });
      else setTimeout(load, 2500);
    }

    const changes = [];
    for (const [name, value] of Object.entries(this.#targetsFor(step))) {
      const g = this.groups.group(name);
      if (!g) continue;
      gsap.killTweensOf(g);
      if (g.progress === value) continue;
      if (now) {
        g.progress = value;
        g.dirty = true;
      } else {
        changes.push({ g, value });
      }
    }

    // One group after another, so pieces never pass through ones already placed: clearing goes
    // top-down, building goes bottom-up. Moves of more than one floor are one quick transition
    // with every group at once. Groups without pieces (props
    // that only fade, the sky) run alongside.
    const hasPieces = (g) => g.items.some((it) => !it.early);
    let roofAt = 0; // when the roof starts building (s), for the storm
    // Building starts from each group's lowest row (a floor's slab before its front walls);
    // clearing starts from the top (and of two groups with the same top, the one sitting higher).
    const removing = changes.filter((c) => c.value === 1).sort((a, b) => b.g.top - a.g.top || b.g.bottom - a.g.bottom);
    const rebuilding = changes.filter((c) => c.value === 0).sort((a, b) => a.g.bottom - b.g.bottom || a.g.top - b.g.top);
    for (const list of [removing, rebuilding]) {
      const seq = list.filter((c) => hasPieces(c.g));
      const together = seq.length > 2; // more than one floor: all at once
      const slot = (i) => (together ? 0 : i);
      const dur = PIECE_TIME;
      list.forEach(({ g, value }) => {
        const k = seq.findIndex((c) => c.g === g);
        const i = k < 0 ? -1 : slot(k);
        if (g === this.roofGroup) roofAt = i < 0 ? 0 : i * dur;
        promises.push(
          new Promise((resolve) => {
            gsap.to(g, {
              progress: value,
              duration: dur,
              delay: i < 0 ? 0 : i * dur,
              ease: 'none',
              onUpdate: () => (g.dirty = true),
              onComplete: resolve,
            });
          }),
        );
      });
    }

    // The storm rolls in once the roof is half built, and clears as you leave
    if (this.storm && step !== prev) {
      if (step === 0) this.storm.enter({ instant: now, delay: roofAt + PIECE_TIME * 0.5 });
      else if (prev === 0) this.storm.leave({ instant: now });
    }

    // Basement: dissolve the front of the site and show the soil section
    const cut = this.materials.uniforms.uCut;
    const cutTo = this.#isUnderground(step) ? 1 : 0;
    gsap.killTweensOf(cut);
    this.needsRender = true;
    if (now) cut.value = cutTo;
    else if (cut.value !== cutTo) {
      promises.push(
        new Promise((resolve) => {
          // Opening waits for the basement's own front walls to clear, so they don't show through.
          gsap.to(cut, {
            value: cutTo,
            duration: 0.8,
            delay: cutTo ? 0.6 : 0,
            ease: 'power2.inOut',
            onUpdate: () => (this.needsRender = true),
            onComplete: resolve,
          });
        }),
      );
    }

    const view = this.#viewFor(step);
    if (this.zoomed) this.resetZoom({ instant: now });
    const focusY = this.materials.uniforms.uFocusY;
    gsap.killTweensOf([this.view, this.orbit, focusY]);
    if (now) focusY.value = this.#floorY(step);
    else gsap.to(focusY, { value: this.#floorY(step), duration: CAMERA_TIME, ease: 'power3.inOut' });
    if (now) {
      Object.assign(this.view, view);
      this.#applyCamera();
    } else {
      const f = step > 0 ? this.layout.floors[step - 1] : null;
      const dramatic = DRAMATIC_CAMERA && f && !(f.lobby && this.streetView);
      if (dramatic) Object.assign(view, this.#pickShot());
      const update = () => this.#applyCamera();
      // The viewer's own drag eases out, so each shot lands as composed
      gsap.to(this.orbit, { az: 0, el: 0, duration: CAMERA_TIME, ease: 'power3.inOut', onUpdate: update });
      promises.push(
        new Promise((resolve) => {
          gsap.to(this.view, {
            ...view,
            duration: CAMERA_TIME,
            delay: step > prev ? 0.15 : 0,
            ease: 'power3.inOut',
            onUpdate: update,
            onComplete: resolve,
          });
        }),
      );
    }
    // Screenshots: start loading (or re-prioritise) around the stop we're heading to
    const y = focusY.value;
    focusY.value = this.#floorY(step);
    this.#pumpTextures();
    focusY.value = y;
    return Promise.all(promises);
  }

  /**
   * The mouse is over the canvas at (clientX, clientY), or has left it (null): the outside walls
   * under it ease out (ripple.js). Hits the tower's bounding box, which is cheap: only its two
   * front faces count (the top and the far sides never have walls facing you).
   */
  hover(clientX, clientY) {
    if (!this.ripple) return;
    if (clientX == null) return this.ripple.setPointer(null);
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.ray.intersectBox(this.towerBox, _p);
    const half = this.layout.W / 2;
    const front = hit && (hit.x > half - 0.01 || hit.z > half - 0.01);
    this.ripple.setPointer(front ? hit : null);
  }

  // ---------- Pulling bulging wall pieces out (ripple.js) ----------

  /** The bulging wall piece under the pointer (the first thing it hits), or null. */
  #bulgingAt(clientX, clientY) {
    if (!this.ripple?.point) return null; // not over the walls that bulge
    this.#rayAt(clientX, clientY);
    for (const hit of this.raycaster.intersectObjects(this.pieces.meshes, false)) {
      const rec = hit.object.userData.records[hit.instanceId];
      if (rec.hidden) continue;
      return this.ripple.bulging(rec) ? rec : null;
    }
    return null;
  }

  /** True if a click here would pull a piece out of the wall. */
  wallAt(clientX, clientY) {
    return !!this.#bulgingAt(clientX, clientY);
  }

  /** Click: pulls the bulging piece under the pointer out of the wall. Returns true if it did. */
  pullWallAt(clientX, clientY) {
    const rec = this.#bulgingAt(clientX, clientY);
    if (rec) this.ripple.remove(rec);
    return !!rec;
  }

  // ---------- The crane (roof only) ----------

  /** The crane works while the roof is in view and fully built. */
  #craneLive() {
    return this.index === 0 && this.roofGroup.progress === 0 && !gsap.isTweening(this.roofGroup);
  }

  #rayAt(clientX, clientY) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.ray;
  }

  /** True if a press at this point would grab the piece on the crane's hook. */
  craneAt(clientX, clientY) {
    return this.#craneLive() && this.crane.hit(this.#rayAt(clientX, clientY));
  }

  /** Press: grabs the hook's piece if it's under the pointer. Returns true if it did. */
  craneGrab(clientX, clientY) {
    return this.#craneLive() && this.crane.grab(this.#rayAt(clientX, clientY), this.camera);
  }

  craneDrag(clientX, clientY) {
    this.crane.drag(this.#rayAt(clientX, clientY), this.camera);
  }

  /** Let go: it swings on from there. */
  craneRelease() {
    this.crane.release();
  }

  /** True while the crane owns the pointer (swipes and drags mustn't do anything else). */
  get craneBusy() {
    return this.crane.busy;
  }

  /** The pointer is over this contact sign's tag (or none): its pixel sprite pops out (signs.js). */
  hoverSign(tag) {
    this.signs.hover(tag);
  }

  /** Returns the tag of the visible prop under a screen point, if it has one. */
  pick(clientX, clientY) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const targets = [...this.pieces.meshes.filter((m) => !m.userData.glass), ...this.props];
    for (const hit of this.raycaster.intersectObjects(targets, false)) {
      if (hit.object.isInstancedMesh) {
        if (hit.object.userData.records[hit.instanceId].hidden) continue;
        return null; // a wall is in the way
      }
      if (hit.object.userData.hidden || !shown(hit.object)) continue;
      this.picked = hit.object; // for poke()
      return hit.object.userData.tag ?? null;
    }
    return null;
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    gsap.killTweensOf([this.view, this.lens, this.materials.uniforms.uCut]);
    for (const g of this.groups.map.values()) gsap.killTweensOf(g);
    this.pieces.dispose();
    const geometries = new Set();
    this.scene.traverse((o) => o.geometry && !o.isInstancedMesh && geometries.add(o.geometry));
    for (const g of geometries) g.dispose();
    this.materials.dispose();
    for (const t of this.textures.values()) t.dispose();
    this.lighting.dispose();
    this.weather.dispose();
    this.storm?.dispose();
    this.renderer.dispose();
  }
}
