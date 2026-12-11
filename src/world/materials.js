import * as THREE from 'three';
import { INK_VERT, INK_FRAG, WC_VERT, WC_FRAG, WASH_VERT, WASH_FRAG, PLAIN_VERT, CAP_FRAG, SOIL_FRAG, SCREEN_VERT, SCREEN_FRAG, LOGO_FRAG } from './shaders.js';
import { rgb } from './rng.js';

export const PAPER = '#f3efe6';
export const INK = '#2a2622';
export const PENCIL = '#8f8a82'; // building outlines and hatching

// Glazes multiply with what is already drawn (dst * src), like a transparent watercolour layer.
const MULTIPLY = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.DstColorFactor,
  blendDst: THREE.ZeroFactor,
};

/** Tiling noise texture: R = fbm (periods 8, 16, 32, 64), G = value noise (period 64). */
function noiseTexture(size = 256) {
  let seed = 1337;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const lattices = [8, 16, 32, 64].map((n) => Float32Array.from({ length: n * n }, rnd));
  const value = (lat, n, x, y) => {
    const fx = (x / size) * n;
    const fy = (y / size) * n;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const sx = fx - ix;
    const sy = fy - iy;
    const ux = sx * sx * (3 - 2 * sx);
    const uy = sy * sy * (3 - 2 * sy);
    const at = (i, j) => lat[((j % n) * n) + (i % n)];
    const a = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * ux;
    const b = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * ux;
    return a + (b - a) * uy;
  };
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let f = 0;
      let amp = 0.5;
      lattices.forEach((lat, o) => {
        f += amp * value(lat, 8 << o, x, y);
        amp *= 0.5;
      });
      const i = (y * size + x) * 4;
      data[i] = Math.round(f * 255);
      data[i + 1] = Math.round(value(lattices[3], 64, x, y) * 255);
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createMaterials(pixelRatio) {
  const noise = noiseTexture();
  const uniforms = {
    uNoise: { value: noise },
    uPaper: { value: new THREE.Vector3(...rgb(PAPER)) },
    uInk: { value: new THREE.Vector3(...rgb(INK)) },
    uPencil: { value: new THREE.Vector3(...rgb(PENCIL)) },
    uPx: { value: pixelRatio },
    uCut: { value: 0 }, // basement cutaway, 0..1
    uFade: { value: 1 }, // per-object fade; set just before each object draws (stage.js)
    // Lighting styles (lighting.js sets these; uLightOn 0 is the plain watercolour look)
    uLightOn: { value: 0 },
    uShadowOn: { value: 0 },
    uShadowMap: { value: null },
    uShadowMat: { value: new THREE.Matrix4() },
    uShadowSoft: { value: 0.001 },
    uSunDir: { value: new THREE.Vector3(0.4, 1, 0.6).normalize() },
    uSunCol: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
    uSkyCol: { value: new THREE.Vector3(0.6, 0.6, 0.6) },
    uGroundCol: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
    uRimCol: { value: new THREE.Vector3(1, 1, 1) },
    uRim: { value: 0 },
    uSat: { value: 1 },
    uAo: { value: 0 },
    uBuild: { value: 0 },
    uLamp: { value: 0 },
    uExposure: { value: 1 },
    uFocusY: { value: 1 }, // floor surface of the current stop
    uLitPaper: { value: new THREE.Vector3(...rgb(PAPER)) },
    uBlobs: { value: 1 }, // painted contact shadows under props
    // Fog (weathers): density, distance it starts at, height falloff and base (see shaders.js)
    uFog: { value: 0 },
    uFogStart: { value: 30 },
    uFogHeight: { value: 0 },
    uFogBase: { value: 0 },
    // Block colours (palettes.js): multipliers on the paper for the tower and the neighbourhood
    uTowerCol: { value: new THREE.Vector3(1, 1, 1) },
    uCityCols: { value: [0, 1, 2, 3, 4].map(() => new THREE.Vector3(1, 1, 1)) },
    uCityVary: { value: 0 },
  };
  uniforms.uFogFocus = uniforms.uFocusY; // the fog shader's name for the same value

  const ink = new THREE.ShaderMaterial({ uniforms, vertexShader: INK_VERT, fragmentShader: INK_FRAG });
  const glass = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: INK_VERT,
    fragmentShader: INK_FRAG,
    defines: { GLASS: 1 },
    ...MULTIPLY,
  });
  const watercolour = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: WC_VERT,
    fragmentShader: WC_FRAG,
    vertexColors: true,
  });
  // Props with lacquered parts (the Forza car): the same, with reflections (aGloss per vertex)
  const gloss = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: WC_VERT,
    fragmentShader: WC_FRAG,
    vertexColors: true,
    defines: { GLOSS: 1 },
  });
  // The same props as white card: an architectural model (scene variant 'model')
  const mono = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: WC_VERT,
    fragmentShader: WC_FRAG,
    vertexColors: true,
    defines: { MONO: 1 },
  });
  const line = new THREE.MeshBasicMaterial({ color: INK });
  const cap = new THREE.ShaderMaterial({ uniforms, vertexShader: PLAIN_VERT, fragmentShader: CAP_FRAG });
  const soil = new THREE.ShaderMaterial({ uniforms, vertexShader: PLAIN_VERT, fragmentShader: SOIL_FRAG });

  const washes = new Map();
  /**
   * A glaze material. shape: 'rect' or 'blob'. cut: dissolves with the basement cutaway.
   * shadow: a prop's painted shadow, scaled by the lighting style (uBlobs). Cached, so share freely.
   */
  function wash(colour, shape = 'rect', strength = 0.8, { cut = false, shadow = false } = {}) {
    const key = `${colour}|${shape}|${strength}|${cut}|${shadow}`;
    if (!washes.has(key)) {
      washes.set(
        key,
        new THREE.ShaderMaterial({
          uniforms: {
            uPx: uniforms.uPx,
            uCut: uniforms.uCut,
            uNoise: uniforms.uNoise,
            uColor: { value: new THREE.Vector3(...rgb(colour)) },
            uShape: { value: shape === 'blob' ? 1 : 0 },
            uStrength: { value: strength },
            uFade: { value: 1 },
            uBlobs: uniforms.uBlobs,
            uFog: uniforms.uFog, uFogStart: uniforms.uFogStart, uFogHeight: uniforms.uFogHeight, uFogBase: uniforms.uFogBase, uFogFocus: uniforms.uFocusY,
          },
          vertexShader: WASH_VERT,
          fragmentShader: WASH_FRAG,
          defines: { ...(cut ? { CUT: 1 } : {}), ...(shadow ? { SHADOW: 1 } : {}) },
          ...MULTIPLY,
        }),
      );
    }
    return washes.get(key);
  }

  const screens = new Map();
  /** An unlit display showing a texture (cached per texture). */
  function screen(texture) {
    if (!screens.has(texture)) {
      screens.set(
        texture,
        new THREE.ShaderMaterial({
          uniforms: {
            map: { value: texture },
            uReady: texture.userData.ready, // 0 until the image arrives (shows a dark screen)
            uFade: { value: 1 },
            uPx: uniforms.uPx,
            uNoise: uniforms.uNoise,
            uPaper: uniforms.uPaper,
            uFog: uniforms.uFog, uFogStart: uniforms.uFogStart, uFogHeight: uniforms.uFogHeight, uFogBase: uniforms.uFogBase, uFogFocus: uniforms.uFocusY,
          },
          vertexShader: SCREEN_VERT,
          fragmentShader: SCREEN_FRAG,
        }),
      );
    }
    return screens.get(texture);
  }

  const scrolling = [];
  /** Like screen(), but showing a window onto a tall texture (one material per display: uWin). */
  function scrollScreen(texture) {
    const m = screen(texture).clone();
    m.uniforms = { ...screen(texture).uniforms, uWin: { value: new THREE.Vector2(0, 1) } };
    m.defines = { SCROLL: 1 };
    scrolling.push(m);
    return m;
  }

  const logos = new Map();
  /** A logo: the artwork's shape in one colour (or its own colours, `full`), transparent around it. */
  function logo(texture, colour = '#ffffff', full = false) {
    const key = `${texture.uuid}|${colour}|${full}`;
    if (!logos.has(key)) {
      logos.set(
        key,
        new THREE.ShaderMaterial({
          uniforms: {
            map: { value: texture },
            uReady: texture.userData.ready,
            uColor: { value: new THREE.Vector3(...rgb(colour)) },
            uFade: { value: 1 },
            uNoise: uniforms.uNoise,
            uFog: uniforms.uFog, uFogStart: uniforms.uFogStart, uFogHeight: uniforms.uFogHeight, uFogBase: uniforms.uFogBase, uFogFocus: uniforms.uFocusY,
          },
          vertexShader: SCREEN_VERT,
          fragmentShader: LOGO_FRAG,
          defines: full ? { FULL: 1 } : {},
          transparent: true,
          depthWrite: false,
        }),
      );
    }
    return logos.get(key);
  }

  return {
    uniforms,
    ink,
    mono,
    screen,
    scrollScreen,
    logo,
    glass,
    watercolour,
    gloss,
    line,
    cap,
    soil,
    wash,
    dispose() {
      for (const m of [ink, glass, watercolour, gloss, mono, line, cap, soil, ...washes.values(), ...screens.values(), ...scrolling, ...logos.values()]) m.dispose();
      noise.dispose();
    },
  };
}
