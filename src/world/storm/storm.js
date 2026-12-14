import * as THREE from 'three';
import gsap from 'gsap';
import { Wind } from './wind.js';
import { blockMaterial, glassMaterial, plainMaterial, propMaterial, screenMaterial, logoMaterial } from './materials.js';
import { createSky } from './sky.js';
import { createRain } from './rain.js';
import { Lightning } from './lightning.js';
import { Post } from './post.js';
import { Cycle } from './weathers.js';
import { buildCity } from './city.js';
import { ACCENTS } from './glsl.js';

// The roof in a storm. Arriving on the roof, the pencil drawing fades into a physically lit
// scene at dusk: wet precast concrete, a safety-yellow crane, lit windows, a floodlight cutting
// through the rain, lightning and a wind that swings the load on the crane's hook. While you stay,
// the weather turns slowly: storm, clearing, golden hour, night, mist (weathers.js).
//
// It draws the same pieces as the drawing: each of the PieceSystem's instanced meshes gets a twin
// here, with its own material but the same geometry and the same instance matrices, so everything
// that moves the pieces (building, the crane, pulling pieces out of the walls) shows up here too.
// Only built once the roof is first wanted (world.js loads it after the first stop), and only
// drawn while it shows.

// What doesn't change with the weather. The rest of the look is in weathers.js.
const FIXED = {
  flood: 450, // candela, more or less
  floodCol: [1, 0.78, 0.52],
  floodAngle: 0.5,
  rainFall: 32, // cells / s
  cloudDrift: 0.0006, // how fast the wind moves the clouds (sky units per cell of wind)
  rainLag: 1.5, // s: how slowly the rain's lean follows the wind
  envEvery: 3, // s: how often reflections are re-taken while the sky is changing (phones: PHONE.envEvery)
};

// What the crane's pieces are (building.js tags them), as aCine.w in materials.js
// Phones: the storm drawn lighter (with no shadows, the floors' insides left out and less rain, above)
export const MAX_SHADOW = 110; // longest the tower's ground shadow is drawn, in the sun's shadow map
const _p = new THREE.Vector3();
const _flat = new THREE.Vector3();
const PHONE = {
  pixelRatio: 1.25, // the HDR scene's resolution, scaled up by the final pass
  bloom: 0.5, // bloom's resolution, of that
  envEvery: 10, // s between re-taking reflections while the sky changes
  fps: 30, // once the storm covers the screen
};
const ROLES = { crane: 1, load: 2, cargo: 3 };
const LOAD_PAINT = '#e4572e';
const REVEAL_TIME = 1; // s: the drawing fading into the storm
const LEAVE_TIME = 0.6;

const v3 = (a) => new THREE.Vector3(...a);
const col = (a) => new THREE.Color(...a);
const _fwd = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
/** True if the object and all its parents are visible (scene variants hide some). */
const shown = (o) => {
  for (; o; o = o.parent) if (!o.visible) return false;
  return true;
};

/** A thin cylinder from a to b (for the cable and slings). */
function strut(a, b, radius, material) {
  const len = a.distanceTo(b);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 6), material);
  m.position.copy(a).lerp(b, 0.5);
  m.quaternion.setFromUnitVectors(_up, b.clone().sub(a).normalize());
  return m;
}

