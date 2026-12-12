import * as THREE from 'three';
import { NOISE, HAZE } from './glsl.js';

// The storm sky: a dark deck of cloud drifting with the wind, a warm break low on the horizon
// where the sun is going down, rain shafts in the distance, and lightning lighting the cloud from
// inside. A sphere that follows the camera; colours are HDR (they can bloom).

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // on the far plane
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec2 uCloudShift; // how far the wind has blown the clouds (storm.js adds it up)
uniform float uCloudCover;
uniform vec3 uCloudDark;
uniform vec3 uCloudLit;
uniform float uStars;
uniform vec3 uWind;
uniform vec3 uZenith;
uniform float uSheet;
uniform vec3 uSheetDir;
varying vec3 vDir;
${NOISE}
${HAZE}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  float s = max(dot(d, uSunDir), 0.0);
  vec3 haze = hazeColor(d);
  vec3 col = mix(haze, uZenith, smoothstep(0.0, 0.35, h));

  // The cloud deck, projected onto a flat layer overhead and drifting with the wind
  float hp = max(h, 0.0);
  vec2 uv = d.xz / (hp + 0.3) * 0.7 - uCloudShift;
  vec2 warp = vec2(sFbm2(uv * 0.6 + uTime * 0.0015), sFbm2(uv * 0.6 + 5.2));
  vec2 p = uv * 1.3 + warp * 1.4;
  float c = sFbm2(p);
  // Light through the cloud: thinner towards the sun means brighter (a cheap self-shadow)
  vec2 toSun = normalize(uSunDir.xz + 1e-4) * 0.18;
  float lit = clamp((c - sFbm2(p + toSun)) * 4.0 + 0.5, 0.0, 1.0);
  float gap = 0.5 * pow(s, 2.5) * smoothstep(0.35, 0.0, h); // the cloud breaks where the sun is
  float cover = smoothstep(0.32, 0.62, c + uCloudCover - gap);
  float thick = smoothstep(0.5, 0.9, c);
  vec3 cloud = mix(uCloudDark, uCloudLit, lit) * (1.0 - 0.6 * thick);
  cloud += uSunGlow * pow(s, 4.0) * (0.15 + 0.6 * lit) * (1.0 - thick); // edges lit by the low sun
  // Stars, where the sky is clear (night)
  if (uStars > 0.0) {
    vec3 g = d * 420.0;
    vec3 sc = floor(g);
    float dot3 = smoothstep(0.22, 0.0, length(fract(g) - 0.5)); // a point, not the whole cell
    float st = step(0.997, sHash13(sc)) * dot3 * (0.3 + 0.7 * sHash13(sc + 4.7));
    col += vec3(0.85, 0.9, 1.0) * st * uStars * smoothstep(0.03, 0.25, h) * (1.0 - cover) * 1.2;
  }
  // Lightning inside the cloud
  float fl = pow(max(dot(d, uFlashDir), 0.0), 5.0);
  cloud += vec3(0.6, 0.7, 1.0) * uFlash * (0.2 + 3.0 * fl) * (0.3 + lit + thick);
  cloud += vec3(0.5, 0.55, 0.85) * uSheet * pow(max(dot(d, uSheetDir), 0.0), 6.0) * (0.4 + lit);
  cloud = mix(cloud, haze, exp(-hp * 9.0) * 0.55); // distant cloud fades into the haze
  col = mix(col, cloud, cover * smoothstep(-0.01, 0.05, h));

  // Rain shafts hanging under the cloud in the distance
  float az = atan(d.z, d.x);
  float shafts = smoothstep(0.4, 0.75, sFbm2(vec2(az * 7.0 + uTime * 0.003, 0.5)));
  col = mix(col, haze * 1.25, shafts * smoothstep(0.2, 0.0, h) * 0.5);

  // Down to the horizon (and below it), everything melts into the haze, like the fog does
  col = mix(col, haze, smoothstep(0.03, -0.03, h));
  gl_FragColor = vec4(col, 1.0);
}
`;

/** The sky sphere. `uniforms` are the storm's shared uniforms. */
export function createSky(uniforms, radius = 500) {
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false, // drawn first, behind everything
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  mesh.raycast = () => {};
  return mesh;
}
