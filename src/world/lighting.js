import * as THREE from 'three';
import { rgb } from './rng.js';
import { SHADOW_VERT, SHADOW_FRAG } from './shaders.js';

// Lighting styles. Each preset sets the shared shader uniforms (materials.js) and whether props
// cast real shadows. 'watercolour' is the original flat-washed look with no lighting model.
//
// Colours are multipliers in the same sRGB-ish space the shaders paint in: a surface facing the
// sun gets sky + sun, one facing away gets the sky/ground fill only.
//   sun     direction towards the light (+x/+z is the camera's side of the tower)
//   build   how much the building's own faces take the light (0 = flat drawing)
//   rim     back-light on prop silhouettes
//   ao      darkening of props near the floor they stand on
//   lamp    1 = the sun is a warm ceiling lamp over the current floor only (night)
//   soft    shadow blur, in shadow-map texels
//   exposure overall brightness of lit surfaces
//   blobs   strength of the painted soft shadow under each prop, used only without the shadow map
//   fog     { density, height, base }: distance fog into the paper colour, starting just past the
//           floor you're looking at; with height, it thins out above `base` (mist pools low)
//   particles { kind: 'rain' | 'snow', colour, alpha } (weather.js)

// The everyday look: a white architectural model in soft daylight. The weathers below build on it.
const MODEL = {
  on: 1,
  shadows: true,
  paper: '#f1eee8',
  pencil: '#8c8882',
  sun: [-0.25, 1.1, 0.9],
  sunCol: [0.6, 0.58, 0.55],
  sky: [0.56, 0.58, 0.62],
  ground: [0.46, 0.44, 0.42],
  exposure: 1.05,
  rim: 0,
  rimCol: [1, 1, 1],
  sat: 0.82,
  ao: 0.32,
  build: 0.7,
  lamp: 0,
  soft: 2.6,
  blobs: 0.35,
};

export const LIGHTS = {
  model: { ...MODEL, label: 'Clear' },
  // Morning mist: soft, shadowless-ish light; fog pools low so the tower's base fades out
  mist: {
    ...MODEL,
    label: 'Mist',
    paper: '#eceeec',
    pencil: '#8b8f8e',
    sunCol: [0.3, 0.3, 0.29],
    sky: [0.74, 0.76, 0.77],
    ground: [0.58, 0.58, 0.57],
    soft: 6,
    blobs: 0.55,
    fog: { density: 0.07, height: 12, base: 0 },
  },
  // Overcast rain: cool grey paper, faint soft shadows, pencil-line rain
  rain: {
    ...MODEL,
    label: 'Rain',
    paper: '#e2e5e8',
    pencil: '#7c838b',
    sunCol: [0.2, 0.21, 0.23],
    sky: [0.68, 0.71, 0.76],
    ground: [0.48, 0.5, 0.53],
    sat: 0.72,
    soft: 7,
    blobs: 0.6,
    fog: { density: 0.02 },
    particles: { kind: 'rain', colour: '#6f7d8d', alpha: 0.5 },
  },
  // Snow: bright, cool and soft, flakes drawn as little pencil rings
  snow: {
    ...MODEL,
    label: 'Snow',
    paper: '#eef1f4',
    pencil: '#8c939b',
    sunCol: [0.28, 0.29, 0.32],
    sky: [0.76, 0.79, 0.84],
    ground: [0.72, 0.74, 0.78],
    sat: 0.78,
    soft: 6,
    blobs: 0.55,
    fog: { density: 0.018 },
    particles: { kind: 'snow', colour: '#8c939b', alpha: 1 },
  },
  watercolour: {
    label: 'Watercolour',
    on: 0,
    shadows: false,
    paper: '#f3efe6',
    pencil: '#8f8a82',
    blobs: 1,
  },
  golden: {
    label: 'Sunset',
    fog: { density: 0.012 }, // warm haze
    on: 1,
    shadows: true,
    paper: '#f4eadb',
    pencil: '#8f8273',
    sun: [1, 0.5, -0.2],
    sunCol: [0.78, 0.64, 0.46],
    sky: [0.5, 0.51, 0.55],
    ground: [0.5, 0.43, 0.36],
    exposure: 1.2,
    rim: 0.45,
    rimCol: [1, 0.72, 0.42],
    sat: 1,
    ao: 0.3,
    build: 0.85,
    lamp: 0,
    soft: 1.6,
    blobs: 0.25,
  },
  night: {
    label: 'Night',
    on: 1,
    shadows: true,
    paper: '#2d3345',
    pencil: '#7a85a3',
    litPaper: '#efe2c8',
    sun: [0.12, 1, 0.22],
    sunCol: [0.95, 0.74, 0.48],
    sky: [0.3, 0.33, 0.46],
    ground: [0.22, 0.2, 0.24],
    exposure: 1.1,
    rim: 0.3,
    rimCol: [0.55, 0.65, 1],
    sat: 0.95,
    ao: 0.35,
    build: 1,
    lamp: 1,
    soft: 3,
    blobs: 0.3,
    fog: { density: 0.012 },
  },
};
// Night with rain and heavier fog
LIGHTS.storm = {
  ...LIGHTS.night,
  label: 'Storm',
  paper: '#283041',
  sky: [0.27, 0.31, 0.44],
  fog: { density: 0.03 },
  particles: { kind: 'rain', colour: '#9aabc4', alpha: 0.55 },
};