export class Storm {
  /**
   * renderer: the world's. pieces: the PieceSystem (built). layout: buildTower()'s result.
   * crane: the Crane (crane.js), for the hook's swing. small: a phone. reducedMotion: hold
   * still (no rain falling, no wind, no lightning).
   */
  constructor(renderer, { pieces, layout, crane, root, materials, small = false, reducedMotion = false }) {
    this.renderer = renderer;
    this.crane = crane;
    this.small = small;
    this.fps = small ? PHONE.fps : 60;
    this.reducedMotion = reducedMotion;
    this.mix = 0; // 0: the drawing, 1: the storm
    this.clock = new THREE.Clock();
    this.cycle = new Cycle('sunny');
    this.look = this.cycle.look; // the weather now (blended), applied every frame in #apply()
    this.wind = new Wind({ base: this.look.wind, gust: this.look.gust });
    this.rainWind = new THREE.Vector3();
    this.cam = new THREE.PerspectiveCamera();
    const c = layout.crane;
    this.towerTop = layout.totalH; // the sun's shadow box fits round these (#fitSunShadow)
    this.towerHalf = layout.W / 2;
    this.pivot = c.pivot;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // The floors' brand colours, for accents round the neighbourhood and the city (ACCENTS of them)
    const floorAccents = layout.floors.map((f) => f.accent).filter(Boolean);
    const accentCols = Array.from({ length: ACCENTS }, (_, i) => new THREE.Color(floorAccents[i % floorAccents.length] ?? '#888888'));
    const U = (this.uniforms = {
      uTime: { value: 0 },
      uWind: { value: this.wind.vec },
      uCloudShift: { value: new THREE.Vector2() },
      uWet: { value: 1 },
      uSunDir: { value: new THREE.Vector3() },
      uHorizon: { value: new THREE.Vector3() },
      uSunGlow: { value: new THREE.Vector3() },
      uZenith: { value: new THREE.Vector3() },
      uCloudCover: { value: 0 },
      uCloudDark: { value: new THREE.Vector3() },
      uCloudLit: { value: new THREE.Vector3() },
      uStars: { value: 0 },
      uWindows: { value: 0 },
      uIndoor: { value: new THREE.Vector3() },
      uAccents: { value: accentCols },
      uGlassOn: { value: 0 },
      uFlash: { value: 0 },
      uFlashDir: { value: new THREE.Vector3(0, 1, 0) },
      uSheet: { value: 0 },
      uSheetDir: { value: new THREE.Vector3(0, 1, 0) },
      uFogDensity: { value: 0 },
      uFogFall: { value: 0 },
      uLamps: { value: 0 }, // street and aviation lights: on after dark
      // Rain
      uRain: { value: 1 },
      uRainWind: { value: this.rainWind },
      uRainDrift: { value: new THREE.Vector3() }, // how far the wind has carried the rain (and the beam's haze)
      uFall: { value: FIXED.rainFall },
      uDeck: { value: c.deck },
      uHalfW: { value: layout.W / 2 + 0.2 },
      uSpotPos: { value: new THREE.Vector3() },
      uSpotDir: { value: new THREE.Vector3() },
      uSpotCos: { value: Math.cos(FIXED.floodAngle) },
      uSpotCol: { value: v3(FIXED.floodCol) },
      uAmbient: { value: new THREE.Vector3() },
    });

    const scene = (this.scene = new THREE.Scene());
    this.sky = createSky(U);
    scene.add(this.sky);

    // The pieces: twins of the drawing's instanced meshes
    const block = (this.blockMat = blockMaterial(U));
    const glass = (this.glassMat = glassMaterial(U));
    const accents = layout.floors.map((f) => f.accent).filter(Boolean);
    const paint = new THREE.Color();
    this.twins = pieces.meshes.map((mesh) => {
      const records = mesh.userData.records;
      const cine = new Float32Array(records.length * 4);
      let cargo = 0;
      records.forEach((r, i) => {
        const role = ROLES[r.role] ?? 0;
        if (role === ROLES.load) paint.set(LOAD_PAINT);
        else if (role === ROLES.cargo) paint.set(accents[cargo++ % accents.length] ?? '#888888');
        else paint.setRGB(1, 1, 1);
        cine.set([paint.r, paint.g, paint.b, role], i * 4);
      });
      mesh.geometry.setAttribute('aCine', new THREE.InstancedBufferAttribute(cine, 4));
      const twin = new THREE.InstancedMesh(mesh.geometry, mesh.userData.glass ? glass : block, mesh.count);
      twin.instanceMatrix = mesh.instanceMatrix; // shared: moves with the drawing's pieces
      twin.frustumCulled = false;
      twin.castShadow = !mesh.userData.glass;
      twin.receiveShadow = true;
      twin.raycast = () => {};
      scene.add(twin);
      return twin;
    });

    // The ground, streets, the city and the mountains
    this.far = buildCity(scene, U, layout, { small });

    this.#buildProps(root, materials, layout);

    // What hangs off the crane (rigging, floodlight, beacons) shows only while the crane does
    this.craneParts = [];
    this.craneCable = c.cable;
    const before = scene.children.length;
    this.#buildRigging(c);
    this.#buildLights(c);
    const lights = new Set([this.hemi, this.sun, this.sun.target]);
    this.craneParts = scene.children.slice(before).filter((o) => !lights.has(o));

    // Rain: a wide layer round the tower and a near one, big drops close to the lens
    this.rainFar = createRain(U, { count: small ? 2200 : 11000, box: [100, 80, 100], shutter: 0.04, width: 0.02, alpha: 0.32 });
    this.rainNear = createRain(U, { count: small ? 300 : 1400, box: [26, 22, 26], shutter: 0.03, width: 0.05, alpha: 0.18 });
    scene.add(this.rainFar, this.rainNear);

    this.lightning = new Lightning(scene, {
      target: new THREE.Vector3(c.pivot.x + 1.5, c.jibY + 1, c.pivot.z),
      enabled: !reducedMotion,
    });

    this.post = new Post(renderer, { small, bloomScale: small ? PHONE.bloom : 1 });

    // Reflections: an environment map of the sky, re-taken now and then as the weather turns
    this.envScene = new THREE.Scene();
    this.envScene.add(createSky(U, 50));
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.#apply();
    this.#refreshEnv();
  }

