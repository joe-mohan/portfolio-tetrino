import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { NOISE, FINITE } from './glsl.js';

// The storm's camera: the scene renders in HDR (half float, multisampled), bloom adds glow
// round anything bright, then one last pass grades it like film (ACES tone mapping, cool
// shadows and warm highlights, a little lens fringing, vignette, grain) and fades it in over the
// pencil drawing.

const GRADE_FRAG = /* glsl */ `
uniform sampler2D tHDR;
uniform float uMix;
uniform float uTime;
uniform float uExposure;
uniform vec2 uRes;
varying vec2 vUv;
${NOISE}
${FINITE}
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
vec3 toSRGB(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
void main() {
  vec2 uv = vUv;
  vec2 cc = uv - 0.5;
  float aspect = uRes.x / uRes.y;
  // Lens fringing, stronger towards the corners
  vec2 ca = cc * dot(cc, cc) * 0.008 * uMix * uMix * uMix; // none while fading: edges line up with the drawing
  vec3 col = vec3(texture2D(tHDR, uv - ca).r, texture2D(tHDR, uv).g, texture2D(tHDR, uv + ca).b);
  col = sFinite(col);
  col = max(col, 0.0) * uExposure;
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col * vec3(0.9, 1.0, 1.1), col * vec3(1.08, 1.0, 0.92), smoothstep(0.02, 0.5, l));
  col = aces(col);
  col = toSRGB(col);
  col *= 1.0 - 0.4 * smoothstep(0.45, 1.0, length(cc * vec2(aspect, 1.0)) / (0.5 * length(vec2(aspect, 1.0))));
  col += (sHash12(uv * uRes + fract(uTime * 7.31) * 100.0) - 0.5) * 0.025;

  // The transition: a plain crossfade over the drawing
  gl_FragColor = vec4(col, uMix);
}
`;

export class Post {
  constructor(renderer, { small = false, bloomScale = 1 } = {}) {
    this.renderer = renderer;
    this.bloomScale = bloomScale;
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: small ? 0 : 4 });
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.5, 0.35, 0.85);
    // Bloom reads the scene through its bright-pass filter: clean any bad pixel there, before the
    // blur can spread it
    const hp = this.bloom.materialHighPassFilter;
    hp.fragmentShader = hp.fragmentShader
      .replace('void main()', `${FINITE}\nvoid main()`)
      .replace(
        'vec4 texel = texture2D( tDiffuse, vUv );',
        'vec4 texel = texture2D( tDiffuse, vUv ); texel.rgb = max(sFinite(texel.rgb), 0.0); texel.a = sFinite(texel.a);',
      );
    if (!hp.fragmentShader.includes('sFinite(texel.rgb)')) console.warn('storm: bloom NaN guard not applied');
    hp.needsUpdate = true;
    this.grade = new THREE.ShaderMaterial({
      uniforms: {
        tHDR: { value: this.rt.texture },
        uMix: { value: 0 },
        uTime: { value: 0 },
        uExposure: { value: 1 },
        uRes: { value: new THREE.Vector2(1, 1) },
      },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: GRADE_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.grade);
    this.clear = new THREE.Color();
  }

  /** Size in drawing-buffer pixels. */
  setSize(w, h) {
    this.rt.setSize(w, h);
    this.bloom.setSize(Math.max(2, Math.round(w * this.bloomScale)), Math.max(2, Math.round(h * this.bloomScale)));
    this.grade.uniforms.uRes.value.set(w, h);
  }

  /** Renders the scene and fades it in over whatever is on screen (mix: 0..1). */
  render(scene, camera, { mix, time, exposure }) {
    const r = this.renderer;
    const autoClear = r.autoClear;
    r.getClearColor(this.clear);
    const clearAlpha = r.getClearAlpha();
    r.setClearColor(0x000000, 1);
    r.setRenderTarget(this.rt);
    r.render(scene, camera);
    this.bloom.render(r, null, this.rt, 0, false);
    r.setRenderTarget(null);
    this.grade.uniforms.uMix.value = mix;
    this.grade.uniforms.uTime.value = time;
    this.grade.uniforms.uExposure.value = exposure;
    r.autoClear = false;
    this.quad.render(r);
    r.autoClear = autoClear;
    r.setClearColor(this.clear, clearAlpha);
  }

  dispose() {
    this.rt.dispose();
    this.bloom.dispose();
    this.grade.dispose();
    this.quad.dispose();
  }
}
