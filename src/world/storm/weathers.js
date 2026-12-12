// The roof's weathers, and the slow loop through them while you're up there:
// sunny -> golden hour -> night -> mist -> storm -> clearing -> sunny ... (it starts sunny)
// Each weather holds for HOLD seconds, then blends into the next over BLEND seconds. The loop only
// runs while the roof shows, and carries on from where it was when you come back.
//
// Every value blends (numbers and [r, g, b] arrays), so any weather can go next to any other.
// Colours are linear HDR; post.js tone-maps them.
//   sunDir / sunCol / sun   the key light (the sun, or the moon at night)
//   horizon / sunGlow / zenith   the sky; the haze and fog take their colour from horizon + sunGlow
//   hemi*   sky / ground fill light; env: reflections of the sky
//   fogDensity / fogFall    fog, and how fast it thins with height (high fall: mist pooling low)
//   cloudCover   added to the cloud noise: + more cloud, - clearer sky
//   cloudDark / cloudLit    the clouds' shadowed and lit colours
//   rain 0..1 (how much falls), wet 0..1 (puddles, streaks), lightning 0 / 1, wind / gust (wind.js)
//   windows: share of windows lit in the city; glassOn: in the tower; lamps 0..1: the crane's
//   floodlight and warning lights; stars 0..1; indoor: light on the floors' props inside

export const HOLD = 30; // s
export const BLEND = 15; // s

const STORM = {
  exposure: 1.35,
  sunDir: [-0.85, 0.22, 0.5],
  sunCol: [1, 0.6, 0.34],
  sun: 4,
  horizon: [0.05, 0.058, 0.072],
  sunGlow: [1.8, 0.62, 0.16],
  zenith: [0.006, 0.008, 0.013],
  hemiSky: [0.32, 0.38, 0.5],
  hemiGround: [0.07, 0.065, 0.06],
  hemi: 0.32,
  env: 0.8,
  fogDensity: 0.0045,
  fogFall: 0.025,
  cloudCover: 0.08,
  cloudDark: [0.012, 0.014, 0.02],
  cloudLit: [0.06, 0.062, 0.07],
  rain: 1,
  wet: 1,
  lightning: 1,
  wind: 11,
  gust: 1.1,
  windows: 0.32,
  glassOn: 0.62,
  lamps: 1,
  stars: 0,
  indoor: [0.3, 0.24, 0.17], // the rooms' own light on the floors' props (warm: lamps on)
};