const SIZE = 2048; // shadow map texels (1024 on phones)
const HALF = 12; // half-width of the shadowed area: one floor plus its spill

export class Lighting {
  /** small: a phone. Shadows are switched off there (a whole extra render per frame). */
  constructor(renderer, scene, uniforms, { small = false } = {}) {
    this.small = small;
    this.renderer = renderer;
    this.scene = scene;
    this.u = uniforms;
    const size = small ? SIZE / 2 : SIZE;
    this.target = new THREE.WebGLRenderTarget(size, size, { depthBuffer: true });
    this.target.depthTexture = new THREE.DepthTexture(size, size);
    this.cam = new THREE.OrthographicCamera(-HALF, HALF, HALF, -HALF, 1, 140);
    this.cam.layers.set(1); // props only (stage.js puts them on layer 1)
    this.depth = new THREE.ShaderMaterial({
      uniforms: { uFade: { value: 1 }, uNoise: uniforms.uNoise, uPx: uniforms.uPx },
      vertexShader: SHADOW_VERT,
      fragmentShader: SHADOW_FRAG,
    });
    this.bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    uniforms.uShadowMap.value = this.target.depthTexture;
    this.texel = 1 / size;
    this.preset = LIGHTS.watercolour;
  }

  /** Applies a preset by name; returns the preset. */
  set(name) {
    const p = LIGHTS[name] ?? LIGHTS.watercolour;
    this.preset = p;
    const u = this.u;
    const v3 = (k, val) => u[k].value.set(...val);
    u.uLightOn.value = p.on;
    this.shadowsOn = p.shadows && !this.small;
    u.uShadowOn.value = this.shadowsOn ? 1 : 0;
    u.uPaper.value.set(...rgb(p.paper));
    u.uPencil.value.set(...rgb(p.pencil));
    u.uLitPaper.value.set(...rgb(p.litPaper ?? p.paper));
    u.uBlobs.value = this.shadowsOn ? 0 : p.blobs; // painted discs only stand in where there's no shadow map (phones)
    u.uFog.value = p.fog?.density ?? 0;
    u.uFogHeight.value = p.fog?.height ?? 0;
    u.uFogBase.value = p.fog?.base ?? 0;
    if (p.on) {
      u.uSunDir.value.set(...p.sun).normalize();
      v3('uSunCol', p.sunCol);
      v3('uSkyCol', p.sky);
      v3('uGroundCol', p.ground);
      v3('uRimCol', p.rimCol);
      u.uRim.value = p.rim;
      u.uSat.value = p.sat;
      u.uAo.value = p.ao;
      u.uBuild.value = p.build;
      u.uLamp.value = p.lamp;
      u.uExposure.value = p.exposure ?? 1;
      u.uShadowSoft.value = p.soft * this.texel;
    }
    this.renderer.setClearColor(p.paper);
    return p;
  }

  /** Floor surface the light is centred on (night: where the lamp hangs). */
  setFocus(y) {
    this.u.uFocusY.value = y;
  }

  /** Renders the shadow map around height y (the camera's target). Call before each frame. */
  render(y) {
    if (!this.shadowsOn) return;
    const centre = new THREE.Vector3(0, y, 0);
    this.cam.position.copy(centre).addScaledVector(this.u.uSunDir.value, 70);
    this.cam.lookAt(centre);
    this.cam.updateMatrixWorld();
    this.u.uShadowMat.value.copy(this.bias).multiply(this.cam.projectionMatrix).multiply(this.cam.matrixWorldInverse);
    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    const prevOverride = this.scene.overrideMaterial;
    this.scene.overrideMaterial = this.depth;
    r.setRenderTarget(this.target);
    r.clear(false, true, false);
    r.render(this.scene, this.cam);
    r.setRenderTarget(prevTarget);
    this.scene.overrideMaterial = prevOverride;
  }

  dispose() {
    this.target.dispose();
    this.target.depthTexture.dispose();
    this.depth.dispose();
  }
}
