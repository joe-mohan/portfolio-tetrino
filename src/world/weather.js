import * as THREE from 'three';
import { rgb } from './rng.js';

// Rain and snow, drawn like the rest of the drawing: rain as thin pencil streaks, snow as little
// pencil rings. Each is one draw call: every drop has a random seed and the vertex shader works
// out where it is from the time, inside a box that follows the camera's target. Nothing falls
// inside the tower's footprint (the floor in view is open to the sky) or below ground.

const BOX = new THREE.Vector3(80, 46, 80); // the box drops fall through, centred on the view

const COMMON = /* glsl */ `
attribute vec3 aSeed;
uniform float uTime;
uniform float uSpeed;
uniform vec3 uBox;
uniform vec3 uCentre;
varying float vHide;
vec3 dropAt(float sway) {
  vec3 p = (aSeed - 0.5) * uBox;
  p.y = mod(aSeed.y * uBox.y - uTime * uSpeed, uBox.y) - 0.5 * uBox.y;
  p.x += sin(uTime * 0.7 + aSeed.z * 40.0) * sway;
  p.z += cos(uTime * 0.5 + aSeed.x * 30.0) * sway;
  vec3 w = uCentre + p;
  vHide = (abs(w.x) < 7.4 && abs(w.z) < 7.4) || w.y < 0.0 ? 1.0 : 0.0;
  return w;
}
`;

const RAIN_VERT = /* glsl */ `
${COMMON}
attribute float aEnd; // 0: the drop's foot, 1: its tail
uniform float uLen;
varying float vEnd;
void main() {
  vec3 w = dropAt(0.0);
  w += vec3(0.18, 1.0, 0.06) * uLen * aEnd; // a slight slant, as if windblown
  vEnd = aEnd;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}
`;
const RAIN_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying float vHide;
varying float vEnd;
void main() {
  if (vHide > 0.5) discard;
  gl_FragColor = vec4(uColor, uAlpha * (1.0 - 0.7 * vEnd)); // heavier at the foot
}
`;

const SNOW_VERT = /* glsl */ `
${COMMON}
uniform float uPx;
uniform float uSize;
void main() {
  vec3 w = dropAt(0.7);
  vec4 mv = viewMatrix * vec4(w, 1.0);
  gl_Position = projectionMatrix * mv;
  // Smaller with distance, but capped so flakes right by the camera don't balloon
  gl_PointSize = min(uSize * uPx * (40.0 / -mv.z) * (0.6 + 0.8 * aSeed.z), 7.0 * uPx);
}
`;
const SNOW_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uPaper;
uniform float uAlpha;
varying float vHide;
void main() {
  if (vHide > 0.5) discard;
  float r = length(gl_PointCoord - 0.5);
  if (r > 0.5) discard;
  // A white flake with a pencil outline
  float ring = smoothstep(0.28, 0.36, r) * (1.0 - smoothstep(0.44, 0.5, r));
  gl_FragColor = vec4(mix(vec3(1.0), uColor, ring), uAlpha);
}
`;

export class Weather {
  constructor(scene, uniforms, { small = false } = {}) {
    this.scene = scene;
    this.shared = { uTime: { value: 0 }, uBox: { value: BOX }, uCentre: { value: new THREE.Vector3() } };
    this.u = uniforms;
    this.count = small ? 0.5 : 1; // fewer drops on phones
    this.kinds = {}; // built on first use
    this.active = null;
  }

  /** The particles for a preset ({ kind, colour, alpha }), or none. */
  set(particles) {
    for (const m of Object.values(this.kinds)) m.visible = false;
    this.active = particles ? this.#get(particles.kind) : null;
    if (!this.active) return;
    this.active.visible = true;
    this.active.material.uniforms.uColor.value.set(...rgb(particles.colour));
    this.active.material.uniforms.uAlpha.value = particles.alpha;
  }

  /** True while something falls (the world keeps drawing). */
  get animated() {
    return !!this.active;
  }

  /** Moves the drops on: t in seconds; y is the height the camera looks at. */
  update(t, y) {
    this.shared.uTime.value = t;
    this.shared.uCentre.value.set(0, y, 0);
  }

  #get(kind) {
    if (this.kinds[kind]) return this.kinds[kind];
    const rain = kind === 'rain';
    const n = Math.round((rain ? 2600 : 1800) * this.count);
    const g = new THREE.BufferGeometry();
    const per = rain ? 2 : 1; // rain is a line segment: two vertices per drop
    const seed = new Float32Array(n * per * 3);
    const end = new Float32Array(n * per);
    for (let i = 0; i < n; i++) {
      const s = [Math.random(), Math.random(), Math.random()];
      for (let k = 0; k < per; k++) {
        seed.set(s, (i * per + k) * 3);
        end[i * per + k] = k;
      }
    }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * per * 3), 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    if (rain) g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...this.shared,
        uSpeed: { value: rain ? 26 : 1.6 },
        uLen: { value: 0.9 },
        uSize: { value: 7 },
        uPx: this.u.uPx,
        uPaper: this.u.uPaper,
        uColor: { value: new THREE.Vector3() },
        uAlpha: { value: 1 },
      },
      vertexShader: rain ? RAIN_VERT : SNOW_VERT,
      fragmentShader: rain ? RAIN_FRAG : SNOW_FRAG,
      transparent: true,
      depthWrite: false,
    });
    const m = rain ? new THREE.LineSegments(g, material) : new THREE.Points(g, material);
    m.frustumCulled = false; // positions come from the shader
    m.raycast = () => {};
    m.renderOrder = 2;
    this.scene.add(m);
    this.kinds[kind] = m;
    return m;
  }

  dispose() {
    for (const m of Object.values(this.kinds)) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