export const WEATHERS = {
  storm: STORM,
  // A fine day: high sun, blue sky, a few white clouds, dry
  sunny: {
    ...STORM,
    exposure: 1,
    sunDir: [-0.6, 0.75, 0.45],
    sunCol: [1, 0.95, 0.88],
    sun: 5,
    horizon: [0.3, 0.4, 0.55],
    sunGlow: [0.6, 0.55, 0.45],
    zenith: [0.035, 0.09, 0.28],
    hemiSky: [0.55, 0.65, 0.85],
    hemiGround: [0.2, 0.18, 0.15],
    hemi: 0.9,
    env: 1,
    fogDensity: 0.002,
    cloudCover: -0.12,
    cloudDark: [0.35, 0.38, 0.45],
    cloudLit: [1.1, 1.1, 1.1],
    rain: 0,
    wet: 0,
    lightning: 0,
    wind: 4,
    gust: 0.5,
    windows: 0.05,
    glassOn: 0.15,
    lamps: 0,
    indoor: [0.4, 0.4, 0.38],
  },
  // After the rain: the cloud breaking up into a bright, washed sky; still wet
  clearing: {
    ...STORM,
    exposure: 1.05,
    sunDir: [-0.7, 0.55, 0.45],
    sunCol: [1, 0.92, 0.82],
    sun: 3.6,
    horizon: [0.26, 0.32, 0.42],
    sunGlow: [0.8, 0.7, 0.5],
    zenith: [0.06, 0.13, 0.32],
    hemiSky: [0.55, 0.62, 0.75],
    hemiGround: [0.15, 0.14, 0.12],
    hemi: 0.85,
    env: 1,
    fogDensity: 0.003,
    cloudCover: 0.02,
    cloudDark: [0.2, 0.22, 0.27],
    cloudLit: [0.95, 0.95, 0.97],
    rain: 0,
    wet: 0.6,
    lightning: 0,
    wind: 6,
    gust: 0.7,
    windows: 0.1,
    glassOn: 0.22,
    lamps: 0,
    indoor: [0.36, 0.36, 0.35],
  },
  // Sunny and dry, the sun low and warm, a few clouds catching it
  golden: {
    ...STORM,
    exposure: 1,
    sunDir: [-0.85, 0.14, 0.5],
    sunCol: [1, 0.64, 0.34],
    sun: 5.5,
    horizon: [0.3, 0.19, 0.12],
    sunGlow: [2.4, 1.05, 0.35],
    zenith: [0.05, 0.11, 0.26],
    hemiSky: [0.42, 0.44, 0.55],
    hemiGround: [0.18, 0.12, 0.08],
    hemi: 0.6,
    env: 0.9,
    fogDensity: 0.002,
    cloudCover: -0.04,
    cloudDark: [0.06, 0.045, 0.07],
    cloudLit: [1.4, 0.72, 0.36],
    rain: 0,
    wet: 0,
    lightning: 0,
    wind: 4,
    gust: 0.5,
    windows: 0.2,
    glassOn: 0.4,
    lamps: 0.35,
    indoor: [0.4, 0.31, 0.22],
  },
  // A clear night: moonlight, stars, the city's windows lit
  night: {
    ...STORM,
    exposure: 1.5,
    sunDir: [-0.5, 0.65, 0.4],
    sunCol: [0.55, 0.66, 1],
    sun: 0.6,
    horizon: [0.02, 0.026, 0.042],
    sunGlow: [0.12, 0.14, 0.2],
    zenith: [0.003, 0.004, 0.009],
    hemiSky: [0.12, 0.15, 0.25],
    hemiGround: [0.03, 0.03, 0.03],
    hemi: 0.3,
    env: 0.6,
    fogDensity: 0.004,
    cloudCover: -0.18,
    cloudDark: [0.008, 0.01, 0.016],
    cloudLit: [0.035, 0.04, 0.055],
    rain: 0,
    wet: 0.2,
    lightning: 0,
    wind: 5,
    gust: 0.6,
    windows: 0.5,
    glassOn: 0.78,
    lamps: 1,
    indoor: [0.36, 0.27, 0.16],
    stars: 1,
  },
  // Dawn mist: soft light, fog pooling low so the city sinks into it
  mist: {
    ...STORM,
    exposure: 1.05,
    sunDir: [-0.85, 0.16, 0.5],
    sunCol: [1, 0.82, 0.66],
    sun: 1.6,
    horizon: [0.36, 0.36, 0.38],
    sunGlow: [0.8, 0.55, 0.38],
    zenith: [0.18, 0.2, 0.24],
    hemiSky: [0.5, 0.52, 0.56],
    hemiGround: [0.25, 0.24, 0.23],
    hemi: 0.9,
    env: 0.8,
    fogDensity: 0.012,
    fogFall: 0.05,
    cloudCover: 0.15,
    cloudDark: [0.3, 0.31, 0.33],
    cloudLit: [0.5, 0.5, 0.52],
    rain: 0,
    wet: 0.4,
    lightning: 0,
    wind: 2.5,
    gust: 0.4,
    windows: 0.15,
    glassOn: 0.3,
    lamps: 0.5,
    indoor: [0.34, 0.34, 0.33],
  },
};

export const LOOP = ['sunny', 'golden', 'night', 'mist', 'storm', 'clearing'];

const lerp = (a, b, k) => a + (b - a) * k;

/** Blends weather a into b by k (0..1), into `out`. */
function blend(a, b, k, out) {
  for (const key of Object.keys(a)) {
    const x = a[key];
    const y = b[key];
    if (Array.isArray(x)) out[key] = x.map((v, i) => lerp(v, y[i], k));
    else out[key] = lerp(x, y, k);
  }
  return out;
}

/** The loop through LOOP. advance(dt) moves it on; `look` is the weather now. */
export class Cycle {
  constructor(start = 'storm') {
    this.speed = 1; // try world.storm.cycle.speed = 20 (with ?debug) to watch it go round
    this.length = LOOP.length * (HOLD + BLEND);
    this.look = {};
    this.jump(start);
  }

  /** Goes straight to a weather (by name), at the start of its hold. */
  jump(name) {
    const i = Math.max(0, LOOP.indexOf(name));
    this.t = i * (HOLD + BLEND);
    this.advance(0);
  }

  /** Moves on dt seconds. Returns true while blending (the sky is changing). */
  advance(dt) {
    this.t = (this.t + dt * this.speed) % this.length;
    const span = HOLD + BLEND;
    const i = Math.floor(this.t / span);
    const into = this.t - i * span; // seconds into this weather
    const k = into <= HOLD ? 0 : (into - HOLD) / BLEND;
    const e = k * k * (3 - 2 * k); // eased
    this.name = LOOP[i];
    this.next = LOOP[(i + 1) % LOOP.length];
    blend(WEATHERS[this.name], WEATHERS[this.next], e, this.look);
    return k > 0;
  }
}