  /** The drawing's camera, seeing further: out to the mountains. */
  #copyCamera(camera) {
    this.cam.copy(camera);
    this.cam.far = this.far;
    this.cam.updateProjectionMatrix();
  }

  /** Re-takes the reflections from the sky as it is now. */
  #refreshEnv() {
    const old = this.env;
    this.env = this.pmrem.fromScene(this.envScene, 0.02, 0.1, 100);
    this.scene.environment = this.env.texture;
    old?.dispose();
    this.envAt = this.uniforms.uTime.value;
  }

  /**
   * Fits the sun's shadow box round the whole tower, crane included, and the shadow it throws on the
   * ground (capped in length when the sun is low), so the shadow meets the tower's foot.
   */
  #fitSunShadow() {
    const sun = this.sun;
    const cam = sun.shadow.camera;
    const s = this.uniforms.uSunDir.value;
    const H = this.towerTop;
    const R = this.towerHalf;
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
    cam.position.copy(sun.position);
    cam.lookAt(sun.target.position);
    cam.updateMatrixWorld();
    const view = cam.matrixWorldInverse;
    const reach = Math.min(H / Math.max(s.y, 0.05), MAX_SHADOW);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const x of [-R, R]) for (const z of [-R, R]) for (const y of [0, H]) {
      for (const ground of [false, true]) {
        if (ground && y === 0) continue;
        _p.set(x, y, z);
        if (ground) _p.addScaledVector(_flat.set(-s.x, 0, -s.z).normalize(), reach).setY(0);
        _p.applyMatrix4(view);
        x0 = Math.min(x0, _p.x); x1 = Math.max(x1, _p.x);
        y0 = Math.min(y0, _p.y); y1 = Math.max(y1, _p.y);
        z0 = Math.min(z0, -_p.z); z1 = Math.max(z1, -_p.z);
      }
    }
    Object.assign(cam, { left: x0 - 1, right: x1 + 1, bottom: y0 - 1, top: y1 + 1, near: Math.max(0.5, z0 - 20), far: z1 + 5 });
    cam.updateProjectionMatrix();
  }

  /** Sets the lights, sky, fog and effects from the weather now (this.look). */
  #apply() {
    const L = this.look;
    const U = this.uniforms;
    U.uSunDir.value.set(...L.sunDir).normalize();
    U.uHorizon.value.set(...L.horizon);
    U.uSunGlow.value.set(...L.sunGlow);
    U.uZenith.value.set(...L.zenith);
    U.uCloudCover.value = L.cloudCover;
    U.uCloudDark.value.set(...L.cloudDark);
    U.uCloudLit.value.set(...L.cloudLit);
    U.uStars.value = L.stars;
    U.uWindows.value = L.windows;
    U.uIndoor.value.set(...L.indoor);
    U.uGlassOn.value = L.glassOn;
    U.uFogDensity.value = L.fogDensity;
    U.uFogFall.value = L.fogFall;
    U.uWet.value = L.wet;
    U.uRain.value = L.rain;
    U.uAmbient.value.set(...L.hemiSky).multiplyScalar(L.hemi * 2.5); // rain catches the sky's light
    this.rainFar.visible = this.rainNear.visible = L.rain > 0.005;
    this.scene.environmentIntensity = L.env;
    this.hemi.color.setRGB(...L.hemiSky);
    this.hemi.groundColor.setRGB(...L.hemiGround);
    this.sun.color.setRGB(...L.sunCol);
    this.sun.intensity = L.sun;
    this.sun.position.copy(this.sun.target.position).addScaledVector(U.uSunDir.value, 80);
    this.#fitSunShadow();
    this.flood.intensity = FIXED.flood * L.lamps;
    U.uLamps.value = L.lamps;
    this.faceMat.color.setRGB(...FIXED.floodCol).multiplyScalar(0.2 + 14 * L.lamps);
    this.beamMat.uniforms.uI.value = L.lamps;
    this.wind.base = L.wind;
    this.wind.gustAmp = L.gust;
    this.lightning.enabled = !this.reducedMotion && L.lightning > 0.5;
  }

  /**
   * Twins of the drawing's props: the floors' furniture and people (seen through the windows), the
   * street furniture, the site screens and logos. Each follows its original every frame. The parked
   * cars (notInStorm) stay in the drawing.
   */
  #buildProps(root, materials, layout) {
    const U = this.uniforms;
    const indoorMat = propMaterial(U, { indoor: true });
    const outdoorMat = propMaterial(U);
    const twinMats = new Map(); // a screen or logo's material -> its twin
    const half = layout.W / 2 + 0.5;
    const painted = new Set([materials.watercolour, materials.gloss, materials.mono]);
    this.props = [];
    root.traverse((src) => {
      if (!src.isMesh || src.userData.notInStorm) return;
      const mat = src.material;
      src.updateWorldMatrix(true, false);
      const p = new THREE.Vector3().setFromMatrixPosition(src.matrixWorld);
      const indoor = Math.abs(p.x) < half && Math.abs(p.z) < half && p.y < layout.crane.deck;
      // Phones leave out the floors' insides: hundreds of draws, barely seen through the glass
      if (indoor && this.small) return;
      let m;
      if (painted.has(mat) && src.geometry.attributes.color) {
        if (src.isInstancedMesh) {
          m = new THREE.InstancedMesh(src.geometry, outdoorMat, src.count);
          m.instanceMatrix = src.instanceMatrix;
          m.frustumCulled = false;
        } else {
          m = new THREE.Mesh(src.geometry, indoor ? indoorMat : outdoorMat);
        }
      } else if (mat.uniforms?.map && mat.uniforms.uReady) {
        if (!twinMats.has(mat)) twinMats.set(mat, mat.uniforms.uColor ? logoMaterial(mat) : screenMaterial(mat));
        m = new THREE.Mesh(src.geometry, twinMats.get(mat));
      } else return;
      m.matrixAutoUpdate = false;
      m.raycast = () => {};
      this.scene.add(m);
      this.props.push({ src, m });
    });
  }

  /** The hook's rigging (cable, block, slings) and the trolley on the jib. */
  #buildRigging(c) {
    const steel = plainMaterial(this.uniforms, { color: 0x1a1c1f, roughness: 0.35, metalness: 1 });
    const yellow = plainMaterial(this.uniforms, { color: 0xc77a05, roughness: 0.4, metalness: 0.2 });
    const L = c.length;
    const hook = (this.hook = new THREE.Group());
    const blockTop = -L + 1.5;
    hook.add(strut(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, blockTop, 0), 0.04, steel));
    const blk = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.7, 0.35), yellow);
    blk.position.y = blockTop - 0.35;
    hook.add(blk);
    const eye = new THREE.Vector3(0, blockTop - 0.7, 0);
    for (const [x, z] of [[-1.3, -0.35], [1.3, -0.35], [-1.3, 0.35], [1.3, 0.35]]) {
      hook.add(strut(eye, new THREE.Vector3(x, -L, z), 0.025, steel));
    }
    hook.traverse((o) => (o.castShadow = true));
    hook.position.copy(c.pivot);
    this.scene.add(hook);
    const trolley = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.35, 1.2), steel);
    trolley.position.copy(c.pivot).add(new THREE.Vector3(0, -0.17, 0));
    trolley.castShadow = true;
    this.scene.add(trolley);
  }

  #buildLights(c) {
    const { scene, small } = this;
    const U = this.uniforms;
    const roof = new THREE.Vector3(0, c.deck, 0);

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 1);
    scene.add(this.hemi);

    // The sun (the moon at night), its shadows over the whole tower and onto the ground. #apply() places it for the weather.
    const sun = (this.sun = new THREE.DirectionalLight(0xffffff, 1));
    sun.target.position.copy(roof).add(new THREE.Vector3(0, 5, 0));
    sun.castShadow = !small; // phones: no shadow pass
    sun.shadow.mapSize.setScalar(small ? 1024 : 4096); // covers the whole tower and its shadow (#fitSunShadow)

    Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 40, far: 140 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    scene.add(sun, sun.target);

    // A floodlight on the mast, aimed across the deck: rain shows in its beam, and the swinging
    // load throws a moving shadow
    const lamp = new THREE.Vector3(c.mast.x + 0.75, c.jibY - 1.2, c.mast.z + 0.75);
    const aim = new THREE.Vector3(2.5, c.deck, 0.5);
    const flood = (this.flood = new THREE.SpotLight(col(FIXED.floodCol), FIXED.flood, 40, FIXED.floodAngle, 0.5, 1.6));
    flood.position.copy(lamp);
    flood.target.position.copy(aim);
    flood.castShadow = !small;
    flood.shadow.mapSize.setScalar(1024);
    flood.shadow.bias = -0.0006;
    flood.shadow.camera.near = 0.5;
    scene.add(flood, flood.target);
    const dir = aim.clone().sub(lamp).normalize();
    U.uSpotPos.value.copy(lamp);
    U.uSpotDir.value.copy(dir);
    // The lamp itself (blooms) and its beam: a soft cone, brighter near the lamp, hazy with rain
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.45, 0.4), plainMaterial(U, { color: 0x222426, roughness: 0.5, metalness: 0.6 }));
    housing.position.copy(lamp).addScaledVector(dir, -0.25);
    housing.lookAt(aim);
    this.faceMat = new THREE.MeshBasicMaterial({ color: col(FIXED.floodCol).multiplyScalar(14) });
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.2, 16), this.faceMat);
    face.position.copy(lamp);
    face.lookAt(lamp.clone().add(dir));
    scene.add(housing, face);
    const len = lamp.distanceTo(aim) * 1.1;
    const beamGeo = new THREE.ConeGeometry(Math.tan(FIXED.floodAngle) * len, len, 32, 1, true).translate(0, -len / 2, 0);
    this.beamMat = new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uDrift: U.uRainDrift, uLen: { value: len }, uColor: { value: v3(FIXED.floodCol) }, uI: { value: 1 } },
      vertexShader: /* glsl */ `
        varying float vAlong; varying vec3 vN; varying vec3 vV; varying vec3 vW;
        uniform float uLen;
        void main() {
          vAlong = -position.y / uLen;
          vec4 w = modelMatrix * vec4(position, 1.0);
          vW = w.xyz;
          vN = normalize(mat3(modelMatrix) * normal);
          vV = normalize(cameraPosition - w.xyz);
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        varying float vAlong; varying vec3 vN; varying vec3 vV; varying vec3 vW;
        uniform float uTime; uniform vec3 uDrift; uniform vec3 uColor; uniform float uI;
        float h(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z); }
        void main() {
          float facing = pow(clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0), 1.5);
          // Clamped: multisampling can land a sample just past the cone's ends, and pow() of a
          // negative number is NaN, which bloom then smears across the screen
          float along = clamp(vAlong, 0.0, 1.0);
          float fall = pow(1.0 - along, 1.8) * smoothstep(0.0, 0.06, along);
          float haze = 0.55 + 0.45 * n3(vW * 0.7 - uDrift * 0.08 + vec3(0.0, uTime * 2.0, 0.0));
          gl_FragColor = vec4(uColor * facing * fall * haze * 0.28 * uI, 1.0);
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(beamGeo, this.beamMat);
    beam.position.copy(lamp);
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    beam.raycast = () => {};
    scene.add(beam);

    // Aviation warning lights at the ends of the jib, blinking together
    this.beacons = [];
    for (const x of [c.jibEnd - 0.3, c.jibStart + 0.3]) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff0000 }));
      m.position.set(x, c.jibY + 1.15, c.pivot.z);
      scene.add(m);
      const light = small ? null : new THREE.PointLight(0xff2010, 0, 7, 2);
      if (light) {
        light.position.copy(m.position);
        scene.add(light);
      }
      this.beacons.push({ m, light });
    }
  }

  /** Builds every shader now, off the main thread where the browser can, so arriving doesn't stall. */
  async compile(camera) {
    this.#copyCamera(camera);
    await this.renderer.compileAsync(this.scene, this.cam);
  }

  /** True while it shows, or is coming or going. */
  get active() {
    return this.mix > 0;
  }

  /** Arriving on the roof: after `delay` s, the storm rolls in (with a strike on the crane). */
  enter({ instant = false, delay = 0 } = {}) {
    gsap.killTweensOf(this);
    if (instant || this.reducedMotion) {
      this.mix = 1;
      return;
    }
    gsap.to(this, { mix: 1, duration: REVEAL_TIME, delay, ease: 'power2.inOut' });
    // A strike on the crane as it comes in, if it's storming
    if (this.lightning.enabled) this.firstStrike = gsap.delayedCall(delay + REVEAL_TIME + 0.2, () => (this.strikeNext = true));
  }

  /** Leaving the roof: back to the drawing. */
  leave({ instant = false } = {}) {
    gsap.killTweensOf(this);
    this.firstStrike?.kill();
    if (instant || this.reducedMotion) {
      this.mix = 0;
      return;
    }
    gsap.to(this, { mix: 0, duration: LEAVE_TIME, ease: 'power2.in' });
  }

  /** Jumps to a weather by name (try it with ?debug: world.storm.weather('night')). */
  weather(name) {
    this.cycle.jump(name);
    this.#apply();
    this.#refreshEnv();
  }

  /** A lightning strike now (try it from the console with ?debug: world.storm.strike()). */
  strike(crane = false) {
    this.lightning.strike(this.clock.getElapsedTime(), this.cam, { crane });
  }

  /** Moves the weather on. camera: the world's camera; y: the height it looks at. */
  update(camera, y) {
    const t = this.reducedMotion ? 0 : this.clock.getElapsedTime();
    const U = this.uniforms;
    this.#copyCamera(camera);
    if (this.strikeNext) {
      this.strikeNext = false;
      this.lightning.strike(t, this.cam, { crane: true });
    }
    const dt = Math.min(0.1, Math.max(0, t - (this.lastT ?? t)));
    this.lastT = t;
    // The weather turns slowly while you're here (not with reduced motion)
    if (dt > 0) {
      const changing = this.cycle.advance(dt);
      this.#apply();
      if (changing && t - this.envAt > (this.small ? PHONE.envEvery : FIXED.envEvery)) this.#refreshEnv();
    }
    if (!this.reducedMotion) this.wind.update(t);
    this.lightning.update(t, this.cam);
    // Clouds and rain drift with the wind, added up a frame at a time so gusts speed them up
    // smoothly (rather than jumping them by the change in wind times all the time so far). The
    // rain follows a smoothed wind, so it leans into gusts gradually.
    U.uCloudShift.value.x += this.wind.vec.x * dt * FIXED.cloudDrift;
    U.uCloudShift.value.y += this.wind.vec.z * dt * FIXED.cloudDrift;
    this.rainWind.lerp(this.wind.vec, 1 - Math.exp(-dt / FIXED.rainLag));
    U.uRainDrift.value.addScaledVector(this.rainWind, dt);
    U.uTime.value = t;
    U.uFlash.value = this.lightning.flash;
    U.uFlashDir.value.copy(this.lightning.flashDir);
    U.uSheet.value = this.lightning.sheet;
    U.uSheetDir.value.copy(this.lightning.sheetDir);
    this.hemi.intensity = this.look.hemi * (1 + 2.5 * this.lightning.flash);

    // The beacons: a slow pulse, about once a second
    const blink = (this.reducedMotion ? 1 : Math.pow(Math.max(0, Math.sin(t * Math.PI * 1.1)), 3)) * this.look.lamps;
    for (const { m, light } of this.beacons) {
      m.material.color.setRGB(0.25 + 14 * blink, 0.02 + 0.5 * blink, 0.01 + 0.3 * blink);
      if (light) light.intensity = blink * 4;
    }

    // The floors' props follow the drawing's (toys, settling, scrolling screens all carry over)
    for (const { src, m } of this.props) {
      m.visible = shown(src) && !src.userData.hidden;
      if (!m.visible) continue;
      src.updateWorldMatrix(true, false);
      m.matrix.copy(src.matrixWorld);
    }

    // The hook's rigging follows the crane's swing and twist
    const craneUp = shown(this.craneCable) && !this.craneCable.userData.hidden;
    // (lights are dimmed rather than hidden: hiding one would rebuild every shader)
    for (const o of this.craneParts) {
      if (o.isLight) o.intensity *= craneUp ? 1 : 0;
      else o.visible = craneUp;
    }
    this.hook.position.copy(this.pivot);
    this.hook.quaternion.copy(this.crane.q);

    // Rain boxes: one round the tower (towards the camera), one just in front of the lens
    const target = new THREE.Vector3(0, y, 0);
    this.rainFar.material.uniforms.uCentre.value.copy(target).lerp(camera.position, 0.3);
    camera.getWorldDirection(_fwd);
    this.rainNear.material.uniforms.uCentre.value.copy(camera.position).addScaledVector(_fwd, 11);
  }

  /** The crane's wind: air velocity over the roof (x, z), cells / s. Still with reduced motion. */
  get windXZ() {
    return this.reducedMotion ? null : this.wind.vec;
  }

  /** How much the wind is twisting things now (about -1..1). */
  get twist() {
    return this.wind.turb * (0.4 + this.wind.gust);
  }

  /** Draws the storm over whatever is on screen (the drawing), through the transition. */
  /**
   * Moves `camera` (the drawing's, just for this frame: world.js puts it back) as if hand-held on
   * the roof next door, plus thunder's shake. Both the drawing and the storm are drawn from it, so
   * their pieces' lines stay together through the fade. Comes and goes with the storm (mix).
   */
  sway(camera) {
    if (this.reducedMotion) return;
    const t = this.uniforms.uTime.value;
    const shake = this.lightning.shake * this.mix;
    if (shake > 0.002) {
      camera.position.x += Math.sin(t * 53) * shake;
      camera.position.y += Math.sin(t * 61 + 1) * shake * 0.6;
    }
    camera.rotateY((Math.sin(t * 0.37) * 0.003 + Math.sin(t * 0.91) * 0.0012) * this.mix);
    camera.rotateX(Math.sin(t * 0.29 + 1) * 0.002 * this.mix);
    camera.updateMatrixWorld();
  }

  /** Draws the storm from `camera` (swayed), fading in over what's on screen. */
  render(camera) {
    this.#copyCamera(camera);
    this.sky.position.copy(this.cam.position);
    this.post.render(this.scene, this.cam, { mix: this.mix, time: this.uniforms.uTime.value, exposure: this.look.exposure });
  }

  /** Size in CSS pixels, and the pixel ratio. */
  setSize(w, h, pixelRatio) {
    const pr = this.small ? Math.min(pixelRatio, PHONE.pixelRatio) : pixelRatio;
    this.post.setSize(Math.round(w * pr), Math.round(h * pr));
  }

  dispose() {
    gsap.killTweensOf(this);
    this.firstStrike?.kill();
    this.post.dispose();
    this.env.dispose();
    this.pmrem.dispose();
    this.envScene.children[0].geometry.dispose();
    this.lightning.dispose();
    const seen = new Set();
    this.scene.traverse((o) => {
      if (o.isInstancedMesh) return; // geometry belongs to the drawing's pieces
      if (o.geometry && !seen.has(o.geometry)) seen.add(o.geometry) && o.geometry.dispose();
      if (o.material && !seen.has(o.material)) seen.add(o.material) && o.material.dispose();
    });
    this.blockMat.dispose();
    this.glassMat.dispose();
  }
}
